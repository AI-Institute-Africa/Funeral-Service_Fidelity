import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { QueryState } from '@/components/ui/QueryState'
import { StatusChip } from '@/components/ui/StatusChip'
import { can, PRIVATE_QUERY_ROOT, useAccess } from '@/features/auth'
import { getErrorMessage } from '@/lib/api-error'
import { formatAge } from '@/lib/format'
import { createBranch, grantRole, listBranches, listStaffUsers, revokeRole, STAFF_ROLE_LABELS, type StaffUser } from './access-api'
import './portal.css'

const usersKey = [PRIVATE_QUERY_ROOT, 'portal', 'staff-users'] as const
const branchesKey = [PRIVATE_QUERY_ROOT, 'portal', 'branches'] as const

/** Users, their roles and branches. Only the super admin can change anything; the privacy officer can review. */
export default function UsersPage() {
  const { access } = useAccess()
  const canEdit = can(access, 'admin', 'edit')
  const queryClient = useQueryClient()
  const users = useQuery({ queryKey: usersKey, queryFn: ({ signal }) => listStaffUsers(signal) })
  const branches = useQuery({ queryKey: branchesKey, queryFn: ({ signal }) => listBranches(signal) })
  const [message, setMessage] = useState('')
  const [newBranch, setNewBranch] = useState('')

  const refresh = () => queryClient.invalidateQueries({ queryKey: usersKey })
  const grant = useMutation({
    mutationFn: (input: { userId: string; role: string; branchId: string | null }) => grantRole(input.userId, input.role, input.branchId),
    onSuccess: () => { setMessage('Role added and recorded in the audit log.'); void refresh() },
    onError: (error) => setMessage(getErrorMessage(error)),
  })
  const revoke = useMutation({
    mutationFn: (input: { userId: string; assignmentId: string }) => revokeRole(input.userId, input.assignmentId),
    onSuccess: () => { setMessage('Role removed and recorded in the audit log.'); void refresh() },
    onError: (error) => setMessage(getErrorMessage(error)),
  })
  const addBranch = useMutation({
    mutationFn: createBranch,
    onSuccess: () => { setNewBranch(''); setMessage('Branch added.'); void queryClient.invalidateQueries({ queryKey: branchesKey }) },
    onError: (error) => setMessage(getErrorMessage(error)),
  })

  const branchName = (id: string | null) => (id ? branches.data?.find((branch) => branch.id === id)?.name ?? 'Unknown branch' : 'All branches')

  return (
    <div className="page-stack">
      <header className="page-head reveal">
        <p className="eyebrow">Access</p>
        <h1>Users and roles</h1>
        <p className="muted page-head__lead">
          Everyone gets only the access their job needs, limited to their branch. Staff with no role can sign in but see nothing.
          Review this list every quarter. Each change is recorded in the audit log.
        </p>
      </header>

      {message && <p className="callout" role="status">{message}</p>}

      {users.data ? (
        <section className="card panel reveal" aria-label="Staff and their roles">
          {users.data.length === 0 && <p className="muted">No staff accounts yet.</p>}
          <ul className="access-list">
            {users.data.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                canEdit={canEdit}
                branches={branches.data ?? []}
                branchName={branchName}
                busy={grant.isPending || revoke.isPending}
                onGrant={(role, branchId) => grant.mutate({ userId: user.id, role, branchId })}
                onRevoke={(assignmentId) => revoke.mutate({ userId: user.id, assignmentId })}
              />
            ))}
          </ul>
        </section>
      ) : (
        <QueryState isPending={users.isPending} error={users.error} onRetry={() => void users.refetch()} noun="staff accounts" skeleton />
      )}

      {canEdit && (
        <section className="card panel reveal" aria-label="Branches">
          <h2>Branches</h2>
          <p className="muted">{(branches.data ?? []).map((branch) => branch.name).join(', ') || 'No branches yet.'}</p>
          <form
            className="access-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (newBranch.trim()) addBranch.mutate(newBranch.trim())
            }}
          >
            <label className="visually-hidden" htmlFor="new-branch">Branch name</label>
            <input id="new-branch" className="input" value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="New branch name" />
            <button className="btn btn--primary" type="submit" disabled={addBranch.isPending || !newBranch.trim()}>Add branch</button>
          </form>
        </section>
      )}
    </div>
  )
}

type RowProps = {
  user: StaffUser
  canEdit: boolean
  branches: Array<{ id: string; name: string }>
  branchName: (id: string | null) => string
  busy: boolean
  onGrant: (role: string, branchId: string | null) => void
  onRevoke: (assignmentId: string) => void
}

function UserRow({ user, canEdit, branches, branchName, busy, onGrant, onRevoke }: RowProps) {
  const [role, setRole] = useState('')
  const [branchId, setBranchId] = useState('')
  return (
    <li className="access-list__row">
      <div>
        <strong>{user.name || 'Unnamed staff member'}</strong>
        {!user.isActive && <> <StatusChip tone="danger">Inactive</StatusChip></>}
        <p className="muted">
          {user.jobTitle ?? 'No job title'} · {user.phone} · {user.lastLoginAt ? `last sign-in ${formatAge(user.lastLoginAt)}` : 'never signed in'}
        </p>
        {user.roles.length === 0 && <p className="muted">No role yet: this person can sign in but cannot open anything.</p>}
        <ul className="access-list__roles">
          {user.roles.map((assignment) => (
            <li key={assignment.id}>
              <StatusChip tone="info">{STAFF_ROLE_LABELS[assignment.role] ?? assignment.role}</StatusChip>
              <span className="muted"> {branchName(assignment.branchId)}</span>
              {canEdit && (
                <button type="button" className="btn btn--sm btn--outline" disabled={busy} onClick={() => onRevoke(assignment.id)} aria-label={`Remove ${STAFF_ROLE_LABELS[assignment.role] ?? assignment.role} from ${user.name}`}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {canEdit && (
        <form
          className="access-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (role) onGrant(role, branchId || null)
          }}
        >
          <label className="visually-hidden" htmlFor={`role-${user.id}`}>Role for {user.name}</label>
          <select id={`role-${user.id}`} className="select" value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">Choose a role</option>
            {Object.entries(STAFF_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label className="visually-hidden" htmlFor={`branch-${user.id}`}>Branch for {user.name}</label>
          <select id={`branch-${user.id}`} className="select" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            <option value="">All branches</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
          <button className="btn btn--primary" type="submit" disabled={busy || !role}>Add role</button>
        </form>
      )}
    </li>
  )
}
