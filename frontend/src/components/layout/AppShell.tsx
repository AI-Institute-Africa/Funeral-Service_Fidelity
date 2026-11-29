import { Suspense, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Avatar } from '@/components/ui/Avatar'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { paths } from '@/config/routes'
import type { AccountNavGroup, AccountNavItem } from '@/config/site'
import { useAuth, useSignOutAndLeave } from '@/features/auth'
import { CartButton } from '@/features/marketplace'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import { Brand } from './Brand'
import './account-layout.css'

function PageSkeleton({ label }: { label: string }) {
  return (
    <div className="account-skeleton" role="status" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      <Skeleton height="11rem" className="account-skeleton__hero" />
      <Skeleton height="14rem" />
      <Skeleton height="9rem" />
    </div>
  )
}

function SidebarNavGroup({ group, onNavigate }: { group: AccountNavGroup; onNavigate: () => void }) {
  const id = useId()
  const { key } = useLocation()
  const [override, setOverride] = useState<{ key: string; expanded: boolean }>()
  const expanded = override?.key === key ? override.expanded : Boolean(group.currentTo)

  return (
    <>
      <button
        type="button"
        className="account-nav__link account-nav__toggle"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setOverride({ key, expanded: !expanded })}
      >
        <Icon name={group.icon} />
        {group.label}
      </button>
      <ul id={id} className="account-nav account-nav__group-items" hidden={!expanded}>
        {group.items.map((item) => (
          <li key={item.to}>
            <Link
              to={item.to}
              className="account-nav__link"
              aria-current={item.to === group.currentTo ? 'page' : undefined}
              onClick={onNavigate}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

type AppShellProps = {
  brandTo: string
  /** Under the logo: "My account", "Administrator"... */
  subtitle: string
  navLabel: string
  nav: Array<AccountNavItem | AccountNavGroup>
  /** Shown under the navigation on desktop. */
  aside?: ReactNode
  /** Customers get a basket button; staff don't. */
  showCart?: boolean
  /** Said to screen readers while a page loads. */
  loadingLabel: string
}

/** Header, sidebar (desktop) or tab bar (mobile), and the page: the frame for every signed-in area. */
export function AppShell({ brandTo, subtitle, navLabel, nav, aside, showCart = false, loadingLabel }: AppShellProps) {
  const { user } = useAuth()
  const handleSignOut = useSignOutAndLeave()
  const id = useId()
  const { key } = useLocation()
  const [openMenuAt, setOpenMenuAt] = useState<string>()
  const mobileMenuOpen = openMenuAt === key
  const hasGroups = nav.some((item) => 'items' in item)
  const closeMobileMenu = () => setOpenMenuAt(undefined)

  return (
    <div className="site-shell account-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="site-header">
        <div className="container site-header__inner">
          <Brand to={brandTo} subtitle={subtitle} />

          <div className="site-header__actions">
            {showCart && <CartButton />}
            <Link className="btn btn--outline btn--sm account-header__site" to={paths.home}>
              Back to website
            </Link>
            {user && (
              <div className="account-user">
                <Avatar name={user.name} size="sm" />
                <span className="account-user__name">{user.name}</span>
              </div>
            )}
            <button type="button" className="btn btn--outline btn--sm" onClick={handleSignOut}>
              <Icon name="logout" size={16} />
              <span className="account-header__label">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="container account-frame">
        <aside className={hasGroups ? 'account-side account-side--grouped' : 'account-side'}>
          {hasGroups && (
            <button
              type="button"
              className="account-nav__link account-nav__toggle account-side__menu-toggle"
              aria-expanded={mobileMenuOpen}
              aria-controls={id}
              onClick={() => setOpenMenuAt(mobileMenuOpen ? undefined : key)}
            >
              <Icon name="menu" />
              {navLabel} menu
            </button>
          )}
          <nav id={id} className={mobileMenuOpen ? 'account-side__navigation is-open' : 'account-side__navigation'} aria-label={navLabel}>
            <ul className="account-nav">
              {nav.map((item) => {
                if ('items' in item) {
                  return (
                    <li key={item.label}>
                      <SidebarNavGroup group={item} onNavigate={closeMobileMenu} />
                    </li>
                  )
                }
                const isExternal = item.to.startsWith('http://') || item.to.startsWith('https://')
                return (
                  <li key={item.to}>
                    {isExternal ? (
                      <a href={item.to} className="account-nav__link" target="_blank" rel="noreferrer">
                        <Icon name={item.icon} size={20} />
                        {item.label}
                      </a>
                    ) : (
                      <NavLink to={item.to} end={item.end} className="account-nav__link" onClick={closeMobileMenu}>
                        <Icon name={item.icon} size={20} />
                        {item.label}
                      </NavLink>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>
          {aside && <div className="account-side__help">{aside}</div>}
        </aside>

        <main className="account-main" id="main-content">
          <ErrorBoundary>
            <Suspense fallback={<PageSkeleton label={loadingLabel} />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
          {aside && <div className="account-aside-mobile">{aside}</div>}
        </main>
      </div>

      {!hasGroups && <nav className="account-tabbar" aria-label={navLabel} style={{ '--tabs': nav.length } as CSSProperties}>
        {nav.map((item) => {
          if ('items' in item) return null
          const isExternal = item.to.startsWith('http://') || item.to.startsWith('https://')
          return isExternal ? (
            <a key={item.to} href={item.to} className="account-tabbar__link" target="_blank" rel="noreferrer">
              <Icon name={item.icon} size={22} />
              <span>{item.label}</span>
            </a>
          ) : (
            <NavLink key={item.to} to={item.to} end={item.end} className="account-tabbar__link">
              <Icon name={item.icon} size={22} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>}
    </div>
  )
}
