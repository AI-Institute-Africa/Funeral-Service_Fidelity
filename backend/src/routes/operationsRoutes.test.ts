import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'

type SavedCase = { id: string; reference: string; caseType: string }

test('operations case registration requires a committed database write', async (t) => {
  const cases = new Map<string, SavedCase>()
  let databaseAvailable = false
  let auditAvailable = false
  let auditEntries = 0

  globalThis.__fidelityPrisma = {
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
    async $transaction(write: (tx: unknown) => Promise<SavedCase>) {
      const saved = await write({
        operationCase: { create: async ({ data }: { data: SavedCase }) => data },
        operationAuditEntry: {
          create: async () => {
            if (!auditAvailable) throw new Error('Audit write failed')
            auditEntries += 1
          },
        },
      })
      cases.set(saved.id, saved)
      return saved
    },
  } as unknown as PrismaClient

  const { createOperationsRouter } = await import('./operationsRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: 'test-admin', role: 'ADMIN', phoneNumber: null }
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
  assert.equal(auditEntries, 1)
})
