import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import express from 'express'

test('an order only moves to its next legal status', async (t) => {
  // The order store writes under the working directory, so use a throwaway one.
  const original = process.cwd()
  const scratch = mkdtempSync(path.join(tmpdir(), 'orders-'))
  process.chdir(scratch)
  t.after(() => {
    process.chdir(original)
    rmSync(scratch, { recursive: true, force: true })
  })

  const { createOperationsRouter } = await import('./operationsRoutes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.sessionUser = { userId: 'finance', role: 'ADMIN', sid: 'sid', phoneNumber: null, mfa: true, assignments: [{ role: 'FINANCE', branchId: null }] }
    next()
  })
  app.use('/api/admin', createOperationsRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}/api/admin/orders`

  type Order = { id: string; status: string; actions: string[]; events: unknown[] }
  const list = async () => await (await fetch(base)).json() as Order[]
  const find = async (id: string) => (await list()).find((order) => order.id === id)!
  const move = (id: string, status: unknown) => fetch(`${base}/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  })

  // The seeded orders: ORD-101 is paid, ORD-102 is in progress.
  assert.deepEqual((await find('ORD-101')).actions, ['confirmed', 'cancelled'])
  assert.deepEqual((await find('ORD-102')).actions, ['delivered', 'cancelled'])

  const before = await find('ORD-101')
  for (const status of [undefined, '', 'shipped', 'toString', 7]) {
    assert.equal((await move('ORD-101', status)).status, 422, `unknown status ${String(status)}`)
  }
  for (const status of ['paid', 'in_progress', 'delivered', 'closed', 'awaiting_payment']) {
    assert.equal((await move('ORD-101', status)).status, 409, `paid -> ${status}`)
  }
  assert.deepEqual(await find('ORD-101'), before, 'a refused change must leave the order as it was')
  assert.equal((await move('missing', 'confirmed')).status, 404)

  for (const [status, actions] of [
    ['confirmed', ['in_progress', 'cancelled']],
    ['in_progress', ['delivered', 'cancelled']],
    ['delivered', []],
  ] as const) {
    const res = await move('ORD-101', status)
    assert.equal(res.status, 200, `move to ${status}`)
    assert.deepEqual((await res.json() as Order).actions, actions)
  }
  assert.equal((await move('ORD-101', 'closed')).status, 409, 'a delivered order is finished')
  assert.equal((await move('ORD-101', 'cancelled')).status, 409, 'a delivered order cannot be cancelled')

  assert.equal((await move('ORD-102', 'cancelled')).status, 200)
  assert.equal((await move('ORD-102', 'delivered')).status, 409, 'a cancelled order stays cancelled')
})
