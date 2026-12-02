import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { Prisma, PrismaClient } from '@prisma/client'
import express from 'express'

const database = {
  $transaction: async (_work: unknown) => {},
  funeralSurvey: { findUnique: async (_input: unknown) => {} },
  funeralSurveyResponse: { createMany: async (_input: unknown) => {} },
  operationCase: { findUnique: async () => ({ branchId: 'case-branch' }) },
  whatsAppCaseGroup: { findUnique: async () => null },
}
globalThis.__fidelityPrisma = database as unknown as PrismaClient
const service = import('./funeralSurvey')

const caseId = 'b0ad2575-3c25-4d94-b062-78cc1d767115'
const surveyId = '3b26d774-d9d3-498e-a15d-9fa7edf70168'
const completedAt = new Date('2026-12-02T10:00:00Z')
const groupJid = '120363000000000001@g.us'
const completedCase = { id: caseId, status: 'completed', demo: false, stages: [{ status: 'completed' }], checklist: [] }

test('only finished real cases are ready for a survey', async () => {
  const { isFuneralSurveyReady } = await service
  assert.equal(isFuneralSurveyReady(completedCase), true)
  assert.equal(isFuneralSurveyReady({ ...completedCase, demo: true }), false)
  assert.equal(isFuneralSurveyReady({ ...completedCase, status: 'in-progress' }), false)
  assert.equal(isFuneralSurveyReady({ ...completedCase, stages: [{ status: 'pending' }] }), false)
  assert.equal(isFuneralSurveyReady({ ...completedCase, checklist: [{ status: 'pending', removedAt: '2026-12-01' }] }), true)
})

test('scheduling and reopening retain one invitation per case', async () => {
  const { syncFuneralSurveySchedule } = await service
  const changes: unknown[] = []
  const tx = {
    funeralSurvey: {
      upsert: async (input: { create: { nextAttemptAt: Date } }) => {
        changes.push(input)
        return { id: surveyId, sentAt: null, nextAttemptAt: input.create.nextAttemptAt }
      },
      updateMany: async (input: unknown) => { changes.push(input) },
    },
  } as unknown as Prisma.TransactionClient
  await syncFuneralSurveySchedule(tx, completedCase, completedAt)
  await syncFuneralSurveySchedule(tx, { ...completedCase, status: 'in-progress' }, completedAt)
  assert.deepEqual(changes, [
    {
      where: { caseId }, create: { caseId, scheduledAt: completedAt, nextAttemptAt: completedAt }, update: {},
      select: { id: true, sentAt: true, nextAttemptAt: true },
    },
    {
      where: { caseId, sentAt: null, nextAttemptAt: { not: null } },
      data: { nextAttemptAt: null, lastError: null },
    },
  ])
})

test('the signed invitation identifies only its survey and detects edits', async () => {
  const { funeralSurveyToken, surveyIdFromToken } = await service
  const token = funeralSurveyToken(surveyId)
  assert.equal(surveyIdFromToken(token), surveyId)
  assert.equal(surveyIdFromToken(token.replace(surveyId, caseId)), null)
  assert.equal(surveyIdFromToken(token.slice(0, -1)), null)
  assert.equal(surveyIdFromToken(''), null)
})

