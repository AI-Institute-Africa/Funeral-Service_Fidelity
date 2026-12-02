import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { createSmsProvider } from '../alerts/providers/sms'
import { sendWhatsAppOtp, notifyDual } from '../services/whatsappGateway'
import { dispatchWorkflowNotifications } from '../services/multiChannelNotifier'
import {
  listStoredRequests,
  saveStoredRequests,
  type StoredRequest,
} from '../lib/fallbackPortalStore'
import { prisma } from '../lib/prisma'
import { rateLimit } from '../middleware/rateLimit'
import { clearSessionCookie, createStepToken, requireSession } from '../middleware/session'
import { startSession, revokeSession } from '../security/sessions'
import { createMfaRouter, MFA_CHALLENGE_PURPOSE } from './mfaRoutes'

const OTP_TTL_MS = 5 * 60_000
const OTP_RESEND_MS = 60_000
const OTP_MAX_ATTEMPTS = 5

const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/, 'Enter a valid phone number with country code.')
const otpSchema = z.string().regex(/^\d{6}$/, 'Enter the six-digit code.')

function hashOtp(phone: string, code: string): string {
  return createHmac('sha256', env.jwtSecret).update(`${phone}:${code}`).digest('hex')
}

function normaliseName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return { firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || '-' }
}

export async function publicUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { customerProfile: true, adminProfile: true },
  })
  if (!user || !user.isActive) return null
  const name = user.customerProfile
    ? `${user.customerProfile.firstName} ${user.customerProfile.lastName}`.trim()
    : `${user.adminProfile?.firstName ?? ''} ${user.adminProfile?.lastName ?? ''}`.trim()
  if (!user.phoneNumber || !name) return null
  return {
    id: user.id,
    name,
    phone: user.phoneNumber,
    ...(user.email ? { email: user.email } : {}),
    role: user.role === 'ADMIN' ? 'admin' as const : 'customer' as const,
    language: (user.customerProfile?.preferredLanguage === 'sn' || user.customerProfile?.preferredLanguage === 'nd'
      ? user.customerProfile.preferredLanguage
      : 'en') as 'en' | 'sn' | 'nd',
  }
}

