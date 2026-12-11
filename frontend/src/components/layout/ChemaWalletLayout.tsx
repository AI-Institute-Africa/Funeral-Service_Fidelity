import { Link } from 'react-router-dom'
import { paths } from '@/config/routes'
import { can } from '@/features/auth/access'
import { useAccess, useAuth } from '@/features/auth'
import { AccountLayout } from './AccountLayout'
import { PortalLayout } from './PortalLayout'

export function ChemaWalletLayout() {
  const { user } = useAuth()
  const { access, isLoading } = useAccess()

  if (user?.role === 'customer') return <AccountLayout />
  if (isLoading) {
    return <p className="visually-hidden" role="status">Checking your wallet permissions…</p>
  }
  if (!can(access, 'finance', 'view')) {
    return (
      <main className="container status-page" id="main-content">
        <h1>Chema Wallet isn’t available to this staff account</h1>
        <p className="muted">Ask a Fidelity administrator to assign the required wallet permissions.</p>
        <Link className="btn btn--primary" to={paths.provider}>Back to the staff portal</Link>
      </main>
    )
  }

  return <PortalLayout />
}
