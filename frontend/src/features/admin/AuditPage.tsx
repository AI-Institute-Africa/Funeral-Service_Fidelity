import { useMutation, useQuery } from '@tanstack/react-query'
import { QueryState } from '@/components/ui/QueryState'
import { PRIVATE_QUERY_ROOT } from '@/features/auth'
import { formatServiceTime } from '@/lib/format'
import { listAuditEvents, verifyAuditChain } from './access-api'
import './portal.css'

/** The tamper-evident audit log. Visible to the super admin and the privacy officer only; opening it is itself logged. */
export default function AuditPage() {
  const events = useQuery({
    queryKey: [PRIVATE_QUERY_ROOT, 'portal', 'audit-events'],
    queryFn: ({ signal }) => listAuditEvents(undefined, signal),
    // Do not keep a copy of audit content in the browser cache between visits.
    gcTime: 0,
  })
  const verify = useMutation({ mutationFn: verifyAuditChain })

  return (
    <div className="page-stack">
      <header className="page-head reveal">
        <p className="eyebrow">Access</p>
        <h1>Audit log</h1>
        <p className="muted page-head__lead">
          Sign-ins, role changes, revealed phone numbers and case lists. Entries can’t be edited or deleted, and each one is chained to the one before it.
          Kept for 7 years.
        </p>
        <p>
          <button className="btn btn--outline" type="button" onClick={() => verify.mutate()} disabled={verify.isPending}>
            {verify.isPending ? 'Checking…' : 'Check the log is intact'}
          </button>{' '}
          {verify.data && (verify.data.intact
            ? <span role="status">Intact: no entry has been changed.</span>
            : <span role="alert">Broken at entry {verify.data.firstBrokenSeq}. Tell the privacy officer now.</span>)}
        </p>
      </header>

      {events.data ? (
        <section className="card panel reveal" aria-label="Audit entries">
          {events.data.length === 0 ? (
            <p className="muted">No entries yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>When</th><th>Who</th><th>Action</th><th>On</th><th>Reason</th></tr>
                </thead>
                <tbody>
                  {events.data.map((entry) => (
                    <tr key={entry.seq}>
                      <td><time dateTime={entry.at}>{formatServiceTime(entry.at)}</time></td>
                      <td>{entry.actorRole ?? 'system'}</td>
                      <td>{entry.action}</td>
                      <td>{entry.entityType}{entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ''}</td>
                      <td>{entry.reason ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <QueryState isPending={events.isPending} error={events.error} onRetry={() => void events.refetch()} noun="the audit log" skeleton />
      )}
    </div>
  )
}
