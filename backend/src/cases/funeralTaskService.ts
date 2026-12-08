import { randomUUID } from 'node:crypto'
import type { FuneralCaseTaskStatus, Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'

const taskInclude = {
  assignee: {
    select: { id: true, phoneNumber: true, adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } } },
  },
  case: {
    select: {
      id: true,
      reference: true,
      deceasedName: true,
      whatsappConsentAt: true,
      whatsappGroup: { select: { status: true, groupJid: true } },
    },
  },
  updates: {
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { actor: { select: { id: true, adminProfile: { select: { firstName: true, lastName: true } } } } },
  },
} satisfies Prisma.FuneralCaseTaskInclude

export type FuneralTaskRecord = Prisma.FuneralCaseTaskGetPayload<{ include: typeof taskInclude }>
export type FuneralTaskSource = 'ADMIN' | 'PROFILE' | 'WHATSAPP'

export class FuneralTaskError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
  ) {
    super(message)
    this.name = 'FuneralTaskError'
  }
}

export function requireUnambiguousWhatsAppTask<T extends { id: string; code: string; title: string }>(tasks: T[]): T {
  if (tasks.length === 0) {
    throw new FuneralTaskError('You have no open assigned tasks to update.', 404, 'no_open_tasks')
  }
  if (tasks.length > 1) {
    const taskCodes = tasks.map((task) => task.code).join(', ')
    throw new FuneralTaskError(`You have multiple open tasks. Reply DONE followed by the task code: ${taskCodes}.`, 409, 'task_reference_required')
  }
  return tasks[0]
}

export function assertFuneralTaskUpdateAllowed(input: {
  assignedToUserId: string
  actorUserId: string
  currentStatus: FuneralCaseTaskStatus
  nextStatus: Exclude<FuneralCaseTaskStatus, 'ASSIGNED'>
  source: FuneralTaskSource
  note?: string
  allowReopen?: boolean
}): void {
  if (input.source !== 'ADMIN' && input.assignedToUserId !== input.actorUserId) {
    throw new FuneralTaskError('This task is not assigned to your staff account.', 403, 'task_not_assigned')
  }
  if (input.currentStatus === 'COMPLETED' && input.nextStatus !== 'COMPLETED' && !input.allowReopen) {
    throw new FuneralTaskError('Completed tasks cannot be reopened by staff.', 409, 'task_completed')
  }
  if (input.nextStatus === 'BLOCKED' && !input.note?.trim()) {
    throw new FuneralTaskError('Add a short reason when blocking a task.', 422, 'blocker_required')
  }
}

function createTaskCode(): string {
  return `FT-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`
}

export async function listAssignedFuneralTasks(userId: string): Promise<FuneralTaskRecord[]> {
  return prisma.funeralCaseTask.findMany({
    where: { assignedToUserId: userId },
    include: taskInclude,
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
  })
}

export async function listFuneralCaseTasks(caseIds: string[]): Promise<FuneralTaskRecord[]> {
  if (!caseIds.length) return []
  return prisma.funeralCaseTask.findMany({
    where: { caseId: { in: caseIds } },
    include: taskInclude,
    orderBy: [{ createdAt: 'asc' }],
  })
}

export async function createFuneralCaseTask(input: {
  caseId: string
  assignedStaffUserId: string
  createdByUserId: string
  title: string
  description?: string | null
  priority: 'NORMAL' | 'HIGH' | 'URGENT'
  dueAt?: Date | null
}): Promise<FuneralTaskRecord> {
  const creator = await prisma.user.findFirst({
    where: { id: input.createdByUserId, role: 'ADMIN', isActive: true },
    select: { id: true },
  })
  if (!creator) throw new FuneralTaskError('An active Fidelity administrator session is required.', 403, 'forbidden')

  const staff = await prisma.user.findFirst({
    where: { id: input.assignedStaffUserId, role: 'ADMIN', isActive: true },
    select: { id: true },
  })
  if (!staff) throw new FuneralTaskError('Choose an active Fidelity staff member.', 422, 'invalid_staff')

  const existingCase = await prisma.funeralCase.findUnique({ where: { id: input.caseId }, select: { id: true } })
  if (!existingCase) throw new FuneralTaskError('Funeral case not found.', 404, 'not_found')

  return prisma.$transaction(async (transaction) => {
    const now = new Date()
    const task = await transaction.funeralCaseTask.create({
      data: {
        id: randomUUID(),
        code: createTaskCode(),
        caseId: input.caseId,
        assignedToUserId: staff.id,
        createdByUserId: input.createdByUserId,
        title: input.title,
        description: input.description || null,
        priority: input.priority,
        dueAt: input.dueAt ?? null,
        status: 'ASSIGNED',
        updates: {
          create: {
            id: randomUUID(),
            actorUserId: input.createdByUserId,
            source: 'ADMIN',
            status: 'ASSIGNED',
            note: 'Task assigned.',
          },
        },
      },
      include: taskInclude,
    })
    await transaction.funeralCase.update({ where: { id: input.caseId }, data: { updatedAt: now } })
    await transaction.auditLog.create({
      data: {
        actorUserId: input.createdByUserId,
        entityType: 'funeral_case_task',
        entityId: task.id,
        actionType: 'CREATE',
        detailsJson: {
          action: 'assign_funeral_task',
          caseId: input.caseId,
          assignedToUserId: staff.id,
          code: task.code,
          title: task.title,
        },
      },
    })
    return task
  })
}

