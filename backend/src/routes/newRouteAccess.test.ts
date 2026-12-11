import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'
import { STAFF_ROLES, type StaffRoleName } from '../access/permissions'

const ID = 'c0a80123-4567-4890-8123-456789abc001'
const VEHICLE = 'c0a80123-4567-4890-8123-456789abc002'
const EQUIPMENT = 'c0a80123-4567-4890-8123-456789abc003'
const BRANCH_A = 'c0a80123-4567-4890-8123-456789abc00a'
const BRANCH_B = 'c0a80123-4567-4890-8123-456789abc00b'

type Assignment = { role: string; branchId: string | null }

/** Records every write, so a refused request can be shown to have changed nothing. */
const writes: string[] = []

const model = (name: string) => new Proxy({}, {
  get: (_target, method: string) => async (args?: { where?: { id?: string }; data?: Record<string, unknown> }) => {
    if (/^(create|update|upsert|delete)/.test(method)) {
      writes.push(`${name}.${method}`)
      if (name === 'funeralCaseTask' && method === 'create') {
        const data = args?.data ?? {}
        const now = new Date()
        return {
          ...data,
          dueAt: data.dueAt ?? null,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
          assignee: { id: data.assignedToUserId, phoneNumber: null, adminProfile: null },
          case: { id: data.caseId, reference: 'CASE-1', whatsappConsentAt: null, whatsappGroup: null },
          updates: [{
            id: 'update-1',
            status: 'ASSIGNED',
            source: 'ADMIN',
            note: 'Task assigned.',
            createdAt: now,
            actor: null,
          }],
        }
      }
      return { id: ID }
    }
    if (method === 'findMany') return []
    if (method === 'aggregate') return { _sum: {}, _max: {} }
    if (name === 'funeralAsset' && args?.where?.id === VEHICLE) return { id: VEHICLE, category: 'Vehicle' }
    if (name === 'funeralAsset' && args?.where?.id === EQUIPMENT) return { id: EQUIPMENT, category: 'Equipment' }
    // The task service confirms the creator and assignee are active staff.
    if (name === 'user') return { id: ID }
    if (name === 'funeralCase') return { id: ID, branchId: BRANCH_A, status: 'ASSIGNED', reference: 'CASE-1' }
    return null
  },
})
const client: unknown = new Proxy({}, {
  get: (_target, name: string) => {
    if (name === '$transaction') return async (run: (tx: unknown) => Promise<unknown>) => run(client)
    if (name === '$queryRaw') return async () => []
    return model(name)
  },
})

async function startApp(t: import('node:test').TestContext) {
  const previous = globalThis.__fidelityPrisma
  globalThis.__fidelityPrisma = client as PrismaClient
  t.after(() => { globalThis.__fidelityPrisma = previous })

  const { createStaffRouter } = await import('./staffRoutes')
  const { createResourceRouter } = await import('./resourceRoutes')
  const { createFuneralTaskRouter } = await import('./funeralTaskRoutes')

  let assignments: Assignment[] = []
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: ID, role: 'ADMIN', sid: 'sid', phoneNumber: null, mfa: true, assignments }
    next()
  })
  app.use(createFuneralTaskRouter())
  app.use(createResourceRouter())
  app.use('/admin/staff', createStaffRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')

  return async (who: Assignment[], method: string, path: string, body?: unknown) => {
    assignments = who
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })
    await res.arrayBuffer()
    return res.status
  }
}

const everywhere = (role: StaffRoleName): Assignment[] => [{ role, branchId: null }]

const asset = (category: string) => ({ assetCode: 'AS-1', name: 'Asset', category })
const goods = (target: { assetId: string } | { inventoryItemId: string }) => ({
  receivedAt: '2026-12-08', goodsReceived: 'Goods', supplier: 'Supplier', quantity: 1,
  purchaseOrder: 'PO-1', receiver: 'Receiver', checker: 'Checker', ...target,
})
const maintenance = { description: 'Service', scheduledAt: '2026-12-08' }
const custody = { custodian: 'Someone', issueDate: '2026-12-08' }
const document = { documentType: 'Licence', title: 'Disc' }
const task = { assignedStaffUserId: ID, title: 'Collect flowers' }
const allocation = { driverName: '', vehicleAssetId: null, coffinInventoryItemId: null }

const ADMIN_VIEW: StaffRoleName[] = ['SUPER_ADMIN', 'PRIVACY_OFFICER']
const ADMIN_EDIT: StaffRoleName[] = ['SUPER_ADMIN']
const REGISTER_READ: StaffRoleName[] = ['BRANCH_MANAGER', 'FUNERAL_OPERATIONS', 'FUNERAL_DIRECTOR', 'FLEET_MANAGER', 'STORES_CLERK', 'FINANCE']
const FLEET_EDIT: StaffRoleName[] = ['FLEET_MANAGER']
const STOCK_EDIT: StaffRoleName[] = ['STORES_CLERK']
const CASE_EDIT: StaffRoleName[] = ['BRANCH_MANAGER', 'FUNERAL_OPERATIONS', 'FUNERAL_DIRECTOR']
const CASE_READ: StaffRoleName[] = [...CASE_EDIT, 'STREAMING_OPERATOR', 'FLEET_MANAGER', 'STORES_CLERK', 'CUSTOMER_SERVICE']

