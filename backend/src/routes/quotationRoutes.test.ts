import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { PrismaClient } from '@prisma/client'
import express from 'express'

test('quotation creation prices active catalogue lines on the server and is retry-safe', async (t) => {
  const caseRecord = {
    id: 'case-quotation-test',
    reference: 'CASE-CASH-TEST',
    branchId: null,
    updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    quotes: [] as Array<Record<string, unknown>>,
    demo: false,
  }
  const catalogue = [
    { id: 'casket', name: 'Casket', category: 'Coffins', unit: 'each', price: 250, currency: 'USD', active: true },
    { id: 'unpriced', name: 'Unpriced service', category: 'Services', unit: 'service', price: null, currency: 'USD', active: true },
  ]
  const auditRows: Array<Record<string, unknown>> = []

  globalThis.__fidelityPrisma = {
    operationCase: {
      findUnique: async () => caseRecord,
    },
    operationCatalogueItem: {
      findMany: async ({ where }: { where: { id: { in: string[] }; active: boolean } }) =>
        catalogue.filter((item) => where.id.in.includes(item.id) && item.active),
    },
    async $transaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        operationCase: {
          updateMany: async ({ where, data }: { where: { id: string; updatedAt: Date }; data: { quotes: Array<Record<string, unknown>> } }) => {
            if (where.id !== caseRecord.id || where.updatedAt.getTime() !== caseRecord.updatedAt.getTime()) return { count: 0 }
            caseRecord.quotes = data.quotes
            caseRecord.updatedAt = new Date('2026-12-10T10:01:00.000Z')
            return { count: 1 }
          },
          findUnique: async () => caseRecord,
        },
        operationAuditEntry: {
          create: async ({ data }: { data: Record<string, unknown> }) => { auditRows.push(data) },
        },
      }
      return work(tx)
    },
  } as unknown as PrismaClient

  const { createOperationsRouter } = await import('./operationsRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = {
      userId: 'test-admin',
      role: 'ADMIN',
      sid: 's1',
      mfa: true,
      phoneNumber: '+263770000001',
      assignments: [{ role: 'BRANCH_MANAGER', branchId: null }],
    }
    next()
  })
  app.use('/admin', createOperationsRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = `http://127.0.0.1:${address.port}/admin/operations/cases/${caseRecord.id}/quotes`
  const requestId = 'c5b9e301-2e6f-4e31-b488-a359a319c807'
  const submit = (body: Record<string, unknown>) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  const invalidQuantity = await submit({ requestId, lines: [{ catalogueItemId: 'casket', quantity: 1.5 }] })
  assert.equal(invalidQuantity.status, 422)
  assert.equal(caseRecord.quotes.length, 0)

  const unpricedItem = await submit({ requestId, lines: [{ catalogueItemId: 'unpriced', quantity: 1 }] })
  assert.equal(unpricedItem.status, 422)
  assert.equal(caseRecord.quotes.length, 0)

  const created = await submit({
    requestId,
    lines: [{ catalogueItemId: 'casket', quantity: 2, unitPrice: 0, amount: 0 }],
    notes: 'Quotation form request',
  })
  assert.equal(created.status, 201)
  const result = await created.json() as { quote: { id: string; status: string; reference: string; lines: Array<{ quantity: number; unitPrice: number; amount: number }>; currency: string } }
  assert.equal(result.quote.reference, 'QUOTE-0001')
  assert.equal(result.quote.currency, 'USD')
  assert.deepEqual(result.quote.lines.map(({ quantity, unitPrice, amount }) => ({ quantity, unitPrice, amount })), [
    { quantity: 2, unitPrice: 250, amount: 500 },
  ])
  assert.equal(auditRows.length, 1)

  const retry = await submit({
    requestId,
    lines: [{ catalogueItemId: 'casket', quantity: 2 }],
    notes: 'Quotation form request',
  })
  assert.equal(retry.status, 200)
  assert.equal(caseRecord.quotes.length, 1)
  assert.equal(auditRows.length, 1)

  const quote = result.quote
  const route = `http://127.0.0.1:${address.port}/admin/operations/cases/${caseRecord.id}/quotes/${quote.id}`
  const changeStatus = (status: string) => fetch(route, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  })
  assert.equal((await changeStatus('accepted')).status, 422, 'draft quotations must be issued before acceptance')
  assert.equal((await changeStatus('issued')).status, 200)
  assert.equal((await changeStatus('accepted')).status, 200)

  const forgedUpdate = await fetch(`http://127.0.0.1:${address.port}/admin/operations/cases/${caseRecord.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quotes: [{ ...caseRecord.quotes[0], lines: [{ ...quote.lines[0], amount: 0 }] }],
    }),
  })
  assert.equal(forgedUpdate.status, 422, 'case edits cannot alter the server-priced quote snapshot')

  const invoiceResponse = await fetch(`${route}/invoice`, { method: 'POST' })
  assert.equal(invoiceResponse.status, 201)
  const invoice = await invoiceResponse.json() as { quote: { invoiceReference: string; lines: Array<{ amount: number }> } }
  assert.equal(invoice.quote.invoiceReference, 'INV-0001')
  assert.equal(invoice.quote.lines[0].amount, 500)
  assert.equal(auditRows.length, 4)

  const invoiceRetry = await fetch(`${route}/invoice`, { method: 'POST' })
  assert.equal(invoiceRetry.status, 200)
  assert.equal(auditRows.length, 4)
})
