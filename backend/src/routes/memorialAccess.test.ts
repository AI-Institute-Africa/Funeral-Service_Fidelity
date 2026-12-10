import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'

test('memorials are private to their owner until published', async (t) => {
  const { createMemorialRouter } = await import('./memorialRoutes')

  let viewer: string | undefined
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    if (viewer) req.sessionUser = { userId: viewer, role: 'CUSTOMER', sid: 'sid', phoneNumber: null, mfa: false, assignments: [] }
    next()
  })
  app.use(createMemorialRouter())

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')

  const call = async (as: string | undefined, method: string, path: string, body?: unknown) => {
    viewer = as
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: (await res.json()) as any }
  }

  const created = (await call('owner', 'POST', '/me/memorials', { name: 'Private Person' })).data

  assert.deepEqual((await call('owner', 'GET', '/me/memorials')).data.map((m: { id: string }) => m.id), [created.id])
  assert.deepEqual((await call('stranger', 'GET', '/me/memorials')).data, [])

  assert.equal((await call('owner', 'GET', `/me/memorials/${created.id}`)).status, 200)
  assert.equal((await call('stranger', 'GET', `/me/memorials/${created.id}`)).status, 404)
  // An unknown id is not created for whoever asks.
  assert.equal((await call('stranger', 'GET', '/me/memorials/m-unknown')).status, 404)
  assert.deepEqual((await call('stranger', 'GET', '/me/memorials')).data, [])

  assert.equal((await call('owner', 'GET', `/memorials/${created.slug}`)).status, 200)
  assert.equal((await call('stranger', 'GET', `/memorials/${created.slug}`)).status, 404)
  assert.equal((await call(undefined, 'GET', `/memorials/${created.slug}`)).status, 404)

  await call('owner', 'PATCH', `/me/memorials/${created.id}`, { published: true })
  assert.equal((await call(undefined, 'GET', `/memorials/${created.slug}`)).status, 200)
  assert.equal((await call('stranger', 'GET', `/me/memorials/${created.id}`)).status, 404)
})