export async function updateFuneralCaseTask(input: {
  taskId: string
  actorUserId: string
  status: Exclude<FuneralCaseTaskStatus, 'ASSIGNED'>
  note?: string
  source: FuneralTaskSource
  allowReopen?: boolean
}): Promise<FuneralTaskRecord> {
  return prisma.$transaction(async (transaction) => {
    const current = await transaction.funeralCaseTask.findUnique({
      where: { id: input.taskId },
      include: { case: { select: { id: true, reference: true } } },
    })
    if (!current) throw new FuneralTaskError('Task not found.', 404, 'not_found')
    const actor = await transaction.user.findFirst({
      where: { id: input.actorUserId, role: 'ADMIN', isActive: true },
      select: { id: true },
    })
    if (!actor) throw new FuneralTaskError('An active Fidelity staff session is required.', 403, 'forbidden')
    assertFuneralTaskUpdateAllowed({
      assignedToUserId: current.assignedToUserId,
      actorUserId: input.actorUserId,
      currentStatus: current.status,
      nextStatus: input.status,
      source: input.source,
      note: input.note,
      allowReopen: input.allowReopen,
    })

    const now = new Date()
    await transaction.funeralCaseTaskUpdate.create({
      data: {
        id: randomUUID(),
        taskId: current.id,
        actorUserId: input.actorUserId,
        source: input.source,
        status: input.status,
        note: input.note?.trim() || null,
      },
    })
    const updated = await transaction.funeralCaseTask.update({
      where: { id: current.id },
      data: {
        status: input.status,
        completedAt: input.status === 'COMPLETED' ? now : null,
      },
      include: taskInclude,
    })
    await transaction.funeralCase.update({ where: { id: current.case.id }, data: { updatedAt: now } })
    await transaction.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        entityType: 'funeral_case_task',
        entityId: current.id,
        actionType: 'UPDATE',
        detailsJson: {
          action: 'update_funeral_task',
          caseId: current.case.id,
          source: input.source,
          fromStatus: current.status,
          toStatus: input.status,
        },
      },
    })
    return updated
  })
}

export async function updateFuneralTaskFromWhatsApp(input: {
  phoneNumber: string
  code?: string
  status: Exclude<FuneralCaseTaskStatus, 'ASSIGNED'>
  note?: string
}): Promise<FuneralTaskRecord> {
  const staff = await prisma.user.findFirst({
    where: { phoneNumber: input.phoneNumber, role: 'ADMIN', isActive: true },
    select: { id: true },
  })
  if (!staff) throw new FuneralTaskError('This WhatsApp number is not linked to an active Fidelity staff account.', 403, 'staff_not_found')

  const task = input.code
    ? await prisma.funeralCaseTask.findFirst({
        where: { code: input.code.toUpperCase(), assignedToUserId: staff.id },
        select: { id: true },
      })
    : requireUnambiguousWhatsAppTask(await prisma.funeralCaseTask.findMany({
        where: { assignedToUserId: staff.id, status: { in: ['ASSIGNED', 'IN_PROGRESS', 'BLOCKED'] } },
        select: { id: true, code: true, title: true },
        orderBy: { createdAt: 'desc' },
      }))
  if (!task) throw new FuneralTaskError('No task with that reference is assigned to this WhatsApp number.', 404, 'task_not_assigned')

  return updateFuneralCaseTask({
    taskId: task.id,
    actorUserId: staff.id,
    status: input.status,
    note: input.note,
    source: 'WHATSAPP',
  })
}
