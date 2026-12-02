import { Router } from 'express'
import { z } from 'zod'
import { branchScope, branchWhere, inScope, requirePermission } from '../access/guards'
import { caseIdSchema } from '../cases/validation'
import { getFuneralSurveyGroup, surveyIdFromToken } from '../cases/funeralSurvey'
import { prisma } from '../lib/prisma'

const tokenInput = z.object({ token: z.string().max(80) })
const rating = z.number().int().min(1).max(5)
const responseInput = tokenInput.extend({
  submissionId: z.string().uuid(),
  overall: rating,
  communication: rating.nullable().optional(),
  care: rating.nullable().optional(),
  coordination: rating.nullable().optional(),
  comment: z.string().trim().max(2000).optional(),
}).strict()

export function createFuneralSurveyRouter() {
  const router = Router()

  router.use('/funeral-surveys', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  router.post('/funeral-surveys/access', async (req, res, next) => {
    try {
      const input = tokenInput.safeParse(req.body)
      const id = input.success ? surveyIdFromToken(input.data.token) : null
      const survey = id ? await prisma.funeralSurvey.findUnique({
        where: { id },
        select: { sentAt: true, expiresAt: true },
      }) : null
      if (!survey?.sentAt || !survey.expiresAt) {
        res.status(404).json({ code: 'survey_unavailable', message: 'This feedback link is unavailable.' })
      } else if (survey.expiresAt.getTime() <= Date.now()) {
        res.status(410).json({ code: 'survey_closed', message: 'This feedback survey has closed.' })
      } else {
        res.json({ expiresAt: survey.expiresAt })
      }
    } catch (error) {
      next(error)
    }
  })

  router.post('/funeral-surveys/responses', async (req, res, next) => {
    try {
      const input = responseInput.safeParse(req.body)
      if (!input.success) {
        res.status(422).json({ code: 'invalid_response', message: 'Check your ratings and any written feedback, then try again.' })
        return
      }
      const { token, submissionId, overall, communication, care, coordination, comment } = input.data
      const surveyId = surveyIdFromToken(token)
      const survey = surveyId ? await prisma.funeralSurvey.findUnique({
        where: { id: surveyId },
        select: { id: true, sentAt: true, expiresAt: true },
      }) : null
      if (!survey?.sentAt || !survey.expiresAt) {
        res.status(404).json({ code: 'survey_unavailable', message: 'This feedback link is unavailable.' })
        return
      }
      if (survey.expiresAt.getTime() <= Date.now()) {
        res.status(410).json({ code: 'survey_closed', message: 'This feedback survey has closed.' })
        return
      }
      await prisma.funeralSurveyResponse.createMany({
        data: { surveyId: survey.id, submissionId, overall, communication, care, coordination, comment: comment || null },
        skipDuplicates: true,
      })
      res.status(204).end()
    } catch (error) {
      next(error)
    }
  })

  router.get('/admin/funeral-cases/:caseId/survey', requirePermission('cases', 'view'), async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const { caseId } = req.params
      if (typeof caseId !== 'string') {
        res.status(400).json({ code: 'invalid_case', message: 'A valid case ID is required.' })
        return
      }
      const scope = branchScope(req, 'cases', 'view')
      if (!scope.all) {
        const operationsCase = await prisma.operationCase.findUnique({ where: { id: caseId }, select: { branchId: true } })
        const parsedId = caseIdSchema.safeParse(caseId)
        const sourceCase = !operationsCase && parsedId.success
          ? await prisma.funeralCase.findUnique({ where: { id: parsedId.data }, select: { branchId: true } })
          : null
        const branchId = (operationsCase ?? sourceCase)?.branchId
        if (!inScope(scope, branchId)) {
          res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
          return
        }
      }
      const [survey, groupJid] = await Promise.all([
        prisma.funeralSurvey.findUnique({
          where: { caseId, funeralCase: branchWhere(scope) },
          select: {
            scheduledAt: true, nextAttemptAt: true, sentAt: true, expiresAt: true, lastError: true,
            responses: {
              orderBy: { submittedAt: 'desc' },
              select: {
                id: true, overall: true, communication: true, care: true, coordination: true, comment: true, submittedAt: true,
              },
            },
          },
        }),
        getFuneralSurveyGroup(prisma, caseId),
      ])
      let status = 'not_scheduled'
      if (survey?.sentAt) status = survey.expiresAt && survey.expiresAt.getTime() > Date.now() ? 'open' : 'closed'
      else if (survey?.nextAttemptAt) status = !groupJid ? 'needs_group' : survey.lastError ? 'retrying' : 'scheduled'
      else if (survey) status = 'cancelled'

      res.json({ ...survey, status, hasGroup: Boolean(groupJid), responses: survey?.responses ?? [] })
    } catch (error) {
      next(error)
    }
  })

  return router
}
