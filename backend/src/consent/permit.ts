import type { Channel, Purpose } from './types'

/**
 * Proof that one specific advert-class message passed the send-time check. Senders of advert content demand one;
 * only `authoriseMarketing` can issue it, because the registry below is private to this module.
 */
export interface ConsentPermit {
  readonly phone: string
  readonly channel: Channel
  readonly purpose: Purpose
  readonly consentRecordId: string
}

const issued = new WeakSet<object>()

export function issuePermit(details: ConsentPermit): ConsentPermit {
  const permit = Object.freeze({ ...details })
  issued.add(permit)
  return permit
}

/** True only for a permit made by `issuePermit`; a hand-built look-alike object is refused. */
export function isPermit(value: unknown): value is ConsentPermit {
  return typeof value === 'object' && value !== null && issued.has(value)
}

/** True when the permit was issued for exactly this recipient and channel. */
export function permitCovers(permit: unknown, phone: string, channel: Channel): boolean {
  return isPermit(permit) && permit.phone === phone && permit.channel === channel
}
