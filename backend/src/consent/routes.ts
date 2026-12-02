import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { normaliseInternationalPhone } from '../alerts/shared/phone'
import { hasPermission, requirePermission } from '../access/guards'
import { maskPersonalData } from '../access/maskMiddleware'
import { auditFromRequest } from '../audit/audit'
import { prisma } from '../lib/prisma'
import { rateLimit } from '../middleware/rateLimit'
import { createStepToken, readStepToken, requireAdminSession, requireSession } from '../middleware/session'
import { consumeOtp, discardOtp, issueOtp } from '../security/otp'
import { sendWhatsAppAlert, sendWhatsAppOtp } from '../services/whatsappGateway'
import { createSmsProvider } from '../alerts/providers/sms'
import { PrismaConsentStore, phoneHash } from './prismaStore'
import { allChoices, setChoices, withdraw } from './service'
import { CHANNELS, PURPOSES, RULES, type Channel, type Purpose } from './types'

const OTP_PURPOSE = 'consent'
const UNSUBSCRIBE_PURPOSE = 'unsubscribe'
const UNSUBSCRIBE_TTL_SECONDS = 365 * 86_400

/** Link target for "stop these messages": put it in the footer of every advert. */
export function unsubscribeToken(phone: string): string {
  return createStepToken({ phone }, UNSUBSCRIBE_PURPOSE, UNSUBSCRIBE_TTL_SECONDS)
}

const phoneSchema = z.string().transform((value) => normaliseInternationalPhone(value)).refine((v): v is string => !!v, 'Enter a valid phone number.')
const choicesSchema = z.array(z.object({ purpose: z.enum(PURPOSES), channel: z.enum(CHANNELS) })).max(PURPOSES.length * CHANNELS.length)
const languageSchema = z.enum(['en', 'sn', 'nd']).default('en')

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export const CHOICE_LABELS: Record<Purpose, string> = {
  PRODUCT_ADVERTS: 'Fidelity product adverts',
  DEALS_OFFERS: 'Future deals and offers',
  PARTNER_OFFERS: 'Partner offers',
  SURVEYS_RESEARCH: 'Surveys and research',
}

/**
 * Consent capture, the privacy centre, privacy requests and the staff consent register (CR-06).
 * Public routes verify the person's own number by one-time code before anything is stored.
 * There is deliberately no export route.
 */
