import { Router, type Request, type Response } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { branchScope, branchWhere, requirePermission } from '../access/guards'
import { canPublishFuneralLivestream, livestreamCustomerStatus, LIVESTREAM_START_WINDOW_MS } from '../cases/funeralLivestream'
import { getFuneralSurveyGroup as getActiveCaseWhatsAppGroup } from '../cases/funeralSurvey'
import { createRelayInput, deleteRelayInput, getRelayInput, hasRelay, isRelayConnected } from '../cases/livestreamPlatforms'
import { caseIdSchema } from '../cases/validation'
import { prisma } from '../lib/prisma'

const customerRequest = z.object({ publicBroadcastConsent: z.literal(true) }).strict()
const coordinatorApproval = z.object({ audioChecked: z.literal(true), videoChecked: z.literal(true) }).strict()

class CoverageError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

function caseUser(req: Request, role: 'ADMIN' | 'CUSTOMER') {
  if (!req.sessionUser) throw new CoverageError(401, 'Sign in to continue.')
  if (req.sessionUser.role !== role) throw new CoverageError(403, 'This action is unavailable to your account.')
  const id = caseIdSchema.safeParse(req.params.caseId)
  const userId = caseIdSchema.safeParse(req.sessionUser.userId)
  if (!id.success || !userId.success) throw new CoverageError(404, 'Funeral case not found.')
  return { caseId: id.data, userId: userId.data }
}

function fail(res: Response, error: unknown) {
  if (!(error instanceof CoverageError)) return false
  res.status(error.status).json({ code: 'livestream_request', message: error.message })
  return true
}

function requireOpenCase(status: string) {
  if (status === 'CLOSED' || status === 'COMPLETED') throw new CoverageError(409, 'This funeral case is closed to new livestreams.')
}

async function assignedCase(tx: Prisma.TransactionClient, req: Request, lock: boolean) {
  const { caseId, userId } = caseUser(req, 'ADMIN')
  if (lock) await tx.$queryRaw`SELECT id FROM funeral_cases WHERE id = ${caseId}::uuid AND assigned_staff_user_id = ${userId}::uuid FOR UPDATE`
  const item = await tx.funeralCase.findFirst({
    where: {
      id: caseId, assignedStaffUserId: userId, assignedStaff: { isActive: true, role: 'ADMIN' },
      ...branchWhere(branchScope(req, 'stream', lock ? 'edit' : 'view')),
    },
    select: { id: true, reference: true, status: true, livestream: true },
  })
  if (!item?.livestream) throw new CoverageError(404, 'No livestream request is assigned to you for this case.')
  return { item: { ...item, livestream: item.livestream }, userId }
}

