import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { FuneralLivestream, PrismaClient } from '@prisma/client'
import express from 'express'

Object.assign(process.env, {
  FUNERAL_LIVE_CLOUDFLARE_ACCOUNT_ID: 'relay-account',
  FUNERAL_LIVE_CLOUDFLARE_TOKEN: 'relay-token',
  FUNERAL_LIVE_FACEBOOK_PAGE_ID: 'page',
  FUNERAL_LIVE_FACEBOOK_PAGE_TOKEN: 'facebook-token',
  FUNERAL_LIVE_YOUTUBE_CHANNEL_ID: 'channel',
  FUNERAL_LIVE_YOUTUBE_CLIENT_ID: 'client',
  FUNERAL_LIVE_YOUTUBE_CLIENT_SECRET: 'secret',
  FUNERAL_LIVE_YOUTUBE_REFRESH_TOKEN: 'refresh',
})

const database = { $transaction: async (_work: unknown) => {} }
globalThis.__fidelityPrisma = database as unknown as PrismaClient
const service = import('./funeralLivestream')
const caseId = 'b0ad2575-3c25-4d94-b062-78cc1d767115'
const groupJid = '120363000000000001@g.us'
const timestamp = new Date('2026-12-02T10:00:00Z')
const group = { status: 'ACTIVE', groupJid, funeralCase: { whatsappConsentAt: timestamp } }
const facebookLink = 'https://www.facebook.com/FidelityFuneral/videos/1234/'
const youtubeLink = 'https://www.youtube.com/watch?v=youtube-video'

