import { afterEach, expect, it, vi } from 'vitest'
import { createOrder, listMarketplaceItems, listOrders, payOrder, resolveHostedPayment } from './api'

vi.mock('@/lib/env', () => ({ env: { useMock: false, apiBaseUrl: '/api' } }))

const delivery = { recipientName: 'Test family', phone: '+263770000001', town: 'Harare', address: 'Test venue' }
const payment = { method: 'paynow' as const }

afterEach(() => vi.unstubAllGlobals())

it('keeps live catalogue and order lists empty when the server returns no results', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json([]))))
  await expect(listMarketplaceItems()).resolves.toEqual([])
  await expect(listOrders()).resolves.toEqual([])
})

it('surfaces live order and payment failures without creating a simulated record', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ code: 'unavailable' }, { status: 503 }))))
  await expect(createOrder({ delivery, lines: [], payment })).rejects.toMatchObject({ status: 503 })
  await expect(payOrder('order-1', payment)).rejects.toMatchObject({ status: 503 })
  await expect(resolveHostedPayment('order-1', 'paid')).rejects.toMatchObject({ code: 'demo_payment_only' })
})

it('rejects a success response that contains no confirmed order', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ success: true }, { status: 201 }))))
  await expect(createOrder({ delivery, lines: [], payment })).rejects.toMatchObject({ code: 'order_unconfirmed' })
})
