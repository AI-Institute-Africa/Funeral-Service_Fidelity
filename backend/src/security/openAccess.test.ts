import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import type { Express } from 'express'

type Endpoint = { method: string; path: string }

/** Lists every route mounted on the app, with the mount prefix of each router in front of it. */
function listEndpoints(app: Express): Endpoint[] {
  const out = new Set<string>()
  // Express 4 keeps a router's mount path only as a regular expression, e.g. /^\/api\/?(?=\/|$)/i.
  const prefixOf = (layer: { regexp: RegExp }) =>
    layer.regexp.source
      .replace('^', '')
      .replace('\\/?(?=\\/|$)', '')
      .split('\\/')
      .join('/')
  const walk = (stack: any[], prefix: string) => {
    for (const layer of stack) {
      if (layer.route) {
        const paths: string[] = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]
        for (const routePath of paths) {
          for (const method of Object.keys(layer.route.methods)) {
            out.add(`${method.toUpperCase()} ${`${prefix}${routePath}`.replace(/:[A-Za-z]+/g, 'x')}`)
          }
        }
      } else if (layer.name === 'router' && layer.handle?.stack) {
        walk(layer.handle.stack, prefix + prefixOf(layer))
      }
    }
  }
  walk((app as any)._router.stack, '')
  return [...out].map((entry) => {
    const [method, path] = entry.split(' ')
    return { method, path }
  })
}

/** Routes that are intentionally open to a visitor who is not signed in. Anything else must demand a session. */
const PUBLIC = new Set([
  'GET /',
  'GET /api/health',
  'POST /api/otp', 'POST /api/signin', 'POST /api/signup', 'POST /api/signout',
  'POST /api/auth/otp', 'POST /api/auth/signin', 'POST /api/auth/signup', 'POST /api/auth/signout',
  'GET /api/memorials/x', 'GET /api/memorials/x/tributes', 'POST /api/memorials/x/tributes', 'POST /api/memorials/x/offerings',
  'POST /api/assistant/chat',
  // Consent capture: the person verifies their own number by one-time code before anything is stored.
  'GET /api/consent/notice', 'GET /api/consent/invite/x', 'POST /api/consent/verify/start', 'POST /api/consent/verify/confirm', 'POST /api/consent/unsubscribe',
  // Second step of staff sign-in: reached with a challenge token from the one-time-code step, not a session.
  'POST /api/auth/mfa/enrol/start', 'POST /api/auth/mfa/enrol/confirm', 'POST /api/auth/mfa/verify',
  'POST /api/mfa/enrol/start', 'POST /api/mfa/enrol/confirm', 'POST /api/mfa/verify',
  // After-funeral feedback: families have no account, so the signed link in the request body is the credential.
  'POST /api/funeral-surveys/access', 'POST /api/funeral-surveys/responses',
  // The public product catalogue. Orders (/me/orders) need a session and are covered by the walk.
  'GET /api/marketplace/items', 'GET /api/marketplace/items/x',
])

test('every route that is not explicitly public refuses a request with no session', async (t) => {
  const { createApp } = await import('../app')
  const app = await createApp()
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')

  const endpoints = listEndpoints(app)
  assert.ok(endpoints.length > 40, `expected to find the mounted routes, found ${endpoints.length}`)

  const open: string[] = []
  for (const { method, path } of endpoints) {
    if (PUBLIC.has(`${method} ${path}`)) continue
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
    })
    if (res.status !== 401) open.push(`${method} ${path} -> ${res.status}`)
  }
  assert.deepEqual(open, [], `these routes answered without a session:\n${open.join('\n')}`)
})

test('the public feedback routes refuse a link that was not signed by this server', async (t) => {
  const { createApp } = await import('../app')
  const server = (await createApp()).listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const post = (path: string, body: unknown) => fetch(`http://127.0.0.1:${address.port}/api/funeral-surveys/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  const id = 'c0a80123-4567-4890-8123-456789abc001'
  for (const token of ['', id, `${id}.${'a'.repeat(43)}`]) {
    assert.equal((await post('access', { token })).status, 404, `access with ${token || 'no token'}`)
    const response = await post('responses', { token, submissionId: id, overall: 5 })
    assert.equal(response.status, 404, `response with ${token || 'no token'}`)
  }
})

test('a missing or weak JWT_SECRET stops the server from starting', async () => {
  const { spawnSync } = await import('node:child_process')
  const run = (secret: string | undefined) => spawnSync(
    process.execPath,
    ['--import', 'tsx', '-e', "import('./src/config/env.ts').then(() => console.log('started'))"],
    { cwd: process.cwd(), env: { ...process.env, JWT_SECRET: secret, NODE_ENV: 'development' } as NodeJS.ProcessEnv, encoding: 'utf8' },
  )
  assert.notEqual(run(undefined).status, 0)
  assert.notEqual(run('development-secret-change-me').status, 0)
  assert.equal(run('x'.repeat(40)).status, 0)
})
