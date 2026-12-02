import { normaliseInternationalPhone } from '../alerts/shared/phone'
import type { MaintenanceStore } from './maintenance'
import type { CampaignRow, CaseFact, Channel, ConsentRec, ContactRow, NewRecord, SendLogEntry } from './types'

/** In-memory consent store for tests of the consent rules. Production uses PrismaConsentStore. */
export class MemoryConsentStore implements MaintenanceStore {
  version = 1
  contacts = new Map<string, ContactRow>()
  records: Array<ConsentRec & { phone: string }> = []
  suppressed = new Set<string>()
  cases = new Map<string, CaseFact[]>()
  sendLog: SendLogEntry[] = []
  campaigns = new Map<string, CampaignRow>()
  private seq = 0

  async noticeVersion() { return this.version }
  async findContact(phone: string) { return [...this.contacts.values()].find((c) => c.phone === phone) ?? null }
  async createContact(input: { phone: string; displayName?: string; language: string }) {
    const row: ContactRow = { id: `c${++this.seq}`, phone: input.phone, displayName: input.displayName, language: input.language, lastResponseAt: new Date(), reconfirmAskedAt: null, withdrawnAllAt: null }
    this.contacts.set(row.id, row)
    return row
  }
  async latestRecords(contactId: string) {
    const latest = new Map<string, ConsentRec>()
    for (const r of this.records.filter((x) => x.contactId === contactId)) {
      const k = `${r.purpose}|${r.channel}`
      const prev = latest.get(k)
      if (!prev || r.at >= prev.at) latest.set(k, r)
    }
    return [...latest.values()]
  }
  async appendRecord(rec: NewRecord) {
    const row = { id: `r${++this.seq}`, contactId: rec.contactId, purpose: rec.purpose, channel: rec.channel, state: rec.state, noticeVersion: rec.noticeVersion, at: rec.at, source: rec.source, method: rec.method, expiresAt: rec.expiresAt ?? null, phone: rec.phone }
    this.records.push(row)
    return row
  }
  async updateContact(id: string, patch: Partial<ContactRow>) { Object.assign(this.contacts.get(id)!, patch) }
  async isSuppressed(phone: string, channel: Channel) { return this.suppressed.has(`${phone}|${channel}`) || this.suppressed.has(`${phone}|ALL`) }
  async addSuppression(phone: string, scope: string) { this.suppressed.add(`${phone}|${scope}`) }
  async removeSuppression(phone: string, scope: string) { this.suppressed.delete(`${phone}|${scope}`) }
  async caseFacts(phone: string) { return this.cases.get(phone) ?? [] }
  async countAllowedSince(phone: string, since: Date) { return this.sendLog.filter((e) => e.phone === phone && e.allowed && e.at! >= since).length }
  async logSend(entry: SendLogEntry) { this.sendLog.push({ ...entry, at: entry.at ?? new Date() }) }
  async getCampaign(id: string) { return this.campaigns.get(id) ?? null }
  async listContactsWithRecords() {
    return Promise.all([...this.contacts.values()].map(async (contact) => ({ contact, latest: await this.latestRecords(contact.id) })))
  }
  async deleteContact(id: string) {
    this.contacts.delete(id)
    for (const r of this.records) if (r.contactId === id) r.contactId = null
  }
  /** Test helper: phone normalised the same way the code does. */
  phone(raw: string) { return normaliseInternationalPhone(raw)! }
}
