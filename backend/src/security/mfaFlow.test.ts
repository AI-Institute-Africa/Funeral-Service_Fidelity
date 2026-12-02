import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { env } from '../config/env'

type Row = Record<string, any>

const users: Row[] = [{ id: 'staff-1', role: 'ADMIN', isActive: true, phoneNumber: '+263770000001', roleAssignments: [] }]
let mfaRows: Row[] = []
let recovery: Row[] = []
const sessions: Row[] = []
const events: Row[] = []

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, want]) => {
    if (key === 'OR') return (want as Row[]).some((alt) => matches(row, alt))
    if (want && typeof want === 'object' && 'lt' in want) return row[key] !== null && row[key] < want.lt
    if (want && typeof want === 'object' && 'not' in want) return row[key] !== want.not
    return row[key] === want
  })

const tx: Row = {
  $executeRaw: async () => 0,
  auditEvent: {
    findFirst: async () => events.at(-1) ?? null,
    create: async ({ data }: { data: Row }) => { events.push({ seq: BigInt(events.length + 1), ...data }) },
  },
}
globalThis.__fidelityPrisma = {
  ...tx,
  $transaction: async (arg: unknown) => (typeof arg === 'function' ? arg(tx) : Promise.all(arg as Promise<unknown>[])),
  user: {
    findUnique: async ({ where }: { where: { id: string } }) => users.find((u) => u.id === where.id) ?? null,
    update: async () => ({}),
  },
  staffMfa: {
    findUnique: async ({ where }: { where: { userId: string } }) => mfaRows.find((r) => r.userId === where.userId) ?? null,
    findFirst: async ({ where }: { where: Row }) => mfaRows.find((r) => matches(r, { userId: where.userId })) ?? null,
    upsert: async ({ where, create, update }: Row) => {
      const found = mfaRows.find((r) => r.userId === where.userId)
      if (found) return Object.assign(found, update)
      const row = { enabledAt: null, lastUsedStep: null, failedAttempts: 0, lockedUntil: null, ...create }
      mfaRows.push(row)
      return row
    },
    update: async ({ where, data }: Row) => {
      const row = mfaRows.find((r) => r.userId === where.userId)!
      for (const [k, v] of Object.entries(data)) {
        row[k] = v && typeof v === 'object' && 'increment' in (v as Row) ? row[k] + (v as Row).increment : v
      }
      return row
    },
    updateMany: async ({ where, data }: Row) => {
      const hit = mfaRows.filter((r) => matches(r, where))
      hit.forEach((r) => Object.assign(r, data))
      return { count: hit.length }
    },
    deleteMany: async () => ({ count: 0 }),
  },
  recoveryCode: {
    createMany: async ({ data }: { data: Row[] }) => { recovery.push(...data.map((d) => ({ usedAt: null, ...d }))) },
    deleteMany: async ({ where }: { where: Row }) => { recovery = recovery.filter((r) => r.userId !== where.userId); return { count: 0 } },
    updateMany: async ({ where, data }: Row) => {
      const hit = recovery.filter((r) => r.userId === where.userId && r.usedAt === null && r.codeHash === where.codeHash)
      hit.forEach((r) => Object.assign(r, data))
      return { count: hit.length }
    },
    count: async ({ where }: { where: Row }) => recovery.filter((r) => r.userId === where.userId && r.usedAt === null).length,
  },
  session: {
    create: async ({ data }: { data: Row }) => { const row = { id: `sid-${sessions.length + 1}`, createdAt: new Date(), lastSeenAt: new Date(), revokedAt: null, ...data }; sessions.push(row); return row },
    findUnique: async ({ where }: { where: { id: string } }) => sessions.find((s) => s.id === where.id) ?? null,
    update: async ({ where, data }: Row) => Object.assign(sessions.find((s) => s.id === where.id)!, data),
    updateMany: async ({ where, data }: Row) => {
      const hit = sessions.filter((s) => s.userId === where.userId && s.revokedAt === null)
      hit.forEach((s) => Object.assign(s, data))
      return { count: hit.length }
    },
  },
} as never

