import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { paths } from '@/config/routes'
import './assistant.css'

/** A quiet, always-available way into the support assistant from any public page. */
export function AssistantLauncher() {
  const location = useLocation()
  if (location.pathname.replace(/\/+$/, '') === paths.assistant) return null

  return (
    <Link
      className="as-launcher"
      to={paths.assistant}
      aria-label="Open the Fidelity support assistant"
      title="Chat with the support assistant"
    >
      <span className="as-launcher__icon" aria-hidden="true">
        <Icon name="chat" size={23} />
      </span>
      <span className="as-launcher__text">
        <strong>Need help?</strong>
        <span>Chat with our support assistant</span>
      </span>
    </Link>
  )
}