export function createConsentRouter(store = new PrismaConsentStore(prisma)): Router {
  const router = Router()
  const publicLimit = rateLimit({ name: 'consent-public', windowMs: 10 * 60_000, max: 20 })

  // ---------- public ----------

  router.get('/consent/notice', publicLimit, async (req, res, next) => {
    try {
      const wanted = typeof req.query.lang === 'string' ? req.query.lang : 'en'
      const version = await store.noticeVersion()
      const notice =
        (await prisma.privacyNotice.findUnique({ where: { version_language: { version, language: wanted } } })) ??
        (await prisma.privacyNotice.findUnique({ where: { version_language: { version, language: 'en' } } }))
      if (!notice) {
        res.status(503).json({ code: 'notice_unavailable', message: 'The privacy notice is not available yet.' })
        return
      }
      res.json({
        version: notice.version,
        language: notice.language,
        // Shona and Ndebele fall back to English until translated and reviewed.
        translationPending: notice.language !== wanted,
        title: notice.title,
        body: notice.body,
        purposes: PURPOSES.map((purpose) => ({ purpose, label: CHOICE_LABELS[purpose] })),
        channels: CHANNELS,
      })
    } catch (error) {
      next(error)
    }
  })

  router.get('/consent/invite/:token', publicLimit, async (req, res, next) => {
    try {
      const invite = await prisma.consentInvite.findUnique({ where: { tokenHash: hashToken(String(req.params.token)) } })
      if (!invite || invite.usedAt || invite.expiresAt <= new Date()) {
        res.status(404).json({ code: 'invite_invalid', message: 'This invitation link is not valid any more.' })
        return
      }
      res.json({ valid: true, kind: invite.kind })
    } catch (error) {
      next(error)
    }
  })

  // The number is typed by its owner on this page, and nothing about it is stored until they enter the code sent to it.
  router.post('/consent/verify/start', publicLimit, async (req, res, next) => {
    try {
      const parsed = z.object({ phone: phoneSchema }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Enter a valid mobile number with its country code.' })
        return
      }
      const phone = parsed.data.phone
      const issued = await issueOtp(OTP_PURPOSE, phone)
      if (!issued.ok) {
        res.status(429).json({ code: 'rate_limited', message: 'Wait a moment before asking for another code.' })
        return
      }
      const [wa, sms] = await Promise.all([
        sendWhatsAppOtp(phone, issued.code),
        createSmsProvider().send(phone, `Your Fidelity Life confirmation code is ${issued.code}. It expires in 5 minutes. Do not share it.`),
      ])
      if (!wa.ok && !sms.ok) {
        await discardOtp(OTP_PURPOSE, phone)
        res.status(503).json({ code: 'otp_delivery_failed', message: 'We could not send a code. Please try again later.' })
        return
      }
      res.json({ expiresInSeconds: 300 })
    } catch (error) {
      next(error)
    }
  })

  router.post('/consent/verify/confirm', publicLimit, async (req, res, next) => {
    try {
      const parsed = z.object({
        phone: phoneSchema,
        code: z.string().regex(/^\d{6}$/),
        choices: choicesSchema,
        name: z.string().trim().max(120).optional(),
        language: languageSchema,
        inviteToken: z.string().max(200).optional(),
        noticeVersion: z.number().int().positive(),
      }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Check your number, the six-digit code and your choices.' })
        return
      }
      const { phone, code, choices, name, language, inviteToken, noticeVersion } = parsed.data
      // What the person saw must be what is in force, or they have not agreed to the current notice.
      if (noticeVersion !== (await store.noticeVersion())) {
        res.status(409).json({ code: 'notice_changed', message: 'The privacy notice has changed. Please read it again.' })
        return
      }
      if (!(await consumeOtp(OTP_PURPOSE, phone, code))) {
        res.status(401).json({ code: 'otp_invalid', message: 'That code is incorrect or has expired.' })
        return
      }
      let source = 'public_page'
      if (inviteToken) {
        const invite = await prisma.consentInvite.findUnique({ where: { tokenHash: hashToken(inviteToken) } })
        if (invite && !invite.usedAt && invite.expiresAt > new Date()) {
          source = `invite_${invite.kind}`
          await prisma.consentInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } })
        }
      }
      const result = await setChoices(store, {
        phone, choices, displayName: name || undefined, language, source, method: 'otp_verified',
        evidence: { noticeVersion, userAgent: (req.header('user-agent') ?? '').slice(0, 200), verifiedBy: 'one_time_code' }, ip: req.ip ?? null,
      })
      const agreed = choices.map((choice) => `${CHOICE_LABELS[choice.purpose]} (${choice.channel.toLowerCase()})`)
      if (choices.length > 0) {
        // A copy of what they agreed to, sent to the number they just verified. Best effort: the consent stands either way.
        void sendWhatsAppAlert(phone, 'custom', {
          customMessage: `Fidelity Life Assurance: you agreed to receive ${agreed.join(', ')}. You can change this any time in your privacy centre, or reply STOP.`,
        }).catch(() => {})
      }
      res.status(result.contactId ? 201 : 200).json({ saved: result.contactId !== null, agreed })
    } catch (error) {
      next(error)
    }
  })

  router.post('/consent/unsubscribe', publicLimit, async (req, res, next) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : ''
      const claims = readStepToken(token, UNSUBSCRIBE_PURPOSE)
      if (!claims?.phone) {
        res.status(400).json({ code: 'token_invalid', message: 'This link is not valid.' })
        return
      }
      await withdraw(store, { phone: claims.phone, source: 'unsubscribe_link', method: 'unsubscribe_link' })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  // ---------- the signed-in person's own privacy centre ----------

  async function ownContact(req: Express.Request) {
    const phone = req.sessionUser?.phoneNumber ? normaliseInternationalPhone(req.sessionUser.phoneNumber) : null
    return { phone, contact: phone ? await store.findContact(phone) : null }
  }

  router.get('/me/consents', requireSession, async (req, res, next) => {
    try {
      const { phone, contact } = await ownContact(req)
      const latest = contact ? await store.latestRecords(contact.id) : []
      const history = contact
        ? await prisma.consentRecord.findMany({ where: { contactId: contact.id }, orderBy: { at: 'desc' }, take: 50 })
        : []
      const requests = phone
        ? await prisma.dataSubjectRequest.findMany({ where: { phoneHash: phoneHash(phone) }, orderBy: { createdAt: 'desc' }, take: 20 })
        : []
      res.json({
        noticeVersion: await store.noticeVersion(),
        labels: CHOICE_LABELS,
        choices: allChoices().map((choice) => {
          const record = latest.find((r) => r.purpose === choice.purpose && r.channel === choice.channel)
          return { ...choice, on: record?.state === 'GRANTED', state: record?.state ?? null, since: record?.at.toISOString() ?? null, expiresAt: record?.expiresAt?.toISOString() ?? null }
        }),
        history: history.map((r) => ({ at: r.at.toISOString(), purpose: r.purpose, channel: r.channel, state: r.state, source: r.source, noticeVersion: r.noticeVersion })),
        requests: requests.map((r) => ({ id: r.id, type: r.type, status: r.status, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString() })),
      })
    } catch (error) {
      next(error)
    }
  })

  // The account number was verified when the person signed in, so a change here counts as their own, verified consent.
  router.put('/me/consents', requireSession, async (req, res, next) => {
    try {
      const parsed = z.object({ choices: choicesSchema }).safeParse(req.body)
      const { phone } = await ownContact(req)
      if (!parsed.success || !phone) {
        res.status(422).json({ code: 'validation_failed', message: 'Choose your options and try again.' })
        return
      }
      const user = await prisma.user.findUnique({ where: { id: req.sessionUser!.userId }, include: { customerProfile: true } })
      await setChoices(store, {
        phone, choices: parsed.data.choices, displayName: user?.customerProfile ? `${user.customerProfile.firstName} ${user.customerProfile.lastName}`.trim() : undefined,
        language: user?.customerProfile?.preferredLanguage ?? 'en', source: 'privacy_centre', method: 'signed_in_session',
        evidence: { noticeVersion: await store.noticeVersion(), userAgent: (req.header('user-agent') ?? '').slice(0, 200) }, ip: req.ip ?? null, userId: req.sessionUser!.userId,
      })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  router.post('/me/consents/withdraw-all', requireSession, async (req, res, next) => {
    try {
      const { phone } = await ownContact(req)
      if (phone) await withdraw(store, { phone, source: 'privacy_centre', method: 'signed_in_session' })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  router.post('/me/data-requests', requireSession, rateLimit({ name: 'data-requests', windowMs: 60 * 60_000, max: 10, key: (req) => req.sessionUser?.userId ?? req.ip ?? 'unknown' }), async (req, res, next) => {
    try {
      const parsed = z.object({ type: z.enum(['ACCESS', 'CORRECTION', 'DELETION', 'OBJECTION', 'WITHDRAW']), note: z.string().trim().max(1000).optional() }).safeParse(req.body)
      const { phone, contact } = await ownContact(req)
      if (!parsed.success || !phone) {
        res.status(422).json({ code: 'validation_failed', message: 'Choose what you would like to ask for.' })
        return
      }
      const created = await prisma.dataSubjectRequest.create({
        data: { contactId: contact?.id ?? null, phoneHash: phoneHash(phone), type: parsed.data.type, note: parsed.data.note, dueAt: new Date(Date.now() + RULES.requestDueDays * 86_400_000) },
      })
      // A withdrawal request is honoured at once; the rest are worked through by the privacy desk.
      if (parsed.data.type === 'WITHDRAW' || parsed.data.type === 'OBJECTION') {
        await withdraw(store, { phone, source: 'privacy_request', method: 'signed_in_session' })
      }
      res.status(201).json({ id: created.id, type: created.type, status: created.status, dueAt: created.dueAt.toISOString() })
    } catch (error) {
      next(error)
    }
  })

  // A personal link for one relative or friend. The invitee gives their own number and consent; the link stores nothing about them.
  router.post('/me/consent-invites', requireSession, rateLimit({ name: 'consent-invites', windowMs: 60 * 60_000, max: 30, key: (req) => req.sessionUser?.userId ?? req.ip ?? 'unknown' }), async (req, res, next) => {
    try {
      const kind = z.enum(['referral', 'relative', 'group']).safeParse(req.body?.kind)
      if (!kind.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Choose who the link is for.' })
        return
      }
      const token = randomBytes(24).toString('base64url')
      await prisma.consentInvite.create({
        data: { tokenHash: hashToken(token), createdByUserId: req.sessionUser!.userId, kind: kind.data, expiresAt: new Date(Date.now() + 30 * 86_400_000) },
      })
      res.status(201).json({ path: `/consent?invite=${token}`, expiresInDays: 30 })
    } catch (error) {
      next(error)
    }
  })

  // ---------- staff: consent register and privacy desk. No export, by design. ----------

  const staff = [requireAdminSession]

  router.get('/admin/consents', ...staff, requirePermission('consent', 'view', 'dashboard'), maskPersonalData, async (req, res, next) => {
    try {
      const grouped = await prisma.consentRecord.findMany({ where: { state: 'GRANTED' }, distinct: ['contactId', 'purpose', 'channel'], orderBy: { at: 'desc' }, select: { contactId: true, purpose: true, channel: true } })
      const totals: Record<string, number> = {}
      for (const row of grouped) totals[`${row.purpose}|${row.channel}`] = (totals[`${row.purpose}|${row.channel}`] ?? 0) + 1
      const body: Record<string, unknown> = {
        totals,
        contacts: await prisma.contact.count(),
        suppressed: await prisma.suppressionEntry.count(),
        blockedLast30Days: await prisma.messageSendLog.count({ where: { allowed: false, at: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
        sentLast30Days: await prisma.messageSendLog.count({ where: { allowed: true, at: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
      }
      // Only roles that may view records see people; dashboard roles get totals.
      if (hasPermission(req, 'consent', 'view')) {
        const take = Math.min(Math.max(Number(req.query.limit) || 25, 1), 50)
        const contacts = await prisma.contact.findMany({ orderBy: { createdAt: 'desc' }, take, select: { id: true, phone: true, displayName: true, source: true, createdAt: true, lastResponseAt: true, withdrawnAllAt: true } })
        body.people = contacts
        await auditFromRequest(req, { action: 'consent.list', entityType: 'contact', detail: { count: contacts.length } }).catch(() => {})
      }
      res.json(body)
    } catch (error) {
      next(error)
    }
  })

  router.get('/admin/consents/blocked', ...staff, requirePermission('consent', 'view'), async (_req, res, next) => {
    try {
      const rows = await prisma.messageSendLog.findMany({ where: { allowed: false }, orderBy: { at: 'desc' }, take: 100 })
      // The log holds only a one-way code of the number, so nothing personal can leak from this screen.
      res.json(rows.map((r) => ({ at: r.at.toISOString(), channel: r.channel, purpose: r.purpose, failedStep: r.failedStep, reason: r.reason, campaignId: r.campaignId, who: r.phoneHash.slice(0, 8) })))
    } catch (error) {
      next(error)
    }
  })

  router.get('/admin/privacy/requests', ...staff, requirePermission('consent', 'view'), async (_req, res, next) => {
    try {
      const rows = await prisma.dataSubjectRequest.findMany({ orderBy: [{ status: 'asc' }, { dueAt: 'asc' }], take: 200 })
      res.json(rows.map((r) => ({ id: r.id, type: r.type, status: r.status, note: r.note, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString(), overdue: r.status !== 'CLOSED' && r.dueAt < new Date(), who: r.phoneHash.slice(0, 8) })))
    } catch (error) {
      next(error)
    }
  })

  router.patch('/admin/privacy/requests/:id', ...staff, requirePermission('consent', 'approve'), async (req, res, next) => {
    try {
      const parsed = z.object({ status: z.enum(['IN_PROGRESS', 'CLOSED']), note: z.string().trim().max(1000).optional(), carryOutDeletion: z.boolean().optional() }).safeParse(req.body)
      const request = await prisma.dataSubjectRequest.findUnique({ where: { id: String(req.params.id) }, include: { contact: true } })
      if (!parsed.success || !request) {
        res.status(request ? 422 : 404).json({ code: request ? 'validation_failed' : 'not_found', message: request ? 'Check the request.' : 'Request not found.' })
        return
      }
      await auditFromRequest(req, { action: 'privacy.request.update', entityType: 'dataSubjectRequest', entityId: request.id, detail: { status: parsed.data.status, deletion: parsed.data.carryOutDeletion === true } })
      if (parsed.data.carryOutDeletion && request.type === 'DELETION' && request.contact) {
        // Withdraw first so the suppression entry exists, then delete the profile; the entry is all that stays.
        await withdraw(store, { phone: request.contact.phone, source: 'privacy_request', method: 'deletion_request' })
        await store.deleteContact(request.contact.id)
      }
      const updated = await prisma.dataSubjectRequest.update({
        where: { id: request.id },
        data: { status: parsed.data.status, note: parsed.data.note ?? request.note, handledBy: req.sessionUser!.userId, closedAt: parsed.data.status === 'CLOSED' ? new Date() : null },
      })
      res.json({ id: updated.id, status: updated.status })
    } catch (error) {
      next(error)
    }
  })

  // Staff-assisted withdrawal (a person phones customer service). The contact is chosen from the register, never typed.
  router.post('/admin/consents/withdraw', ...staff, requirePermission('consent', 'edit'), async (req, res, next) => {
    try {
      const parsed = z.object({ contactId: z.string().uuid(), reason: z.string().trim().min(10).max(500) }).safeParse(req.body)
      const contact = parsed.success ? await prisma.contact.findUnique({ where: { id: parsed.data.contactId } }) : null
      if (!parsed.success || !contact) {
        res.status(422).json({ code: 'validation_failed', message: 'Pick a person and give a reason of at least 10 characters.' })
        return
      }
      await auditFromRequest(req, { action: 'consent.withdraw.staff', entityType: 'contact', entityId: contact.id, reason: parsed.data.reason })
      await withdraw(store, { phone: contact.phone, source: 'staff_assisted', method: 'staff' })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  // ---------- campaign approval: the author cannot approve their own advert ----------

  router.get('/admin/campaigns', ...staff, requirePermission('consent', 'view'), async (_req, res, next) => {
    try {
      res.json(await prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }))
    } catch (error) {
      next(error)
    }
  })

  router.post('/admin/campaigns', ...staff, requirePermission('consent', 'edit'), async (req, res, next) => {
    try {
      const parsed = z.object({ name: z.string().trim().min(2).max(120), purpose: z.enum(PURPOSES), channel: z.enum(CHANNELS), body: z.string().trim().min(10).max(1000) }).safeParse(req.body)
      if (!parsed.success) {
        res.status(422).json({ code: 'validation_failed', message: 'Give the campaign a name and the message text.' })
        return
      }
      const created = await prisma.campaign.create({ data: { ...parsed.data, createdBy: req.sessionUser!.userId } })
      await auditFromRequest(req, { action: 'campaign.create', entityType: 'campaign', entityId: created.id })
      res.status(201).json(created)
    } catch (error) {
      next(error)
    }
  })

  router.post('/admin/campaigns/:id/approve', ...staff, requirePermission('consent', 'approve'), async (req, res, next) => {
    try {
      const campaign = await prisma.campaign.findUnique({ where: { id: String(req.params.id) } })
      if (!campaign) {
        res.status(404).json({ code: 'not_found', message: 'Campaign not found.' })
        return
      }
      if (campaign.createdBy === req.sessionUser!.userId) {
        res.status(409).json({ code: 'second_person_needed', message: 'A different person must approve this campaign.' })
        return
      }
      await auditFromRequest(req, { action: 'campaign.approve', entityType: 'campaign', entityId: campaign.id })
      const approved = await prisma.campaign.update({ where: { id: campaign.id }, data: { approvedBy: req.sessionUser!.userId, approvedAt: new Date(), templateApproved: req.body?.templateApproved === true } })
      res.json(approved)
    } catch (error) {
      next(error)
    }
  })

  return router
}

export type { Channel }