async function start(t: test.TestContext) {
  mfaRows = []
  recovery = []
  sessions.length = 0
  events.length = 0
  const { loadSessionUser, requireAdminSession, createStepToken } = await import('../middleware/session')
  const { createMfaRouter, MFA_CHALLENGE_PURPOSE } = await import('../routes/mfaRoutes')
  const app = express()
  app.use(express.json())
  app.use(loadSessionUser)
  app.use(createMfaRouter(async (id) => ({ id })))
  app.get('/ping', requireAdminSession, (_req, res) => { res.json({ ok: true }) })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`
  const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const ping = (cookie?: string) => fetch(`${base}/ping`, { headers: cookie ? { cookie } : {} })
  const challenge = () => createStepToken({ userId: 'staff-1' }, MFA_CHALLENGE_PURPOSE, 300)
  const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
  return { post, ping, challenge, cookieOf }
}

async function enrol(h: Awaited<ReturnType<typeof start>>) {
  const { totpAt, stepFor } = await import('./totp')
  const begun = await (await h.post('/mfa/enrol/start', { challenge: h.challenge() })).json() as { secret: string }
  const confirm = await h.post('/mfa/enrol/confirm', { challenge: h.challenge(), code: totpAt(begun.secret, stepFor(Date.now())) })
  return { secret: begun.secret, confirm }
}

test('staff enrol an authenticator, get recovery codes, and only then a working session', async (t) => {
  const h = await start(t)
  const bad = await h.post('/mfa/enrol/start', { challenge: 'not-a-challenge' })
  assert.equal(bad.status, 401)

  const { secret, confirm } = await enrol(h)
  assert.equal(confirm.status, 200)
  const body = await confirm.json() as { recoveryCodes: string[] }
  assert.equal(body.recoveryCodes.length, 10)
  assert.ok(!JSON.stringify(mfaRows).includes(secret), 'the secret must be stored encrypted')
  assert.ok(!JSON.stringify(recovery).includes(body.recoveryCodes[0]), 'recovery codes must be stored hashed')
  assert.equal((await h.ping(h.cookieOf(confirm))).status, 200)
  assert.ok(events.some((e) => e.action === 'auth.mfa.enrolled'))
})

test('a staff session that never passed the second step is refused, and so is an idle or revoked one', async (t) => {
  const h = await start(t)
  const { secret, confirm } = await enrol(h)
  void secret
  const cookie = h.cookieOf(confirm)
  assert.equal((await h.ping(cookie)).status, 200)

  // Same cookie, but the session row says the second step was never passed.
  sessions[0].mfa = false
  assert.equal((await h.ping(cookie)).status, 401)
  sessions[0].mfa = true
  assert.equal((await h.ping(cookie)).status, 200)

  // Idle for longer than the limit.
  sessions[0].lastSeenAt = new Date(Date.now() - (env.staffIdleMinutes + 1) * 60_000)
  assert.equal((await h.ping(cookie)).status, 401)
  sessions[0].lastSeenAt = new Date()

  // Revoked (sign-out, role change or lost phone).
  sessions[0].revokedAt = new Date()
  assert.equal((await h.ping(cookie)).status, 401)
})

test('a code cannot be used twice, wrong codes lock the account, and recovery codes work once', async (t) => {
  const h = await start(t)
  const { totpAt, stepFor } = await import('./totp')
  const { secret, confirm } = await enrol(h)
  const { recoveryCodes } = await confirm.json() as { recoveryCodes: string[] }
  const now = stepFor(Date.now())

  // The step used to enrol cannot be replayed to sign in.
  assert.equal((await h.post('/mfa/verify', { challenge: h.challenge(), code: totpAt(secret, now) })).status, 401)
  // The next step is fine.
  const next = await h.post('/mfa/verify', { challenge: h.challenge(), code: totpAt(secret, now + 1) })
  assert.equal(next.status, 200)
  assert.equal((await h.ping(h.cookieOf(next))).status, 200)

  // A recovery code signs in once.
  const first = await h.post('/mfa/verify', { challenge: h.challenge(), recoveryCode: recoveryCodes[0] })
  assert.equal(first.status, 200)
  assert.equal(((await first.json()) as { recoveryCodesLeft: number }).recoveryCodesLeft, 9)
  assert.equal((await h.post('/mfa/verify', { challenge: h.challenge(), recoveryCode: recoveryCodes[0] })).status, 401)

  // Five wrong codes lock the account for a while, even for a correct code.
  const statuses: number[] = []
  for (let i = 0; i < 5; i += 1) statuses.push((await h.post('/mfa/verify', { challenge: h.challenge(), code: '000000' })).status)
  assert.ok(statuses.includes(401) && statuses.includes(429), `expected wrong codes then a lock, got ${statuses}`)
  assert.equal((await h.post('/mfa/verify', { challenge: h.challenge(), code: totpAt(secret, now + 1) })).status, 429)
  assert.ok(events.some((e) => e.action === 'auth.mfa.locked'))
})
