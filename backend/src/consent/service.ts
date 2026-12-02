import { normaliseInternationalPhone } from '../alerts/shared/phone'
import { CHANNELS, PURPOSES, RULES, type Channel, type ConsentRec, type ConsentStore, type Purpose } from './types'

export type Choice = { purpose: Purpose; channel: Channel }

function addMonths(date: Date, months: number): Date {
  const out = new Date(date)
  out.setUTCMonth(out.getUTCMonth() + months)
  return out
}

export const allChoices = (): Choice[] => PURPOSES.flatMap((purpose) => CHANNELS.map((channel) => ({ purpose, channel })))

const key = (c: Choice) => `${c.purpose}|${c.channel}`

export interface SetChoicesInput {
  /** The person's own verified number. Never a number typed in by somebody else. */
  phone: string
  /** The complete set of boxes that are ticked now. Everything else is off. */
  choices: Choice[]
  displayName?: string
  language?: string
  source: string
  method: string
  evidence?: Record<string, unknown>
  ip?: string | null
  userId?: string
  /** True when the person answered a "keep these choices?" message: ticked boxes are renewed even if unchanged. */
  reconfirm?: boolean
  now?: Date
}

/**
 * Records what a person chose, as new rows. Nothing is overwritten. A contact is created only when at least one box is
 * ticked, so there is never a contact without a consent behind it (no "pending contacts").
 */
export async function setChoices(store: ConsentStore, input: SetChoicesInput): Promise<{ contactId: string | null; changes: number }> {
  const phone = normaliseInternationalPhone(input.phone)
  if (!phone) throw new Error('Invalid phone number')
  const now = input.now ?? new Date()
  const wanted = new Set(input.choices.map(key))
  let contact = await store.findContact(phone)
  if (!contact) {
    if (wanted.size === 0) return { contactId: null, changes: 0 }
    contact = await store.createContact({ phone, displayName: input.displayName, language: input.language ?? 'en', source: input.source, userId: input.userId })
  }
  const noticeVersion = await store.noticeVersion()
  const latest = new Map((await store.latestRecords(contact.id)).map((r) => [key(r), r] as const))
  let changes = 0

  for (const choice of allChoices()) {
    const current = latest.get(key(choice))
    const isOn = current?.state === 'GRANTED'
    const wantOn = wanted.has(key(choice))
    const renew = wantOn && isOn && (input.reconfirm || (current?.noticeVersion ?? noticeVersion) < noticeVersion)
    if (wantOn && (!isOn || renew)) {
      await store.appendRecord({
        contactId: contact.id, phone, ...choice, state: 'GRANTED', noticeVersion, at: now, source: input.source, method: input.method,
        evidence: input.evidence, expiresAt: addMonths(now, RULES.reconfirmMonths), ip: input.ip,
      })
      changes += 1
    } else if (!wantOn && isOn) {
      await store.appendRecord({
        contactId: contact.id, phone, ...choice, state: 'WITHDRAWN', noticeVersion, at: now, source: input.source, method: input.method, evidence: input.evidence, ip: input.ip,
      })
      changes += 1
    }
  }

  // A person who ticks a box on their own verified number overrides an older STOP for that channel.
  for (const channel of CHANNELS) {
    if (input.choices.some((c) => c.channel === channel)) {
      await store.removeSuppression(phone, channel)
      await store.removeSuppression(phone, 'ALL')
    }
  }

  await store.updateContact(contact.id, {
    lastResponseAt: now,
    reconfirmAskedAt: null,
    withdrawnAllAt: wanted.size === 0 ? (contact.withdrawnAllAt ?? now) : null,
  })
  return { contactId: contact.id, changes }
}

/**
 * Withdraws consent (STOP reply, unsubscribe link, privacy centre or staff) and writes a suppression entry. It takes
 * effect on the next send because the send-time check reads both. Service messages are not affected.
 */
export async function withdraw(store: ConsentStore, input: { phone: string; channel?: Channel; source: string; method: string; now?: Date }): Promise<void> {
  const phone = normaliseInternationalPhone(input.phone)
  if (!phone) return
  const now = input.now ?? new Date()
  await store.addSuppression(phone, input.channel ?? 'ALL', `withdrawn by ${input.method}`)
  const contact = await store.findContact(phone)
  if (!contact) return
  const noticeVersion = await store.noticeVersion()
  const latest: ConsentRec[] = await store.latestRecords(contact.id)
  let stillOn = 0
  for (const record of latest) {
    if (record.state !== 'GRANTED') continue
    if (input.channel && record.channel !== input.channel) { stillOn += 1; continue }
    await store.appendRecord({
      contactId: contact.id, phone, purpose: record.purpose, channel: record.channel, state: 'WITHDRAWN', noticeVersion,
      at: now, source: input.source, method: input.method,
    })
  }
  await store.updateContact(contact.id, { lastResponseAt: now, withdrawnAllAt: stillOn === 0 ? (contact.withdrawnAllAt ?? now) : null })
}
