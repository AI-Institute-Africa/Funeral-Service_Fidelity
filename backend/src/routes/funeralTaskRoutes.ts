import { Router } from 'express'
import { z } from 'zod'
import { branchScope, inScope, requirePermission } from '../access/guards'
import { caseIdSchema } from '../cases/validation'
import {
  createFuneralCaseTask,
  FuneralTaskError,
  listAssignedFuneralTasks,
  updateFuneralCaseTask,
  type FuneralTaskRecord,
} from '../cases/funeralTaskService'
import { prisma } from '../lib/prisma'
import { createFuneralTaskSchema, updateFuneralTaskSchema } from '../cases/taskValidation'
import { requireAdminSession, requireSession } from '../middleware/session'
import { bridgeNotifyFuneralTask } from '../whatsapp/bridgeClient'
import {
  formatFuneralTaskAssignment,
  formatFuneralTaskGroupUpdate,
} from '../whatsapp/taskCommands'

type ChannelStatus = { status: 'sent' | 'failed' | 'skipped'; detail?: string }

function taskResponse(task: FuneralTaskRecord) {
  const staff = task.assignee
  const updates = task.updates.map((update) => ({
    id: update.id,
    status: update.status,
    source: update.source,
    note: update.note,
    createdAt: update.createdAt,
    author: `${update.actor?.adminProfile?.firstName ?? ''} ${update.actor?.adminProfile?.lastName ?? ''}`.trim() || 'Fidelity staff',
  }))
  return {
    id: task.id,
    code: task.code,
    caseId: task.caseId,
    caseReference: task.case.reference,
    title: task.title,
    description: task.description,
    priority: task.priority,
    status: task.status,
    dueAt: task.dueAt,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    assignedTo: {
      id: staff.id,
      name: `${staff.adminProfile?.firstName ?? ''} ${staff.adminProfile?.lastName ?? ''}`.trim() || 'Fidelity staff',
      jobTitle: staff.adminProfile?.jobTitle,
      phoneNumber: staff.phoneNumber,
    },
    updates,
  }
}

function bridgeChannelStatus(
  result: { ok: boolean; status: number; data: unknown },
  channel: 'staff' | 'group',
): ChannelStatus {
  const data = typeof result.data === 'object' && result.data !== null
    ? result.data as Record<string, unknown>
    : null
  const delivery = data?.[channel]
  if (typeof delivery === 'object' && delivery !== null) {
    const channelResult = delivery as { ok?: unknown; error?: unknown }
    if (channelResult.ok === true) return { status: 'sent' }
    if (typeof channelResult.error === 'string') return { status: 'failed', detail: channelResult.error }
  }
  const detail = typeof data?.error === 'string' ? data.error : `WhatsApp bridge request failed (HTTP ${result.status}).`
  return { status: 'failed', detail }
}

function hasActiveConsentedGroup(task: FuneralTaskRecord): boolean {
  const group = task.case?.whatsappGroup
  return Boolean(task.case?.whatsappConsentAt && group?.status === 'ACTIVE' && group.groupJid)
}

async function notifyTask(task: FuneralTaskRecord, sendStaff: boolean): Promise<{ staff: ChannelStatus; group: ChannelStatus }> {
  const activeGroup = hasActiveConsentedGroup(task) ? task.case.whatsappGroup : null
  const staffPhone = sendStaff ? task.assignee.phoneNumber : null
  const hasDestination = Boolean(staffPhone || activeGroup?.groupJid)
  const result = hasDestination
    ? await bridgeNotifyFuneralTask({
        ...(staffPhone ? { staffPhone, staffText: formatFuneralTaskAssignment(task) } : {}),
        ...(activeGroup?.groupJid ? { groupJid: activeGroup.groupJid, groupText: formatFuneralTaskGroupUpdate(task) } : {}),
      })
    : { ok: false, status: 503, data: { error: 'WhatsApp is not configured for this task.' } }

  return {
    staff: sendStaff
      ? staffPhone
        ? bridgeChannelStatus(result, 'staff')
        : { status: 'failed', detail: 'The assigned staff account has no WhatsApp phone number.' }
      : { status: 'skipped' },
    group: activeGroup?.groupJid
      ? bridgeChannelStatus(result, 'group')
      : { status: 'skipped', detail: 'No active, consented case group is available.' },
  }
}

function respondWithTaskError(res: import('express').Response, error: unknown): boolean {
  if (!(error instanceof FuneralTaskError)) return false
  res.status(error.statusCode).json({ code: error.code, message: error.message })
  return true
}

export function createFuneralTaskRouter(): Router {
  const router = Router()

  router.get('/me/funeral-tasks', requireSession, async (req, res, next) => {
    if (req.sessionUser!.role !== 'ADMIN') {
      res.status(403).json({ code: 'forbidden', message: 'Fidelity staff access is required.' })
      return
    }
    try {
      const tasks = await listAssignedFuneralTasks(req.sessionUser!.userId)
      res.json(tasks.map(taskResponse))
    } catch (error) {
      next(error)
    }
  })

  router.patch('/me/funeral-tasks/:taskId', requireSession, async (req, res, next) => {
    if (req.sessionUser!.role !== 'ADMIN') {
      res.status(403).json({ code: 'forbidden', message: 'Fidelity staff access is required.' })
      return
    }
    const taskId = z.string().uuid().safeParse(req.params.taskId)
    if (!taskId.success) {
      res.status(404).json({ code: 'not_found', message: 'Task not found.' })
      return
    }
    const parsed = updateFuneralTaskSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Check the task update.' })
      return
    }
    try {
      const task = await updateFuneralCaseTask({
        taskId: taskId.data,
        actorUserId: req.sessionUser!.userId,
        status: parsed.data.status,
        note: parsed.data.note,
        source: 'PROFILE',
      })
      const notification = await notifyTask(task, false)
      res.json({ task: taskResponse(task), notification })
    } catch (error) {
      if (respondWithTaskError(res, error)) return
      next(error)
    }
  })

  router.post('/admin/funeral-cases/:caseId/tasks', requireAdminSession, requirePermission('cases', 'edit'), async (req, res, next) => {
    const caseId = caseIdSchema.safeParse(req.params.caseId)
    if (!caseId.success) {
      res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
      return
    }
    const parsed = createFuneralTaskSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Check the task details.' })
      return
    }
    try {
      const scope = branchScope(req, 'cases', 'edit')
      if (!scope.all) {
        const funeralCase = await prisma.funeralCase.findUnique({ where: { id: caseId.data }, select: { branchId: true } })
        if (!inScope(scope, funeralCase?.branchId)) {
          res.status(404).json({ code: 'not_found', message: 'Funeral case not found.' })
          return
        }
      }
      const task = await createFuneralCaseTask({
        caseId: caseId.data,
        assignedStaffUserId: parsed.data.assignedStaffUserId,
        createdByUserId: req.sessionUser!.userId,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
      })
      const notification = await notifyTask(task, true)
      res.status(201).json({ task: taskResponse(task), notification })
    } catch (error) {
      if (respondWithTaskError(res, error)) return
      next(error)
    }
  })

  return router
}
