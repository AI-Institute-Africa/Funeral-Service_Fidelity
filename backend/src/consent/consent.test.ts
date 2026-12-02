import assert from 'node:assert/strict'
import test from 'node:test'
import { authoriseMarketing, checkMarketingSend, hasIdentityAndExit } from './check'
import { MemoryConsentStore } from './memoryStore'
import { planMaintenance, runConsentMaintenance } from './maintenance'
import { isPermit, permitCovers } from './permit'
import { setChoices, withdraw } from './service'
import type { MarketingSend } from './types'

const PHONE = '+263771234567'
const NOW = new Date('2026-03-10T08:00:00Z') // 10:00 in Harare
const BODY = 'Fidelity: a new family plan is available. Reply STOP to opt out.'

async function consented(store = new MemoryConsentStore(), now = NOW) {
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'PRODUCT_ADVERTS', channel: 'WHATSAPP' }], source: 'signup', method: 'otp_verified', now })
  store.campaigns.set('camp-1', { id: 'camp-1', createdBy: 'author', approvedBy: 'approver', templateApproved: true })
  return store
}

const send = (overrides: Partial<MarketingSend> = {}): MarketingSend => ({
  phone: PHONE, channel: 'WHATSAPP', purpose: 'PRODUCT_ADVERTS', body: BODY, campaignId: 'camp-1', now: NOW, ...overrides,
})

const blocked = async (store: MemoryConsentStore, input: MarketingSend) => {
  const result = await checkMarketingSend(store, input)
  assert.equal(result.allowed, false)
  return result.allowed ? 0 : result.step
}

test('a person who consented, with an approved campaign, inside the window, can be sent an advert', async () => {
  const store = await consented()
  const result = await checkMarketingSend(store, send())
  assert.equal(result.allowed, true)
})

test('step 1: no consent, a different channel, or a different purpose all block', async () => {
  const empty = new MemoryConsentStore()
  empty.campaigns.set('camp-1', { id: 'camp-1', createdBy: 'a', approvedBy: 'b', templateApproved: true })
  assert.equal(await blocked(empty, send()), 1)
  const store = await consented()
  assert.equal(await blocked(store, send({ channel: 'SMS' })), 1)
  assert.equal(await blocked(store, send({ purpose: 'PARTNER_OFFERS' })), 1)
  assert.equal(await blocked(store, send({ phone: 'not a number' })), 1)
})

test('step 1: a changed privacy notice needs a fresh consent', async () => {
  const store = await consented()
  store.version = 2
  assert.equal(await blocked(store, send()), 1)
})

test('step 2: STOP takes effect on the very next send, and withdrawal is recorded as a new row', async () => {
  const store = await consented()
  assert.equal((await checkMarketingSend(store, send())).allowed, true)
  const before = store.records.length
  await withdraw(store, { phone: PHONE, source: 'whatsapp', method: 'stop_reply', now: NOW })
  assert.equal(await blocked(store, send()), 2)
  assert.equal(store.records.length, before + 1, 'history is added to, never rewritten')
  assert.equal(store.records.at(-1)?.state, 'WITHDRAWN')
})

test('step 2: a STOP from a number with no profile still blocks adverts for good', async () => {
  const store = new MemoryConsentStore()
  await withdraw(store, { phone: PHONE, channel: 'WHATSAPP', source: 'whatsapp', method: 'stop_reply' })
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'PRODUCT_ADVERTS', channel: 'SMS' }], source: 'signup', method: 'otp_verified', now: NOW })
  store.campaigns.set('camp-1', { id: 'camp-1', createdBy: 'a', approvedBy: 'b', templateApproved: true })
  // The person ticked SMS on their own number, which does not undo the WhatsApp STOP.
  assert.equal(await blocked(store, send({ channel: 'WHATSAPP' })), 2)
  assert.equal((await checkMarketingSend(store, send({ channel: 'SMS' }))).allowed, true)
})

test('ticking a box again on a verified number lifts an older STOP for that channel only', async () => {
  const store = await consented()
  await withdraw(store, { phone: PHONE, source: 'whatsapp', method: 'stop_reply', now: NOW })
  assert.equal(await blocked(store, send()), 2)
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'PRODUCT_ADVERTS', channel: 'WHATSAPP' }], source: 'privacy_centre', method: 'otp_verified', now: NOW })
  assert.equal((await checkMarketingSend(store, send())).allowed, true)
})

