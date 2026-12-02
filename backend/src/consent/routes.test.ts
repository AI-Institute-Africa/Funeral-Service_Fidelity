import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { MemoryConsentStore } from './memoryStore'

type Row = Record<string, any>

const PHONE = '+263771234567'
const otps = new Map<string, Row>()
const invites: Row[] = []
const requests: Row[] = []
const campaigns: Row[] = []
const events: Row[] = []
const notice = { version: 1, language: 'en', title: 'Notice', body: 'Body' }

const keyOf = (w: { phone: string; purpose: string }) => `${w.phone}|${w.purpose}`
const tx: Row = {
  $executeRaw: async () => 0,
  auditEvent: { findFirst: async () => events.at(-1) ?? null, create: async ({ data }: { data: Row }) => { events.push({ seq: BigInt(events.length + 1), ...data }) } },
}
globalThis.__fidelityPrisma = {
  ...tx,
  $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
  privacyNotice: { findUnique: async ({ where }: Row) => (where.version_language.language === 'en' || where.version_language.language === 'sn' ? { ...notice, language: 'en' } : null) },
  otpChallenge: {
    findUnique: async ({ where }: Row) => otps.get(keyOf(where.phone_purpose)) ?? null,
    upsert: async ({ where, create, update }: Row) => {
      const k = keyOf(where.phone_purpose)
      const row = otps.get(k) ? Object.assign(otps.get(k)!, update) : { id: k, createdAt: new Date(), ...create }
      otps.set(k, row)
      return row
    },
    updateMany: async ({ where, data }: Row) => { const r = [...otps.values()].find((x) => x.id === where.id); if (r) r.attempts += data.attempts.increment; return { count: r ? 1 : 0 } },
    deleteMany: async ({ where }: Row) => { const k = where.id ?? `${where.phone}|${where.purpose}`; const had = otps.delete(k); return { count: had ? 1 : 0 } },
  },
  consentInvite: {
    create: async ({ data }: Row) => { invites.push({ id: `i${invites.length}`, usedAt: null, ...data }) },
    findUnique: async ({ where }: Row) => invites.find((i) => i.tokenHash === where.tokenHash) ?? null,
    update: async ({ where, data }: Row) => Object.assign(invites.find((i) => i.id === where.id)!, data),
  },
  user: { findUnique: async () => ({ customerProfile: { firstName: 'Rutendo', lastName: 'Moyo', preferredLanguage: 'en' } }) },
  consentRecord: { findMany: async () => [] },
  dataSubjectRequest: {
    findMany: async () => requests,
    create: async ({ data }: Row) => { const row = { id: `q${requests.length}`, status: 'OPEN', createdAt: new Date(), ...data }; requests.push(row); return row },
    findUnique: async ({ where }: Row) => { const r = requests.find((x) => x.id === where.id); return r ? { ...r, contact: null } : null },
    update: async ({ where, data }: Row) => Object.assign(requests.find((x) => x.id === where.id)!, data),
  },
  campaign: {
    create: async ({ data }: Row) => { const row = { id: `k${campaigns.length}`, approvedBy: null, ...data }; campaigns.push(row); return row },
    findUnique: async ({ where }: Row) => campaigns.find((c) => c.id === where.id) ?? null,
    update: async ({ where, data }: Row) => Object.assign(campaigns.find((c) => c.id === where.id)!, data),
    findMany: async () => campaigns,
  },
} as never

async function start(t: test.TestContext) {
  otps.clear(); invites.length = 0; requests.length = 0; campaigns.length = 0; events.length = 0
  const store = new MemoryConsentStore()
  const { createConsentRouter } = await import('./routes')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const roles = req.header('x-test-roles')
    const customer = req.header('x-test-customer')
    if (roles) req.sessionUser = { userId: req.header('x-test-user') ?? 'u1', role: 'ADMIN', sid: 's', mfa: true, phoneNumber: '+263770000001', assignments: roles.split(',').map((role) => ({ role, branchId: null })) }
    else if (customer) req.sessionUser = { userId: 'cust-1', role: 'CUSTOMER', sid: 's', mfa: false, phoneNumber: PHONE, assignments: [] }
    next()
  })
  app.use('/api', createConsentRouter(store as never))
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${address.port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { store, call }
}