async function consumeOtp(phone: string, code: string): Promise<boolean> {
  const challenge = await prisma.otpChallenge.findUnique({
    where: { phone_purpose: { phone, purpose: 'login' } },
  })
  if (!challenge) return false
  if (challenge.expiresAt <= new Date() || challenge.attempts >= OTP_MAX_ATTEMPTS) return false
  const expected = Buffer.from(challenge.codeHash, 'hex')
  const actual = Buffer.from(hashOtp(phone, code), 'hex')
  const valid = expected.length === actual.length && expected.length > 0 && timingSafeEqual(expected, actual)
  if (!valid) {
    await prisma.otpChallenge.updateMany({
      where: { id: challenge.id, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    })
    return false
  }
  const removed = await prisma.otpChallenge.deleteMany({ where: { id: challenge.id, codeHash: challenge.codeHash } })
  return removed.count === 1
}

export function createAuthRouter(): Router {
  const router = Router()

  // Sign-in codes cost money and unlock accounts: limit requests and guesses per caller.
  const otpLimit = rateLimit({ name: 'otp', windowMs: 10 * 60_000, max: 10 })
  const credentialLimit = rateLimit({ name: 'credential', windowMs: 10 * 60_000, max: 20 })

  router.post('/otp', otpLimit, async (req, res, next) => {
    try {
      const parsed = z.object({ phone: phoneSchema }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Enter a valid mobile number with its country code.' })
        return
      }
      const phone = parsed.data.phone
      const code = String(randomInt(100_000, 1_000_000))
      const now = new Date()
      const existing = await prisma.otpChallenge.findUnique({
        where: { phone_purpose: { phone, purpose: 'login' } },
      })
      if (existing && Date.now() - existing.lastSentAt.getTime() < OTP_RESEND_MS) {
        res.status(429).json({ code: 'rate_limited', message: 'Wait a moment before requesting another code.' })
        return
      }
      await prisma.otpChallenge.upsert({
        where: { phone_purpose: { phone, purpose: 'login' } },
        create: { phone, purpose: 'login', codeHash: hashOtp(phone, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS), lastSentAt: now },
        update: { codeHash: hashOtp(phone, code), attempts: 0, expiresAt: new Date(now.getTime() + OTP_TTL_MS), lastSentAt: now },
      })

      // Send OTP via WhatsApp Gateway and SMS provider in parallel to minimize latency
      const [waResult, smsSent] = await Promise.all([
        sendWhatsAppOtp(phone, code),
        createSmsProvider().send(phone, `Your Fidelity Life sign-in code is ${code}. It expires in 5 minutes. Do not share it with anyone.`),
      ])

      if (!waResult.ok && !smsSent.ok) {
        await prisma.otpChallenge.deleteMany({ where: { phone, purpose: 'login', codeHash: hashOtp(phone, code) } }).catch(() => {})
        console.error('[auth] OTP delivery failed via both WhatsApp and SMS:', { wa: waResult.error, sms: smsSent.error })
        res.status(503).json({ code: 'otp_delivery_failed', message: 'We could not deliver a sign-in code. Please try again later.' })
        return
      }

      // The code itself is never logged. Only the delivery outcome is.
      console.log(`[auth:otp] Code sent to ${phone.slice(0, 4)}***${phone.slice(-2)} (WhatsApp: ${waResult.ok ? (waResult.queued ? 'queued' : 'sent') : 'failed'}, SMS [${smsSent.provider}]: ${smsSent.ok ? 'sent' : 'failed'})`)

      res.json({
        expiresInSeconds: OTP_TTL_MS / 1000,
        whatsappDelivered: waResult.ok,
        whatsappQueued: Boolean(waResult.queued),

      })
    } catch (error) {
      next(error)
    }
  })

  router.post('/signin', credentialLimit, async (req, res, next) => {
    try {
      const parsed = z.object({ phone: phoneSchema, code: otpSchema }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Enter your mobile number and six-digit code.' })
        return
      }
      if (!(await consumeOtp(parsed.data.phone, parsed.data.code))) {
        res.status(401).json({ code: 'otp_invalid', message: 'That code is incorrect or has expired.' })
        return
      }
      let account: { id: string; role: 'CUSTOMER' | 'ADMIN' } | null = null
      const dbUser = await prisma.user.findUnique({ where: { phoneNumber: parsed.data.phone } })
      if (dbUser?.isActive) {
        account = { id: dbUser.id, role: dbUser.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER' }
        await prisma.user.update({ where: { id: dbUser.id }, data: { lastLoginAt: new Date() } }).catch(() => {})
      }
      if (!account) {
        res.status(404).json({
          code: 'account_not_found',
          message: 'We could not find an account for that number. Please register first.',
        })
        return
      }
      if (account.role === 'ADMIN') {
        // Staff are not signed in yet: the one-time code is step one, an authenticator code is step two.
        const enrolled = await prisma.staffMfa.findFirst({ where: { userId: account.id, enabledAt: { not: null } }, select: { userId: true } })
        res.json({
          mfaRequired: true,
          enrol: !enrolled,
          challenge: createStepToken({ userId: account.id }, MFA_CHALLENGE_PURPOSE, 5 * 60),
        })
        return
      }
      await startSession(req, res, { userId: account.id, role: account.role, mfa: false })
      const user = await publicUser(account.id)
      if (!user) {
        res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
        return
      }
      res.json(user)
    } catch (error) {
      next(error)
    }
  })

  router.post('/signup', credentialLimit, async (req, res, next) => {
    try {
      const parsed = z.object({
        name: z.string().trim().min(2).max(120),
        phone: phoneSchema,
        code: otpSchema,
        email: z.string().trim().email().max(254).optional().or(z.literal('')),
      }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Enter your name, mobile number and six-digit code.' })
        return
      }
      if (!(await consumeOtp(parsed.data.phone, parsed.data.code))) {
        res.status(401).json({ code: 'otp_invalid', message: 'That code is incorrect or has expired.' })
        return
      }
      if (await prisma.user.findUnique({ where: { phoneNumber: parsed.data.phone }, select: { id: true } })) {
        res.status(409).json({ code: 'account_exists', message: 'An account already uses this number. Sign in instead.' })
        return
      }
      const { firstName, lastName } = normaliseName(parsed.data.name)
      const created = await prisma.user.create({
        data: {
          phoneNumber: parsed.data.phone,
          email: parsed.data.email || null,
          role: 'CUSTOMER',
          customerProfile: {
            create: { firstName, lastName, phoneNumber: parsed.data.phone },
          },
        },
      })
      const userId = created.id
      const userRole: 'CUSTOMER' | 'ADMIN' = created.role
      await startSession(req, res, { userId, role: userRole, mfa: false })
      const response = await publicUser(userId)

      // Dual WhatsApp notifications for new registration (Customer + Fidelity Management)
      void notifyDual({
        customerPhone: parsed.data.phone,
        kind: 'registration.welcome',
        payload: {
          customerName: parsed.data.name,
          phone: parsed.data.phone,
          email: parsed.data.email || undefined,
        },
        adminAlertKind: 'admin.new_registration',
      })

      res.status(201).json(response)
    } catch (error) {
      next(error)
    }
  })

  router.post('/signout', async (req, res) => {
    // Revoke the session row too, so a copied cookie stops working immediately.
    if (req.sessionUser?.sid) await revokeSession(req.sessionUser.sid).catch(() => {})
    clearSessionCookie(res)
    res.sendStatus(204)
  })

  router.use(createMfaRouter(publicUser))

  router.get('/me', requireSession, async (req, res, next) => {
    try {
      const user = await publicUser(req.sessionUser!.userId)
      if (!user) {
        res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
        return
      }
      res.json(user)
    } catch (error) {
      next(error)
    }
  })

  router.patch('/me', requireSession, async (req, res, next) => {
    try {
      const parsed = z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email().max(254).optional().or(z.literal('')),
        language: z.enum(['en', 'sn', 'nd']),
      }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Check the profile details and try again.' })
        return
      }
      const { firstName, lastName } = normaliseName(parsed.data.name)
      const current = req.sessionUser!
      await prisma.$transaction(async (transaction) => {
        await transaction.user.update({ where: { id: current.userId }, data: { email: parsed.data.email || null } })
        if (current.role === 'CUSTOMER') {
          await transaction.customerProfile.update({
            where: { userId: current.userId },
            data: { firstName, lastName, preferredLanguage: parsed.data.language },
          })
        } else {
          await transaction.admin.update({ where: { userId: current.userId }, data: { firstName, lastName } })
        }
      })
      const user = await publicUser(req.sessionUser!.userId)
      if (!user) {
        res.status(401).json({ code: 'unauthenticated', message: 'Sign in to continue.' })
        return
      }
      res.json(user)
    } catch (error) {
      next(error)
    }
  })

  router.get('/me/requests', requireSession, async (req, res) => {
    const current = req.sessionUser!
    const user = await publicUser(current.userId)
    const all = listStoredRequests()
    const mine = all.filter(
      (r) => r.customer.id === current.userId || (user?.phone && r.customer.phone === user.phone),
    )
    res.json(mine)
  })

  router.post('/me/requests', requireSession, async (req, res) => {
    const parsed = z
      .object({
        kind: z.enum(['bereavement', 'claim', 'exhumation', 'general']),
        message: z.string().trim().max(600),
        contactPreference: z.enum(['call', 'whatsapp', 'sms', 'email']),
        deceasedName: z.string().trim().max(120).optional(),
        currentLocation: z.string().trim().max(240).optional(),
        destinationAddress: z.string().trim().max(240).optional(),
      })
      .safeParse(req.body)
    if (!parsed.success) {
      res.status(422).json({ code: 'validation_failed', message: 'Check the request details and try again.' })
      return
    }
    const current = req.sessionUser!
    const user = await publicUser(current.userId)
    const now = new Date().toISOString()
    const ref = `${parsed.data.kind === 'exhumation' ? 'EXH' : 'AR'}-${Math.floor(1051 + Math.random() * 8900)}`
    const exhumationDetails =
      parsed.data.kind === 'exhumation'
        ? {
            ...(parsed.data.deceasedName ? { deceasedName: parsed.data.deceasedName } : {}),
            ...(parsed.data.currentLocation ? { currentLocation: parsed.data.currentLocation } : {}),
            ...(parsed.data.destinationAddress ? { destinationAddress: parsed.data.destinationAddress } : {}),
          }
        : undefined
    const created: StoredRequest = {
      id: ref,
      reference: ref,
      kind: parsed.data.kind,
      contactPreference: parsed.data.contactPreference,
      message: parsed.data.message,
      status: 'received',
      ...(parsed.data.deceasedName ? { deceasedName: parsed.data.deceasedName } : {}),
      ...(exhumationDetails ? { exhumationDetails } : {}),
      urgent: parsed.data.kind === 'bereavement',
      actions: ['assign'],
      customer: {
        id: current.userId,
        name: user?.name || 'Customer',
        phone: user?.phone || current.phoneNumber || '',
        ...(user?.email ? { email: user.email } : {}),
      },
      statusHistory: [
        {
          status: 'received',
          label: 'Received',
          at: now,
          note:
            parsed.data.kind === 'exhumation'
              ? 'Exhumation request submitted — permit & compliance review initiated'
              : 'Request submitted',
        },
      ],
      createdAt: now,
      updatedAt: now,
    }
    const all = listStoredRequests()
    all.unshift(created)
    saveStoredRequests(all)

    if (parsed.data.kind === 'exhumation') {
      const exhSteps = [
        'Applicant identity and proof of relationship',
        'Original burial record or grave location confirmation',
        'Written consent from the landowner / cemetery authority',
        'Exhumation permit from the relevant authority',
        'Destination burial or reinterment arrangements',
      ].map((name, index) => ({
        id: `exh-req-${index + 1}`,
        name,
        done: false,
        notes: '',
      }))
      void prisma.operationExhumation
        .create({
          data: {
            id: `exh-${ref.toLowerCase()}`,
            reference: ref,
            customerName: created.customer.name,
            phone: created.customer.phone,
            deceasedName: parsed.data.deceasedName || 'To be confirmed',
            address: parsed.data.currentLocation || 'To be confirmed',
            destinationAddress: parsed.data.destinationAddress || 'To be confirmed',
            currency: 'USD',
            requestedAt: now.slice(0, 10),
            status: 'new',
            permitReference: '',
            permitStatus: 'pending',
            requirements: exhSteps,
            notes: parsed.data.message,
            demo: false,
          },
        })
        .catch(() => {})

      if (created.customer.phone) {
        void notifyDual({
          customerPhone: created.customer.phone,
          kind: 'exhumation.received',
          payload: {
            reference: ref,
            deceasedName: parsed.data.deceasedName || 'Family Member',
            address: parsed.data.currentLocation || 'Current grave site (to be confirmed)',
            destinationAddress: parsed.data.destinationAddress || 'Destination site (to be confirmed)',
          },
          adminAlertKind: 'exhumation.received',
        })
      }
    }

    if (created.customer.phone) {
      void dispatchWorkflowNotifications({
        event: 'customer_self_request',
        caseReference: created.reference,
        deceasedName: parsed.data.deceasedName,
        customer: {
          name: created.customer.name,
          phone: created.customer.phone,
          email: created.customer.email,
          contactPreference: created.contactPreference,
        },
        notes: created.message,
      })
    }

    res.status(201).json(created)
  })

  router.post('/me/requests/:id/cancel', requireSession, async (req, res) => {
    const { id } = req.params
    const current = req.sessionUser!
    const user = await publicUser(current.userId)
    const all = listStoredRequests()
    const idx = all.findIndex(
      (r) => r.id === id && (r.customer.id === current.userId || (user?.phone && r.customer.phone === user.phone)),
    )
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Request not found.' })
      return
    }
    const currentReq = all[idx]
    if (currentReq.status === 'complete' || currentReq.status === 'cancelled') {
      res.status(422).json({ code: 'validation_failed', message: 'This request can no longer be cancelled.' })
      return
    }
    const now = new Date().toISOString()
    const updated: StoredRequest = {
      ...currentReq,
      status: 'cancelled',
      actions: [],
      statusHistory: [
        ...(currentReq.statusHistory || []),
        { status: 'cancelled', label: 'Cancelled', at: now, note: 'Cancelled by customer' },
      ],
      updatedAt: now,
    }
    all[idx] = updated
    saveStoredRequests(all)
    res.json(updated)
  })

  return router
}
