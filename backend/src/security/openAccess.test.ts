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
  // The public product catalogue. Orders (/me/orders) need a session and are covered by the walk.
  'GET /api/marketplace/items', 'GET /api/marketplace/items/x',
  // Survey links are public only through short-lived signed tokens; administrators need a session to review results.
  'POST /api/funeral-surveys/access', 'POST /api/funeral-surveys/responses',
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

test('a missing or weak JWT_SECRET stops the server from starting', async () => {
  const { spawnSync } = await import('node:child_process')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const isolatedCwd = await mkdtemp(resolve(tmpdir(), 'fidelity-env-test-'))
  const envModule = pathToFileURL(resolve(process.cwd(), 'src/config/env.ts')).href
  const run = (secret: string | undefined) => {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'development',
      DOTENV_CONFIG_PATH: resolve(isolatedCwd, 'missing.env'),
    }
    childEnv.JWT_SECRET = secret ?? ''
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', '-e', `import(${JSON.stringify(envModule)}).then(() => console.log('started')).catch((error) => { console.error(error); process.exitCode = 1 })`],
      { cwd: process.cwd(), env: childEnv, encoding: 'utf8' },
    )
  }
  try {
    assert.notEqual(run(undefined).status, 0)
    assert.notEqual(run('development-secret-change-me').status, 0)
    assert.equal(run('x'.repeat(40)).status, 0)
  } finally {
    await rm(isolatedCwd, { recursive: true, force: true })
  }
})