test('step 3: consent older than 12 months, a lapsed choice, or an unanswered reconfirmation blocks', async () => {
  const store = await consented(new MemoryConsentStore(), new Date('2025-01-01T08:00:00Z'))
  assert.equal(await blocked(store, send()), 3)

  const fresh = await consented()
  const contact = (await fresh.findContact(PHONE))!
  contact.reconfirmAskedAt = new Date(NOW.getTime() - 31 * 86_400_000)
  assert.equal(await blocked(fresh, send()), 3)
})

test('step 4: inside 30 days of a funeral, or with a case still open, blocks', async () => {
  const store = await consented()
  store.cases.set(PHONE, [{ open: false, funeralAt: new Date(NOW.getTime() - 10 * 86_400_000), closedAt: null }])
  assert.equal(await blocked(store, send()), 4)
  store.cases.set(PHONE, [{ open: true, funeralAt: null, closedAt: null }])
  assert.equal(await blocked(store, send()), 4)
  store.cases.set(PHONE, [{ open: false, funeralAt: new Date(NOW.getTime() - 31 * 86_400_000), closedAt: null }])
  assert.equal((await checkMarketingSend(store, send())).allowed, true)
})

test('step 5: only 08:00 to 18:00 Harare time', async () => {
  const store = await consented()
  assert.equal(await blocked(store, send({ now: new Date('2026-03-10T05:59:00Z') })), 5) // 07:59
  assert.equal((await checkMarketingSend(store, send({ now: new Date('2026-03-10T06:00:00Z') }))).allowed, true) // 08:00
  assert.equal(await blocked(store, send({ now: new Date('2026-03-10T16:00:00Z') })), 5) // 18:00
})

test('step 6: no more than two promotional messages in 30 days, across channels', async () => {
  const store = await consented()
  await authoriseMarketing({ store }, send({ now: new Date(NOW.getTime() - 5 * 86_400_000) }))
  await authoriseMarketing({ store }, send({ now: new Date(NOW.getTime() - 2 * 86_400_000) }))
  assert.equal(await blocked(store, send()), 6)
  // The window rolls: 31 days later the first two no longer count.
  assert.equal((await checkMarketingSend(store, send({ now: new Date(NOW.getTime() + 28 * 86_400_000) }))).allowed, true)
})

test('step 7: needs a campaign approved by a second person, and an approved template on WhatsApp', async () => {
  const store = await consented()
  assert.equal(await blocked(store, send({ campaignId: undefined })), 7)
  assert.equal(await blocked(store, send({ campaignId: 'missing' })), 7)
  store.campaigns.set('self', { id: 'self', createdBy: 'author', approvedBy: 'author', templateApproved: true })
  assert.equal(await blocked(store, send({ campaignId: 'self' })), 7)
  store.campaigns.set('draft', { id: 'draft', createdBy: 'a', approvedBy: null, templateApproved: true })
  assert.equal(await blocked(store, send({ campaignId: 'draft' })), 7)
  store.campaigns.set('notemplate', { id: 'notemplate', createdBy: 'a', approvedBy: 'b', templateApproved: false })
  assert.equal(await blocked(store, send({ campaignId: 'notemplate' })), 7)
})

test('step 8: the message must name Fidelity and say how to stop', async () => {
  assert.equal(hasIdentityAndExit(BODY), true)
  assert.equal(hasIdentityAndExit('Fidelity: new plan, reply STOP to opt out.'), true)
  assert.equal(hasIdentityAndExit('Great deals this week! Reply STOP to opt out.'), false)
  assert.equal(hasIdentityAndExit('Fidelity: great deals this week!'), false)
  const store = await consented()
  assert.equal(await blocked(store, send({ body: 'Fidelity: great deals this week!' })), 8)
})

test('step 9: an allowed send is logged with the consent record it relied on, and a blocked one with the reason', async () => {
  const store = await consented()
  const ok = await authoriseMarketing({ store }, send())
  assert.equal(ok.result.allowed, true)
  assert.ok(ok.permit)
  const logged = store.sendLog.at(-1)!
  assert.equal(logged.allowed, true)
  assert.ok(logged.consentRecordId)
  assert.equal(logged.campaignId, 'camp-1')

  const no = await authoriseMarketing({ store }, send({ phone: '+263772999999' }))
  assert.equal(no.permit, undefined)
  const bad = store.sendLog.at(-1)!
  assert.equal(bad.allowed, false)
  assert.equal(bad.failedStep, 1)
  assert.ok(bad.reason)
})

