import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { Brand } from '@/components/layout/Brand'
import { ApiError } from '@/lib/api-error'
import {
  formatFeedbackDate,
  funeralFeedbackComment,
  funeralFeedbackQuestions,
  funeralFeedbackRatingScale,
  openFuneralFeedback,
  submitFuneralFeedback,
  type FeedbackRatings,
} from './api'
import './funeral-feedback.css'

const emptyRatings: FeedbackRatings = { overall: null, communication: null, care: null, coordination: null }

export default function FuneralFeedbackPage() {
  const { hash } = useLocation()
  const token = hash.slice(1)
  return <FuneralFeedback key={token} token={token} />
}

function FuneralFeedback({ token }: { token: string }) {
  const access = useQuery({
    queryKey: ['funeral-feedback-access', token],
    queryFn: ({ signal }) => openFuneralFeedback(token, signal),
    enabled: Boolean(token),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const [ratings, setRatings] = useState(emptyRatings)
  const [comment, setComment] = useState('')
  const [submissionId, setSubmissionId] = useState('')
  const [sending, setSending] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const [closedDuringSubmit, setClosedDuringSubmit] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending || ratings.overall === null) return
    const id = submissionId || crypto.randomUUID()
    setSubmissionId(id)
    setSending(true)
    setError('')
    try {
      await submitFuneralFeedback(token, id, ratings, comment)
      setSubmitted(true)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 410) setClosedDuringSubmit(true)
      else setError('Your feedback could not be submitted. Please try again.')
    } finally {
      setSending(false)
    }
  }

  const accessStatus = access.error instanceof ApiError ? access.error.status : undefined
  const closed = closedDuringSubmit || accessStatus === 410
  const unavailable = !token || accessStatus === 404
  const canRespond = access.isSuccess && !closed && !submitted

  return (
    <main className="funeral-feedback">
      <div className="funeral-feedback__container">
        <header className="funeral-feedback__header">
          <Brand to="/" tone="light" />
          <div className="funeral-feedback__intro">
            <h1>{submitted ? 'Thank you for your feedback' : 'After-funeral survey'}</h1>
            <p>{submitted
              ? 'Thank you for taking the time to share your experience with us.'
              : 'When you feel ready, please tell us how we supported your family and where we could improve.'}</p>
          </div>
        </header>

        {submitted && <p className="funeral-feedback__message" role="status">Your feedback has been received.</p>}
        {!submitted && (closed || unavailable) && (
          <section className="funeral-feedback__message">
            <h2>{closed ? 'This survey has closed' : 'This survey link is unavailable'}</h2>
            <p>{closed ? 'Thank you for taking the time to visit.' : 'Please open the link shared in your funeral coordination group.'}</p>
          </section>
        )}
        {token && access.isPending && <p className="funeral-feedback__message" role="status">Loading your survey…</p>}
        {access.isError && !closed && !unavailable && (
          <section className="funeral-feedback__message">
            <p role="alert">The survey could not be loaded.</p>
            <button type="button" className="btn btn--outline" onClick={() => void access.refetch()}>Try again</button>
          </section>
        )}

        {canRespond && (
          <form className="funeral-feedback__form" onSubmit={(event) => void submit(event)}>
            <div className="funeral-feedback__form-note">
              <p>Taking part is optional. Your answers will be reviewed privately by Fidelity’s service quality team.</p>
              <p>Open until <time dateTime={access.data.expiresAt}>{formatFeedbackDate(access.data.expiresAt)}</time></p>
            </div>
            {funeralFeedbackQuestions.map(({ field, question, low, high }) => (
              <fieldset className="funeral-feedback__question" key={field}>
                <legend>{question} <small>{field === 'overall' ? '(required)' : '(optional)'}</small></legend>
                <div className="funeral-feedback__scale">
                  {funeralFeedbackRatingScale.map((score) => (
                    <label key={score} className="funeral-feedback__score">
                      <input
                        type="radio"
                        name={field}
                        value={score}
                        aria-label={`${score} ${score === 1 ? 'star' : 'stars'} out of 5`}
                        checked={ratings[field] === score}
                        onChange={() => setRatings((previous) => ({ ...previous, [field]: score }))}
                        required={field === 'overall'}
                      />
                      <span aria-hidden="true" data-filled={score <= (ratings[field] ?? 0)}>
                        {score <= (ratings[field] ?? 0) ? '★' : '☆'}
                      </span>
                    </label>
                  ))}
                </div>
                <div className="funeral-feedback__scale-labels"><span>{low}</span><span>{high}</span></div>
                {field !== 'overall' && ratings[field] !== null && (
                  <button className="link-arrow funeral-feedback__clear" type="button" onClick={() => setRatings((previous) => ({ ...previous, [field]: null }))}>Clear rating</button>
                )}
              </fieldset>
            ))}
            <label className="funeral-feedback__comment">
              <span>{funeralFeedbackComment} <small>(optional)</small></span>
              <textarea className="textarea" rows={3} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} />
            </label>
            {error && <p className="funeral-feedback__error" role="alert">{error}</p>}
            <button className="btn btn--primary funeral-feedback__submit" type="submit" disabled={sending}>
              {sending ? 'Sending…' : 'Submit feedback'}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
