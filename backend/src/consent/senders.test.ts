import assert from 'node:assert/strict'
import test from 'node:test'
import { deliverAlert } from '../alerts/deliver'
import { MemoryAlertStore } from '../alerts/memoryStore'
import { processOutboxJob } from '../alerts/outbox'
import { sendWhatsAppAlert } from '../services/whatsappGateway'
import { MemoryConsentStore } from './memoryStore'
import { recheckBeforeSending } from './check'
import { setChoices, withdraw } from './service'
import { sendAdvert, type AdvertSenders } from './send'

const PHONE = '+263771234567'
const NOW = new Date('2026-03-10T08:00:00Z') // 10:00 in Harare

async function consented(channel: 'WHATSAPP' | 'SMS' = 'WHATSAPP') {
  const store = new MemoryConsentStore()
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'DEALS_OFFERS', channel }], source: 'signup', method: 'otp_verified', now: NOW })
  store.campaigns.set('camp', { id: 'camp', createdBy: 'author', approvedBy: 'approver', templateApproved: true })
  return store
}

function recorder() {
  const calls: string[] = []
  const senders: AdvertSenders = {
    whatsapp: async (phone, _body, permit) => { assert.ok(permit); calls.push(`whatsapp ${phone}`); return { ok: true } },
    sms: async (phone) => { calls.push(`sms ${phone}`); return { ok: true } },
  }
  return { calls, senders }
}

