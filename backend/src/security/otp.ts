import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from '../config/env'
import { prisma } from '../lib/prisma'

const OTP_TTL_MS = 5 * 60_000
const OTP_RESEND_MS = 60_000
const OTP_MAX_ATTEMPTS = 5

const hashOtp = (purpose: string, phone: string, code: string) =>
  createHmac('sha256', env.jwtSecret).update(`${purpose}:${phone}:${code}`).digest('hex')

export type IssueResult = { ok: true; code: string } | { ok: false; reason: 'too_soon' }

/** Creates a one-time code for a purpose (for example "consent"). The caller delivers it; it is never logged. */
export async function issueOtp(purpose: string, phone: string): Promise<IssueResult> {
  const now = new Date()
  const existing = await prisma.otpChallenge.findUnique({ where: { phone_purpose: { phone, purpose } } })
  if (existing && now.getTime() - existing.lastSentAt.getTime() < OTP_RESEND_MS) return { ok: false, reason: 'too_soon' }
  const code = String(randomInt(100_000, 1_000_000))
  const data = { codeHash: hashOtp(purpose, phone, code), attempts: 0, expiresAt: new Date(now.getTime() + OTP_TTL_MS), lastSentAt: now }
  await prisma.otpChallenge.upsert({ where: { phone_purpose: { phone, purpose } }, create: { phone, purpose, ...data }, update: data })
  return { ok: true, code }
}

export async function discardOtp(purpose: string, phone: string): Promise<void> {
  await prisma.otpChallenge.deleteMany({ where: { phone, purpose } }).catch(() => {})
}

/** True once, for the right code: the challenge is deleted on success and counts attempts on failure. */
export async function consumeOtp(purpose: string, phone: string, code: string): Promise<boolean> {
  const challenge = await prisma.otpChallenge.findUnique({ where: { phone_purpose: { phone, purpose } } })
  if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= OTP_MAX_ATTEMPTS) return false
  const expected = Buffer.from(challenge.codeHash, 'hex')
  const actual = Buffer.from(hashOtp(purpose, phone, code), 'hex')
  const valid = expected.length === actual.length && expected.length > 0 && timingSafeEqual(expected, actual)
  if (!valid) {
    await prisma.otpChallenge.updateMany({ where: { id: challenge.id, attempts: { lt: OTP_MAX_ATTEMPTS } }, data: { attempts: { increment: 1 } } })
    return false
  }
  const removed = await prisma.otpChallenge.deleteMany({ where: { id: challenge.id, codeHash: challenge.codeHash } })
  return removed.count === 1
}
