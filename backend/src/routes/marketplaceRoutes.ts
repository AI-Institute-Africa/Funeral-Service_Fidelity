import { randomUUID } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { requireSession } from '../middleware/session'
import { prisma } from '../lib/prisma'
import { findFallbackUserById } from '../lib/fallbackUsers'
import { listStoredOrders, saveStoredOrders, type StoredOrder } from '../lib/fallbackPortalStore'
import {
  DELIVERY_TOWNS,
  ensureMarketplaceProductsSeeded,
  MARKETPLACE_CATALOGUE,
  priceLines,
  type MarketplaceItem,
  type OrderLineInput,
} from '../services/marketplaceCatalogue'
import { createSmsProvider } from '../alerts/providers/sms'
import { sendWhatsAppAlert } from '../services/whatsappGateway'

const PAYMENT_METHODS = new Set([
  'ecocash',
  'paynow',
  'innbucks',
  'omari',
  'onemoney',
  'zipit',
  'card',
  'chema_wallet',
  'kuwana_tokens',
  'cash',
])

const PAYMENT_DELAY_MS = 4000
const STAGE_DELAYS_MS = { confirmed: 20_000, in_progress: 60_000, delivered: 150_000 } as const
const DECLINED_ECOCASH = '+263780000000'

type OrderMeta = {
  attempt: number
  startedAt: number
  willFail: boolean
  auto: boolean
}

const orderMetaById = new Map<string, OrderMeta>()

/** Stops the timed demo progress of an order. */
export function stopOrderSimulation(orderId: string): void {
  orderMetaById.delete(orderId)
}

function normaliseZwPhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '')
  if (digits.startsWith('+263')) return digits
  if (digits.startsWith('263')) return `+${digits}`
  if (digits.startsWith('07') && digits.length === 10) return `+263${digits.slice(1)}`
  return digits
}

function maskPhone(phone: string): string {
  const clean = phone.trim()
  if (clean.length < 7) return clean
  return `${clean.slice(0, 6)} ••• ${clean.slice(-4)}`
}

function validateDelivery(raw: unknown, errors: Record<string, string>) {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const recipientName = typeof d.recipientName === 'string' ? d.recipientName.trim() : ''
  const phoneRaw = typeof d.phone === 'string' ? d.phone.trim() : ''
  const phone = normaliseZwPhone(phoneRaw)
  const town = typeof d.town === 'string' ? d.town.trim() : ''
  const address = typeof d.address === 'string' ? d.address.trim() : ''
  const neededBy = typeof d.neededBy === 'string' ? d.neededBy.trim() : undefined
  const note = typeof d.note === 'string' ? d.note.trim() : undefined

  if (!recipientName) errors['delivery.recipientName'] = 'Enter the recipient’s name'
  if (!phone || !/^\+?\d{9,15}$/.test(phone)) errors['delivery.phone'] = 'Enter a valid phone number'
  if (!town || !DELIVERY_TOWNS.includes(town as (typeof DELIVERY_TOWNS)[number])) {
    errors['delivery.town'] = 'Choose a delivery town'
  }
  if (!address || address.length < 5) errors['delivery.address'] = 'Enter a street or venue address'
  if (neededBy && !/^\d{4}-\d{2}-\d{2}$/.test(neededBy)) errors['delivery.neededBy'] = 'Choose a valid date'
  if (note && note.length > 300) errors['delivery.note'] = 'Keep the note under 300 characters'

  return { recipientName, phone, town, address, ...(neededBy ? { neededBy } : {}), ...(note ? { note } : {}) }
}

function validatePayment(raw: unknown, errors: Record<string, string>, prefix = 'payment.') {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const method = typeof p.method === 'string' ? p.method.trim() : ''
  const ecocashRaw = typeof p.ecocashNumber === 'string' ? p.ecocashNumber.trim() : ''
  const ecocashNumber = ecocashRaw ? normaliseZwPhone(ecocashRaw) : undefined

  if (!PAYMENT_METHODS.has(method)) {
    errors[`${prefix}method`] = 'Choose a payment method'
  }
  if (method === 'ecocash') {
    if (!ecocashNumber || !/^\+2637[78]\d{7}$/.test(ecocashNumber)) {
      errors[`${prefix}ecocashNumber`] = 'Enter a valid EcoCash number (e.g. 077 123 4567)'
    }
  }
  return { method, ...(ecocashNumber ? { ecocashNumber } : {}) }
}

