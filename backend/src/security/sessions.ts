import type { Request, Response } from 'express'
import { prisma } from '../lib/prisma'
import { SESSION_TTL_SECONDS, setSessionCookie } from '../middleware/session'

/** Creates the session row and sets the cookie. Staff pass `mfa: true` only after the second step. */
export async function startSession(req: Request, res: Response, input: { userId: string; role: 'CUSTOMER' | 'ADMIN'; mfa: boolean }) {
  const row = await prisma.session.create({
    data: {
      userId: input.userId,
      mfa: input.mfa,
      expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
      ip: req.ip ?? null,
      userAgent: (req.header('user-agent') ?? '').slice(0, 300) || null,
    },
    select: { id: true },
  })
  setSessionCookie(res, { userId: input.userId, role: input.role, sid: row.id })
  return row.id
}

export async function revokeSession(sid: string) {
  await prisma.session.updateMany({ where: { id: sid, revokedAt: null }, data: { revokedAt: new Date() } })
}

/** Signs a person out everywhere: used on role changes, a lost phone, or a leaver. */
export async function revokeUserSessions(userId: string) {
  const result = await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
  return result.count
}
