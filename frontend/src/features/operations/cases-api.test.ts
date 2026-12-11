import { afterEach, expect, it, vi } from 'vitest'
import { getMyFuneralCases, getPolicyDetails } from './cases-api'

vi.mock('@/lib/env', () => ({ env: { useMock: true, apiBaseUrl: '/api' } }))

afterEach(() => vi.unstubAllGlobals())

it('does not call live funeral-case APIs in mock mode', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)

  await expect(getMyFuneralCases()).resolves.toEqual([])
  expect(fetchMock).not.toHaveBeenCalled()
})

it('returns complete sample policy details without contacting the live API in mock mode', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)

  await expect(getPolicyDetails('FLA-204815')).resolves.toMatchObject({
    number: 'FLA-204815',
    holderName: 'Rutendo Moyo',
    planName: 'Comfort family plan',
    coverAmount: 7800,
    monthlyPremium: 14,
    monthsPaid: 18,
    waitingPeriodMonths: 6,
    beneficiaries: [
      { name: 'Tendai Moyo', relationship: 'Spouse', share: 50 },
      { name: 'Farai Moyo', relationship: 'Son', share: 30 },
      { name: 'Nyasha Moyo', relationship: 'Daughter', share: 20 },
    ],
  })
  await expect(getPolicyDetails('FLA-000000')).resolves.toBeUndefined()
  expect(fetchMock).not.toHaveBeenCalled()
})