test('only the case owner can request coverage and only the assigned coordinator can approve it', async (t) => {
  const { createFuneralLivestreamRouter } = await import('../routes/funeralLivestreamRoutes')
  const owner = '8bc0eb05-c938-4197-a823-48770d549d76'
  const assigned = '71249db6-9f12-4fe2-b27b-3e7687c960b5'
  const other = '81385f0d-f4cc-4eb1-96a1-57c933a3b4aa'
  const branchId = 'e17c999b-6dd9-4b10-a110-f08da87da689'
  const item = { id: caseId, status: 'ASSIGNED', reference: 'FLA-TEST', livestream: null as Pick<FuneralLivestream, 'requestedAt' | 'approvedAt' | 'liveAt' | 'endedAt' | 'noticeSentAt'> | null }
  let created = 0
  const tx = {
    $queryRaw: async () => [],
    funeralCase: { findFirst: async ({ where }: { where: { reporterUserId?: string; assignedStaffUserId?: string; branchId?: { in: string[] } } }) =>
      where.reporterUserId === owner || (where.assignedStaffUserId === assigned && (!where.branchId || where.branchId.in.includes(branchId))) ? item : null },
    funeralLivestream: { create: async () => {
      created += 1
      item.livestream = { requestedAt: timestamp, approvedAt: null, liveAt: null, endedAt: null, noticeSentAt: null }
      return item.livestream
    } },
  }
  t.mock.method(database, '$transaction', async (work: (client: typeof tx) => Promise<unknown>) => work(tx))
  const app = express().use(express.json(), (req, _res, next) => {
    const userId = req.get('x-test-user')
    const admin = req.get('x-test-role') === 'ADMIN'
    const staffRole = req.get('x-test-staff-role') ?? 'STREAMING_OPERATOR'
    if (userId) req.sessionUser = {
      userId, role: admin ? 'ADMIN' : 'CUSTOMER', phoneNumber: null, sid: 'test-session', mfa: admin,
      assignments: admin ? [{ role: staffRole, branchId: req.get('x-test-branch') ?? null }] : [],
    }
    next()
  }, createFuneralLivestreamRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await new Promise<void>((resolve) => { server.once('listening', resolve) })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = (path: string, user: string, role: string, data: unknown, extraHeaders: Record<string, string> = {}) => fetch(`${base}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': user, 'x-test-role': role, ...extraHeaders }, body: JSON.stringify(data),
  })
  const requestPath = `/me/funeral-cases/${caseId}/livestream`
  const approvePath = `/admin/funeral-cases/${caseId}/livestream/approve`
  const consent = { publicBroadcastConsent: true }
  const checks = { audioChecked: true, videoChecked: true }
  assert.equal((await post(requestPath, other, 'CUSTOMER', consent)).status, 404)
  assert.equal((await post(requestPath, owner, 'CUSTOMER', {})).status, 422)
  assert.equal((await post(requestPath, owner, 'CUSTOMER', consent)).status, 201)
  assert.equal((await post(requestPath, owner, 'CUSTOMER', consent)).status, 201)
  assert.equal(created, 1)
  assert.equal((await post(approvePath, owner, 'CUSTOMER', checks)).status, 403)
  assert.equal((await post(approvePath, other, 'ADMIN', checks)).status, 404)
  assert.equal((await post(approvePath, assigned, 'ADMIN', checks, { 'x-test-staff-role': 'BRANCH_MANAGER' })).status, 403)
  assert.equal((await post(approvePath, assigned, 'ADMIN', checks, { 'x-test-branch': 'some-other-branch' })).status, 404)
  assert.equal((await post(approvePath, assigned, 'ADMIN', { audioChecked: true })).status, 422)
})

test('the approval only queues a group announcement after both platforms confirm a live broadcast', async (t) => {
  const { publishDueLivestream } = await service
  const updates: Partial<FuneralLivestream>[] = []
  const tx = {
    $queryRaw: async () => [{ caseId }],
    whatsAppCaseGroup: { findUnique: async () => group },
    funeralLivestream: {
      findUniqueOrThrow: async () => ({
        caseId, approvedAt: timestamp, publishDeadline: new Date(timestamp.getTime() + 60_000),
        relayInputId: 'relay-input', facebookVideoId: '1234', youtubeBroadcastId: 'youtube-video', youtubeStreamId: 'youtube-stream',
        funeralCase: { deceasedName: 'Example' },
      }),
      update: async ({ data }: { data: Partial<FuneralLivestream> }) => { updates.push(data) },
    },
  }
  t.mock.method(database, '$transaction', async (work: (client: typeof tx) => Promise<unknown>) => work(tx))
  let youtubeLive = false
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input)
    if (url.hostname === 'api.cloudflare.com') return Response.json({ success: true, result: { status: 'connected' } })
    if (url.hostname === 'graph.facebook.com') return Response.json({ status: 'LIVE', broadcast_start_time: timestamp.toISOString(), permalink_url: facebookLink })
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'test-token' })
    if (url.pathname.endsWith('/channels')) return Response.json({ items: [{ id: 'channel' }] })
    if (url.pathname.endsWith('/liveBroadcasts')) {
      return youtubeLive ? Response.json({ items: [{ status: { lifeCycleStatus: 'live', privacyStatus: 'public' } }] }) : new Response(null, { status: 503 })
    }
    throw new Error(`Unexpected test request to ${url.hostname}${url.pathname}`)
  })

  assert.equal(await publishDueLivestream(() => timestamp), true)
  assert.equal(updates[0].liveAt, undefined)
  assert.equal(updates[0].noticeNextAttemptAt, undefined)
  assert.ok(updates[0].publishNextAttemptAt)
  youtubeLive = true
  assert.equal(await publishDueLivestream(() => timestamp), true)
  assert.equal(updates[1].liveAt, timestamp)
  assert.equal(updates[1].noticeNextAttemptAt, timestamp)
  assert.equal(updates[1].facebookWatchUrl, facebookLink)
  assert.equal(updates[1].youtubeWatchUrl, youtubeLink)
})

test('the group announcement contains both links and retries with one message ID', async (t) => {
  const { deliverDueLivestreamNotice, livestreamCustomerStatus } = await service
  const item = { caseId, requestedAt: timestamp, approvedAt: timestamp, liveAt: timestamp, endedAt: null, noticeSentAt: null,
    facebookWatchUrl: facebookLink, youtubeWatchUrl: youtubeLink }
  const updates: Partial<FuneralLivestream>[] = []
  const tx = {
    $queryRaw: async () => [{ caseId }],
    whatsAppCaseGroup: { findUnique: async () => group },
    funeralLivestream: {
      findUniqueOrThrow: async () => item,
      update: async ({ data }: { data: Partial<FuneralLivestream> }) => { updates.push(data) },
    },
  }
  t.mock.method(database, '$transaction', async (work: (client: typeof tx) => Promise<unknown>) => work(tx))
  const ids: string[] = []
  const send = async (address: string, message: string, id: string) => {
    assert.equal(address, groupJid)
    assert.match(message, /request for funeral livestream coverage has been approved/)
    assert.ok(message.includes(facebookLink) && message.includes(youtubeLink))
    ids.push(id)
    return ids.length === 2
  }

  const publiclyVisible = livestreamCustomerStatus(item)
  assert.equal('facebookWatchUrl' in publiclyVisible, false)
  assert.equal('youtubeWatchUrl' in publiclyVisible, false)
  assert.equal(await deliverDueLivestreamNotice(send, () => timestamp), true)
  assert.ok(updates[0].noticeNextAttemptAt)
  assert.equal(updates[0].noticeSentAt, null)
  assert.equal(await deliverDueLivestreamNotice(send, () => timestamp), true)
  assert.equal(updates[1].noticeSentAt, timestamp)
  assert.equal(updates[1].noticeNextAttemptAt, null)
  assert.equal(ids[0], ids[1])
})