async function codeFor(phone = PHONE) {
  const { issueOtp } = await import('../security/otp')
  const issued = await issueOtp('consent', phone)
  assert.ok(issued.ok)
  return issued.ok ? issued.code : ''
}

const WA = { purpose: 'DEALS_OFFERS', channel: 'WHATSAPP' }

test('nothing is stored until the number owner enters the code sent to it', async (t) => {
  const { store, call } = await start(t)
  const wrong = await call('POST', '/consent/verify/confirm', { phone: PHONE, code: '000000', choices: [WA], noticeVersion: 1 })
  assert.equal(wrong.status, 401)
  assert.equal(store.contacts.size, 0, 'no pending-contact list')

  const code = await codeFor()
  const ok = await call('POST', '/consent/verify/confirm', { phone: PHONE, code, choices: [WA], noticeVersion: 1, name: 'Rutendo' })
  assert.equal(ok.status, 201)
  assert.equal(store.contacts.size, 1)
  assert.equal(store.records.length, 1)
  assert.equal(store.records[0].state, 'GRANTED')
  assert.equal(store.records[0].source, 'public_page')

  // The same code cannot be used again.
  const replay = await call('POST', '/consent/verify/confirm', { phone: PHONE, code, choices: [WA], noticeVersion: 1 })
  assert.equal(replay.status, 401)
})

test('ticking nothing stores nothing, and a changed notice must be read again', async (t) => {
  const { store, call } = await start(t)
  const none = await call('POST', '/consent/verify/confirm', { phone: PHONE, code: await codeFor(), choices: [], noticeVersion: 1 })
  assert.equal(none.status, 200)
  assert.equal(((await none.json()) as { saved: boolean }).saved, false)
  assert.equal(store.contacts.size, 0)

  store.version = 2
  const stale = await call('POST', '/consent/verify/confirm', { phone: PHONE, code: await codeFor('+263772222222'), choices: [WA], noticeVersion: 1 })
  assert.equal(stale.status, 409)
})

test('the notice is served with unticked choices, and Shona falls back to English with a flag', async (t) => {
  const { call } = await start(t)
  const res = await call('GET', '/consent/notice?lang=nd')
  const body = await res.json() as { translationPending: boolean; purposes: unknown[]; language: string }
  assert.equal(res.status, 200)
  assert.equal(body.language, 'en')
  assert.equal(body.translationPending, true)
  assert.equal(body.purposes.length, 4)
})

test('the unsubscribe link withdraws everything at once and a forged link does nothing', async (t) => {
  const { store, call } = await start(t)
  await call('POST', '/consent/verify/confirm', { phone: PHONE, code: await codeFor(), choices: [WA], noticeVersion: 1 })
  const { unsubscribeToken } = await import('./routes')

  assert.equal((await call('POST', '/consent/unsubscribe', { token: 'forged.token' })).status, 400)
  assert.equal((await store.latestRecords('c1'))[0].state, 'GRANTED')

  assert.equal((await call('POST', '/consent/unsubscribe', { token: unsubscribeToken(PHONE) })).status, 200)
  assert.equal((await store.latestRecords('c1'))[0].state, 'WITHDRAWN')
  assert.equal(await store.isSuppressed(PHONE, 'WHATSAPP'), true)
})

test('a personal invite link works once and carries its source into the record', async (t) => {
  const { store, call } = await start(t)
  const made = await call('POST', '/me/consent-invites', { kind: 'relative' }, { 'x-test-customer': '1' })
  assert.equal(made.status, 201)
  const token = ((await made.json()) as { path: string }).path.split('invite=')[1]
  assert.equal((await call('GET', `/consent/invite/${token}`)).status, 200)

  await call('POST', '/consent/verify/confirm', { phone: PHONE, code: await codeFor(), choices: [WA], noticeVersion: 1, inviteToken: token })
  assert.equal(store.records[0].source, 'invite_relative')
  assert.equal((await call('GET', `/consent/invite/${token}`)).status, 404, 'a used link is spent')
  assert.equal((await call('POST', '/me/consent-invites', { kind: 'relative' })).status, 401)
})