export function createFuneralLivestreamRouter() {
  const router = Router()
  const staffPath = '/admin/funeral-cases/:caseId/livestream'

  router.post('/me/funeral-cases/:caseId/livestream', async (req, res, next) => {
    try {
      const { caseId, userId } = caseUser(req, 'CUSTOMER')
      if (!customerRequest.safeParse(req.body).success) throw new CoverageError(422, 'Confirm that you have permission for a public broadcast.')
      const livestream = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM funeral_cases WHERE id = ${caseId}::uuid AND reporter_user_id = ${userId}::uuid FOR UPDATE`
        const item = await tx.funeralCase.findFirst({
          where: { id: caseId, reporterUserId: userId, reporter: { isActive: true, role: 'CUSTOMER' } },
          select: { status: true, livestream: true },
        })
        if (!item) throw new CoverageError(404, 'Funeral case not found.')
        if (item.livestream) return item.livestream
        requireOpenCase(item.status)
        return await tx.funeralLivestream.create({ data: { caseId } })
      })
      res.status(201).json(livestreamCustomerStatus(livestream))
    } catch (error) {
      if (!fail(res, error)) next(error)
    }
  })

  router.get(staffPath, requirePermission('stream', 'view'), async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const { item } = await assignedCase(prisma, req, false)
      const { livestream } = item
      const groupReady = Boolean(await getActiveCaseWhatsAppGroup(prisma, item.id))
      res.json({
        ...livestreamCustomerStatus(livestream),
        relayConfigured: hasRelay, publishingConfigured: canPublishFuneralLivestream(), groupReady,
        feedPrepared: Boolean(livestream.relayInputId), publishing: Boolean(livestream.publishNextAttemptAt),
        publishError: livestream.publishError, noticeError: livestream.noticeError,
      })
    } catch (error) {
      if (!fail(res, error)) next(error)
    }
  })

  router.post(`${staffPath}/prepare`, requirePermission('stream', 'edit'), async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const input = await prisma.$transaction(async (tx) => {
        const { item } = await assignedCase(tx, req, true)
        requireOpenCase(item.status)
        if (!hasRelay) throw new CoverageError(503, 'The private streaming relay has not been configured.')
        if (item.livestream.endedAt) throw new CoverageError(409, 'This livestream has already ended.')
        try {
          if (item.livestream.relayInputId) return await getRelayInput(item.livestream.relayInputId)
          const created = await createRelayInput(item.id, item.reference)
          await tx.funeralLivestream.update({ where: { caseId: item.id }, data: { relayInputId: created.uid } })
          return created
        } catch {
          throw new CoverageError(503, 'The private streaming feed could not be prepared. Try again.')
        }
      }, { timeout: 15_000 })
      res.json({ server: input.rtmps.url, streamKey: input.rtmps.streamKey })
    } catch (error) {
      if (!fail(res, error)) next(error)
    }
  })

  router.post(`${staffPath}/approve`, requirePermission('stream', 'edit'), async (req, res, next) => {
    try {
      if (!coordinatorApproval.safeParse(req.body).success) throw new CoverageError(422, 'Check the audio and video before approving coverage.')
      const status = await prisma.$transaction(async (tx) => {
        const { item, userId } = await assignedCase(tx, req, true)
        const where = { caseId: item.id }
        await tx.$queryRaw`SELECT case_id FROM funeral_livestreams WHERE case_id = ${item.id}::uuid FOR UPDATE`
        const livestream = await tx.funeralLivestream.findUniqueOrThrow({ where })
        if (livestream.endedAt) throw new CoverageError(409, 'This livestream has already ended.')
        if (livestream.liveAt || livestream.publishNextAttemptAt) return livestream
        requireOpenCase(item.status)
        if (!canPublishFuneralLivestream()) throw new CoverageError(503, 'Broadcasting is waiting for Facebook, YouTube and relay setup, and a configured WhatsApp bridge.')
        if (!(await getActiveCaseWhatsAppGroup(tx, item.id))) throw new CoverageError(409, 'Set up the funeral WhatsApp group before starting the broadcast.')
        if (!livestream.relayInputId) throw new CoverageError(409, 'Prepare the private encoder feed first.')
        const connected = await getRelayInput(livestream.relayInputId).then(isRelayConnected).catch(() => false)
        if (!connected) throw new CoverageError(409, 'Start the encoder feed and wait for the relay to connect.')
        const now = new Date()
        return await tx.funeralLivestream.update({ where, data: {
          approvedAt: livestream.approvedAt ?? now, approvedByUserId: userId, publishError: null,
          publishNextAttemptAt: now, publishDeadline: new Date(now.getTime() + LIVESTREAM_START_WINDOW_MS),
        } })
      }, { timeout: 15_000 })
      res.status(202).json(livestreamCustomerStatus(status))
    } catch (error) {
      if (!fail(res, error)) next(error)
    }
  })

  router.post(`${staffPath}/end`, requirePermission('stream', 'edit'), async (req, res, next) => {
    try {
      await prisma.$transaction(async (tx) => {
        const { item } = await assignedCase(tx, req, true)
        const where = { caseId: item.id }
        await tx.$queryRaw`SELECT case_id FROM funeral_livestreams WHERE case_id = ${item.id}::uuid FOR UPDATE`
        const livestream = await tx.funeralLivestream.findUniqueOrThrow({ where })
        if (livestream.endedAt) return
        if (!livestream.approvedAt || !livestream.relayInputId) throw new CoverageError(409, 'The broadcast has not started.')
        try {
          await deleteRelayInput(livestream.relayInputId)
        } catch {
          throw new CoverageError(503, 'The relay could not confirm it stopped. Check the encoder and try again.')
        }
        await tx.funeralLivestream.update({ where, data: {
          endedAt: new Date(), publishNextAttemptAt: null, noticeNextAttemptAt: null,
        } })
      }, { timeout: 20_000 })
      res.status(204).end()
    } catch (error) {
      if (!fail(res, error)) next(error)
    }
  })

  return router
}
