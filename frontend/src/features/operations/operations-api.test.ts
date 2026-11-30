import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOperationsCase } from './operations-api'
import { createInitialOperationsState } from './store'

const draft = { ...createInitialOperationsState().cases[0], type: 'policy-covered' as const }

afterEach(() => vi.unstubAllGlobals())

describe('registering a live operations case', () => {
  it('uses the saved record and preserves the selected case type', async () => {
    const saved = { ...draft, reference: 'CASE-POLICY-SERVER', caseType: 'policy-covered' }
    const fetch = vi.fn().mockResolvedValue(Response.json(saved, { status: 201 }))
    vi.stubGlobal('fetch', fetch)

    const { reference: _localReference, ...registration } = draft
    const result = await createOperationsCase(registration)
    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body).toMatchObject({ id: draft.id, caseType: 'policy-covered' })
    expect(body).not.toHaveProperty('reference')
    expect(result).toMatchObject({ id: draft.id, reference: saved.reference, type: 'policy-covered' })
  })

  it.each([
    [503, { code: 'case_save_unavailable' }, 'case_save_unavailable'],
    [201, { id: 'different-case', reference: 'CASE-POLICY-SERVER', caseType: 'policy-covered' }, 'case_save_unconfirmed'],
  ])('rejects an unconfirmed save (HTTP %s)', async (status, response, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(response, { status })))
    await expect(createOperationsCase(draft)).rejects.toMatchObject({ code })
  })
})
