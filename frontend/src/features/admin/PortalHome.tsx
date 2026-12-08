import { Navigate } from 'react-router-dom'
import { paths } from '@/config/routes'
import { landsOnMyTasks } from '@/config/site'
import { useAccess } from '@/features/auth'
import OverviewPage from './OverviewPage'

/** The portal's front door. Staff who may not read the overview, such as drivers, go straight to their tasks. */
export default function PortalHome() {
  const { access, isLoading } = useAccess()

  // Wait for the roles, so the overview is never requested for someone who will be refused it.
  if (isLoading) {
    return (
      <p className="visually-hidden" role="status">
        Opening the portal…
      </p>
    )
  }

  return landsOnMyTasks(access) ? <Navigate to={paths.portalTasks} replace /> : <OverviewPage />
}