test('the WhatsApp gateway refuses advert kinds without a permit, and a forged permit does not help', async () => {
  const none = await sendWhatsAppAlert(PHONE, 'campaign.advert', { customMessage: 'Fidelity deal. Reply STOP.' })
  assert.equal(none.ok, false)
  assert.match(none.error ?? '', /consent check/i)
  const forged = await sendWhatsAppAlert(PHONE, 'campaign.deal', { customMessage: 'x' }, { permit: { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', consentRecordId: 'r1' } })
  assert.equal(forged.ok, false)
})

test('sendAdvert reaches no channel unless every check passes, and logs either way', async () => {
  const { calls, senders } = recorder()
  const empty = new MemoryConsentStore()
  const refused = await sendAdvert({ store: empty, senders }, { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP to opt out.', campaignId: 'camp', now: NOW })
  assert.equal(refused.sent, false)
  assert.deepEqual(calls, [])
  assert.equal(empty.sendLog.length, 1)
  assert.equal(empty.sendLog[0].allowed, false)

  const store = await consented()
  const ok = await sendAdvert({ store, senders }, { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP to opt out.', campaignId: 'camp', now: NOW })
  assert.equal(ok.sent, true)
  assert.deepEqual(calls, [`whatsapp ${PHONE}`])
  // Ticking WhatsApp does not allow SMS.
  const sms = await sendAdvert({ store, senders }, { phone: PHONE, channel: 'SMS', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP to opt out.', campaignId: 'camp', now: NOW })
  assert.equal(sms.sent, false)
  assert.equal(calls.length, 1)
})

test('email adverts are blocked cleanly while no email provider exists', async () => {
  const store = new MemoryConsentStore()
  await setChoices(store, { phone: PHONE, choices: [{ purpose: 'DEALS_OFFERS', channel: 'EMAIL' }], source: 'signup', method: 'otp_verified', now: NOW })
  store.campaigns.set('camp', { id: 'camp', createdBy: 'a', approvedBy: 'b', templateApproved: true })
  const { senders } = recorder()
  const out = await sendAdvert({ store, senders }, { phone: PHONE, channel: 'EMAIL', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP.', campaignId: 'camp', now: NOW })
  assert.equal(out.sent, false)
  assert.match(out.error ?? '', /email provider/i)
})

test('the alert pipeline blocks an advert with no register, without consent, and queues one with consent', async () => {
  const alerts = new MemoryAlertStore()
  const input = {
    event: 'premium.due' as const, channel: 'whatsapp' as const, phone: PHONE, payload: { policyNumber: 'P1', amount: '10', dueDate: '2026-04-01' },
    ref: 'r1', marketing: { purpose: 'DEALS_OFFERS' as const, campaignId: 'camp' },
  }
  const noRegister = await deliverAlert({ store: alerts, enabled: true, now: () => NOW }, input)
  assert.equal(noRegister.row?.status, 'blocked')
  assert.match(noRegister.row?.blockedReason ?? '', /register unavailable/)

  const nobody = await deliverAlert({ store: alerts, enabled: true, now: () => NOW, consent: new MemoryConsentStore() }, { ...input, ref: 'r2' })
  assert.equal(nobody.row?.status, 'blocked')
  assert.match(nobody.row?.blockedReason ?? '', /step 1/)

  // Opt-in preferences or an "explicit choice" never stand in for marketing consent.
  const wrongBasis = await deliverAlert({ store: alerts, enabled: true, now: () => NOW, consent: new MemoryConsentStore() }, { ...input, ref: 'r3', explicitChoice: true, thirdPartyConsent: true })
  assert.equal(wrongBasis.row?.status, 'blocked')

  const consent = await consented()
  const queued = await deliverAlert({ store: alerts, enabled: true, now: () => NOW, consent }, { ...input, ref: 'r4' })
  assert.equal(queued.row?.status, 'queued')
  assert.equal(queued.row?.marketingPurpose, 'DEALS_OFFERS')
  assert.ok(queued.row?.consentRecordId)
  assert.match(queued.row?.body ?? '', /STOP/, 'the exit instruction is added automatically')
})

test('a withdrawal after queueing stops the advert at the moment of sending', async () => {
  const alerts = new MemoryAlertStore()
  const consent = await consented()
  const queued = await deliverAlert({ store: alerts, enabled: true, now: () => NOW, consent }, {
    event: 'premium.due', channel: 'whatsapp', phone: PHONE, payload: { policyNumber: 'P1', amount: '10', dueDate: '2026-04-01' },
    ref: 'late', marketing: { purpose: 'DEALS_OFFERS', campaignId: 'camp' },
  })
  assert.equal(queued.row?.status, 'queued')

  const recheck = (row: NonNullable<typeof queued.row>) => recheckBeforeSending({ store: consent }, {
    phone: row.recipient, channel: 'WHATSAPP', purpose: row.marketingPurpose!, body: row.body, campaignId: row.campaignId, now: NOW,
  })
  await withdraw(consent, { phone: PHONE, source: 'whatsapp', method: 'stop_reply', now: NOW })
  let sent = 0
  const outcome = await processOutboxJob({ store: alerts, send: async () => { sent += 1; return { ok: true, provider: 'x' } }, recheckMarketing: recheck }, queued.row!.id)
  assert.equal(outcome, 'blocked')
  assert.equal(sent, 0)
  assert.equal((await alerts.get(queued.row!.id))?.status, 'blocked')
})

test('an advert row with no re-check available is not sent, and its own log entry does not count against the cap', async () => {
  const alerts = new MemoryAlertStore()
  const consent = await consented()
  const queued = await deliverAlert({ store: alerts, enabled: true, now: () => NOW, consent }, {
    event: 'premium.due', channel: 'whatsapp', phone: PHONE, payload: { policyNumber: 'P1', amount: '10', dueDate: '2026-04-01' },
    ref: 'norecheck', marketing: { purpose: 'DEALS_OFFERS', campaignId: 'camp' },
  })
  let sent = 0
  const send = async () => { sent += 1; return { ok: true, provider: 'x' } }
  assert.equal(await processOutboxJob({ store: alerts, send }, queued.row!.id), 'blocked')
  assert.equal(sent, 0)

  // Two earlier adverts were allowed (counting the one being re-checked): the re-check must not trip the cap of two.
  const second = await consented()
  await sendAdvert({ store: second, senders: recorder().senders }, { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP.', campaignId: 'camp', now: new Date(NOW.getTime() - 86_400_000) })
  await sendAdvert({ store: second, senders: recorder().senders }, { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP.', campaignId: 'camp', now: NOW })
  const again = await recheckBeforeSending({ store: second }, { phone: PHONE, channel: 'WHATSAPP', purpose: 'DEALS_OFFERS', body: 'Fidelity deal. Reply STOP.', campaignId: 'camp', now: NOW })
  assert.equal(again, undefined)
})