function advanceSimulatedOrder(order: StoredOrder): { order: StoredOrder; changed: boolean } {
  const meta = orderMetaById.get(order.id)
  if (!meta) return { order, changed: false }

  const now = Date.now()
  const elapsed = now - meta.startedAt
  let next = order
  let changed = false

  if (next.status === 'awaiting_payment' && meta.auto && elapsed >= PAYMENT_DELAY_MS) {
    const at = new Date(meta.startedAt + PAYMENT_DELAY_MS).toISOString()
    if (meta.willFail) {
      next = {
        ...next,
        status: 'payment_failed',
        payment: {
          ...next.payment,
          status: 'failed',
          failureReason: 'The EcoCash prompt was declined or timed out.',
        },
        events: [...next.events, { at, label: 'Payment was declined' }],
      }
    } else {
      next = {
        ...next,
        status: 'paid',
        payment: {
          ...next.payment,
          status: 'paid',
          paidAt: at,
        },
        events: [...next.events, { at, label: 'Payment received' }],
        actions: ['confirmed'],
      }
    }
    changed = true
  }

  if (next.payment.paidAt) {
    const paidMs = Date.parse(next.payment.paidAt)
    if (Number.isFinite(paidMs)) {
      const sincePaid = now - paidMs
      if (next.status === 'paid' && sincePaid >= STAGE_DELAYS_MS.confirmed) {
        next = {
          ...next,
          status: 'confirmed',
          events: [...next.events, { at: new Date(paidMs + STAGE_DELAYS_MS.confirmed).toISOString(), label: 'Provider confirmed your order' }],
          actions: ['in_progress'],
        }
        changed = true
      }
      if (next.status === 'confirmed' && sincePaid >= STAGE_DELAYS_MS.in_progress) {
        next = {
          ...next,
          status: 'in_progress',
          events: [...next.events, { at: new Date(paidMs + STAGE_DELAYS_MS.in_progress).toISOString(), label: 'Order is being prepared' }],
          actions: ['delivered'],
        }
        changed = true
      }
      if (next.status === 'in_progress' && sincePaid >= STAGE_DELAYS_MS.delivered) {
        next = {
          ...next,
          status: 'delivered',
          events: [...next.events, { at: new Date(paidMs + STAGE_DELAYS_MS.delivered).toISOString(), label: 'Order delivered' }],
          actions: [],
        }
        changed = true
      }
    }
  }

  return { order: next, changed }
}

function toPublicOrder(order: StoredOrder) {
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    lines: order.lines,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    delivery: order.delivery,
    payment: order.payment,
    events: order.events,
    ...(order.inMemoryOf ? { inMemoryOf: order.inMemoryOf } : {}),
    createdAt: order.createdAt,
  }
}

async function resolveCustomerName(userId: string, phoneNumber: string | null, fallbackName: string): Promise<{ name: string; phone: string }> {
  const fallback = findFallbackUserById(userId)
  if (fallback) return { name: fallback.name, phone: fallback.phone }
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { customerProfile: true },
    })
    if (user) {
      const fullName = user.customerProfile
        ? `${user.customerProfile.firstName} ${user.customerProfile.lastName}`.trim()
        : ''
      return { name: fullName || fallbackName, phone: user.phoneNumber || phoneNumber || '' }
    }
  } catch {
    // Ignore DB lookup errors
  }
  return { name: fallbackName, phone: phoneNumber || '' }
}

async function activeCatalogue(): Promise<MarketplaceItem[]> {
  await ensureMarketplaceProductsSeeded()
  try {
    const inactiveProviders = await prisma.funeralServiceProvider.findMany({
      where: { isActive: false },
      select: { name: true },
    })
    const inactiveNames = new Set(inactiveProviders.map((p) => p.name.toLowerCase()))
    if (inactiveNames.size === 0) return MARKETPLACE_CATALOGUE
    return MARKETPLACE_CATALOGUE.filter((item) => !item.provider || !inactiveNames.has(item.provider.toLowerCase()))
  } catch {
    return MARKETPLACE_CATALOGUE
  }
}

