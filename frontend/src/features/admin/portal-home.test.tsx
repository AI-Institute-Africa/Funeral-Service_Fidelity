import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { paths } from '@/config/routes'
import { portalNav } from '@/config/site'
import type { Access } from '@/features/auth/access'
import PortalHome from './PortalHome'

const state = vi.hoisted(() => ({ access: undefined as unknown as Access, isLoading: false }))

vi.mock('react-router-dom', () => ({ Navigate: ({ to }: { to: string }) => <p>redirect:{to}</p> }))
vi.mock('./OverviewPage', () => ({ default: () => <p>overview</p> }))
vi.mock('@/features/auth', () => ({ useAccess: () => ({ access: state.access, isLoading: state.isLoading }) }))

const withCases = (...letters: string[]): Access => ({
  assignments: [],
  permissions: letters.map((cases) => ({ role: 'TEST', branchId: null, modules: { cases } })),
})

function render(access: Access, isLoading = false) {
  Object.assign(state, { access, isLoading })
  return renderToStaticMarkup(<PortalHome />)
}

const links = (access: Access) => portalNav('admin', undefined, access).map((item) => ('to' in item ? item.to : item.label))

describe('portal home', () => {
  it('sends a driver straight to My tasks and drops the Overview link', () => {
    expect(render(withCases('O'))).toContain(`redirect:${paths.portalTasks}`)
    expect(links(withCases('O'))).not.toContain(paths.provider)
  })

  // 'O' with 'L' is a driver who also holds a role that may read the overview.
  it.each([['VE'], ['L'], ['D'], ['O', 'L']])('keeps the overview for case access %s', (...letters) => {
    expect(render(withCases(...letters))).toContain('overview')
    expect(links(withCases(...letters))).toContain(paths.provider)
  })

  it('leaves staff with no role where they were', () => {
    expect(render(withCases())).toContain('overview')
    expect(links(withCases())).toContain(paths.provider)
  })

  it('shows neither page until the roles have loaded', () => {
    const page = render(withCases(), true)
    expect(page).not.toContain('overview')
    expect(page).not.toContain('redirect:')
  })
})
