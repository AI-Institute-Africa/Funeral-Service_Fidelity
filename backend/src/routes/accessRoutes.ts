import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { branchScope, hasPermission, inScope, requirePermission } from '../access/guards'
import { maskPhone } from '../access/mask'
import { STAFF_ROLES, matrixFor, type StaffRoleName } from '../access/permissions'
import { auditFromRequest, verifyAuditChain } from '../audit/audit'
import { prisma } from '../lib/prisma'
import { rateLimit } from '../middleware/rateLimit'
import { revokeUserSessions } from '../security/sessions'

const revealSchema = z.object({
  entity: z.enum(['operationCase', 'funeralCase', 'customer']),
  id: z.string().min(1).max(100),
  field: z.literal('phone'),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.').max(500),
})

const assignSchema = z.object({
  role: z.enum(STAFF_ROLES),
  branchId: z.string().uuid().nullable().default(null),
})

/** Role and branch administration, the reveal action and the audit viewer. Mounted under /api/admin. */
export function createAccessRouter(): Router {
  const router = Router()

  // Reveal one masked value. The reason is recorded before the value leaves the server.
  router.post(
    '/reveal',
    rateLimit({ name: 'reveal', windowMs: 60_000, max: 20, key: (req) => req.sessionUser?.userId ?? req.ip ?? 'unknown' }),
    async (req, res, next) => {
      try {
        const parsed = revealSchema.safeParse(req.body)
        if (!parsed.success) {
          res.status(422).json({ code: 'validation_failed', message: parsed.error.issues[0]?.message ?? 'Check the request.' })
          return
        }
        const { entity, id, reason } = parsed.data
        let value: string | null = null
        let allowed = false

        if (entity === 'operationCase') {
          const row = await prisma.operationCase.findUnique({ where: { id }, select: { phone: true, branchId: true } })
          allowed = !!row && hasPermission(req, 'cases', 'view') && inScope(branchScope(req, 'cases', 'view'), row.branchId)
          value = row?.phone ?? null
        } else if (entity === 'funeralCase') {
          const row = await prisma.funeralCase.findUnique({ where: { id }, select: { contactPhone: true, branchId: true } })
          allowed = !!row && hasPermission(req, 'cases', 'view') && inScope(branchScope(req, 'cases', 'view'), row.branchId)
          value = row?.contactPhone ?? null
        } else {
          const row = await prisma.user.findUnique({ where: { id }, select: { phoneNumber: true, role: true } })
          allowed = !!row && row.role === 'CUSTOMER' && (hasPermission(req, 'contacts', 'view') || hasPermission(req, 'contacts', 'edit'))
          value = row?.phoneNumber ?? null
        }

        // Same answer for "not found" and "not allowed" so reveal cannot be used to probe for records.
        if (!allowed || !value) {
          res.status(404).json({ code: 'not_found', message: 'Nothing to reveal.' })
          return
        }
        await auditFromRequest(req, { action: 'reveal', entityType: entity, entityId: id, reason, detail: { field: 'phone' } })
        res.setHeader('Cache-Control', 'no-store')
        res.json({ field: 'phone', value })
      } catch (error) {
        next(error)
      }
    },
  )

  // What the signed-in staff member may do, so the app can show the right screens. The server still checks every request.
  router.get('/me/access', (req, res) => {
    const assignments = req.sessionUser?.assignments ?? []
    res.json({
      assignments,
      permissions: assignments.map((a) => ({ role: a.role, branchId: a.branchId, modules: matrixFor(a.role as StaffRoleName) })),
    })
  })

  // ---- Users and roles (admin module) ----
  router.get('/branches', requirePermission('admin', 'view'), async (_req, res, next) => {
    try {
      res.json(await prisma.branch.findMany({ orderBy: { name: 'asc' } }))
    } catch (error) {
      next(error)
    }
  })

  router.post('/branches', requirePermission('admin', 'edit'), async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      if (name.length < 2 || name.length > 80) {
        res.status(422).json({ code: 'validation_failed', message: 'Give the branch a name.' })
        return
      }
      const branch = await prisma.branch.create({ data: { name } })
      await auditFromRequest(req, { action: 'branch.create', entityType: 'branch', entityId: branch.id, detail: { name } })
      res.status(201).json(branch)
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        res.status(409).json({ code: 'branch_exists', message: 'A branch with this name already exists.' })
        return
      }
      next(error)
    }
  })

  router.get('/users', requirePermission('admin', 'view'), async (_req, res, next) => {
    try {
      const users = await prisma.user.findMany({
        where: { role: 'ADMIN' },
        select: {
          id: true, phoneNumber: true, isActive: true, lastLoginAt: true,
          adminProfile: { select: { firstName: true, lastName: true, jobTitle: true } },
          roleAssignments: { select: { id: true, role: true, branchId: true } },
        },
        orderBy: { createdAt: 'asc' },
      })
      res.json(users.map((u) => ({
        id: u.id,
        name: `${u.adminProfile?.firstName ?? ''} ${u.adminProfile?.lastName ?? ''}`.trim(),
        jobTitle: u.adminProfile?.jobTitle ?? null,
        phone: maskPhone(u.phoneNumber),
        isActive: u.isActive,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        roles: u.roleAssignments,
      })))
    } catch (error) {
      next(error)
    }
  })

  router.post('/users/:userId/roles', requirePermission('admin', 'edit'), async (req, res, next) => {
    try {
      const parsed = assignSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Choose a role and, if needed, a branch.' })
        return
      }
      const target = await prisma.user.findUnique({ where: { id: String(req.params.userId) }, select: { id: true, role: true } })
      if (!target || target.role !== 'ADMIN') {
        res.status(404).json({ code: 'not_found', message: 'Staff member not found.' })
        return
      }
      if (parsed.data.branchId && !(await prisma.branch.findUnique({ where: { id: parsed.data.branchId }, select: { id: true } }))) {
        res.status(422).json({ code: 'validation_failed', message: 'That branch does not exist.' })
        return
      }
      const existing = await prisma.userRoleAssignment.findFirst({ where: { userId: target.id, role: parsed.data.role, branchId: parsed.data.branchId } })
      if (existing) {
        res.json(existing)
        return
      }
      // The record comes first: a role is never granted without an audit entry.
      await auditFromRequest(req, { action: 'role.grant', entityType: 'user', entityId: target.id, detail: parsed.data })
      const created = await prisma.userRoleAssignment.create({
        data: { userId: target.id, role: parsed.data.role, branchId: parsed.data.branchId, grantedBy: req.sessionUser!.userId },
      })
      // The person signs in again so their session carries exactly the new access.
      await revokeUserSessions(target.id)
      res.status(201).json(created)
    } catch (error) {
      next(error)
    }
  })

  router.delete('/users/:userId/roles/:assignmentId', requirePermission('admin', 'edit'), async (req, res, next) => {
    try {
      const assignment = await prisma.userRoleAssignment.findFirst({ where: { id: String(req.params.assignmentId), userId: String(req.params.userId) } })
      if (!assignment) {
        res.status(404).json({ code: 'not_found', message: 'Role assignment not found.' })
        return
      }
      // Keep at least one super admin so the system can always be administered.
      if (assignment.role === 'SUPER_ADMIN' && (await prisma.userRoleAssignment.count({ where: { role: 'SUPER_ADMIN' } })) <= 1) {
        res.status(409).json({ code: 'last_super_admin', message: 'There must always be at least one super admin.' })
        return
      }
      await auditFromRequest(req, { action: 'role.revoke', entityType: 'user', entityId: assignment.userId, detail: { role: assignment.role, branchId: assignment.branchId } })
      await prisma.userRoleAssignment.delete({ where: { id: assignment.id } })
      await revokeUserSessions(assignment.userId)
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  // Remote sign-out: a lost phone, a leaver, or a role that should not have been granted.
  router.post('/users/:userId/sessions/revoke', requirePermission('admin', 'edit'), async (req, res, next) => {
    try {
      const userId = String(req.params.userId)
      await auditFromRequest(req, { action: 'session.revoke_all', entityType: 'user', entityId: userId })
      res.json({ revoked: await revokeUserSessions(userId) })
    } catch (error) {
      next(error)
    }
  })

  // Lost authenticator and no recovery codes: the person enrols again at their next sign-in.
  router.post('/users/:userId/mfa/reset', requirePermission('admin', 'edit'), async (req, res, next) => {
    try {
      const userId = String(req.params.userId)
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
      if (reason.length < 10) {
        res.status(422).json({ code: 'validation_failed', message: 'Give a reason of at least 10 characters.' })
        return
      }
      await auditFromRequest(req, { action: 'mfa.reset', entityType: 'user', entityId: userId, reason })
      await prisma.$transaction([
        prisma.staffMfa.deleteMany({ where: { userId } }),
        prisma.recoveryCode.deleteMany({ where: { userId } }),
      ])
      await revokeUserSessions(userId)
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  // ---- Audit viewer: super admin and privacy officer only (both hold admin:view). Reading it is itself recorded. ----
  router.get('/audit-events', requirePermission('admin', 'view'), async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500)
      const before = typeof req.query.before === 'string' && /^\d+$/.test(req.query.before) ? BigInt(req.query.before) : undefined
      const rows = await prisma.auditEvent.findMany({
        where: {
          ...(before ? { seq: { lt: before } } : {}),
          ...(typeof req.query.entityType === 'string' ? { entityType: req.query.entityType } : {}),
          ...(typeof req.query.actorId === 'string' ? { actorId: req.query.actorId } : {}),
        },
        orderBy: { seq: 'desc' },
        take: limit,
      })
      await auditFromRequest(req, { action: 'audit.view', entityType: 'audit', detail: { limit } })
      res.json(rows.map((r) => ({ ...r, seq: r.seq.toString(), at: r.at.toISOString() })))
    } catch (error) {
      next(error)
    }
  })

  router.get('/audit-events/verify', requirePermission('admin', 'view'), async (_req, res, next) => {
    try {
      const broken = await verifyAuditChain()
      res.json({ intact: broken === null, firstBrokenSeq: broken === null ? null : broken.toString() })
    } catch (error) {
      next(error)
    }
  })

  return router
}
