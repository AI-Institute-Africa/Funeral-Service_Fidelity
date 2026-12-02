import { get, post } from '@/lib/http'

export const funeralFeedbackQuestions = [
  { field: 'overall', title: 'Overall satisfaction', question: 'Overall, how satisfied were you with the support Fidelity provided?', low: 'Very dissatisfied', high: 'Very satisfied' },
  { field: 'communication', title: 'Communication', question: 'How clear were our updates and explanations of what would happen next?', low: 'Not at all clear', high: 'Very clear' },
  { field: 'care', title: 'Care and respect', question: 'How well did our team treat your family with care and respect?', low: 'Very poorly', high: 'Very well' },
  { field: 'coordination', title: 'Coordination', question: 'How well did we coordinate the arrangements?', low: 'Very poorly', high: 'Very well' },
] as const

export const funeralFeedbackComment = 'What did we do well, or what could we have done better?'
export const funeralFeedbackRatingScale = [1, 2, 3, 4, 5] as const

export type RatingField = (typeof funeralFeedbackQuestions)[number]['field']
export type FeedbackRatings = Record<RatingField, number | null>

export type FuneralFeedbackResponse = FeedbackRatings & {
  id: string
  comment: string | null
  submittedAt: string
}

export type FuneralFeedbackResults = {
  status: 'not_scheduled' | 'scheduled' | 'needs_group' | 'retrying' | 'open' | 'closed' | 'cancelled'
  hasGroup: boolean
  scheduledAt?: string | null
  sentAt?: string | null
  expiresAt?: string | null
  lastError?: string | null
  responses: FuneralFeedbackResponse[]
}

export const openFuneralFeedback = (token: string, signal: AbortSignal) =>
  post<{ expiresAt: string }>('/funeral-surveys/access', { token }, { signal })

export const submitFuneralFeedback = (token: string, submissionId: string, ratings: FeedbackRatings, comment: string) =>
  post<void>('/funeral-surveys/responses', { token, submissionId, ...ratings, comment })

export const getFuneralFeedback = (caseId: string, signal: AbortSignal) =>
  get<FuneralFeedbackResults>(`/admin/funeral-cases/${encodeURIComponent(caseId)}/survey`, { signal })

export const formatFeedbackDate = (value: string) =>
  new Intl.DateTimeFormat('en-ZW', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
