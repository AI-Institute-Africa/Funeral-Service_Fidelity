import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { paths } from '@/config/routes'
import { portalNav } from '@/config/site'
import { demoPersonas } from '@/features/auth'
import { DEMO_ADMIN_ACCESS, DEMO_STAFF_ACCESS, NO_ACCESS } from '@/features/auth/access'
import { meQueryKey, PRIVATE_QUERY_ROOT } from '@/features/auth/queries'
import OperationsPage from '@/features/operations/OperationsPage'
import { AccountLayout } from './AccountLayout'
import { PortalLayout } from './PortalLayout'

function renderOperations(search: string) {
  const queryClient = new QueryClient()
  const admin = demoPersonas.find(({ user }) => user.role === 'admin')!.user
  queryClient.setQueryData(meQueryKey, admin)
  queryClient.setQueryData([PRIVATE_QUERY_ROOT, 'access', admin.id], DEMO_ADMIN_ACCESS)

  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`${paths.portalOperations}${search}`]}>
        <Routes>
          <Route element={<PortalLayout />}>
            <Route path={paths.portalOperations} element={<OperationsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('funeral operations navigation', () => {
  it('shows Chema Wallet to finance-authorized administrators only', () => {
    const administratorLinks = portalNav('admin', undefined, DEMO_ADMIN_ACCESS)
      .flatMap((item) => ('items' in item ? item.items : [item]))
    const restrictedAdministratorLinks = portalNav('admin', undefined, NO_ACCESS)
      .flatMap((item) => ('items' in item ? item.items : [item]))
    const providerLinks = portalNav('provider', undefined, DEMO_ADMIN_ACCESS)
      .flatMap((item) => ('items' in item ? item.items : [item]))
    const staffLinks = portalNav('staff', undefined, DEMO_STAFF_ACCESS)
      .flatMap((item) => ('items' in item ? item.items : [item]))

    expect(administratorLinks).toContainEqual(expect.objectContaining({
      label: 'Chema Wallet',
      to: paths.accountChemaWallet,
    }))
    expect(administratorLinks).toContainEqual(expect.objectContaining({
      label: 'Quotations & payments',
      to: `${paths.portalOperations}?section=finance`,
    }))
    expect(restrictedAdministratorLinks).not.toContainEqual(expect.objectContaining({ label: 'Chema Wallet' }))
    expect(restrictedAdministratorLinks).not.toContainEqual(expect.objectContaining({ label: 'Quotations & payments' }))
    expect(providerLinks).not.toContainEqual(expect.objectContaining({ label: 'Chema Wallet' }))
    expect(staffLinks).toContainEqual(expect.objectContaining({
      label: 'Funeral cases',
      to: `${paths.portalOperations}?section=cases`,
    }))
    expect(staffLinks).not.toContainEqual(expect.objectContaining({ label: 'Chema Wallet' }))
    expect(staffLinks).not.toContainEqual(expect.objectContaining({ label: 'Users and roles' }))
  })

  it.each([
    ['?section=cases', '?section=cases', 'Funeral cases'],
    ['?section=cases&type=cash-walk-in', '?section=cases', 'Funeral cases'],
    ['?section=audit', '?section=audit', 'Append-only activity history'],
    ['', '', 'At a glance'],
    ['?section=unknown', '', 'At a glance'],
  ])('matches the active link and content for %s', (search, activeSearch, heading) => {
    const page = renderOperations(search)
    const currentLinks = Array.from(page.matchAll(/<a\b(?=[^>]*aria-current="page")(?=[^>]*href="([^"]+)")/g), (match) => match[1])

    expect(currentLinks).toEqual([`${paths.portalOperations}${activeSearch}`])
    expect(page).toContain('class="account-nav__link account-nav__toggle" aria-expanded="true"')
    expect(page).toMatch(new RegExp(`<h2[^>]*>${heading}</h2>`))
  })

  it('keeps the extra modules and legacy cash walk-in filter accessible', () => {
    const page = renderOperations('?section=cases&type=cash-walk-in')

    for (const section of ['exhumations', 'tokens', 'wallet']) {
      expect(page).toContain(`href="${paths.portalOperations}?section=${section}"`)
    }
    expect(page).toContain(`href="${paths.portalTasks}"`)
    expect(page).toContain(`href="${paths.portalStaff}"`)
    expect(page).toContain(`href="${paths.portalFleet}"`)
    expect(page).toContain('<option value="cash-walk-in" selected="">Cash walk-ins</option>')
    expect(page).not.toContain('aria-label="Operations modules"')
  })
})

it('keeps the primary customer tabs visible and puts other destinations under More', () => {
  const page = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[paths.accountProfile]}>
        <AccountLayout />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const tabs = page.match(/<nav class="account-tabbar"[\s\S]*?<\/nav>/)?.[0]
  expect(tabs).toBeDefined()
  expect(tabs?.match(/class="account-tabbar__link"/g)).toHaveLength(4)
  expect(tabs).toMatch(/account-tabbar__toggle is-active" aria-expanded="false"/)
  expect(tabs).toMatch(/account-tabbar__more[^>]*hidden=""[\s\S]*href="\/account\/profile"/)
  const sidebar = page.match(/<nav[^>]*class="account-side__navigation"[\s\S]*?<\/nav>/)?.[0]
  const referralLink = /<a\b[^>]*href="https:\/\/staffaffiliate\.fidelitylife\.co\.zw\/"[^>]*target="_blank"[^>]*>[\s\S]*?Refer &amp; Earn[\s\S]*?<\/a>/
  expect(sidebar).toMatch(referralLink)
  expect(tabs).toMatch(referralLink)
  expect(page).toContain('aria-label="Sign out"')
})
