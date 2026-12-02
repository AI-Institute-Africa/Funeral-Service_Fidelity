import { normaliseInternationalPhone } from '../alerts/shared/phone'
import { issuePermit, type ConsentPermit } from './permit'
import { RULES, type CheckResult, type ConsentStore, type MarketingSend } from './types'

const DAY_MS = 86_400_000

function addMonths(date: Date, months: number): Date {
  const out = new Date(date)
  out.setUTCMonth(out.getUTCMonth() + months)
  return out
}

/** Hour of day in Harare (UTC+2, no daylight saving). */
function harareHour(now: Date): number {
  return (now.getUTCHours() + RULES.harareOffsetHours) % 24
}

const harareDay = (date: Date) => new Date(date.getTime() + RULES.harareOffsetHours * 3_600_000).toISOString().slice(0, 10)

/** True when the message states who it is from and how to stop (step 8). */
export function hasIdentityAndExit(body: string): boolean {
  const names = /fidelity/i.test(body)
  const exit = /\bSTOP\b/.test(body) || /\/consent\/unsubscribe/i.test(body) || /privacy (centre|center)/i.test(body)
  return names && exit
}

/**
 * The send-time check for every advert, deal or partner offer (CR-06). It runs at the moment of sending, in this order,
 * and stops at the first failure. A failure blocks the message and the reason is recorded: nothing is queued for later.
 *
 *  1 consent, 2 not withdrawn, 3 not lapsed, 4 waiting period and no open case, 5 sending hours,
 *  6 frequency cap, 7 approved content, 8 identity and exit, 9 evidence.
 */
export async function checkMarketingSend(store: ConsentStore, input: MarketingSend, options: { alreadyCounted?: boolean } = {}): Promise<CheckResult> {
  const now = input.now ?? new Date()
  const phone = normaliseInternationalPhone(input.phone)
  const fail = (step: number, reason: string, to = phone ?? input.phone): CheckResult => ({ allowed: false, step, reason, phone: to })
  if (!phone) return fail(1, 'invalid phone number')

  // 2 (read first so a STOP always wins, even if a stale consent row exists)
  const suppressed = await store.isSuppressed(phone, input.channel)

  // 1 consent
  const contact = await store.findContact(phone)
  if (!contact) return fail(suppressed ? 2 : 1, suppressed ? 'on the suppression list' : 'no consent recorded for this person')
  const records = await store.latestRecords(contact.id)
  const record = records.find((r) => r.purpose === input.purpose && r.channel === input.channel)
  if (!record) return fail(suppressed ? 2 : 1, suppressed ? 'on the suppression list' : 'no consent recorded for this channel and purpose')

  // 2 not withdrawn
  if (suppressed) return fail(2, 'on the suppression list')
  if (record.state === 'WITHDRAWN') return fail(2, 'consent was withdrawn')
  if (record.state === 'LAPSED') return fail(3, 'consent lapsed and was not reconfirmed')
  const noticeVersion = await store.noticeVersion()
  if (record.noticeVersion < noticeVersion) return fail(1, 'the privacy notice changed since this consent was given')

  // 3 not lapsed
  const expiresAt = record.expiresAt ?? addMonths(record.at, RULES.reconfirmMonths)
  if (expiresAt.getTime() <= now.getTime()) return fail(3, 'consent is older than 12 months and was not reconfirmed')
  if (contact.reconfirmAskedAt && now.getTime() - contact.reconfirmAskedAt.getTime() > RULES.lapseAfterDays * DAY_MS) {
    return fail(3, 'reconfirmation was asked and not answered in 30 days')
  }

  // 4 waiting period, and no open case in the family
  for (const fact of await store.caseFacts(phone)) {
    if (fact.open) return fail(4, 'a funeral case is still open')
    const last = fact.funeralAt ?? fact.closedAt
    if (last && now.getTime() - last.getTime() < RULES.waitingDays * DAY_MS) return fail(4, 'inside the 30-day waiting period after a funeral')
  }

  // 5 sending hours, and never on a funeral day
  const hour = harareHour(now)
  if (hour < RULES.sendFromHour || hour >= RULES.sendUntilHour) return fail(5, 'outside the 08:00 to 18:00 sending hours')
  for (const fact of await store.caseFacts(phone)) {
    if (fact.funeralAt && harareDay(fact.funeralAt) === harareDay(now)) return fail(5, 'today is a funeral day for this family')
  }

  // 6 frequency cap across all channels
  const recent = await store.countAllowedSince(phone, new Date(now.getTime() - RULES.frequencyWindowDays * DAY_MS))
  // A re-check just before sending must not count the message's own earlier log entry against it.
  const others = options.alreadyCounted ? Math.max(recent - 1, 0) : recent
  if (others >= RULES.frequencyCap) return fail(6, `already sent ${others} promotional messages in the last 30 days`)

  // 7 approved content: a second person approved the campaign; WhatsApp needs an approved template
  if (!input.campaignId) return fail(7, 'not part of an approved campaign')
  const campaign = await store.getCampaign(input.campaignId)
  if (!campaign?.approvedBy) return fail(7, 'the campaign has not been approved')
  if (campaign.approvedBy === campaign.createdBy) return fail(7, 'the campaign was approved by its own author')
  if (input.channel === 'WHATSAPP' && !campaign.templateApproved) return fail(7, 'WhatsApp content is not an approved template')

  // 8 identity and exit
  if (!hasIdentityAndExit(input.body)) return fail(8, 'the message must name Fidelity and say how to stop (reply STOP)')

  // 9 evidence
  if (!record.id) return fail(9, 'no consent record to trace this message to')
  return { allowed: true, consentRecordId: record.id, contactId: contact.id, phone }
}

export interface MarketingDeps {
  store: ConsentStore
}

/**
 * The only way an advert-class message leaves the system. It runs the check, records the outcome in the send log
 * (allowed or blocked, with the consent record relied on), and only then gives the sender a permit.
 */
export async function authoriseMarketing(deps: MarketingDeps, input: MarketingSend): Promise<{ result: CheckResult; permit?: ConsentPermit }> {
  const result = await checkMarketingSend(deps.store, input)
  await deps.store.logSend({
    phone: result.phone,
    contactId: result.allowed ? result.contactId : undefined,
    channel: input.channel,
    purpose: input.purpose,
    allowed: result.allowed,
    failedStep: result.allowed ? undefined : result.step,
    reason: result.allowed ? undefined : result.reason,
    consentRecordId: result.allowed ? result.consentRecordId : undefined,
    campaignId: input.campaignId,
    at: input.now,
  })
  return result.allowed ? { result, permit: issuePermit({ phone: result.phone, channel: input.channel, purpose: input.purpose, consentRecordId: result.consentRecordId }) } : { result }
}

/**
 * Second check, made by the sender just before an already-approved advert goes out (a STOP, a withdrawal or the end of the
 * sending window may have happened since it was queued). Returns the reason to block, or undefined to send. Only a block is logged.
 */
export async function recheckBeforeSending(deps: MarketingDeps, input: MarketingSend): Promise<string | undefined> {
  const result = await checkMarketingSend(deps.store, input, { alreadyCounted: true })
  if (result.allowed) return undefined
  await deps.store.logSend({
    phone: result.phone, channel: input.channel, purpose: input.purpose, allowed: false, failedStep: result.step,
    reason: `at send time: ${result.reason}`, campaignId: input.campaignId, at: input.now,
  })
  return `consent check failed at send time (step ${result.step}): ${result.reason}`
}
