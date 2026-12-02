import { env } from '@/lib/env'
import { del, get, post } from '@/lib/http'
import { mockResponse } from '@/lib/mock'

export const STAFF_ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super admin / system owner',
  BRANCH_MANAGER: 'Branch manager',
  FUNERAL_OPERATIONS: 'Funeral operations staff',
  FUNERAL_DIRECTOR: 'Funeral director / field coordinator',
  STREAMING_OPERATOR: 'Streaming operator',
  FLEET_MANAGER: 'Fleet manager',
  DRIVER: 'Driver',
  STORES_CLERK: 'Stores / inventory clerk',
  FINANCE: 'Finance / accounts',
  MARKETING: 'Marketing / communications',
  CUSTOMER_SERVICE: 'Customer service / claims',
  PRIVACY_OFFICER: 'Data protection officer / auditor',
  MANAGEMENT_VIEWER: 'Read-only management viewer',
}

export type Branch = { id: string; name: string }
export type RoleAssignment = { id: string; role: string; branchId: string | null }
export type StaffUser = {
  id: string
  name: string
  jobTitle: string | null
  /** Always masked: the app never receives a staff number in full. */
  phone: string
  isActive: boolean
  lastLoginAt: string | null
  roles: RoleAssignment[]
}
export type AuditEvent = {
  seq: string
  at: string
  actorId: string | null
  actorRole: string | null
  action: string
  entityType: string
  entityId: string | null
  reason: string | null
  detail: unknown
}
export type RevealEntity = 'operationCase' | 'funeralCase' | 'customer'

const MOCK_BRANCHES: Branch[] = [{ id: 'b-harare', name: 'Harare' }, { id: 'b-bulawayo', name: 'Bulawayo' }]
const MOCK_USERS: StaffUser[] = [
  { id: 'u-ndlovu-admin', name: 'Nomsa Ndlovu', jobTitle: 'Head of Funeral Operations', phone: '+263*******33', isActive: true, lastLoginAt: null, roles: [{ id: 'r1', role: 'SUPER_ADMIN', branchId: null }, { id: 'r2', role: 'BRANCH_MANAGER', branchId: null }] },
]

export const listBranches = (signal?: AbortSignal) =>
  env.useMock ? mockResponse(MOCK_BRANCHES, 200) : get<Branch[]>('/admin/branches', { signal })

export const listStaffUsers = (signal?: AbortSignal) =>
  env.useMock ? mockResponse(MOCK_USERS, 200) : get<StaffUser[]>('/admin/users', { signal })

export const grantRole = (userId: string, role: string, branchId: string | null) =>
  env.useMock ? mockResponse({ id: 'mock', role, branchId }, 200) : post<RoleAssignment>(`/admin/users/${encodeURIComponent(userId)}/roles`, { role, branchId })

export const revokeRole = (userId: string, assignmentId: string) =>
  env.useMock ? mockResponse(undefined, 200) : del(`/admin/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(assignmentId)}`)

export const createBranch = (name: string) =>
  env.useMock ? mockResponse({ id: `b-${name}`, name }, 200) : post<Branch>('/admin/branches', { name })

export const listAuditEvents = (before?: string, signal?: AbortSignal) =>
  env.useMock ? mockResponse<AuditEvent[]>([], 200) : get<AuditEvent[]>('/admin/audit-events', { query: { limit: 100, before }, signal })

export const verifyAuditChain = () =>
  env.useMock ? mockResponse({ intact: true, firstBrokenSeq: null as string | null }, 200) : get<{ intact: boolean; firstBrokenSeq: string | null }>('/admin/audit-events/verify')

/** Asks the server for the real number. The reason is saved in the audit log before the number is returned. */
export const revealPhone = (entity: RevealEntity, id: string, reason: string) =>
  env.useMock
    ? mockResponse({ field: 'phone' as const, value: '+263 77 200 0111' }, 300)
    : post<{ field: 'phone'; value: string }>('/admin/reveal', { entity, id, field: 'phone', reason })
