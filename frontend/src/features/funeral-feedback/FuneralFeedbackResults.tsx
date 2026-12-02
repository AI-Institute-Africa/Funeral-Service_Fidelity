import { useQuery } from '@tanstack/react-query'
import { StatusChip } from '@/components/ui/StatusChip'
import {
  formatFeedbackDate,
  funeralFeedbackQuestions,
  funeralFeedbackRatingScale,
  getFuneralFeedback,
  type FuneralFeedbackResults as FeedbackResults,
} from './api'
import './funeral-feedback.css'

const statusLabels: Record<FeedbackResults['status'], string> = {
  not_scheduled: 'Not scheduled',
  scheduled: 'Scheduled',
  needs_group: 'Needs WhatsApp group',
  retrying: 'Retrying delivery',
  open: 'Open',
  closed: 'Closed',
  cancelled: 'Cancelled',
}

export function FuneralFeedbackResults({ caseId, demo = false }: { caseId: string; demo?: boolean }) {
  const results = useQuery({
    queryKey: ['case-funeral-feedback', caseId],
    queryFn: ({ signal }) => getFuneralFeedback(caseId, signal),
    enabled: !demo,
    retry: false,
    refetchInterval: 30_000,
  })
  const survey = results.data
  const status = survey?.status
  const responses = survey?.responses ?? []

  return (
    <section className="card case-feedback" aria-label="After-funeral survey">
      <header className="case-feedback__header">
        <div>
          <h3>After-funeral survey</h3>
          {survey?.sentAt && <p className="muted">Shared in the family’s WhatsApp group</p>}
        </div>
        {status && (
          <StatusChip tone={status === 'open' ? 'success' : status === 'needs_group' || status === 'retrying' ? 'warning' : 'neutral'}>
            {statusLabels[status]}
          </StatusChip>
        )}
      </header>

      {demo && <p className="muted">Sample cases don’t send surveys.</p>}
      {!demo && results.isPending && <p className="muted" role="status">Loading survey results…</p>}
      {results.isError && (
        <div>
          <p role="alert">Survey results could not be loaded.</p>
          <button type="button" className="link-arrow" onClick={() => void results.refetch()}>Try again</button>
        </div>
      )}
      {status === 'not_scheduled' && <p className="muted">The survey is scheduled when the case is complete and its operational steps are finished.</p>}
      {status === 'cancelled' && <p className="muted">The case was reopened before the invitation was sent.</p>}
      {status === 'needs_group' && <p className="muted">An active, consented WhatsApp group must be linked to this case before the invitation can be sent.</p>}
      {status === 'retrying' && <p className="muted">{survey?.lastError}</p>}

      {survey?.scheduledAt && status !== 'cancelled' && (
        <dl className="case-feedback__meta">
          <div>
            <dt>{survey.sentAt ? 'Sent' : 'Scheduled for'}</dt>
            <dd><time dateTime={survey.sentAt ?? survey.scheduledAt}>{formatFeedbackDate(survey.sentAt ?? survey.scheduledAt)}</time></dd>
          </div>
          {survey.expiresAt && (
            <div>
              <dt>{status === 'closed' ? 'Closed on' : 'Closes on'}</dt>
              <dd><time dateTime={survey.expiresAt}>{formatFeedbackDate(survey.expiresAt)}</time></dd>
            </div>
          )}
          <div><dt>Responses</dt><dd>{responses.length}</dd></div>
        </dl>
      )}
      {status === 'open' && responses.length === 0 && <p className="muted">No responses yet.</p>}
      {status === 'closed' && responses.length === 0 && <p className="muted">The survey closed without any responses.</p>}

      {responses.length > 0 && (
        <div className="case-feedback__responses">
          {responses.map((response, index) => (
            <article className="case-feedback__response" key={response.id}>
              <header>
                <h4>Response {responses.length - index}</h4>
                <time className="muted" dateTime={response.submittedAt}>{formatFeedbackDate(response.submittedAt)}</time>
              </header>
              <dl className="case-feedback__ratings">
                {funeralFeedbackQuestions.map(({ field, title }) => {
                  const rating = response[field]
                  return (
                    <div key={field}>
                      <dt>{title}</dt>
                      <dd className="case-feedback__rating">
                        {rating === null ? 'Skipped' : (
                          <>
                            <span className="case-feedback__stars" aria-hidden="true">
                              {funeralFeedbackRatingScale.map((score) => (
                                <span key={score} data-filled={score <= rating}>{score <= rating ? '★' : '☆'}</span>
                              ))}
                            </span>
                            <span>{rating} / 5</span>
                          </>
                        )}
                      </dd>
                    </div>
                  )
                })}
              </dl>
              {response.comment && <p className="case-feedback__comment">{response.comment}</p>}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
