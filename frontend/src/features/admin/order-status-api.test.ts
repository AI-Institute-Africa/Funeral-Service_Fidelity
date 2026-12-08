import { describe, expect, it, vi } from 'vitest'
import { updateOrderStatus } from './api'

const patch = vi.hoisted(() => vi.fn())

vi.mock('@/lib/env', () => ({ env: { useMock: false, apiMode: 'live', apiBaseUrl: '/api' } }))
vi.mock('@/lib/http', () => ({ patch, get: vi.fn(), post: vi.fn() }))

describe('updating an order against the live API', () => {
  it('passes the server’s refusal on instead of falling back to demo data', async () => {
    const refusal = new Error('The order cannot move to that status from where it is now.')
    patch.mockRejectedValueOnce(refusal)
    await expect(updateOrderStatus('ORD-101', 'delivered')).rejects.toBe(refusal)
    expect(patch).toHaveBeenCalledWith('/admin/orders/ORD-101', { status: 'delivered' })
  })
})
