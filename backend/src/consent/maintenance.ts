import { RULES, type Channel, type ConsentRec, type ContactRow, type ConsentStore } from './types'

const DAY_MS = 86_400_000

function addMonths(date: Date, months: number): Date {
  const out = new Date(date)
  out.setUTCMonth(out.getUTCMonth() + months)
  return out
}

export type MaintenanceAction =
  | { kind: 'ask'; contactId: string }
  | { kind: 'lapse'; contactId: string }
  | { kind: 'delete'; contactId: string }

/**
 * Decides what the daily consent job should do for one person (pure, so the rules can be tested with dates):
 *  - ask: 12 months since the choice was given, or 6 months with no response, and not asked yet;
 *  - lapse: asked, and 30 days passed with no answer;
 *  - delete: everything withdrawn 12 months ago (only the suppression entry stays).
 */
export function planMaintenance(contact: ContactRow, latest: ConsentRec[], now: Date): MaintenanceAction | null {
  if (contact.withdrawnAllAt && addMonths(contact.withdrawnAllAt, RULES.deleteAfterWithdrawalMonths).getTime() <= now.getTime()) {
    return { kind: 'delete', contactId: contact.id }
  }
  const granted = latest.filter((r) => r.state === 'GRANTED')
  if (granted.length === 0) return null
  if (contact.reconfirmAskedAt) {
    return now.getTime() - contact.reconfirmAskedAt.getTime() >= RULES.lapseAfterDays * DAY_MS ? { kind: 'lapse', contactId: contact.id } : null
  }
  const oldestGrant = granted.reduce((oldest, r) => (r.at < oldest ? r.at : oldest), granted[0].at)
  const dueByAge = addMonths(oldestGrant, RULES.reconfirmMonths).getTime() <= now.getTime()
  const dueBySilence = addMonths(contact.lastResponseAt, RULES.noResponseMonths).getTime() <= now.getTime()
  return dueByAge || dueBySilence ? { kind: 'ask', contactId: contact.id } : null
}

export interface MaintenanceStore extends ConsentStore {
  listContactsWithRecords(): Promise<Array<{ contact: ContactRow; latest: ConsentRec[] }>>
  /** Deletes the profile. Consent records stay, detached from the contact and identified by the number's one-way code. */
  deleteContact(id: string): Promise<void>
}

export interface MaintenanceDeps {
  store: MaintenanceStore
  /** Sends the one message asking the person to keep or drop each choice. This is a service message, not an advert. */
  askToReconfirm(contact: ContactRow, channels: Channel[]): Promise<boolean>
  now?: Date
}

export async function runConsentMaintenance(deps: MaintenanceDeps): Promise<{ asked: number; lapsed: number; deleted: number }> {
  const now = deps.now ?? new Date()
  const out = { asked: 0, lapsed: 0, deleted: 0 }
  for (const { contact, latest } of await deps.store.listContactsWithRecords()) {
    const action = planMaintenance(contact, latest, now)
    if (!action) continue
    if (action.kind === 'delete') {
      await deps.store.deleteContact(contact.id)
      out.deleted += 1
    } else if (action.kind === 'ask') {
      const channels = [...new Set(latest.filter((r) => r.state === 'GRANTED').map((r) => r.channel))]
      // Only mark the person as asked if the message actually went out; otherwise try again tomorrow.
      if (await deps.askToReconfirm(contact, channels)) {
        await deps.store.updateContact(contact.id, { reconfirmAskedAt: now })
        out.asked += 1
      }
    } else {
      const noticeVersion = await deps.store.noticeVersion()
      for (const record of latest.filter((r) => r.state === 'GRANTED')) {
        await deps.store.appendRecord({
          contactId: contact.id, phone: contact.phone, purpose: record.purpose, channel: record.channel, state: 'LAPSED',
          noticeVersion, at: now, source: 'system', method: 'no_answer_to_reconfirmation',
        })
      }
      out.lapsed += 1
    }
  }
  return out
}
