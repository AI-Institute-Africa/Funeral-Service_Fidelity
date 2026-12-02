import { describe, expect, it } from 'vitest'
import { can, DEMO_ADMIN_ACCESS, NO_ACCESS, type Access } from './access'

const driver: Access = {
  assignments: [{ role: 'DRIVER', branchId: null }],
  permissions: [{ role: 'DRIVER', branchId: null, modules: { cases: 'O', fleet: 'O' } }],
}
const stores: Access = {
  assignments: [{ role: 'STORES_CLERK', branchId: null }],
  permissions: [{ role: 'STORES_CLERK', branchId: null, modules: { cases: 'L', fleet: 'L', stock: 'VE' } }],
}

describe('can', () => {
  it('denies everything while access is unknown or empty', () => {
    expect(can(undefined, 'cases', 'view')).toBe(false)
    expect(can(NO_ACCESS, 'cases', 'view', 'limited', 'dashboard')).toBe(false)
  })

  it('maps matrix letters to actions', () => {
    expect(can(stores, 'stock', 'edit')).toBe(true)
    expect(can(stores, 'cases', 'limited')).toBe(true)
    expect(can(stores, 'cases', 'view')).toBe(false)
    expect(can(stores, 'contacts', 'view', 'edit', 'limited')).toBe(false)
  })

  it('gives a driver only their own records', () => {
    expect(can(driver, 'cases', 'own')).toBe(true)
    expect(can(driver, 'cases', 'view', 'limited', 'edit')).toBe(false)
  })

  it('lets any one of several roles grant the action', () => {
    expect(can(DEMO_ADMIN_ACCESS, 'admin', 'edit')).toBe(true)
    expect(can(DEMO_ADMIN_ACCESS, 'cases', 'edit')).toBe(true)
  })
})
