import { Router } from 'express'
import { z } from 'zod'
import { auditFromRequest, recordAudit } from '../audit/audit'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'
import { rateLimit } from '../middleware/rateLimit'
import { readStepToken } from '../middleware/session'
import { startSession } from '../security/sessions'
import { decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, normaliseRecoveryCode, otpauthUrl, verifyTotp } from '../security/totp'

export const MFA_CHALLENGE_PURPOSE = 'mfa'
const MAX_FAILURES = 5
const LOCK_MS = 15 * 60_000

const challengeSchema = z.object({ challenge: z.string().min(10).max(2000) })

function refuse(res: import('express').Response, status: number, code: string, message: string) {
  res.status(status).json({ code, message })
}

/**
 * Second step for staff. Reached only with a challenge token, which the sign-in route hands out after the one-time code
 * is correct. No session exists until a code or recovery code is accepted here.
 */
export function createMfaRouter(loadPublicUser: (userId: string) => Promise<unknown>): Router {
  const router = Router()
  const limiter = rateLimit({ name: 'mfa', windowMs: 10 * 60_000, max: 30 })

  async function staffFromChallenge(token: string) {
    const claims = readStepToken(token, MFA_CHALLENGE_PURPOSE)
    if (!claims?.userId) return null
    const user = await prisma.user.findUnique({ where: { id: claims.userId }, select: { id: true, role: true, isActive: true, phoneNumber: true } })
    return user?.isActive && user.role === 'ADMIN' ? user : null
  }

  async function recordFailure(userId: string, req: import('express').Request) {
    const mfa = await prisma.staffMfa.update({ where: { userId }, data: { failedAttempts: { increment: 1 } }, select: { failedAttempts: true } })
    await recordAudit({ action: 'auth.mfa.failed', entityType: 'user', entityId: userId, actorId: userId, ip: req.ip ?? null }).catch(() => {})
    if (mfa.failedAttempts >= MAX_FAILURES) {
      await prisma.staffMfa.update({ where: { userId }, data: { lockedUntil: new Date(Date.now() + LOCK_MS), failedAttempts: 0 } })
      await recordAudit({ action: 'auth.mfa.locked', entityType: 'user', entityId: userId, actorId: userId, ip: req.ip ?? null }).catch(() => {})
    }
  }

  router.post('/mfa/enrol/start', limiter, async (req, res, next) => {
    try {
      const parsed = challengeSchema.safeParse(req.body)
      const user = parsed.success ? await staffFromChallenge(parsed.data.challenge) : null
      if (!user) return refuse(res, 401, 'challenge_invalid', 'Sign in again to continue.')
      const existing = await prisma.staffMfa.findUnique({ where: { userId: user.id } })
      if (existing?.enabledAt) return refuse(res, 409, 'mfa_already_enrolled', 'Two-step sign-in is already set up. Enter a code from your authenticator app.')
      const secret = generateSecret()
      await prisma.staffMfa.upsert({
        where: { userId: user.id },
        create: { userId: user.id, secretEnc: encryptSecret(secret, env.mfaEncryptionKey) },
        update: { secretEnc: encryptSecret(secret, env.mfaEncryptionKey), failedAttempts: 0 },
      })
      res.setHeader('Cache-Control', 'no-store')
      res.json({ secret, otpauthUrl: otpauthUrl(secret, user.phoneNumber ?? user.id) })
    } catch (error) {
      next(error)
    }
  })

  router.post('/mfa/enrol/confirm', limiter, async (req, res, next) => {
    try {
      const parsed = challengeSchema.extend({ code: z.string().trim() }).safeParse(req.body)
      const user = parsed.success ? await staffFromChallenge(parsed.data.challenge) : null
      if (!parsed.success || !user) return refuse(res, 401, 'challenge_invalid', 'Sign in again to continue.')
      const mfa = await prisma.staffMfa.findUnique({ where: { userId: user.id } })
      if (!mfa || mfa.enabledAt) return refuse(res, 409, 'mfa_not_pending', 'Start the set-up again.')
      if (mfa.lockedUntil && mfa.lockedUntil > new Date()) return refuse(res, 429, 'mfa_locked', 'Too many wrong codes. Try again in 15 minutes.')
      const step = verifyTotp(decryptSecret(mfa.secretEnc, env.mfaEncryptionKey), parsed.data.code)
      if (step === null) {
        await recordFailure(user.id, req)
        return refuse(res, 401, 'mfa_invalid', 'That code is not right. Check your authenticator app and try again.')
      }
      const codes = generateRecoveryCodes(10)
      // The record comes first: two-step sign-in is never switched on without an audit entry.
      await auditFromRequest(req, { action: 'auth.mfa.enrolled', entityType: 'user', entityId: user.id }).catch(() => {})
      await prisma.$transaction([
        prisma.staffMfa.update({ where: { userId: user.id }, data: { enabledAt: new Date(), lastUsedStep: step, failedAttempts: 0 } }),
        prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
        prisma.recoveryCode.createMany({ data: codes.map((code) => ({ userId: user.id, codeHash: hashRecoveryCode(code, env.mfaEncryptionKey) })) }),
      ])
      await startSession(req, res, { userId: user.id, role: 'ADMIN', mfa: true })
      res.setHeader('Cache-Control', 'no-store')
      res.json({ user: await loadPublicUser(user.id), recoveryCodes: codes })
    } catch (error) {
      next(error)
    }
  })

  router.post('/mfa/verify', limiter, async (req, res, next) => {
    try {
      const parsed = challengeSchema.extend({ code: z.string().trim().optional(), recoveryCode: z.string().trim().optional() }).safeParse(req.body)
      const user = parsed.success ? await staffFromChallenge(parsed.data.challenge) : null
      if (!parsed.success || !user || (!parsed.data.code && !parsed.data.recoveryCode)) {
        return refuse(res, 401, 'challenge_invalid', 'Sign in again to continue.')
      }
      const mfa = await prisma.staffMfa.findUnique({ where: { userId: user.id } })
      if (!mfa?.enabledAt) return refuse(res, 409, 'mfa_not_enrolled', 'Set up two-step sign-in first.')
      if (mfa.lockedUntil && mfa.lockedUntil > new Date()) return refuse(res, 429, 'mfa_locked', 'Too many wrong codes. Try again in 15 minutes.')

      let ok = false
      if (parsed.data.code) {
        const step = verifyTotp(decryptSecret(mfa.secretEnc, env.mfaEncryptionKey), parsed.data.code)
        // A step already used cannot be used again, so a code seen over a shoulder or in logs is worthless.
        if (step !== null && (mfa.lastUsedStep === null || step > mfa.lastUsedStep)) {
          const claimed = await prisma.staffMfa.updateMany({
            where: { userId: user.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
            data: { lastUsedStep: step, failedAttempts: 0 },
          })
          ok = claimed.count === 1
        }
      } else if (parsed.data.recoveryCode && normaliseRecoveryCode(parsed.data.recoveryCode).length === 10) {
        const used = await prisma.recoveryCode.updateMany({
          where: { userId: user.id, usedAt: null, codeHash: hashRecoveryCode(parsed.data.recoveryCode, env.mfaEncryptionKey) },
          data: { usedAt: new Date() },
        })
        ok = used.count === 1
        if (ok) await auditFromRequest(req, { action: 'auth.recovery_code_used', entityType: 'user', entityId: user.id }).catch(() => {})
      }

      if (!ok) {
        await recordFailure(user.id, req)
        return refuse(res, 401, 'mfa_invalid', 'That code is not right. Check your authenticator app and try again.')
      }
      await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => {})
      await startSession(req, res, { userId: user.id, role: 'ADMIN', mfa: true })
      await recordAudit({ action: 'auth.signin.staff', entityType: 'user', entityId: user.id, actorId: user.id, ip: req.ip ?? null }).catch(() => {})
      const remaining = parsed.data.recoveryCode ? await prisma.recoveryCode.count({ where: { userId: user.id, usedAt: null } }) : undefined
      res.json({ user: await loadPublicUser(user.id), ...(remaining !== undefined ? { recoveryCodesLeft: remaining } : {}) })
    } catch (error) {
      next(error)
    }
  })

  return router
}
