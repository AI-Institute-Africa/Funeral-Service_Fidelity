import { useMatch, useSearchParams } from 'react-router-dom'
import { paths } from '@/config/routes'
import { portalNav, readOperationsSection } from '@/config/site'
import { useAccess, useAuth } from '@/features/auth'
import { AppShell } from './AppShell'

const roleCopy = {
  admin: { subtitle: 'Fidelity administrator', hint: 'You have system-wide oversight. Phone numbers are hidden until you reveal one with a reason, and every reveal and change is logged.' },
  staff: { subtitle: 'Fidelity staff', hint: 'Your access is limited to the Fidelity staff roles and branches assigned to your account.' },
  provider: { subtitle: 'Provider portal', hint: 'You see only the requests and orders that involve your business.' },
} as const

/** Shell for the staff portal: the navigation depends on whether the person is an administrator or a provider. */
export function PortalLayout() {
  const { user } = useAuth()
  const { access } = useAccess()
  const operationsRoute = useMatch(paths.portalOperations)
  const [search] = useSearchParams()
  const role = user?.role === 'provider' ? 'provider' : user?.role === 'staff' ? 'staff' : 'admin'
  const copy = roleCopy[role]
  const currentSection = operationsRoute ? readOperationsSection(search) : undefined

  return (
    <AppShell
      brandTo={paths.provider}
      subtitle={copy.subtitle}
      navLabel="Staff portal"
      nav={portalNav(role, currentSection, access)}
      aside={
        <div className="account-help">
          <p className="account-help__title">{copy.subtitle}</p>
          <p>{copy.hint}</p>
        </div>
      }
      loadingLabel="Loading the portal…"
    />
  )
}
