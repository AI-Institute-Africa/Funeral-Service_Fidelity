import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Callout } from '@/components/ui/Callout'
import { QueryState } from '@/components/ui/QueryState'
import { PRIVATE_QUERY_ROOT } from '@/features/auth'
import { getErrorMessage } from '@/lib/api-error'
import { formatServiceTime } from '@/lib/format'
import {
  CHANNEL_LABELS, PURPOSE_LABELS, createDataRequest, createInvite, getMyConsents, saveMyConsents, withdrawAll,
  type Choice, type RequestType,
} from './api'
import { ConsentChoices } from './ConsentChoices'
import './consent.css'

const key = [PRIVATE_QUERY_ROOT, 'consents'] as const

const REQUESTS: Array<[RequestType, string, string]> = [
  ['ACCESS', 'See my data', 'Ask for a copy of what Fidelity holds about you.'],
  ['CORRECTION', 'Correct my data', 'Tell us what is wrong.'],
  ['DELETION', 'Delete my data', 'Ask Fidelity to delete your marketing profile.'],
  ['OBJECTION', 'Object to its use', 'Stop Fidelity using your data for adverts.'],
]

/** The person's own choices, history and privacy requests. Changing a choice here is effective straight away. */
export default function PrivacyCentrePage() {
  const queryClient = useQueryClient()
  const mine = useQuery({ queryKey: key, queryFn: ({ signal }) => getMyConsents(signal) })
  // What the person has ticked but not saved yet; null means "show what is saved".
  const [edited, setEdited] = useState<Choice[] | null>(null)
  const [message, setMessage] = useState('')
  const [inviteLink, setInviteLink] = useState('')

  const choices: Choice[] = edited ?? (mine.data?.choices.filter((c) => c.on).map(({ purpose, channel }) => ({ purpose, channel })) ?? [])
  const setChoices = setEdited

  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const save = useMutation({ mutationFn: saveMyConsents, onSuccess: () => { setEdited(null); setMessage('Your choices are saved. They apply from now.'); void refresh() } })
  const stopAll = useMutation({ mutationFn: withdrawAll, onSuccess: () => { setEdited(null); setMessage('All adverts have stopped. Messages about your policy or a funeral case continue.'); void refresh() } })
  const ask = useMutation({ mutationFn: (type: RequestType) => createDataRequest(type), onSuccess: (result) => { setMessage(`Request received. We will answer by ${formatServiceTime(result.dueAt)}.`); void refresh() } })
  const invite = useMutation({ mutationFn: createInvite, onSuccess: (result) => setInviteLink(`${window.location.origin}${result.path}`) })

  const error = save.error ?? stopAll.error ?? ask.error ?? invite.error

  return (
    <div className="page-stack consent">
      <header className="page-head reveal">
        <p className="eyebrow">Account</p>
        <h1>Your privacy</h1>
        <p className="muted page-head__lead">
          Messages about your policy or a funeral case always reach you. Adverts, deals, partner offers and research only reach you for the boxes you tick here.
        </p>
      </header>

      {message && <Callout tone="success">{message}</Callout>}
      {error && <Callout tone="danger">{getErrorMessage(error)}</Callout>}

      {mine.data ? (
        <>
          <section className="card panel reveal" aria-label="Your choices">
            <h2>Your choices</h2>
            <ConsentChoices value={choices} onChange={setChoices} disabled={save.isPending} />
            <div className="consent__actions">
              <button className="btn btn--primary" type="button" disabled={save.isPending} onClick={() => save.mutate(choices)}>{save.isPending ? 'Saving…' : 'Save my choices'}</button>
              <button className="btn btn--outline" type="button" disabled={stopAll.isPending} onClick={() => stopAll.mutate()}>Stop all adverts now</button>
            </div>
            <p className="muted">
              Choices need renewing about once a year. We will ask you first, and stop sending if you do not answer.
            </p>
          </section>

          <section className="card panel reveal" aria-label="Invite someone">
            <h2>Invite a relative or friend</h2>
            <p className="muted">
              Share a personal link. The other person enters their own number and chooses for themselves. We never take a friend’s number from you.
            </p>
            <div className="consent__actions">
              <button className="btn btn--outline" type="button" disabled={invite.isPending} onClick={() => invite.mutate('relative')}>Make a link for a relative</button>
              <button className="btn btn--outline" type="button" disabled={invite.isPending} onClick={() => invite.mutate('referral')}>Make a link for a friend</button>
            </div>
            {inviteLink && <p><input className="input" readOnly value={inviteLink} aria-label="Personal invitation link" onFocus={(event) => event.target.select()} /></p>}
          </section>

          <section className="card panel reveal" aria-label="Privacy requests">
            <h2>Ask Fidelity about your data</h2>
            <ul className="consent__requests">
              {REQUESTS.map(([type, label, detail]) => (
                <li key={type}>
                  <span><strong>{label}</strong><span className="muted"> {detail}</span></span>
                  <button className="btn btn--sm btn--outline" type="button" disabled={ask.isPending} onClick={() => ask.mutate(type)}>Ask</button>
                </li>
              ))}
            </ul>
            {mine.data.requests.length > 0 && (
              <>
                <h3>Your requests</h3>
                <ul>
                  {mine.data.requests.map((request) => (
                    <li key={request.id}>{request.type.toLowerCase()}: {request.status.replace('_', ' ').toLowerCase()}, answer due {formatServiceTime(request.dueAt)}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card panel reveal" aria-label="History">
            <h2>History</h2>
            {mine.data.history.length === 0 ? (
              <p className="muted">No choices recorded yet.</p>
            ) : (
              <ul>
                {mine.data.history.map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>
                    {formatServiceTime(entry.at)}: {entry.state.toLowerCase()}, {PURPOSE_LABELS[entry.purpose].title} by {CHANNEL_LABELS[entry.channel]} ({entry.source.replaceAll('_', ' ')})
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <QueryState isPending={mine.isPending} error={mine.error} onRetry={() => void mine.refetch()} noun="your privacy choices" skeleton />
      )}
    </div>
  )
}
