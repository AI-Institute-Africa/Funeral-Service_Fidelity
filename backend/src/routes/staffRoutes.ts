import { Prisma } from '@prisma/client'
import { Router, type Response } from 'express'
import { z } from 'zod'
import { requirePermission } from '../access/guards'
import { prisma } from '../lib/prisma'
import { requireAdminSession } from '../middleware/session'
import { isValidPhone } from '../whatsapp/phone'

const userIdSchema = z.string().uuid()
const phoneSchema = z.string().trim().refine(isValidPhone, 'Enter a valid mobile number with country code, e.g. +263771234567.')
const jobTitleSchema = z.string().trim().max(120).transform((value) => value || null)

const createStaffSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  jobTitle: jobTitleSchema.optional(),
  phoneNumber: phoneSchema,
}).strict()

const updateStaffSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  jobTitle: jobTitleSchema.optional(),
  phoneNumber: phoneSchema.optional(),
  isActive: z.boolean().optional(),
}).strict().refine((input) => Object.keys(input).length > 0, 'Provide at least one field to update.')

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

function actorId(userId: string): string | null {
  const parsed = userIdSchema.safeParse(userId)
  return parsed.success ? parsed.data : null
}

function toStaffAccount(user: {
  id: string
  phoneNumber: string | null
  isActive: boolean
  createdAt: Date
  adminProfile: { firstName: string; lastName: string; jobTitle: string | null } | null
}) {
  const firstName = user.adminProfile?.firstName ?? ''
  const lastName = user.adminProfile?.lastName ?? ''
  return {
    id: user.id,
    firstName,
    lastName,
    name: `${firstName} ${lastName}`.trim() || 'Staff member',
    jobTitle: user.adminProfile?.jobTitle ?? null,
    phoneNumber: user.phoneNumber,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
  }
}

function sendPhoneConflict(res: Response) {
  res.status(409).json({
    code: 'account_exists',
    message: 'An account already uses this mobile number. Edit that account instead.',
  })
}

export function createStaffRouter(): Router {
  const router = Router()
  router.use(requireAdminSession)

  router.get('/', requirePermission('admin', 'view'), async (_req, res, next) => {
    try {
      const staff = await prisma.user.findMany({
        where: { role: 'ADMIN' },
        select: {
          id: true,
          phoneNumber: true,
          isActive: true,
          createdAt: true,
          adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } },
        },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      })
      res.json(staff.map(toStaffAccount))
    } catch (error) {
      next(error)
    }
  })

  router.post('/', requirePermission('admin', 'edit'), async (req, res, next) => {
    const parsed = createStaffSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({
        code: 'validation_failed',
        message: 'Enter the staff member’s name and a valid mobile number.',
        details: parsed.error.issues,
      })
      return
    }

    try {
      const existing = await prisma.user.findUnique({
        where: { phoneNumber: parsed.data.phoneNumber },
        select: { id: true },
      })
      if (existing) {
        sendPhoneConflict(res)
        return
      }

      const staff = await prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: {
            phoneNumber: parsed.data.phoneNumber,
            role: 'ADMIN',
            isActive: true,
            adminProfile: {
              create: {
                firstName: parsed.data.firstName,
                lastName: parsed.data.lastName,
                jobTitle: parsed.data.jobTitle ?? null,
                isSuperAdmin: false,
              },
            },
          },
          select: {
            id: true,
            phoneNumber: true,
            isActive: true,
            createdAt: true,
            adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } },
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: actorId(req.sessionUser!.userId),
            entityType: 'staff_account',
            entityId: created.id,
            actionType: 'CREATE',
            detailsJson: { fields: ['firstName', 'lastName', 'jobTitle', 'phoneNumber'] },
          },
        })
        return created
      })

      res.status(201).json(toStaffAccount(staff))
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        sendPhoneConflict(res)
        return
      }
      next(error)
    }
  })

  router.patch('/:userId', requirePermission('admin', 'edit'), async (req, res, next) => {
    const id = userIdSchema.safeParse(req.params.userId)
    if (!id.success) {
      res.status(404).json({ code: 'not_found', message: 'Staff account not found.' })
      return
    }
    const parsed = updateStaffSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({
        code: 'validation_failed',
        message: 'Check the staff account details and try again.',
        details: parsed.error.issues,
      })
      return
    }

    try {
      const current = await prisma.user.findFirst({
        where: { id: id.data, role: 'ADMIN' },
        select: {
          id: true,
          isActive: true,
          adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } },
        },
      })
      if (!current) {
        res.status(404).json({ code: 'not_found', message: 'Staff account not found.' })
        return
      }

      if (parsed.data.isActive === false && req.sessionUser?.userId === current.id) {
        res.status(409).json({ code: 'self_deactivation', message: 'You cannot deactivate your own staff account.' })
        return
      }
      if (parsed.data.isActive === false && current.isActive) {
        const activeAdminCount = await prisma.user.count({ where: { role: 'ADMIN', isActive: true } })
        if (activeAdminCount <= 1) {
          res.status(409).json({ code: 'last_active_admin', message: 'At least one active staff account must remain.' })
          return
        }
      }

      const updateData: Prisma.UserUpdateInput = {}
      if (parsed.data.phoneNumber !== undefined) updateData.phoneNumber = parsed.data.phoneNumber
      if (parsed.data.isActive !== undefined) updateData.isActive = parsed.data.isActive

      const profileChanged = parsed.data.firstName !== undefined
        || parsed.data.lastName !== undefined
        || parsed.data.jobTitle !== undefined
      if (profileChanged) {
        const firstName = parsed.data.firstName ?? current.adminProfile?.firstName
        const lastName = parsed.data.lastName ?? current.adminProfile?.lastName
        if (!firstName || !lastName) {
          res.status(422).json({
            code: 'profile_incomplete',
            message: 'Provide both first and last names to complete this staff profile.',
          })
          return
        }
        updateData.adminProfile = {
          upsert: {
            create: {
              firstName,
              lastName,
              jobTitle: parsed.data.jobTitle ?? current.adminProfile?.jobTitle ?? null,
              isSuperAdmin: false,
            },
            update: {
              ...(parsed.data.firstName !== undefined ? { firstName: parsed.data.firstName } : {}),
              ...(parsed.data.lastName !== undefined ? { lastName: parsed.data.lastName } : {}),
              ...(parsed.data.jobTitle !== undefined ? { jobTitle: parsed.data.jobTitle } : {}),
            },
          },
        }
      }

      const staff = await prisma.$transaction(async (transaction) => {
        const updated = await transaction.user.update({
          where: { id: id.data },
          data: updateData,
          select: {
            id: true,
            phoneNumber: true,
            isActive: true,
            createdAt: true,
            adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } },
          },
        })
        await transaction.auditLog.create({
          data: {
            actorUserId: actorId(req.sessionUser!.userId),
            entityType: 'staff_account',
            entityId: updated.id,
            actionType: 'UPDATE',
            detailsJson: { fields: Object.keys(parsed.data) },
          },
        })
        return updated
      })
      res.json(toStaffAccount(staff))
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        sendPhoneConflict(res)
        return
      }
      next(error)
    }
  })

  return router
}
