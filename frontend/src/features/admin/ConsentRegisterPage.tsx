import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Callout } from '@/components/ui/Callout'
import { QueryState } from '@/components/ui/QueryState'
import { can, PRIVATE_QUERY_ROOT, useAccess } from '@/features/auth'
import { approveCampaign, CHANNEL_LABELS, getBlocked, getCampaigns, getPrivacyRequests, getRegister, PURPOSE_LABELS, updatePrivacyRequest, CHANNELS, PURPOSES } from '@/features/consent/api'
import { getErrorMessage } from '@/lib/api-error'
import { formatServiceTime } from '@/lib/format'
import './portal.css'

const root = [PRIVATE_QUERY_ROOT, 'portal', 'consent'] as const

/**
 * Consent register and privacy desk. Totals for everyone who may open it; people, blocked sends and requests only for
 * roles that may view records. There is no download button: lists are never exported.
 */
export default function ConsentRegisterPage() {
  const { access } = useAccess()
  const canView = can(access, 'consent', 'view')
  const canApprove = can(access, 'consent', 'approve')
  const queryClient = useQueryClient()
  const register = useQuery({ queryKey: [...root, 'register'], queryFn: ({ signal }) => getRegister(signal) })
  const blocked = useQuery({ queryKey: [...root, 'blocked'], queryFn: ({ signal }) => getBlocked(signal), enabled: canView })
  const requests = useQuery({ queryKey: [...root, 'requests'], queryFn: ({ signal }) => getPrivacyRequests(signal), enabled: canView })
  const campaigns = useQuery({ queryKey: [...root, 'campaigns'], queryFn: ({ signal }) => getCampaigns(signal), enabled: canView })
  const [message, setMessage] = useState('')

  const refresh = () => queryClient.invalidateQueries({ queryKey: root })
  const approve = useMutation({
    mutationFn: (input: { id: string; template: boolean }) => approveCampaign(input.id, input.template),
    onSuccess: () => { setMessage('Campaign approved.'); void refresh() },
    onError: (error) => setMessage(getErrorMessage(error)),
  })
  const update = useMutation({
    mutationFn: (input: { id: string; status: 'IN_PROGRESS' | 'CLOSED'; deletion?: boolean }) => updatePrivacyRequest(input.id, input.status, input.deletion),
    onSuccess: () => { setMessage('Request updated and recorded in the audit log.'); void refresh() },
    onError: (error) => setMessage(getErrorMessage(error)),
  })

  return (
    <div className="page-stack">
      <header className="page-head reveal">
        <p className="eyebrow">Privacy</p>
        <h1>Consent register</h1>
        <p className="muted page-head__lead">Who has agreed to what, what the send check stopped, and privacy requests. Adverts are sent from inside the system only; lists cannot be downloaded.</p>
      </header>

      {message && <Callout tone="info">{message}</Callout>}

      {register.data ? (
        <>
          <section className="card panel reveal" aria-label="Totals">
            <h2>Totals</h2>
            <p>{register.data.contacts} people on the register · {register.data.suppressed} on the suppression list · {register.data.sentLast30Days} adverts allowed and {register.data.blockedLast30Days} blocked in the last 30 days</p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Purpose</th>{CHANNELS.map((channel) => <th key={channel}>{CHANNEL_LABELS[channel]}</th>)}</tr></thead>
                <tbody>
                  {PURPOSES.map((purpose) => (
                    <tr key={purpose}>
                      <td>{PURPOSE_LABELS[purpose].title}</td>
                      {CHANNELS.map((channel) => <td key={channel}>{register.data.totals[`${purpose}|${channel}`] ?? 0}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {register.data.people && (
            <section className="card panel reveal" aria-label="People">
              <h2>Recent people</h2>
              <p className="muted">Numbers are hidden here. Staff do not export or copy this list.</p>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Name</th><th>Number</th><th>Source</th><th>Added</th><th>Status</th></tr></thead>
                  <tbody>
                    {register.data.people.map((person) => (
                      <tr key={person.id}>
                        <td>{person.displayName ?? 'No name'}</td>
                        <td>{person.phone}</td>
                        <td>{person.source.replaceAll('_', ' ')}</td>
                        <td>{formatServiceTime(person.createdAt)}</td>
                        <td>{person.withdrawnAllAt ? 'Withdrawn' : 'Active'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      ) : (
        <QueryState isPending={register.isPending} error={register.error} onRetry={() => void register.refetch()} noun="the consent register" skeleton />
      )}

      {canView && (
        <section className="card panel reveal" aria-label="Blocked sends">
          <h2>What the send check stopped</h2>
          {blocked.data?.length === 0 && <p className="muted">Nothing has been blocked yet.</p>}
          <ul className="access-list">
            {blocked.data?.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="access-list__row">
                <span>{formatServiceTime(entry.at)} · {PURPOSE_LABELS[entry.purpose].title} by {CHANNEL_LABELS[entry.channel]}</span>
                <span className="muted">Step {entry.failedStep}: {entry.reason} (person {entry.who})</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canView && (
        <section className="card panel reveal" aria-label="Campaigns">
          <h2>Campaigns</h2>
          {campaigns.data?.length === 0 && <p className="muted">No campaigns yet.</p>}
          <ul className="access-list">
            {campaigns.data?.map((campaign) => (
              <li key={campaign.id} className="access-list__row">
                <div>
                  <strong>{campaign.name}</strong> <span className="muted">{PURPOSE_LABELS[campaign.purpose].title} · {CHANNEL_LABELS[campaign.channel]}</span>
                  <p>{campaign.body}</p>
                  <p className="muted">{campaign.approvedBy ? `Approved${campaign.templateApproved ? ', approved WhatsApp template' : ''}` : 'Waiting for a second person to approve'}</p>
                </div>
                {canApprove && !campaign.approvedBy && (
                  <div className="access-form">
                    <button className="btn btn--sm btn--primary" type="button" disabled={approve.isPending} onClick={() => approve.mutate({ id: campaign.id, template: false })}>Approve</button>
                    {campaign.channel === 'WHATSAPP' && <button className="btn btn--sm btn--outline" type="button" disabled={approve.isPending} onClick={() => approve.mutate({ id: campaign.id, template: true })}>Approve as WhatsApp template</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canView && (
        <section className="card panel reveal" aria-label="Privacy requests">
          <h2>Privacy desk</h2>
          {requests.data?.length === 0 && <p className="muted">No requests.</p>}
          <ul className="access-list">
            {requests.data?.map((request) => (
              <li key={request.id} className="access-list__row">
                <div>
                  <strong>{request.type.toLowerCase()}</strong> <span className="muted">person {request.who} · {request.status.replace('_', ' ').toLowerCase()} · due {formatServiceTime(request.dueAt)}{request.overdue ? ' · OVERDUE' : ''}</span>
                  {request.note && <p>{request.note}</p>}
                </div>
                {canApprove && request.status !== 'CLOSED' && (
                  <div className="access-form">
                    <button className="btn btn--sm btn--outline" type="button" disabled={update.isPending} onClick={() => update.mutate({ id: request.id, status: 'IN_PROGRESS' })}>Start</button>
                    <button className="btn btn--sm btn--primary" type="button" disabled={update.isPending} onClick={() => update.mutate({ id: request.id, status: 'CLOSED', deletion: request.type === 'DELETION' })}>
                      {request.type === 'DELETION' ? 'Delete profile and close' : 'Close'}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
