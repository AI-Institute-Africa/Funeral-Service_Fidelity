import { createHmac, timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'

export type SessionClaims = { userId: string; role: 'CUSTOMER' | 'ADMIN'; sid: string }

declare global {
  namespace Express {
    interface Request {
      sessionUser?: SessionClaims & { phoneNumber: string | null; mfa: boolean; assignments: Array<{ role: string; branchId: string | null }> }
    }
  }
}

export const SESSION_COOKIE = 'sid'

/** Reads values such as "7d", "12h", "30m" or a plain number of seconds. */
export function parseDurationSeconds(value: string, fallback: number): number {
  const match = /^(\d+)\s*([smhd]?)$/i.exec(value.trim())
  if (!match) return fallback
  const units: Record<string, number> = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }
  return Number(match[1]) * units[match[2].toLowerCase()]
}
export const SESSION_TTL_SECONDS = parseDurationSeconds(env.jwtExpiresIn, 7 * 24 * 60 * 60)

function sign(payload: string): string {
  return createHmac('sha256', env.jwtSecret).update(payload).digest('base64url')
}

export function createSessionToken(claims: SessionClaims, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({
    ...claims,
    exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS,
  })).toString('base64url')
  return `${payload}.${sign(payload)}`
}

/** Short-lived signed token for steps between OTP and a full session (the second-step challenge). */
export function createStepToken(payload: Record<string, string>, purpose: string, ttlSeconds: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, purpose, exp: Math.floor(now / 1000) + ttlSeconds })).toString('base64url')
  return `${body}.${sign(body)}`
}

export function readStepToken(token: string, purpose: string, now = Date.now()): Record<string, string> | null {
  const [body, signature, extra] = token.split('.')
  if (!body || !signature || extra) return null
  const a = Buffer.from(signature)
  const b = Buffer.from(sign(body))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>
    if (parsed.purpose !== purpose || typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(now / 1000)) return null
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'string')) as Record<string, string>
  } catch {
    return null
  }
}

export function readSessionToken(token: string, now = Date.now()): SessionClaims | null {
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return null
  const expected = sign(payload)
  const actualBytes = Buffer.from(signature)
  const expectedBytes = Buffer.from(expected)
  if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes)) return null
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<SessionClaims> & { exp?: number }
    if (
      typeof parsed.userId !== 'string' ||
      (parsed.role !== 'CUSTOMER' && parsed.role !== 'ADMIN') ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(now / 1000)
    ) return null
    return { userId: parsed.userId, role: parsed.role, sid: parsed.sid }
  } catch {
    return null
  }
}

export function setSessionCookie(res: Response, claims: SessionClaims) {
  res.cookie(SESSION_COOKIE, createSessionToken(claims), {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS * 1000,
  })
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
  })
}

function cookieValue(req: Request, name: string): string | undefined {
  const raw = req.header('cookie')
  if (!raw) return undefined
  for (const part of raw.split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key === name) return decodeURIComponent(value.join('='))
  }
  return undefined
}

export async function loadSessionUser(req: Request, _res: Response, next: NextFunction) {
  const token = cookieValue(req, SESSION_COOKIE)
  const claims = token ? readSessionToken(token) : null
  if (!claims) {
    next()
    return
  }
  try {
    const [user, session] = await Promise.all([
      prisma.user.findUnique({
        where: { id: claims.userId },
        select: { id: true, role: true, phoneNumber: true, isActive: true, roleAssignments: { select: { role: true, branchId: true } } },
      }),
      prisma.session.findUnique({ where: { id: claims.sid } }),
    ])
    const now = Date.now()
    // A session counts only while its row is live. Staff also need the second step passed and must not be idle.
    const live = !!session && session.userId === claims.userId && !session.revokedAt && session.expiresAt.getTime() > now
    const staffOk = user?.role !== 'ADMIN' || (!!session?.mfa && now - (session?.lastSeenAt.getTime() ?? 0) < env.staffIdleMinutes * 60_000)
    if (user?.isActive && user.role === claims.role && live && staffOk) {
      if (session && now - session.lastSeenAt.getTime() > 60_000) {
        void prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } }).catch(() => {})
      }
      // Roles are read from the database on every request, so removing a role takes effect immediately.
      req.sessionUser = { userId: user.id, role: user.role, sid: claims.sid, mfa: !!session?.mfa, phoneNumber: user.phoneNumber, assignments: user.role === 'ADMIN' ? user.roleAssignments : [] }
    }
    next()
  } catch (error) {
    // Fail closed: if the user cannot be verified against the database, the request stays unauthenticated.
    console.error('[session] Could not verify the session user:', error instanceof Error ? error.message : error)
    next()
  }
}

export function requireSession(req: Request, res: Response, next: NextFunction) {
  if (!req.sessionUser) {
    res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
    return
  }
  next()
}

export function requireAdminSession(req: Request, res: Response, next: NextFunction) {
  if (!req.sessionUser) {
    res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
    return
  }
  if (req.sessionUser.role !== 'ADMIN') {
    res.status(403).json({ code: 'forbidden', message: 'Administrator access is required.' })
    return
  }
  next()
}
