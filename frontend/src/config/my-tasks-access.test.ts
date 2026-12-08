import { describe, expect, it } from 'vitest'
import { can, type Access } from '@/features/auth/access'
import { paths } from './routes'
import { myTasksPermission, portalNav } from './site'

const withCases = (letters: string): Access => ({
  assignments: [],
  permissions: [{ role: 'TEST', branchId: null, modules: { cases: letters } }],
})

const links = (access: Access) => portalNav('admin', undefined, access).map((item) => ('to' in item ? item.to : item.label))
const mayOpen = (access: Access) => can(access, myTasksPermission.module, ...myTasksPermission.actions)

describe('My tasks access', () => {
  it('lets a driver, who only has their own case work, see and open it', () => {
    const driver = withCases('O')
    expect(links(driver)).toContain(paths.portalTasks)
    expect(mayOpen(driver)).toBe(true)
    // Nothing else that needs wider case access comes with it.
    expect(links(driver)).not.toContain(paths.portalActivity)
    expect(links(driver)).not.toContain(paths.portalRequests)
  })

  it.each(['VE', 'L'])('keeps it for staff with %s case access', (letters) => {
    expect(links(withCases(letters))).toContain(paths.portalTasks)
    expect(mayOpen(withCases(letters))).toBe(true)
  })

  it('stays hidden from totals-only viewers and staff with no role', () => {
    for (const access of [withCases('D'), { assignments: [], permissions: [] }]) {
      expect(links(access)).not.toContain(paths.portalTasks)
      expect(mayOpen(access)).toBe(false)
    }
  })
})
