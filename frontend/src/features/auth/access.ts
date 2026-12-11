/**
 * What the signed-in staff member may do. The server is the real gate (every request is checked there);
 * this only decides which screens and links to show, using the matrix the server sends from /admin/me/access.
 */
export type AccessModule = 'cases' | 'stream' | 'fleet' | 'stock' | 'contacts' | 'consent' | 'referral' | 'finance' | 'admin'
export type AccessAction = 'view' | 'edit' | 'approve' | 'request' | 'limited' | 'own' | 'consented' | 'dashboard'

export type Access = {
  assignments: Array<{ role: string; branchId: string | null }>
  permissions: Array<{ role: string; branchId: string | null; modules: Partial<Record<AccessModule, string>> }>
}

const LETTER_ACTIONS: Record<string, AccessAction[]> = {
  V: ['view', 'limited', 'dashboard'],
  E: ['edit'],
  A: ['approve'],
  R: ['request'],
  L: ['limited'],
  O: ['own'],
  K: ['consented'],
  D: ['dashboard'],
}

export const NO_ACCESS: Access = { assignments: [], permissions: [] }

export const DEMO_STAFF_ACCESS: Access = {
  assignments: [{ role: 'FUNERAL_OPERATIONS', branchId: 'b-harare' }],
  permissions: [{ role: 'FUNERAL_OPERATIONS', branchId: 'b-harare', modules: { cases: 'VEA', contacts: 'V', stream: 'V' } }],
}

/** True when any of the person's roles grants any of the listed actions in the module. */
export function can(access: Access | undefined, module: AccessModule, ...actions: AccessAction[]): boolean {
  if (!access) return false
  return access.permissions.some(({ modules }) => {
    const letters = modules[module]
    return !!letters && [...letters].some((letter) => LETTER_ACTIONS[letter]?.some((action) => actions.includes(action)))
  })
}

/** Mock mode has no server to ask, so the demo administrator holds every permission. */
export const DEMO_ADMIN_ACCESS: Access = {
  assignments: [{ role: 'SUPER_ADMIN', branchId: null }, { role: 'BRANCH_MANAGER', branchId: null }],
  permissions: [
    { role: 'SUPER_ADMIN', branchId: null, modules: { consent: 'V', admin: 'VEA' } },
    { role: 'BRANCH_MANAGER', branchId: null, modules: { cases: 'VEA', stream: 'V', fleet: 'VA', stock: 'VA', contacts: 'V', finance: 'V' } },
    { role: 'CUSTOMER_SERVICE', branchId: null, modules: { contacts: 'VE' } },
  ],
}
