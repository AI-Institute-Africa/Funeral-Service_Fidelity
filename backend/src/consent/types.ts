export const PURPOSES = ['PRODUCT_ADVERTS', 'DEALS_OFFERS', 'PARTNER_OFFERS', 'SURVEYS_RESEARCH'] as const
export const CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const
export type Purpose = (typeof PURPOSES)[number]
export type Channel = (typeof CHANNELS)[number]
export type ConsentState = 'GRANTED' | 'WITHDRAWN' | 'LAPSED'

/** Rules agreed in CR-06. Legal confirms the periods (decisions D3 and D16). */
export const RULES = {
  /** Days after a funeral before any advert may be sent, and only when no case is open. */
  waitingDays: 30,
  /** Sending window in Harare time (UTC+2): 08:00 to 18:00, and never on the funeral day. */
  sendFromHour: 8,
  sendUntilHour: 18,
  harareOffsetHours: 2,
  /** At most this many promotional messages per person per rolling 30 days, across all channels. */
  frequencyCap: 2,
  frequencyWindowDays: 30,
  /** A choice must be reconfirmed after this many months, or after the months-without-response below. */
  reconfirmMonths: 12,
  noResponseMonths: 6,
  /** After the reconfirmation message, this many days to answer before the choice lapses. */
  lapseAfterDays: 30,
  /** A withdrawn profile is deleted after this many months; only the suppression entry stays. */
  deleteAfterWithdrawalMonths: 12,
  /** Privacy requests are due within this many days (the privacy officer sets the legal deadline). */
  requestDueDays: 30,
} as const

export interface ContactRow {
  id: string
  phone: string
  displayName?: string | null
  language: string
  lastResponseAt: Date
  reconfirmAskedAt: Date | null
  withdrawnAllAt: Date | null
}

export interface ConsentRec {
  id: string
  contactId: string | null
  purpose: Purpose
  channel: Channel
  state: ConsentState
  noticeVersion: number
  at: Date
  source: string
  method: string
  expiresAt: Date | null
}

export interface NewRecord {
  contactId: string
  phone: string
  purpose: Purpose
  channel: Channel
  state: ConsentState
  noticeVersion: number
  at: Date
  source: string
  method: string
  evidence?: Record<string, unknown>
  expiresAt?: Date | null
  ip?: string | null
}

/** What is known about a person's funeral cases, by their number. */
export interface CaseFact {
  open: boolean
  funeralAt: Date | null
  /** When a closed case was last touched; used when there is no funeral date. */
  closedAt: Date | null
}

export interface CampaignRow {
  id: string
  createdBy: string
  approvedBy: string | null
  templateApproved: boolean
}

export interface SendLogEntry {
  at?: Date
  phone: string
  contactId?: string | null
  channel: Channel
  purpose: Purpose
  allowed: boolean
  failedStep?: number
  reason?: string
  consentRecordId?: string
  campaignId?: string
}

/** Everything the consent logic needs from storage. Prisma in production, a plain object in tests. */
export interface ConsentStore {
  noticeVersion(): Promise<number>
  findContact(phone: string): Promise<ContactRow | null>
  createContact(input: { phone: string; displayName?: string; language: string; source: string; userId?: string }): Promise<ContactRow>
  latestRecords(contactId: string): Promise<ConsentRec[]>
  appendRecord(record: NewRecord): Promise<ConsentRec>
  updateContact(id: string, patch: Partial<Pick<ContactRow, 'lastResponseAt' | 'reconfirmAskedAt' | 'withdrawnAllAt'>>): Promise<void>
  isSuppressed(phone: string, channel: Channel): Promise<boolean>
  addSuppression(phone: string, scope: Channel | 'ALL', reason: string): Promise<void>
  removeSuppression(phone: string, scope: Channel | 'ALL'): Promise<void>
  caseFacts(phone: string): Promise<CaseFact[]>
  countAllowedSince(phone: string, since: Date): Promise<number>
  logSend(entry: SendLogEntry): Promise<void>
  getCampaign(id: string): Promise<CampaignRow | null>
}

export interface MarketingSend {
  /** Any phone format; normalised to E.164. */
  phone: string
  channel: Channel
  purpose: Purpose
  /** The message exactly as it will be sent. */
  body: string
  campaignId?: string
  now?: Date
}

export type CheckResult =
  | { allowed: true; consentRecordId: string; contactId: string; phone: string }
  | { allowed: false; step: number; reason: string; phone: string }