const RULES: Array<[method: string, path: string, body: unknown, allowed: StaffRoleName[]]> = [
  ['GET', '/admin/staff', undefined, ADMIN_VIEW],
  ['POST', '/admin/staff', {}, ADMIN_EDIT],
  ['PATCH', `/admin/staff/${ID}`, { isActive: false }, ADMIN_EDIT],
  ['GET', '/admin/resources', undefined, REGISTER_READ],
  ['POST', '/admin/resources/assets', asset('Vehicle'), FLEET_EDIT],
  // A padded category is trimmed before it is saved, so it must be judged as a vehicle too.
  ['POST', '/admin/resources/assets', asset('  Vehicle  '), FLEET_EDIT],
  ['POST', '/admin/resources/assets', asset('Equipment'), STOCK_EDIT],
  ['PATCH', `/admin/resources/assets/${VEHICLE}`, { name: 'Renamed' }, FLEET_EDIT],
  ['PATCH', `/admin/resources/assets/${EQUIPMENT}`, { name: 'Renamed' }, STOCK_EDIT],
  // Moving an asset between categories needs both permissions, which no single role holds.
  ['PATCH', `/admin/resources/assets/${VEHICLE}`, { category: 'Equipment' }, []],
  ['PATCH', `/admin/resources/assets/${EQUIPMENT}`, { category: 'Vehicle' }, []],
  ['POST', `/admin/resources/assets/${VEHICLE}/documents`, document, FLEET_EDIT],
  ['POST', `/admin/resources/assets/${EQUIPMENT}/documents`, document, STOCK_EDIT],
  ['POST', `/admin/resources/assets/${VEHICLE}/maintenance`, maintenance, FLEET_EDIT],
  ['POST', `/admin/resources/assets/${EQUIPMENT}/maintenance`, maintenance, STOCK_EDIT],
  ['POST', `/admin/resources/assets/${VEHICLE}/custody`, custody, FLEET_EDIT],
  ['POST', `/admin/resources/assets/${EQUIPMENT}/custody`, custody, STOCK_EDIT],
  ['POST', '/admin/resources/goods-received', goods({ assetId: VEHICLE }), FLEET_EDIT],
  ['POST', '/admin/resources/goods-received', goods({ assetId: EQUIPMENT }), STOCK_EDIT],
  ['POST', '/admin/resources/goods-received', goods({ inventoryItemId: ID }), STOCK_EDIT],
  ['POST', '/admin/resources/inventory', {}, STOCK_EDIT],
  ['PATCH', `/admin/resources/inventory/${ID}`, {}, STOCK_EDIT],
  ['POST', '/admin/resources/issues', {}, STOCK_EDIT],
  ['POST', `/admin/resources/inventory/${ID}/adjustments`, {}, STOCK_EDIT],
  ['GET', `/admin/funeral-cases/${ID}/resources`, undefined, CASE_READ],
  ['PUT', `/admin/funeral-cases/${ID}/resources`, allocation, CASE_EDIT],
  ['POST', `/admin/funeral-cases/${ID}/tasks`, task, CASE_EDIT],
]

test('each new staff, resource and task route admits only the roles in the permissions matrix', async (t) => {
  const call = await startApp(t)
  for (const [method, path, body, allowed] of RULES) {
    const label = `${method} ${path} ${JSON.stringify(body) ?? ''}`
    writes.length = 0
    assert.equal(await call([], method, path, body), 403, `staff with no role: ${label}`)
    for (const role of STAFF_ROLES.filter((name) => !allowed.includes(name))) {
      assert.equal(await call(everywhere(role), method, path, body), 403, `${role} must be refused: ${label}`)
    }
    assert.deepEqual(writes, [], `a refused request wrote to the database: ${label}`)
    for (const role of allowed) {
      // Validation or the stand-in database may still reject the request; only the permission check is under test.
      assert.notEqual(await call(everywhere(role), method, path, body), 403, `${role} must be allowed: ${label}`)
    }
  }
})

test('case tasks and case resources are limited to the staff member’s own branches', async (t) => {
  const call = await startApp(t)
  const director = (branchId: string): Assignment[] => [{ role: 'FUNERAL_DIRECTOR', branchId }]
  const routes: Array<[string, string, unknown]> = [
    ['GET', `/admin/funeral-cases/${ID}/resources`, undefined],
    ['PUT', `/admin/funeral-cases/${ID}/resources`, allocation],
    ['POST', `/admin/funeral-cases/${ID}/tasks`, task],
  ]
  // The stand-in case belongs to branch A.
  for (const [method, path, body] of routes) {
    writes.length = 0
    assert.equal(await call(director(BRANCH_B), method, path, body), 404, `other branch: ${method} ${path}`)
    assert.deepEqual(writes, [])
    assert.notEqual(await call(director(BRANCH_A), method, path, body), 404, `own branch: ${method} ${path}`)
  }
})
