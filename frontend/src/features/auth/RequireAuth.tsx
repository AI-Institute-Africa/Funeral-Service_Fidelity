import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { paths } from '@/config/routes'
import { isIntentionalSignOut } from './signout-intent'
import { can, type AccessAction, type AccessModule } from './access'
import { useAccess } from './access-queries'
import type { Role } from './types'
import { useAuth } from './useAuth'

type RequireAuthProps = {
  /** When set, only these roles get in; anyone else sees a polite "no access" page. */
  roles?: Role[]
  /** When set, the person's staff roles must also grant one of these actions in the module. The server checks again. */
  permission?: { module: AccessModule; actions: AccessAction[] }
}

/** Layout route that gates its children behind a signed-in user, remembering where they were headed. */
export function RequireAuth({ roles, permission }: RequireAuthProps) {
  const { user, isLoading } = useAuth()
  const { access, isLoading: accessLoading } = useAccess()
  const location = useLocation()

  if (isLoading || (permission && accessLoading)) {
    return (
      <p className="visually-hidden" role="status">
        Checking your session…
      </p>
    )
  }

  if (!user) {
    if (isIntentionalSignOut()) return <Navigate to={paths.home} replace />
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`${paths.login}?next=${next}`} replace />
  }

  if (roles && !roles.includes(user.role)) {
    return (
      <main className="container status-page" id="main-content">
        <h1>This page isn’t available to your account</h1>
        <p className="muted">You’re signed in as {user.name}, which doesn’t have access to this area.</p>
        <Link className="btn btn--primary" to={user.role === 'customer' ? paths.account : paths.provider}>
          {user.role === 'customer' ? 'Go to my account' : 'Back to the portal'}
        </Link>
      </main>
    )
  }

  if (permission && !can(access, permission.module, ...permission.actions)) {
    return (
      <main className="container status-page" id="main-content">
        <h1>Your role doesn’t include this area</h1>
        <p className="muted">Ask a branch manager or the system administrator if you need access. Nothing here has been changed.</p>
        <Link className="btn btn--primary" to={paths.provider}>Back to the portal</Link>
      </main>
    )
  }

  return <Outlet />
}