async function persistOrderToPrisma(userId: string, order: StoredOrder) {
  try {
    const profile = await prisma.customerProfile.findUnique({ where: { userId } })
    if (!profile) return

    const dbOrder = await prisma.marketplaceOrder.create({
      data: {
        customerId: profile.id,
        status: order.status === 'paid' ? 'PAID' : 'PENDING',
        shippingAddress: `${order.delivery.address}, ${order.delivery.town}`,
        orderNotes: order.inMemoryOf ? `In memory of ${order.inMemoryOf}` : order.delivery.notes,
        totalAmount: order.total,
      },
    })

    for (const line of order.lines) {
      const product = await prisma.marketplaceProduct.findUnique({ where: { sku: line.itemId } })
      if (!product) continue
      await prisma.orderItem.create({
        data: {
          orderId: dbOrder.id,
          productId: product.id,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          lineTotal: line.lineTotal,
        },
      })
    }
  } catch {
    // Best-effort sync to Prisma; primary order store is fallbackPortalStore
  }
}

export function createMarketplaceRouter(): Router {
  const router = Router()

  // GET /api/marketplace/items
  router.get('/marketplace/items', async (req: Request, res: Response) => {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : ''
    const catalogue = await activeCatalogue()
    res.json(category ? catalogue.filter((item) => item.category === category) : catalogue)
  })

  // GET /api/marketplace/items/:id
  router.get('/marketplace/items/:id', async (req: Request<{ id: string }>, res: Response) => {
    const catalogue = await activeCatalogue()
    const item = catalogue.find((candidate) => candidate.id === req.params.id)
    if (!item) {
      res.status(404).json({ code: 'not_found', message: 'No such item' })
      return
    }
    res.json(item)
  })

  router.use('/me/orders', requireSession)

  // GET /api/me/orders
  router.get('/me/orders', (req: Request, res: Response) => {
    const userId = req.sessionUser!.userId
    const all = listStoredOrders()
    let dirty = false
    const updatedAll = all.map((order) => {
      if (order.customer.id !== userId) return order
      const resAdv = advanceSimulatedOrder(order)
      if (resAdv.changed) dirty = true
      return resAdv.order
    })
    if (dirty) saveStoredOrders(updatedAll)

    const mine = updatedAll
      .filter((order) => order.customer.id === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toPublicOrder)

    res.json(mine)
  })

  // POST /api/me/orders
  router.post('/me/orders', async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : null) as Record<string, unknown> | null
    if (!body) {
      res.status(422).json({ code: 'validation_failed', message: 'Send a JSON object', details: { lines: 'Send a JSON object' } })
      return
    }

    const errors: Record<string, string> = {}
    const delivery = validateDelivery(body.delivery, errors)
    const payment = validatePayment(body.payment, errors, 'payment.')
    const inMemoryOf = typeof body.inMemoryOf === 'string' ? body.inMemoryOf.trim() : undefined

    const rawLines = Array.isArray(body.lines) ? (body.lines as OrderLineInput[]) : []
    if (!Array.isArray(body.lines)) {
      errors.lines = 'Send a list of items'
    }

    const catalogue = await activeCatalogue()
    const pricing = priceLines(rawLines, catalogue)
    if (!pricing.ok) {
      Object.assign(errors, pricing.details)
    }

    if (Object.keys(errors).length > 0 || !pricing.ok) {
      res.status(422).json({
        code: 'validation_failed',
        message: 'Please check the highlighted fields.',
        details: errors,
      })
      return
    }

    const userId = req.sessionUser!.userId
    const customer = await resolveCustomerName(userId, req.sessionUser!.phoneNumber, delivery.recipientName)
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const id = `ord-${randomUUID().slice(0, 8)}`
    const reference = `FS-${Math.floor(1050 + Math.random() * 8900)}`
    const isCash = payment.method === 'cash'
    const isDeclinedEcocash = payment.method === 'ecocash' && payment.ecocashNumber === DECLINED_ECOCASH

    const order: StoredOrder = {
      id,
      reference,
      status: isCash ? 'paid' : 'awaiting_payment',
      customer: {
        id: userId,
        name: customer.name,
        phone: customer.phone || delivery.phone,
      },
      lines: pricing.lines.map(({ fulfilment: _f, provider, ...line }) => ({
        ...line,
        provider: provider || 'Fidelity Marketplace',
      })),
      subtotal: pricing.subtotal,
      deliveryFee: pricing.deliveryFee,
      total: pricing.total,
      delivery: {
        recipientName: delivery.recipientName,
        phone: delivery.phone,
        town: delivery.town,
        address: delivery.address,
        neededBy: delivery.neededBy || nowIso.slice(0, 10),
        ...(delivery.note ? { notes: delivery.note } : {}),
      },
      payment: {
        method: payment.method,
        status: isCash ? 'paid' : 'pending',
        reference: `${reference}-P1`,
        amount: pricing.total,
        ...(payment.ecocashNumber ? { ecocashNumber: maskPhone(payment.ecocashNumber) } : {}),
        ...(isCash ? { paidAt: nowIso } : {}),
      },
      events: isCash
        ? [
            { at: nowIso, label: 'Order placed' },
            { at: nowIso, label: 'Cash on delivery selected' },
          ]
        : [{ at: nowIso, label: 'Order placed — awaiting payment' }],
      ...(inMemoryOf ? { inMemoryOf } : {}),
      scoped: false,
      shared: pricing.lines.length > 1,
      actions: isCash ? ['confirmed'] : [],
      createdAt: nowIso,
    }

    orderMetaById.set(id, {
      attempt: 1,
      startedAt: nowMs,
      willFail: isDeclinedEcocash,
      auto: !isCash,
    })

    const all = listStoredOrders()
    all.unshift(order)
    saveStoredOrders(all)
    void persistOrderToPrisma(userId, order)

    if (delivery.phone.startsWith('+')) {
      const smsProvider = createSmsProvider()
      void smsProvider
        .send(delivery.phone, `Fidelity Life: Marketplace order ${reference} ($${pricing.total.toFixed(2)}) received.`)
        .catch(() => {})
      void sendWhatsAppAlert(delivery.phone, 'custom', {
        customMessage: `🌿 *Fidelity Life Assurance — Marketplace Order*\n\nReference: *${reference}*\nTotal: *$${pricing.total.toFixed(2)}*\nDelivery: ${delivery.town}\n\nThank you for choosing Fidelity Life Assurance.`,
      })
    }

    res.status(201).json(toPublicOrder(order))
  })

  // GET /api/me/orders/:id
  router.get('/me/orders/:id', (req: Request<{ id: string }>, res: Response) => {
    const userId = req.sessionUser!.userId
    const all = listStoredOrders()
    const idx = all.findIndex((o) => o.id === req.params.id && o.customer.id === userId)
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Order not found.' })
      return
    }
    const adv = advanceSimulatedOrder(all[idx])
    if (adv.changed) {
      all[idx] = adv.order
      saveStoredOrders(all)
    }
    res.json(toPublicOrder(adv.order))
  })

  // POST /api/me/orders/:id/payment
  router.post('/me/orders/:id/payment', (req: Request<{ id: string }>, res: Response) => {
    const userId = req.sessionUser!.userId
    const all = listStoredOrders()
    const idx = all.findIndex((o) => o.id === req.params.id && o.customer.id === userId)
    if (idx === -1) {
      res.status(404).json({ code: 'not_found', message: 'Order not found.' })
      return
    }

    const adv = advanceSimulatedOrder(all[idx])
    const current = adv.order
    if (current.status !== 'awaiting_payment' && current.status !== 'payment_failed') {
      res.status(409).json({ code: 'order_not_payable', message: 'This order is not waiting for payment' })
      return
    }

    const errors: Record<string, string> = {}
    const payment = validatePayment(req.body, errors, '')
    if (Object.keys(errors).length > 0) {
      res.status(422).json({
        code: 'validation_failed',
        message: 'Please check the highlighted fields.',
        details: errors,
      })
      return
    }

    const prevMeta = orderMetaById.get(current.id)
    const attempt = (prevMeta?.attempt ?? 1) + 1
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const isCash = payment.method === 'cash'
    const isDeclinedEcocash = payment.method === 'ecocash' && payment.ecocashNumber === DECLINED_ECOCASH

    const next: StoredOrder = {
      ...current,
      status: isCash ? 'paid' : 'awaiting_payment',
      payment: {
        method: payment.method,
        status: isCash ? 'paid' : 'pending',
        reference: `${current.reference}-P${attempt}`,
        amount: current.total,
        ...(payment.ecocashNumber ? { ecocashNumber: maskPhone(payment.ecocashNumber) } : {}),
        ...(isCash ? { paidAt: nowIso } : {}),
      },
      events: [
        ...current.events,
        { at: nowIso, label: isCash ? 'Switched to cash on delivery' : `Payment attempt #${attempt} started` },
      ],
      actions: isCash ? ['confirmed'] : [],
    }

    orderMetaById.set(current.id, {
      attempt,
      startedAt: nowMs,
      willFail: isDeclinedEcocash,
      auto: !isCash,
    })

    all[idx] = next
    saveStoredOrders(all)
    res.json(toPublicOrder(next))
  })

  return router
}
