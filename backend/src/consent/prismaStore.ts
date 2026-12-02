import { createHmac } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { env } from '../config/env'
import type { MaintenanceStore } from './maintenance'
import type { CampaignRow, CaseFact, Channel, ConsentRec, ContactRow, NewRecord, SendLogEntry } from './types'

/** One-way code of a number: lets us remember "never message this number" without keeping the number. */
export function phoneHash(phone: string): string {
  return createHmac('sha256', `${env.jwtSecret}:consent-phone`).update(phone).digest('hex')
}

const SUPPRESSION_ALL = 'ALL'
// The older STOP list (alert_opt_outs) only knows two channels. It is still honoured, so no opt-out already received is lost.
const LEGACY_CHANNEL: Partial<Record<Channel, 'SMS' | 'WHATSAPP'>> = { SMS: 'SMS', WHATSAPP: 'WHATSAPP' }

type ContactDb = { id: string; phone: string; displayName: string | null; language: string; lastResponseAt: Date; reconfirmAskedAt: Date | null; withdrawnAllAt: Date | null }
const toContact = (row: ContactDb): ContactRow => ({
  id: row.id, phone: row.phone, displayName: row.displayName, language: row.language,
  lastResponseAt: row.lastResponseAt, reconfirmAskedAt: row.reconfirmAskedAt, withdrawnAllAt: row.withdrawnAllAt,
})

function latestOf(records: ConsentRec[]): ConsentRec[] {
  const latest = new Map<string, ConsentRec>()
  for (const record of records) {
    const key = `${record.purpose}|${record.channel}`
    const previous = latest.get(key)
    if (!previous || record.at > previous.at) latest.set(key, record)
  }
  return [...latest.values()]
}

export class PrismaConsentStore implements MaintenanceStore {
  constructor(private readonly db: PrismaClient) {}

  async noticeVersion() {
    const latest = await this.db.privacyNotice.findFirst({ orderBy: { version: 'desc' }, select: { version: true } })
    return latest?.version ?? 1
  }

  async findContact(phone: string) {
    const row = await this.db.contact.findUnique({ where: { phone } })
    return row ? toContact(row) : null
  }

  async createContact(input: { phone: string; displayName?: string; language: string; source: string; userId?: string }) {
    const row = await this.db.contact.create({
      data: { phone: input.phone, phoneHash: phoneHash(input.phone), displayName: input.displayName, language: input.language, source: input.source, userId: input.userId },
    })
    return toContact(row)
  }

  async latestRecords(contactId: string) {
    const rows = await this.db.consentRecord.findMany({ where: { contactId }, orderBy: { at: 'desc' } })
    return latestOf(rows.map((r) => ({
      id: r.id, contactId: r.contactId, purpose: r.purpose, channel: r.channel, state: r.state, noticeVersion: r.noticeVersion,
      at: r.at, source: r.source, method: r.method, expiresAt: r.expiresAt,
    })))
  }

  async appendRecord(rec: NewRecord) {
    const row = await this.db.consentRecord.create({
      data: {
        contactId: rec.contactId, phoneHash: phoneHash(rec.phone), purpose: rec.purpose, channel: rec.channel, state: rec.state,
        noticeVersion: rec.noticeVersion, at: rec.at, source: rec.source, method: rec.method,
        evidence: (rec.evidence ?? undefined) as never, expiresAt: rec.expiresAt ?? null, ip: rec.ip ?? null,
      },
    })
    return {
      id: row.id, contactId: row.contactId, purpose: row.purpose, channel: row.channel, state: row.state, noticeVersion: row.noticeVersion,
      at: row.at, source: row.source, method: row.method, expiresAt: row.expiresAt,
    } satisfies ConsentRec
  }

  async updateContact(id: string, patch: Partial<Pick<ContactRow, 'lastResponseAt' | 'reconfirmAskedAt' | 'withdrawnAllAt'>>) {
    await this.db.contact.update({ where: { id }, data: patch })
  }

  async isSuppressed(phone: string, channel: Channel) {
    const hash = phoneHash(phone)
    const legacy = LEGACY_CHANNEL[channel]
    const [entry, old] = await Promise.all([
      this.db.suppressionEntry.findFirst({ where: { phoneHash: hash, scope: { in: [channel, SUPPRESSION_ALL] } }, select: { id: true } }),
      legacy ? this.db.alertOptOut.findUnique({ where: { phone_channel: { phone, channel: legacy } } }) : null,
    ])
    return Boolean(entry || old)
  }

  async addSuppression(phone: string, scope: Channel | 'ALL', reason: string) {
    const hash = phoneHash(phone)
    await this.db.suppressionEntry.upsert({
      where: { phoneHash_scope: { phoneHash: hash, scope } },
      create: { phoneHash: hash, scope, reason },
      update: {},
    })
  }

  async removeSuppression(phone: string, scope: Channel | 'ALL') {
    await this.db.suppressionEntry.deleteMany({ where: { phoneHash: phoneHash(phone), scope } })
    const legacy = scope === 'ALL' ? undefined : LEGACY_CHANNEL[scope]
    if (legacy) await this.db.alertOptOut.deleteMany({ where: { phone, channel: legacy } })
  }

  async caseFacts(phone: string): Promise<CaseFact[]> {
    const [funeral, operations] = await Promise.all([
      this.db.funeralCase.findMany({ where: { contactPhone: phone }, select: { status: true, funeralAt: true, updatedAt: true } }),
      this.db.operationCase.findMany({ where: { phone }, select: { status: true, funeralAt: true, updatedAt: true } }),
    ])
    const parse = (value: string | null) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d : null }
    return [
      ...funeral.map((c) => ({ open: c.status !== 'COMPLETED' && c.status !== 'CANCELLED', funeralAt: c.funeralAt, closedAt: c.updatedAt })),
      ...operations.map((c) => ({ open: c.status !== 'completed' && c.status !== 'closed', funeralAt: parse(c.funeralAt), closedAt: c.updatedAt })),
    ]
  }

  async countAllowedSince(phone: string, since: Date) {
    return this.db.messageSendLog.count({ where: { phoneHash: phoneHash(phone), allowed: true, at: { gte: since } } })
  }

  async logSend(entry: SendLogEntry) {
    await this.db.messageSendLog.create({
      data: {
        phoneHash: phoneHash(entry.phone), contactId: entry.contactId ?? null, channel: entry.channel, purpose: entry.purpose,
        allowed: entry.allowed, failedStep: entry.failedStep ?? null, reason: entry.reason ?? null,
        consentRecordId: entry.consentRecordId ?? null, campaignId: entry.campaignId ?? null, ...(entry.at ? { at: entry.at } : {}),
      },
    })
  }

  async getCampaign(id: string): Promise<CampaignRow | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null
    const row = await this.db.campaign.findUnique({ where: { id } })
    return row ? { id: row.id, createdBy: row.createdBy, approvedBy: row.approvedBy, templateApproved: row.templateApproved } : null
  }

  async listContactsWithRecords() {
    const rows = await this.db.contact.findMany({ include: { records: { orderBy: { at: 'desc' } } } })
    return rows.map((row) => ({
      contact: toContact(row),
      latest: latestOf(row.records.map((r) => ({
        id: r.id, contactId: r.contactId, purpose: r.purpose, channel: r.channel, state: r.state, noticeVersion: r.noticeVersion,
        at: r.at, source: r.source, method: r.method, expiresAt: r.expiresAt,
      }))),
    }))
  }

  async deleteContact(id: string) {
    // Records and requests keep their one-way number code but lose the link to the profile.
    await this.db.contact.delete({ where: { id } })
  }
}
