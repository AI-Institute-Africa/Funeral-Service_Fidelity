import { env } from '@/lib/env'
import { get, patch, post, put } from '@/lib/http'
import { mockResponse } from '@/lib/mock'

export const PURPOSES = ['PRODUCT_ADVERTS', 'DEALS_OFFERS', 'PARTNER_OFFERS', 'SURVEYS_RESEARCH'] as const
export const CHANNELS = ['WHATSAPP', 'SMS', 'EMAIL'] as const
export type Purpose = (typeof PURPOSES)[number]
export type Channel = (typeof CHANNELS)[number]
export type Choice = { purpose: Purpose; channel: Channel }

export const PURPOSE_LABELS: Record<Purpose, { title: string; detail: string }> = {
  PRODUCT_ADVERTS: { title: 'Fidelity product adverts', detail: 'Life, funeral and other Fidelity products.' },
  DEALS_OFFERS: { title: 'Future deals and offers', detail: 'Promotions and marketplace deals.' },
  PARTNER_OFFERS: { title: 'Partner offers', detail: 'Sent by Fidelity. Your details are not passed to a partner.' },
  SURVEYS_RESEARCH: { title: 'Surveys and research', detail: 'Beyond the follow-up survey after a funeral.' },
}
export const CHANNEL_LABELS: Record<Channel, string> = { WHATSAPP: 'WhatsApp', SMS: 'SMS', EMAIL: 'Email' }

export type Notice = {
  version: number
  language: string
  translationPending: boolean
  title: string
  body: string
}

export type MyConsents = {
  noticeVersion: number
  choices: Array<Choice & { on: boolean; state: string | null; since: string | null; expiresAt: string | null }>
  history: Array<{ at: string; purpose: Purpose; channel: Channel; state: string; source: string; noticeVersion: number }>
  requests: Array<{ id: string; type: string; status: string; dueAt: string; createdAt: string }>
}

export type RequestType = 'ACCESS' | 'CORRECTION' | 'DELETION' | 'OBJECTION' | 'WITHDRAW'

export type Register = {
  totals: Record<string, number>
  contacts: number
  suppressed: number
  blockedLast30Days: number
  sentLast30Days: number
  /** Present only for roles that may view people. Phone numbers arrive masked. */
  people?: Array<{ id: string; phone: string; displayName: string | null; source: string; createdAt: string; lastResponseAt: string; withdrawnAllAt: string | null }>
}
export type BlockedSend = { at: string; channel: Channel; purpose: Purpose; failedStep: number | null; reason: string | null; campaignId: string | null; who: string }
export type PrivacyRequest = { id: string; type: RequestType; status: string; note: string | null; dueAt: string; createdAt: string; overdue: boolean; who: string }
export type Campaign = { id: string; name: string; purpose: Purpose; channel: Channel; body: string; createdBy: string; approvedBy: string | null; templateApproved: boolean }

// Mock mode keeps choices in memory so the screens can be shown without a server.
const mockState = { notice: 1, on: new Set<string>(), requests: [] as MyConsents['requests'], history: [] as MyConsents['history'] }
const keyOf = (c: Choice) => `${c.purpose}|${c.channel}`
const allChoices = () => PURPOSES.flatMap((purpose) => CHANNELS.map((channel) => ({ purpose, channel })))

export const getNotice = (language: string, signal?: AbortSignal): Promise<Notice> =>
  env.useMock
    ? mockResponse({ version: 1, language: 'en', translationPending: language !== 'en', title: 'How Fidelity uses your contact details (sample)', body: 'Sample notice. Every box starts unticked. You can change or withdraw any choice at any time.' }, 200)
    : get<Notice>('/consent/notice', { query: { lang: language }, signal })

export const startVerification = (phone: string) =>
  env.useMock ? mockResponse({ expiresInSeconds: 300 }, 300) : post<{ expiresInSeconds: number }>('/consent/verify/start', { phone })

