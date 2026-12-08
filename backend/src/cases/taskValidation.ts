import { z } from 'zod'

export const funeralTaskStatusSchema = z.enum(['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'])

export const createFuneralTaskSchema = z.object({
  assignedStaffUserId: z.string().uuid(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
})

export const updateFuneralTaskSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'COMPLETED', 'BLOCKED']),
  note: z.string().trim().min(1).max(500).optional(),
}).superRefine((value, context) => {
  if (value.status === 'BLOCKED' && !value.note) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'Add a short reason when blocking a task.' })
  }
})
