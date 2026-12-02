import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { maskId, maskPhone } from './mask'
import { roleCan, STAFF_ROLES } from './permissions'

test('the permission matrix follows CR-00: deny by default, least privilege', () => {
  // Stores clerk: stock yes, personal data and consent no.
  assert.equal(roleCan('STORES_CLERK', 'stock', 'edit'), true)
  assert.equal(roleCan('STORES_CLERK', 'contacts', 'view'), false)
  assert.equal(roleCan('STORES_CLERK', 'consent', 'view'), false)
  assert.equal(roleCan('STORES_CLERK', 'cases', 'view'), false)
  // Driver: own trips only, nothing viewable in bulk.
  assert.equal(roleCan('DRIVER', 'cases', 'own'), true)
  assert.equal(roleCan('DRIVER', 'cases', 'view'), false)
  assert.equal(roleCan('DRIVER', 'contacts', 'limited'), false)
  // Super admin runs the system, not the cases or the money.
  assert.equal(roleCan('SUPER_ADMIN', 'admin', 'edit'), true)
  assert.equal(roleCan('SUPER_ADMIN', 'cases', 'view'), false)
  assert.equal(roleCan('SUPER_ADMIN', 'finance', 'view'), false)
  // Marketing reaches consented contacts only, cannot view the customer database.
  assert.equal(roleCan('MARKETING', 'contacts', 'consented'), true)
  assert.equal(roleCan('MARKETING', 'contacts', 'view'), false)
  // Management viewer sees dashboards, never records.
  assert.equal(roleCan('MANAGEMENT_VIEWER', 'cases', 'dashboard'), true)
  assert.equal(roleCan('MANAGEMENT_VIEWER', 'cases', 'view'), false)
  assert.equal(roleCan('MANAGEMENT_VIEWER', 'cases', 'limited'), false)
  // Only the super admin and the privacy officer read the audit log (admin:view).
  const readers = STAFF_ROLES.filter((role) => roleCan(role, 'admin', 'view'))
  assert.deepEqual([...readers].sort(), ['PRIVACY_OFFICER', 'SUPER_ADMIN'])
  // Nobody but the super admin can change roles.
  assert.deepEqual(STAFF_ROLES.filter((role) => roleCan(role, 'admin', 'edit')), ['SUPER_ADMIN'])
})

test('masking keeps only what is needed to recognise a value', () => {
  assert.equal(maskPhone('+263772000111'), '+263*******11')
  assert.equal(maskId('63-123456A12'), '*********A12')
  assert.equal(maskPhone(null), '')
})

type Row = Record<string, any>

// lib/prisma captures the client the first time it is imported, so one fake serves the whole file and each test resets its state.
const events: Row[] = []
const grants = new Map<string, Row>()
const cases: Row[] = []
let fakeInstalled = false