test('the privacy centre changes only the signed-in person’s own number, and withdrawal is immediate', async (t) => {
  const { store, call } = await start(t)
  const as = { 'x-test-customer': '1' }
  assert.equal((await call('PUT', '/me/consents', { choices: [WA, { purpose: 'PRODUCT_ADVERTS', channel: 'SMS' }] })).status, 401)
  assert.equal((await call('PUT', '/me/consents', { choices: [WA, { purpose: 'PRODUCT_ADVERTS', channel: 'SMS' }] }, as)).status, 200)
  assert.equal(store.records.filter((r) => r.state === 'GRANTED').length, 2)
  assert.ok(store.records.every((r) => r.phone === PHONE && r.source === 'privacy_centre'))

  await call('PUT', '/me/consents', { choices: [WA] }, as)
  assert.equal(store.records.filter((r) => r.state === 'WITHDRAWN').length, 1, 'unticking adds a withdrawal record')

  await call('POST', '/me/consents/withdraw-all', {}, as)
  assert.equal(await store.isSuppressed(PHONE, 'WHATSAPP'), true)
  const mine = await (await call('GET', '/me/consents', undefined, as)).json() as { choices: Array<{ on: boolean }> }
  assert.equal(mine.choices.some((c) => c.on), false)
})

test('a withdrawal request is honoured at once and gets a due date; other requests wait for the privacy desk', async (t) => {
  const { store, call } = await start(t)
  const as = { 'x-test-customer': '1' }
  await call('PUT', '/me/consents', { choices: [WA] }, as)
  const withdraw = await call('POST', '/me/data-requests', { type: 'WITHDRAW' }, as)
  assert.equal(withdraw.status, 201)
  assert.equal(await store.isSuppressed(PHONE, 'WHATSAPP'), true)
  const access = await (await call('POST', '/me/data-requests', { type: 'ACCESS' }, as)).json() as { dueAt: string; status: string }
  assert.equal(access.status, 'OPEN')
  assert.ok(new Date(access.dueAt).getTime() > Date.now() + 25 * 86_400_000)
})

test('campaigns need a second person, and only roles with approval rights may approve', async (t) => {
  const { call } = await start(t)
  const marketing = { 'x-test-roles': 'MARKETING', 'x-test-user': 'author' }
  const made = await call('POST', '/admin/campaigns', { name: 'Spring plan', purpose: 'PRODUCT_ADVERTS', channel: 'SMS', body: 'Fidelity: a new plan. Reply STOP.' }, marketing)
  assert.equal(made.status, 201)
  const { id } = (await made.json()) as { id: string }

  // Marketing can draft but not approve at all.
  assert.equal((await call('POST', `/admin/campaigns/${id}/approve`, {}, marketing)).status, 403)
  // A privacy officer who is also the author cannot approve their own advert.
  const own = { 'x-test-roles': 'PRIVACY_OFFICER', 'x-test-user': 'author' }
  assert.equal((await call('POST', `/admin/campaigns/${id}/approve`, {}, own)).status, 409)
  // A different privacy officer can.
  const other = { 'x-test-roles': 'PRIVACY_OFFICER', 'x-test-user': 'officer-2' }
  assert.equal((await call('POST', `/admin/campaigns/${id}/approve`, {}, other)).status, 200)
  // A customer cannot reach staff routes at all, and nobody without a session gets in.
  assert.equal((await call('GET', '/admin/consents', undefined, { 'x-test-customer': '1' })).status, 403)
  assert.equal((await call('GET', '/admin/consents')).status, 401)
})

test('there is no export route for the contact list', async (t) => {
  const { call } = await start(t)
  const officer = { 'x-test-roles': 'PRIVACY_OFFICER' }
  for (const path of ['/admin/consents/export', '/admin/consents.csv', '/admin/contacts/export', '/admin/contacts.csv']) {
    const res = await call('GET', path, undefined, officer)
    assert.ok(res.status === 404, `${path} answered ${res.status}`)
  }
})
