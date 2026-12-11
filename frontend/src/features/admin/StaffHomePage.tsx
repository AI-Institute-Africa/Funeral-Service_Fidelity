import { Link } from 'react-router-dom'
import { useAccess } from '@/features/auth'
import { can, type AccessAction, type AccessModule } from '@/features/auth/access'
import { paths } from '@/config/routes'
import './portal.css'

const staffModules: Array<{
  label: string
  description: string
  to: string
  module: AccessModule
  actions: AccessAction[]
}> = [
  { label: 'Funeral operations', description: 'Review cases and coordinate assigned funeral services.', to: `${paths.portalOperations}?section=cases`, module: 'cases', actions: ['view', 'limited'] },
  { label: 'My tasks', description: 'Open work assigned to your staff account.', to: paths.portalTasks, module: 'cases', actions: ['view', 'limited', 'own'] },
  { label: 'Policy records', description: 'View customer records allowed by your role.', to: paths.portalCustomers, module: 'contacts', actions: ['view', 'limited'] },
  { label: 'Chema Wallet', description: 'Open wallet oversight tools assigned to your role.', to: paths.accountChemaWallet, module: 'finance', actions: ['view'] },
  { label: 'Fleet management', description: 'View or manage vehicles within your permissions.', to: paths.portalFleet, module: 'fleet', actions: ['view', 'limited'] },
  { label: 'Services and products', description: 'Manage service and product catalogue access.', to: `${paths.portalOperations}?section=catalogue`, module: 'stock', actions: ['view', 'limited'] },
  { label: 'Staff accounts', description: 'Manage staff accounts only when this role permits it.', to: paths.portalStaff, module: 'admin', actions: ['view'] },
]

export default function StaffHomePage() {
  const { access, isLoading } = useAccess()
  const availableModules = staffModules.filter((entry) => can(access, entry.module, ...entry.actions))

  if (isLoading) return <p className="visually-hidden" role="status">Loading your staff permissions…</p>

  return (
    <div className="page-stack">
      <header className="page-head reveal">
        <p className="eyebrow">Fidelity staff</p>
        <h1>Your staff workspace</h1>
        <p className="muted page-head__lead">Your assigned roles and branch determine which tools are available. This is separate from customer accounts and Fidelity administrator controls.</p>
      </header>
      {availableModules.length ? (
        <div className="overview-grid">
          {availableModules.map((entry) => (
            <Link key={entry.label} className="card panel" to={entry.to}>
              <h2 className="panel__title">{entry.label}</h2>
              <p className="muted">{entry.description}</p>
              <span className="link-arrow">Open module</span>
            </Link>
          ))}
        </div>
      ) : (
        <section className="card panel">
          <h2 className="panel__title">No staff modules assigned</h2>
          <p className="muted">Ask a Fidelity administrator to assign the roles and branch access required for your work.</p>
        </section>
      )}
    </div>
  )
}
