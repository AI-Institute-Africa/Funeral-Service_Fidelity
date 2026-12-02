/**
 * Role x module permission matrix from CR-001 section "CR-00 Permissions matrix".
 * Deny by default: a role has nothing in a module unless a letter is listed here.
 *
 * V view, E create and edit, A approve, R request only, L limited fields only,
 * O own or assigned records only, K consented contacts only (inside the system), D dashboards and totals only.
 */
export const STAFF_ROLES = [
  'SUPER_ADMIN', 'BRANCH_MANAGER', 'FUNERAL_OPERATIONS', 'FUNERAL_DIRECTOR', 'STREAMING_OPERATOR',
  'FLEET_MANAGER', 'DRIVER', 'STORES_CLERK', 'FINANCE', 'MARKETING', 'CUSTOMER_SERVICE',
  'PRIVACY_OFFICER', 'MANAGEMENT_VIEWER',
] as const
export type StaffRoleName = (typeof STAFF_ROLES)[number]

export const MODULES = ['cases', 'stream', 'fleet', 'stock', 'contacts', 'consent', 'referral', 'finance', 'admin'] as const
export type ModuleName = (typeof MODULES)[number]

export type Action = 'view' | 'edit' | 'approve' | 'request' | 'limited' | 'own' | 'consented' | 'dashboard'

const MATRIX: Record<StaffRoleName, Partial<Record<ModuleName, string>>> = {
  SUPER_ADMIN:        { consent: 'V', admin: 'VEA' },
  BRANCH_MANAGER:     { cases: 'VEA', stream: 'V', fleet: 'VA', stock: 'VA', contacts: 'V', finance: 'V' },
  FUNERAL_OPERATIONS: { cases: 'VE', stream: 'V', fleet: 'R', stock: 'R', contacts: 'V' },
  FUNERAL_DIRECTOR:   { cases: 'VE', stream: 'V', fleet: 'R', stock: 'R', contacts: 'L' },
  STREAMING_OPERATOR: { cases: 'L', stream: 'VE' },
  FLEET_MANAGER:      { cases: 'L', fleet: 'VEA', stock: 'L', finance: 'L' },
  DRIVER:             { cases: 'O', fleet: 'O' },
  STORES_CLERK:       { cases: 'L', fleet: 'L', stock: 'VE' },
  FINANCE:            { fleet: 'V', stock: 'V', referral: 'A', finance: 'VEA' },
  MARKETING:          { contacts: 'K', consent: 'VE', referral: 'V' },
  CUSTOMER_SERVICE:   { cases: 'L', contacts: 'VE', consent: 'V', referral: 'V' },
  PRIVACY_OFFICER:    { contacts: 'V', consent: 'VEA', admin: 'V' },
  MANAGEMENT_VIEWER:  { cases: 'D', stream: 'D', fleet: 'D', stock: 'D', consent: 'D', referral: 'D', finance: 'D' },
}

const LETTER_ACTIONS: Record<string, Action[]> = {
  V: ['view', 'limited', 'dashboard'],
  E: ['edit'],
  A: ['approve'],
  R: ['request'],
  L: ['limited'],
  O: ['own'],
  K: ['consented'],
  D: ['dashboard'],
}

export function roleCan(role: StaffRoleName, module: ModuleName, action: Action): boolean {
  const letters = MATRIX[role]?.[module]
  if (!letters) return false
  return [...letters].some((letter) => LETTER_ACTIONS[letter]?.includes(action))
}

export function isStaffRole(value: string): value is StaffRoleName {
  return (STAFF_ROLES as readonly string[]).includes(value)
}

export function matrixFor(role: StaffRoleName) {
  return MATRIX[role] ?? {}
}