async function startApp(t: test.TestContext) {
  events.length = 0
  grants.clear()
  cases.length = 0
  cases.push(
    { id: 'c-harare', reference: 'CASE-1', phone: '+263772000111', customerName: 'A Family', branch: 'Harare', branchId: 'b-harare', createdAt: new Date(), updatedAt: new Date(), stages: [], checklist: [], documents: [], movements: [], quotes: [], payments: [], contributions: [], walletGoal: null, policyReference: 'P1' },
    { id: 'c-byo', reference: 'CASE-2', phone: '+263772000222', customerName: 'B Family', branch: 'Bulawayo', branchId: 'b-byo', createdAt: new Date(), updatedAt: new Date(), stages: [], checklist: [], documents: [], movements: [], quotes: [], payments: [], contributions: [], walletGoal: null, policyReference: 'P2' },
  )
  const tx: Row = {
    $executeRaw: async () => 0,
    auditEvent: {
      findFirst: async () => events.at(-1) ?? null,
      create: async ({ data }: { data: Row }) => { events.push({ seq: BigInt(events.length + 1), ...data }) },
      findMany: async ({ where }: { where: { seq?: { gt?: bigint } } }) => events.filter((e) => !where?.seq?.gt || e.seq > where.seq.gt).slice(0, 500),
    },
  }
  if (!fakeInstalled) globalThis.__fidelityPrisma = {
    ...tx,
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    branch: { findUnique: async ({ where }: { where: { name?: string; id?: string } }) => (where.name === 'Harare' ? { id: 'b-harare' } : where.name === 'Bulawayo' ? { id: 'b-byo' } : null) },
    operationCase: {
      count: async () => cases.length,
      findMany: async ({ where }: { where?: { branchId?: { in: string[] } } }) => cases.filter((c) => !where?.branchId || where.branchId.in.includes(c.branchId)),
      findUnique: async ({ where }: { where: { id: string } }) => cases.find((c) => c.id === where.id) ?? null,
    },
    funeralCase: { findMany: async () => [] },
    operationPolicy: { findMany: async () => [] },
    operationCatalogueItem: { findMany: async () => [] },
    operationExhumation: { findMany: async () => [] },
    operationTokenCharge: { findMany: async () => [] },
    operationAuditEntry: { findMany: async () => [] },
    user: { findUnique: async () => null },
    userRoleAssignment: {
      findFirst: async () => null,
      count: async () => 2,
      create: async ({ data }: { data: Row }) => { const row = { id: `g${grants.size + 1}`, ...data }; grants.set(row.id, row); return row },
    },
  } as never
  fakeInstalled = true

  const { createOperationsRouter } = await import('../routes/operationsRoutes')
  const { createAccessRouter } = await import('../routes/accessRoutes')
  const app = express()
  app.use(express.json())
  // The test signs in by header: "ROLE" or "ROLE:branchId".
  app.use((req, _res, next) => {
    const raw = req.header('x-test-roles')
    if (raw) {
      const assignments = raw.split(',').map((part) => {
        const [role, branchId] = part.split(':')
        return { role, branchId: branchId ?? null }
      })
      req.sessionUser = { userId: 'u1', role: 'ADMIN', sid: 's1', mfa: true, phoneNumber: '+263770000001', assignments }
    }
    next()
  })
  app.use('/admin', createAccessRouter())
  app.use('/admin', createOperationsRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const call = (path: string, roles?: string, init: RequestInit = {}) =>
    fetch(`http://127.0.0.1:${address.port}/admin${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(roles ? { 'x-test-roles': roles } : {}) },
    })
  return { call, events, cases }
}

test('roles decide what a signed-in staff member can reach', async (t) => {
  const { call } = await startApp(t)
  // Without any role an admin account reaches nothing (least privilege).
  assert.equal((await call('/operations/state', 'MANAGEMENT_VIEWER')).status, 200)
  assert.equal((await call('/operations/policies', 'DRIVER', { method: 'POST', body: '{}' })).status, 403)
  assert.equal((await call('/operations/state', 'DRIVER')).status, 403)
  assert.equal((await call('/orders', 'STORES_CLERK')).status, 403)
  assert.equal((await call('/customers', 'STORES_CLERK')).status, 403)
  assert.equal((await call('/audit-events', 'BRANCH_MANAGER')).status, 403)
  assert.equal((await call('/operations/reset', 'BRANCH_MANAGER', { method: 'POST' })).status, 403)
})

test('a branch manager sees and edits only their own branch', async (t) => {
  const { call } = await startApp(t)
  const state = await (await call('/operations/state', 'BRANCH_MANAGER:b-harare')).json() as { cases: Row[] }
  assert.deepEqual(state.cases.map((c) => c.reference), ['CASE-1'])
  // An all-branch role sees both.
  const all = await (await call('/operations/state', 'BRANCH_MANAGER')).json() as { cases: Row[] }
  assert.equal(all.cases.length, 2)
  // Editing a case in another branch looks like it does not exist.
  const edit = await call('/operations/cases/c-byo', 'BRANCH_MANAGER:b-harare', { method: 'PATCH', body: JSON.stringify({ priority: 'urgent' }) })
  assert.equal(edit.status, 404)
})

test('staff responses mask phone numbers and the dashboard role sees no case records', async (t) => {
  const { call } = await startApp(t)
  const state = await (await call('/operations/state', 'BRANCH_MANAGER')).json() as { cases: Row[] }
  assert.ok(state.cases.every((c) => String(c.phone).includes('*')), 'phone numbers must be masked')
  const viewer = await (await call('/operations/state', 'MANAGEMENT_VIEWER')).json() as { cases: Row[] }
  assert.deepEqual(viewer.cases, [])
  // Limited roles (fleet manager) see the programme, not the family or documents.
  const limited = await (await call('/operations/state', 'FLEET_MANAGER')).json() as { cases: Row[] }
  assert.equal(limited.cases.length, 2)
  assert.ok(limited.cases.every((c) => c.customerName === '' && c.phone === ''))
})

test('revealing a number needs a reason, is limited by branch, and is audited first', async (t) => {
  const { call, events } = await startApp(t)
  const reveal = (roles: string, id: string, reason: string) =>
    call('/reveal', roles, { method: 'POST', body: JSON.stringify({ entity: 'operationCase', id, field: 'phone', reason }) })

  assert.equal((await reveal('BRANCH_MANAGER', 'c-harare', 'short')).status, 422)
  assert.equal((await reveal('STORES_CLERK', 'c-harare', 'Needed to call the family')).status, 404)
  assert.equal((await reveal('BRANCH_MANAGER:b-harare', 'c-byo', 'Needed to call the family')).status, 404)
  assert.equal(events.length, 0, 'refused reveals must not be logged as reveals')

  const ok = await reveal('BRANCH_MANAGER:b-harare', 'c-harare', 'Needed to call the family')
  assert.equal(ok.status, 200)
  assert.equal(((await ok.json()) as { value: string }).value, '+263772000111')
  assert.equal(events.length, 1)
  assert.equal(events[0].action, 'reveal')
  assert.equal(events[0].reason, 'Needed to call the family')
})

test('a masked number sent back by the browser never overwrites the real one', async () => {
  const { maskPersonalData } = await import('./maskMiddleware')
  const req = { body: { phone: '+263*******11', customerName: 'X', customer: { phone: '+263*******11', email: 'a***@b.co' } } } as never as express.Request
  maskPersonalData(req, { json: () => undefined } as never as express.Response, () => undefined)
  assert.deepEqual(req.body, { customerName: 'X', customer: {} })
})

test('the audit chain detects any change to history', async (t) => {
  const { events, call } = await startApp(t)
  const { recordAudit, verifyAuditChain } = await import('../audit/audit')
  void call
  await recordAudit({ action: 'a', entityType: 'x' })
  await recordAudit({ action: 'b', entityType: 'x', reason: 'because' })
  await recordAudit({ action: 'c', entityType: 'x' })
  assert.equal(await verifyAuditChain(), null)
  events[1].reason = 'edited later'
  assert.equal(await verifyAuditChain(), 2n)
})

test('a masked number sent to a messaging route is swapped for the real one, or refused', async () => {
  const { resolveMaskedPhones } = await import('./resolveMasked')
  const { maskPhone: mask } = await import('./mask')
  ;(globalThis.__fidelityPrisma as never as Row).operationCase.findUnique = async ({ where }: { where: { reference: string } }) =>
    where.reference === 'CASE-1' ? { phone: '+263772000111' } : null
  ;(globalThis.__fidelityPrisma as never as Row).funeralCase.findUnique = async () => null
  ;(globalThis.__fidelityPrisma as never as Row).user.findMany = async () => []
  const body: Record<string, unknown> = { caseReference: 'CASE-1', familyPhone: mask('+263772000111') }
  assert.deepEqual(await resolveMaskedPhones(body), { ok: true })
  assert.equal(body.familyPhone, '+263772000111')
  const unknown: Record<string, unknown> = { caseReference: 'CASE-1', familyPhone: '+263**00' }
  assert.deepEqual(await resolveMaskedPhones(unknown), { ok: false, field: 'familyPhone' })
})
