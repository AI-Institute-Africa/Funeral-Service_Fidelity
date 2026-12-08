import { useState } from 'react'
import { Callout } from '@/components/ui/Callout'
import { Icon } from '@/components/ui/Icon'
import { QueryState } from '@/components/ui/QueryState'
import { Skeleton } from '@/components/ui/Skeleton'
import { TextField } from '@/components/ui/TextField'
import { getErrorMessage } from '@/lib/api-error'
import { can, useAccess, useAuth } from '@/features/auth'
import type { AdminStaffAccount, NewStaffAccount } from './data'
import { useCreateStaffAccount, useStaffAccounts, useUpdateStaffAccount } from './queries'
import './portal.css'
import './staff.css'

type StaffFilter = 'all' | 'active' | 'inactive'
type StaffFormFields = { firstName: string; lastName: string; jobTitle: string; phoneNumber: string }

const emptyForm: StaffFormFields = { firstName: '', lastName: '', jobTitle: '', phoneNumber: '' }

export default function StaffPage() {
  const { user } = useAuth()
  const { access } = useAccess()
  const canEdit = can(access, 'admin', 'edit')
  const staff = useStaffAccounts()
  const [filter, setFilter] = useState<StaffFilter>('all')
  const [search, setSearch] = useState('')
  const [editor, setEditor] = useState<{ open: boolean; staff?: AdminStaffAccount }>({ open: false })

  const activeCount = staff.data?.filter((item) => item.isActive).length ?? 0
  const inactiveCount = (staff.data?.length ?? 0) - activeCount
  const needle = search.trim().toLowerCase()
  const visibleStaff = (staff.data ?? []).filter((item) => {
    if (filter === 'active' && !item.isActive) return false
    if (filter === 'inactive' && item.isActive) return false
    return !needle || [item.name, item.jobTitle, item.phoneNumber]
      .some((value) => value?.toLowerCase().includes(needle))
  })

  return (
    <div className="page-stack">
      <header className="page-head page-head--row reveal">
        <div>
          <p className="eyebrow">People & access</p>
          <h1>Staff accounts</h1>
          <p className="staff-page__intro">Create and maintain the team members who can sign in to Fidelity.</p>
        </div>
        {canEdit && !editor.open && (
          <button type="button" className="btn btn--primary" onClick={() => setEditor({ open: true })}>
            <Icon name="plus" size={18} />
            Add staff member
          </button>
        )}
      </header>

      <section className="staff-guidance card" aria-label="Staff account access">
        <span className="staff-guidance__icon"><Icon name="lock" size={20} /></span>
        <div>
          <h2>One-time-code sign-in</h2>
          <p>Staff use their mobile number to receive a sign-in code. A new account can sign in to the staff portal but sees nothing until it is given a role under Users and roles. Deactivation blocks sign-in and preserves case and task history.</p>
        </div>
      </section>

      <section className="staff-stats" aria-label="Staff summary">
        <div className="staff-stat card">
          <span className="staff-stat__label">All staff</span>
          <strong>{staff.data?.length ?? '—'}</strong>
          <small>Accounts in Fidelity</small>
        </div>
        <div className="staff-stat card">
          <span className="staff-stat__label">Active</span>
          <strong>{staff.data ? activeCount : '—'}</strong>
          <small>Can sign in and receive tasks</small>
        </div>
        <div className="staff-stat card">
          <span className="staff-stat__label">Inactive</span>
          <strong>{staff.data ? inactiveCount : '—'}</strong>
          <small>History retained</small>
        </div>
      </section>

      {editor.open && (
        <StaffForm
          key={editor.staff?.id ?? 'new'}
          staff={editor.staff}
          onCancel={() => setEditor({ open: false })}
          onDone={() => setEditor({ open: false })}
        />
      )}

      <section className="staff-directory" aria-labelledby="staff-directory-title">
        <div className="staff-directory__toolbar">
          <div>
            <p className="eyebrow">Team directory</p>
            <h2 id="staff-directory-title">Your staff <span>{staff.data?.length ?? 0}</span></h2>
          </div>
          <label className="staff-search">
            <Icon name="users" size={17} />
            <span className="visually-hidden">Search staff</span>
            <input
              className="input"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, role or mobile…"
            />
          </label>
        </div>

        {staff.data && (
          <div className="staff-filters" role="group" aria-label="Filter staff accounts">
            {([
              ['all', 'All staff', staff.data.length],
              ['active', 'Active', activeCount],
              ['inactive', 'Inactive', inactiveCount],
            ] as const).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                className={`staff-filter${filter === id ? ' is-active' : ''}`}
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}<span>{count}</span>
              </button>
            ))}
          </div>
        )}

        {staff.data ? (
          visibleStaff.length ? (
            <ul className="staff-grid">
              {visibleStaff.map((item) => (
                <li key={item.id}>
                  <StaffCard
                    staff={item}
                    isCurrentUser={item.id === user?.id}
                    canEdit={canEdit}
                    onEdit={() => setEditor({ open: true, staff: item })}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="staff-empty card">
              <span className="staff-empty__icon"><Icon name="users" size={26} /></span>
              <h3>{staff.data.length ? 'No staff match this view' : 'Your staff directory starts here'}</h3>
              <p>{staff.data.length ? 'Try another filter or search term.' : 'Add staff members so they can sign in and receive assigned case tasks.'}</p>
              {canEdit && !staff.data.length && (
                <button type="button" className="btn btn--primary" onClick={() => setEditor({ open: true })}>
                  <Icon name="plus" size={17} />
                  Add the first staff member
                </button>
              )}
            </div>
          )
        ) : staff.isPending ? (
          <div className="staff-grid" role="status" aria-busy="true">
            <span className="visually-hidden">Loading staff accounts…</span>
            <Skeleton height="12rem" className="skeleton--card" />
            <Skeleton height="12rem" className="skeleton--card" />
          </div>
        ) : (
          <QueryState isPending={false} error={staff.error} onRetry={() => void staff.refetch()} noun="staff accounts" />
        )}
      </section>
    </div>
  )
}

function StaffCard({
  staff,
  isCurrentUser,
  canEdit,
  onEdit,
}: {
  staff: AdminStaffAccount
  isCurrentUser: boolean
  canEdit: boolean
  onEdit: () => void
}) {
  const update = useUpdateStaffAccount()
  const initials = `${staff.firstName[0] ?? ''}${staff.lastName[0] ?? ''}`.toUpperCase() || 'FS'

  return (
    <article className={`staff-card card${staff.isActive ? '' : ' staff-card--inactive'}`}>
      <header className="staff-card__header">
        <span className="staff-card__avatar" aria-hidden="true">{initials}</span>
        <div className="staff-card__identity">
          <h3>{staff.name}</h3>
          <span className={`staff-status${staff.isActive ? ' staff-status--active' : ' staff-status--inactive'}`}>
            <i aria-hidden="true" />{staff.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>
        {isCurrentUser && <span className="staff-card__you">You</span>}
      </header>

      <dl className="staff-card__details">
        <div><dt>Role</dt><dd>{staff.jobTitle || 'Staff member'}</dd></div>
        <div><dt>Mobile</dt><dd>{staff.phoneNumber || 'No mobile number'}</dd></div>
      </dl>

      {canEdit && <footer className="staff-card__actions">
        <button type="button" className="btn btn--outline" onClick={onEdit}>
          Edit details
        </button>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={staff.isActive}
            disabled={update.isPending || isCurrentUser}
            onChange={(event) => update.mutate({ id: staff.id, isActive: event.target.checked })}
            aria-label={`${staff.isActive ? 'Deactivate' : 'Reactivate'} ${staff.name}`}
          />
          <span className="switch__track" aria-hidden="true" />
          {staff.isActive ? 'Active' : 'Off'}
        </label>
      </footer>}

      {canEdit && isCurrentUser && <small className="staff-card__hint">Your own account cannot be deactivated here.</small>}
      {update.error && <Callout tone="danger" role="alert">{getErrorMessage(update.error)}</Callout>}
    </article>
  )
}

function StaffForm({
  staff,
  onCancel,
  onDone,
}: {
  staff?: AdminStaffAccount
  onCancel: () => void
  onDone: () => void
}) {
  const create = useCreateStaffAccount()
  const update = useUpdateStaffAccount()
  const [form, setForm] = useState<StaffFormFields>(() => staff
    ? {
      firstName: staff.firstName,
      lastName: staff.lastName,
      jobTitle: staff.jobTitle ?? '',
      phoneNumber: staff.phoneNumber ?? '',
    }
    : emptyForm)
  const [errors, setErrors] = useState<Partial<Record<keyof StaffFormFields, string>>>({})
  const isPending = create.isPending || update.isPending
  const requestError = create.error ?? update.error
  const set = (key: keyof StaffFormFields) => (value: string) => setForm((current) => ({ ...current, [key]: value }))

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const phoneNumber = form.phoneNumber.trim().replace(/[\s().-]/g, '')
    const found: Partial<Record<keyof StaffFormFields, string>> = {}
    if (!form.firstName.trim()) found.firstName = 'Enter a first name.'
    if (!form.lastName.trim()) found.lastName = 'Enter a last name.'
    if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) found.phoneNumber = 'Use an international number, for example +263771234567.'
    if (form.jobTitle.trim().length > 120) found.jobTitle = 'Keep the job title under 120 characters.'
    setErrors(found)
    if (Object.keys(found).length) return

    const input: NewStaffAccount = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      jobTitle: form.jobTitle.trim(),
      phoneNumber,
    }
    if (staff) {
      update.mutate({ id: staff.id, ...input }, { onSuccess: onDone })
    } else {
      create.mutate(input, { onSuccess: onDone })
    }
  }

  return (
    <form className="staff-editor card panel stack reveal" onSubmit={submit} noValidate aria-labelledby="staff-editor-title">
      <div className="staff-editor__heading">
        <div>
          <p className="eyebrow">{staff ? 'Update profile' : 'New account'}</p>
          <h2 id="staff-editor-title">{staff ? 'Edit staff member' : 'Add a staff member'}</h2>
        </div>
        <button type="button" className="btn btn--outline" onClick={onCancel} disabled={isPending}>Cancel</button>
      </div>

      <div className="studio-form__pair">
        <TextField label="First name" value={form.firstName} onChange={set('firstName')} error={errors.firstName} autoComplete="given-name" maxLength={80} required />
        <TextField label="Last name" value={form.lastName} onChange={set('lastName')} error={errors.lastName} autoComplete="family-name" maxLength={80} required />
      </div>
      <div className="studio-form__pair">
        <TextField label="Work mobile number" type="tel" inputMode="tel" placeholder="+263771234567" hint="International format; used for OTP sign-in and task notifications." value={form.phoneNumber} onChange={set('phoneNumber')} error={errors.phoneNumber} autoComplete="tel" maxLength={20} required />
        <TextField label="Job title" tag="Optional" placeholder="Funeral director, driver…" value={form.jobTitle} onChange={set('jobTitle')} error={errors.jobTitle} maxLength={120} />
      </div>

      <p className="staff-editor__note">No password is created. Staff sign in with a one-time code sent to their mobile number.</p>
      {requestError && <Callout tone="danger" role="alert">{getErrorMessage(requestError)}</Callout>}
      <div className="studio-form__actions">
        <button type="submit" className="btn btn--primary" disabled={isPending}>
          {isPending ? 'Saving…' : staff ? 'Save changes' : 'Create staff account'}
        </button>
        <button type="button" className="btn btn--outline" onClick={onCancel} disabled={isPending}>Cancel</button>
      </div>
    </form>
  )
}
