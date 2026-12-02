import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'

type SavedCase = { id: string; reference: string; caseType: string; status: string; updatedAt: Date }
type AuditReceipt = { id: string; entity: string; action: string; summary: string }

test('operations case registration and editing require committed database writes', async (t) => {
  const cases = new Map<string, SavedCase>()
  const auditReceipts = new Map<string, AuditReceipt>()
  let databaseAvailable = false
  let auditAvailable = false

  globalThis.__fidelityPrisma = {
    // No branches are set up: the signed-in user holds an all-branch role.
    branch: { findUnique: async () => null },
    operationCase: {
      count: async () => {
        if (!databaseAvailable) throw new Error('Database unavailable')
        return cases.size
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (!databaseAvailable) throw new Error('Database unavailable')
        return cases.get(where.id) ?? null
      },
    },
    operationAuditEntry: {
      findUnique: async ({ where }: { where: { id: string } }) => auditReceipts.get(where.id) ?? null,
    },
    async $transaction(write: (tx: unknown) => Promise<SavedCase>) {
      let receipt: AuditReceipt | undefined
      const saved = await write({
        operationCase: {
          create: async ({ data }: { data: SavedCase }) => ({ ...data, updatedAt: new Date('2026-01-01T10:00:00.000Z') }),
          update: async ({ where, data }: { where: { id: string; updatedAt: Date }; data: Partial<SavedCase> }) => {
            const current = cases.get(where.id)
            assert.ok(current)
            assert.deepEqual(where.updatedAt, current.updatedAt)
            return { ...current, ...data, updatedAt: new Date('2026-01-01T10:01:00.000Z') }
          },
        },
        operationAuditEntry: {
          create: async ({ data }: { data: AuditReceipt }) => {
            if (!auditAvailable) throw new Error('Audit write failed')
            receipt = data
          },
        },
      })
      cases.set(saved.id, saved)
      if (receipt) auditReceipts.set(receipt.id, receipt)
      return saved
    },
  } as unknown as PrismaClient

  const { createOperationsRouter } = await import('./operationsRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: 'test-admin', role: 'ADMIN', sid: 's1', mfa: true, phoneNumber: null, assignments: [{ role: 'BRANCH_MANAGER', branchId: null }] }
    next()
  })
  app.use('/admin', createOperationsRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = `http://127.0.0.1:${address.port}/admin/operations`
  const draft = {
    id: 'test-registration',
    caseType: 'policy-covered',
    customerName: 'Test customer',
    phone: '',
    deceasedName: 'Test record',
    dateOfDeath: '2026-01-01',
    serviceLocation: 'Test branch',
  }
  const submit = (body = draft) => fetch(`${url}/cases`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  assert.equal((await fetch(`${url}/state`)).status, 503)
  assert.equal((await submit()).status, 503)
  assert.equal(cases.size, 0)

  databaseAvailable = true
  assert.equal((await submit()).status, 503)
  assert.equal(cases.size, 0, 'a failed audit write rolls back registration')

  auditAvailable = true
  const confirmation = await submit()
  assert.equal(confirmation.status, 201)
  const saved = await confirmation.json() as SavedCase
  assert.equal(saved.caseType, 'policy-covered')
  assert.match(saved.reference, /^CASE-POLICY-/)

  const retry = await submit()
  assert.equal(retry.status, 200)
  const retried = await retry.json() as SavedCase
  assert.equal(retried.reference, saved.reference)
  assert.equal((await submit({ ...draft, deceasedName: 'Different record' })).status, 409)
  assert.equal(cases.size, 1)
  assert.equal(auditReceipts.size, 1)

  const edit = {
    status: 'ready',
    expectedUpdatedAt: cases.get(draft.id)?.updatedAt.toISOString(),
    auditId: 'audit-test-edit',
    auditAction: 'Changed case status',
    auditSummary: 'Marked ready for operations.',
  }
  const update = (body = edit) => fetch(`${url}/cases/${draft.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  databaseAvailable = false
  assert.equal((await update()).status, 503)
  databaseAvailable = true
  auditAvailable = false
  assert.equal((await update()).status, 503)
  assert.equal(cases.get(draft.id)?.status, 'new')

  auditAvailable = true
  assert.equal((await update()).status, 200)
  assert.equal(cases.get(draft.id)?.status, 'ready')
  assert.equal((await update()).status, 200, 'a lost response can be retried with the same edit ID')
  assert.equal((await update({ ...edit, auditId: 'other-edit', status: 'closed' })).status, 409)
  assert.equal(cases.get(draft.id)?.status, 'ready')
  assert.equal(auditReceipts.size, 2)
})