export const confirmConsent = (input: { phone: string; code: string; choices: Choice[]; noticeVersion: number; name?: string; language: string; inviteToken?: string }) =>
  env.useMock ? mockResponse({ saved: input.choices.length > 0, agreed: input.choices.map((c) => PURPOSE_LABELS[c.purpose].title) }, 300) : post<{ saved: boolean; agreed: string[] }>('/consent/verify/confirm', input)

export const unsubscribe = (token: string) => (env.useMock ? mockResponse({ ok: true }, 200) : post<{ ok: boolean }>('/consent/unsubscribe', { token }))

export const getInvite = (token: string, signal?: AbortSignal) =>
  env.useMock ? mockResponse({ valid: true, kind: 'relative' }, 200) : get<{ valid: boolean; kind: string }>(`/consent/invite/${encodeURIComponent(token)}`, { signal })

export const getMyConsents = (signal?: AbortSignal): Promise<MyConsents> =>
  env.useMock
    ? mockResponse({ noticeVersion: mockState.notice, choices: allChoices().map((c) => ({ ...c, on: mockState.on.has(keyOf(c)), state: mockState.on.has(keyOf(c)) ? 'GRANTED' : null, since: null, expiresAt: null })), history: mockState.history, requests: mockState.requests }, 200)
    : get<MyConsents>('/me/consents', { signal })

export const saveMyConsents = (choices: Choice[]) => {
  if (!env.useMock) return put<{ ok: boolean }>('/me/consents', { choices })
  mockState.on = new Set(choices.map(keyOf))
  return mockResponse({ ok: true }, 250)
}

export const withdrawAll = () => {
  if (!env.useMock) return post<{ ok: boolean }>('/me/consents/withdraw-all', {})
  mockState.on.clear()
  return mockResponse({ ok: true }, 250)
}

export const createDataRequest = (type: RequestType, note?: string) => {
  if (!env.useMock) return post<{ id: string; type: string; status: string; dueAt: string }>('/me/data-requests', { type, note })
  const row = { id: `q${mockState.requests.length}`, type, status: 'OPEN', dueAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), createdAt: new Date().toISOString() }
  mockState.requests.unshift(row)
  return mockResponse(row, 250)
}

export const createInvite = (kind: 'referral' | 'relative' | 'group') =>
  env.useMock ? mockResponse({ path: '/consent?invite=sample-link', expiresInDays: 30 }, 250) : post<{ path: string; expiresInDays: number }>('/me/consent-invites', { kind })

// ---- staff ----
export const getRegister = (signal?: AbortSignal): Promise<Register> =>
  env.useMock ? mockResponse({ totals: {}, contacts: 0, suppressed: 0, blockedLast30Days: 0, sentLast30Days: 0, people: [] }, 200) : get<Register>('/admin/consents', { signal })
export const getBlocked = (signal?: AbortSignal): Promise<BlockedSend[]> => (env.useMock ? mockResponse([], 200) : get<BlockedSend[]>('/admin/consents/blocked', { signal }))
export const getPrivacyRequests = (signal?: AbortSignal): Promise<PrivacyRequest[]> => (env.useMock ? mockResponse([], 200) : get<PrivacyRequest[]>('/admin/privacy/requests', { signal }))
export const getCampaigns = (signal?: AbortSignal): Promise<Campaign[]> => (env.useMock ? mockResponse([], 200) : get<Campaign[]>('/admin/campaigns', { signal }))
export const approveCampaign = (id: string, templateApproved: boolean) =>
  env.useMock ? mockResponse({}, 200) : post(`/admin/campaigns/${encodeURIComponent(id)}/approve`, { templateApproved })
export const updatePrivacyRequest = (id: string, status: 'IN_PROGRESS' | 'CLOSED', carryOutDeletion = false) =>
  env.useMock ? mockResponse({}, 200) : patch(`/admin/privacy/requests/${encodeURIComponent(id)}`, { status, carryOutDeletion })
