import { createHmac, timingSafeEqual } from 'node:crypto'
import type { OperationCase, Prisma } from '@prisma/client'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'

export const FUNERAL_SURVEY_WINDOW_MS = 48 * 60 * 60 * 1000
const RETRY_DELAY_MS = 5 * 60 * 1000
const POLL_INTERVAL_MS = 30_000
const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/
const GROUP_JID_PATTERN = /^\d+(?:-\d+)?@g\.us$/

type SurveyCase = Pick<OperationCase, 'id' | 'demo' | 'status' | 'stages' | 'checklist'>
type SurveyGroupSender = (groupJid: string, text: string, messageId: string) => Promise<boolean>

function allFinished(entries: Prisma.JsonValue, allowRemoved = false): boolean {
  return Array.isArray(entries) && entries.every((entry) =>
    entry !== null && typeof entry === 'object' && !Array.isArray(entry) &&
    ((allowRemoved && Boolean(entry.removedAt)) || entry.status === 'completed' || entry.status === 'cancelled'),
  )
}

export function isFuneralSurveyReady(item: SurveyCase): boolean {
  return !item.demo && (item.status === 'completed' || item.status === 'closed') &&
    allFinished(item.stages) && allFinished(item.checklist, true)
}

export async function syncFuneralSurveySchedule(tx: Prisma.TransactionClient, item: SurveyCase, now: Date): Promise<void> {
  if (item.demo) return
  if (!isFuneralSurveyReady(item)) {
    await tx.funeralSurvey.updateMany({
      where: { caseId: item.id, sentAt: null, nextAttemptAt: { not: null } },
      data: { nextAttemptAt: null, lastError: null },
    })
    return
  }

  const scheduledAt = new Date(now.getTime() + FUNERAL_SURVEY_WINDOW_MS)
  const survey = await tx.funeralSurvey.upsert({
    where: { caseId: item.id },
    create: { caseId: item.id, scheduledAt, nextAttemptAt: scheduledAt },
    update: {},
    select: { id: true, sentAt: true, nextAttemptAt: true },
  })
  if (!survey.sentAt && !survey.nextAttemptAt) {
    await tx.funeralSurvey.update({
      where: { id: survey.id },
      data: { scheduledAt, nextAttemptAt: scheduledAt, lastError: null },
    })
  }
}

function signSurveyId(id: string) {
  return createHmac('sha256', env.jwtSecret).update(`funeral-survey:${id}`).digest('base64url')
}

export function funeralSurveyToken(id: string) {
  return `${id}.${signSurveyId(id)}`
}

export function surveyIdFromToken(token: string): string | null {
  const [id, signature, extra] = token.split('.')
  if (extra !== undefined || !UUID_PATTERN.test(id) || !signature || !/^[\w-]{43}$/.test(signature)) return null
  return timingSafeEqual(Buffer.from(signature), Buffer.from(signSurveyId(id))) ? id : null
}

export async function getFuneralSurveyGroup(tx: Prisma.TransactionClient, caseId: string): Promise<string | null> {
  // Customer intake cases reuse the immutable FuneralCase ID in the operations workspace.
  if (!UUID_PATTERN.test(caseId)) return null
  const group = await tx.whatsAppCaseGroup.findUnique({
    where: { caseId },
    select: { groupJid: true, status: true, funeralCase: { select: { whatsappConsentAt: true } } },
  })
  return group?.status === 'ACTIVE' && group.funeralCase.whatsappConsentAt &&
    group.groupJid && GROUP_JID_PATTERN.test(group.groupJid) ? group.groupJid : null
}

export async function deliverDueFuneralSurvey(
  send: SurveyGroupSender,
  now = () => new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // Keep the claim through sending so concurrent polls and edits cannot send a second invitation.
    const [survey] = await tx.$queryRaw<{ id: string; caseId: string }[]>`
      SELECT id, case_id AS "caseId" FROM funeral_surveys
      WHERE sent_at IS NULL AND next_attempt_at <= ${now()}
      ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED
    `
    if (!survey) return false

    const groupJid = await getFuneralSurveyGroup(tx, survey.caseId)
    let error = 'The case needs an active, consented WhatsApp group.'
    if (groupJid) {
      try {
        const link = new URL('/funeral-feedback', env.frontendOrigin)
        if (env.isProduction && link.protocol !== 'https:') {
          throw new Error('The public frontend origin must use HTTPS.')
        }
        link.hash = funeralSurveyToken(survey.id)
        const text = 'When you feel ready, we’d appreciate hearing how we supported your family and where we could improve. This short survey is optional, and your answers will be reviewed privately by Fidelity’s service quality team. The link is open for 48 hours.\n\n' + link.href
        const messageId = '3EB0' + survey.id.replaceAll('-', '').slice(0, 18).toUpperCase()
        if (await send(groupJid, text, messageId)) {
          const sentAt = now()
          await tx.funeralSurvey.update({
            where: { id: survey.id },
            data: {
              sentAt,
              expiresAt: new Date(sentAt.getTime() + FUNERAL_SURVEY_WINDOW_MS),
              nextAttemptAt: null,
              lastError: null,
            },
          })
          return true
        }
        error = 'WhatsApp is unavailable or the message could not be confirmed. Retrying automatically.'
      } catch {
        error = 'The WhatsApp invitation could not be sent. Retrying automatically.'
      }
    }

    await tx.funeralSurvey.update({
      where: { id: survey.id },
      data: { nextAttemptAt: new Date(now().getTime() + RETRY_DELAY_MS), lastError: error },
    })
    return true
  }, { timeout: 60_000 })
}

export function startFuneralSurveyDelivery(send: SurveyGroupSender): () => void {
  let stopped = false
  let running = false
  const poll = async () => {
    if (stopped || running) return
    running = true
    try {
      for (let remaining = 10; remaining > 0 && !stopped; remaining -= 1) {
        if (!(await deliverDueFuneralSurvey(send))) break
      }
    } catch (error) {
      console.error('[funeral-survey] Could not process scheduled invitations:', error)
    } finally {
      running = false
    }
  }
  const interval = setInterval(() => void poll(), POLL_INTERVAL_MS)
  void poll()
  return () => {
    stopped = true
    clearInterval(interval)
  }
}