test('a permit is unforgeable and covers only the person and channel it was issued for', async () => {
  const store = await consented()
  const { permit } = await authoriseMarketing({ store }, send())
  assert.ok(isPermit(permit))
  assert.equal(permitCovers(permit, PHONE, 'WHATSAPP'), true)
  assert.equal(permitCovers(permit, PHONE, 'SMS'), false)
  assert.equal(permitCovers(permit, '+263772999999', 'WHATSAPP'), false)
  assert.equal(isPermit({ ...permit! }), false, 'a copy or hand-built object is not a permit')
  assert.equal(isPermit({ phone: PHONE, channel: 'WHATSAPP', purpose: 'PRODUCT_ADVERTS', consentRecordId: 'x' }), false)
})

test('no contact is created when nothing is ticked, and every box starts off', async () => {
  const store = new MemoryConsentStore()
  const result = await setChoices(store, { phone: PHONE, choices: [], source: 'signup', method: 'otp_verified' })
  assert.equal(result.contactId, null)
  assert.equal(store.contacts.size, 0)
})

test('changing choices adds records; unchanged ones are not duplicated', async () => {
  const store = await consented()
  const count = store.records.length
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'PRODUCT_ADVERTS', channel: 'WHATSAPP' }], source: 'privacy_centre', method: 'otp_verified', now: NOW })
  assert.equal(store.records.length, count)
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'PRODUCT_ADVERTS', channel: 'WHATSAPP' }], source: 'reconfirm', method: 'reply', reconfirm: true, now: NOW })
  assert.equal(store.records.length, count + 1, 'a reconfirmation renews the choice as a new record')
})

test('maintenance: ask at 12 months or after 6 months of silence, lapse after 30 unanswered days, delete 12 months after withdrawal', async () => {
  const store = await consented(new MemoryConsentStore(), new Date('2025-02-01T08:00:00Z'))
  const contact = (await store.findContact(PHONE))!
  const latest = await store.latestRecords(contact.id)

  // 5 months after consent, answered recently: nothing to do.
  contact.lastResponseAt = new Date('2025-06-20T00:00:00Z')
  assert.equal(planMaintenance(contact, latest, new Date('2025-07-01T00:00:00Z')), null)
  // 6 months without any response: ask.
  contact.lastResponseAt = new Date('2025-02-01T08:00:00Z')
  assert.equal(planMaintenance(contact, latest, new Date('2025-08-02T00:00:00Z'))?.kind, 'ask')
  // 12 months since the choice, even if the person was active recently: ask.
  contact.lastResponseAt = new Date('2026-01-20T00:00:00Z')
  assert.equal(planMaintenance(contact, latest, new Date('2026-02-02T00:00:00Z'))?.kind, 'ask')

  const sent: string[] = []
  const run = (now: Date) => runConsentMaintenance({ store, now, askToReconfirm: async (c) => { sent.push(c.phone); return true } })
  assert.deepEqual(await run(new Date('2026-02-02T00:00:00Z')), { asked: 1, lapsed: 0, deleted: 0 })
  assert.equal(sent.length, 1)
  // Asked again? No: one message only.
  assert.deepEqual(await run(new Date('2026-02-10T00:00:00Z')), { asked: 0, lapsed: 0, deleted: 0 })
  // 30 days later with no answer: lapse.
  assert.deepEqual(await run(new Date('2026-03-05T00:00:00Z')), { asked: 0, lapsed: 1, deleted: 0 })
  assert.equal((await store.latestRecords(contact.id))[0].state, 'LAPSED')
  assert.equal(await blocked(store, send({ now: new Date('2026-03-10T08:00:00Z') })), 3)
})

test('maintenance: a failed reconfirmation message is not counted as asked, and withdrawn profiles are deleted but stay suppressed', async () => {
  const store = await consented(new MemoryConsentStore(), new Date('2025-02-01T08:00:00Z'))
  const none = await runConsentMaintenance({ store, now: new Date('2026-02-02T00:00:00Z'), askToReconfirm: async () => false })
  assert.equal(none.asked, 0)
  assert.equal((await store.findContact(PHONE))!.reconfirmAskedAt, null)

  await withdraw(store, { phone: PHONE, source: 'privacy_centre', method: 'in_app', now: new Date('2026-02-03T00:00:00Z') })
  const early = await runConsentMaintenance({ store, now: new Date('2027-01-01T00:00:00Z'), askToReconfirm: async () => true })
  assert.equal(early.deleted, 0)
  const late = await runConsentMaintenance({ store, now: new Date('2027-02-04T00:00:00Z'), askToReconfirm: async () => true })
  assert.equal(late.deleted, 1)
  assert.equal(await store.findContact(PHONE), null)
  assert.equal(await store.isSuppressed(PHONE, 'WHATSAPP'), true, 'the suppression entry survives the profile')
  assert.ok(store.records.length > 0 && store.records.every((r) => r.contactId === null), 'records stay, detached from the profile')
})