test('a failed group send retries, and only a confirmed send opens the seven-day window', async (t) => {
  const { deliverDueFuneralSurvey, surveyIdFromToken } = await service
  const updates: unknown[] = []
  const activeGroup = { status: 'ACTIVE', groupJid, funeralCase: { whatsappConsentAt: completedAt } }
  let group: typeof activeGroup | null = activeGroup
  const tx = {
    $queryRaw: async () => [{ id: surveyId, caseId }],
    whatsAppCaseGroup: {
      findUnique: async (input: { where: { caseId: string } }) => {
        assert.equal(input.where.caseId, caseId)
        return group
      },
    },
    funeralSurvey: { update: async (input: unknown) => { updates.push(input) } },
  }
  t.mock.method(database, '$transaction', async (work: (transaction: typeof tx) => Promise<unknown>) => work(tx))

  let deliveries = 0
  const send = async (jid: string, message: string) => {
    assert.equal(jid, groupJid)
    assert.match(message, /open for 7 days/)
    const url = new URL(message.split('\n').at(-1)!)
    assert.equal(url.pathname, '/funeral-feedback')
    assert.equal(surveyIdFromToken(url.hash.slice(1)), surveyId)
    assert.equal(message.includes(caseId), false)
    deliveries += 1
    return deliveries === 2
  }

  group = null
  assert.equal(await deliverDueFuneralSurvey(send, () => completedAt), true)
  assert.equal(deliveries, 0)
  group = activeGroup
  assert.equal(await deliverDueFuneralSurvey(send, () => new Date('2026-12-02T10:05:00Z')), true)
  assert.deepEqual(updates[1], {
    where: { id: surveyId },
    data: {
      nextAttemptAt: new Date('2026-12-02T10:10:00Z'),
      lastError: 'WhatsApp is unavailable or the message could not be confirmed. Retrying automatically.',
    },
  })
  const sentAt = new Date('2026-12-02T10:10:00Z')
  const expiresAt = new Date('2026-12-09T10:10:00Z')
  assert.equal(await deliverDueFuneralSurvey(send, () => sentAt), true)
  assert.deepEqual(updates[2], {
    where: { id: surveyId },
    data: { sentAt, expiresAt, nextAttemptAt: null, lastError: null },
  })
})

test('the public form saves to the case resolved by its token and rejects expired submissions', async (t) => {
  const { createFuneralSurveyRouter } = await import('../routes/funeralSurveyRoutes')
  const { funeralSurveyToken } = await service
  const writes: unknown[] = []
  const sentAt = new Date()
  let expiresAt = new Date(Date.now() + 60_000)
  t.mock.method(database.funeralSurvey, 'findUnique', async ({ where }: { where: { id?: string } }) =>
    where.id === surveyId ? { id: surveyId, caseId, sentAt, expiresAt } : null)
  t.mock.method(database.funeralSurveyResponse, 'createMany', async ({ data }: { data: unknown }) => {
    writes.push(data)
    return { count: 1 }
  })

  const app = express().use(express.json(), (req, _res, next) => {
    const staffRole = req.get('x-test-staff-role')
    if (staffRole) req.sessionUser = {
      userId: 'test-staff', role: 'ADMIN', phoneNumber: null, sid: 'test-session', mfa: true,
      assignments: [{ role: staffRole, branchId: req.get('x-test-branch') ?? null }],
    }
    next()
  }, createFuneralSurveyRouter())
  const server = app.listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await new Promise<void>((resolve) => { server.once('listening', resolve) })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = (path: string, body: unknown) => fetch(`${base}/funeral-surveys/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const token = funeralSurveyToken(surveyId)
  const form = { token, submissionId: caseId, overall: 5, coordination: 4, comment: 'Thank you.' }
  const access = await post('access', { token })
  assert.deepEqual(await access.json(), { expiresAt: expiresAt.toISOString() })
  assert.equal((await post('responses', { ...form, caseId: 'some-other-case' })).status, 422)
  assert.equal((await post('responses', { ...form, token: funeralSurveyToken(caseId) })).status, 404)
  assert.equal((await post('responses', form)).status, 204)
  assert.deepEqual(writes, [{
    surveyId, submissionId: caseId, overall: 5, communication: undefined, care: undefined, coordination: 4, comment: 'Thank you.',
  }])
  expiresAt = new Date()
  assert.equal((await post('access', { token })).status, 410)
  assert.equal((await post('responses', form)).status, 410)
  assert.equal(writes.length, 1)
  const results = `${base}/admin/funeral-cases/${caseId}/survey`
  assert.equal((await fetch(results)).status, 401)
  assert.equal((await fetch(results, { headers: { 'x-test-staff-role': 'STREAMING_OPERATOR' } })).status, 403)
  assert.equal((await fetch(results, { headers: { 'x-test-staff-role': 'BRANCH_MANAGER', 'x-test-branch': 'other-branch' } })).status, 404)
  assert.equal((await fetch(results, { headers: { 'x-test-staff-role': 'BRANCH_MANAGER', 'x-test-branch': 'case-branch' } })).status, 200)
})
