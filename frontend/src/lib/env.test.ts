import { describe, expect, it } from 'vitest'
import { resolveApiMode } from './env'

describe('API mode configuration', () => {
  it('defaults to the live API', () => {
    expect(resolveApiMode(undefined, false)).toBe('live')
  })

  it('allows mock mode for local development only', () => {
    expect(resolveApiMode('mock', false)).toBe('mock')
    expect(() => resolveApiMode('mock', true)).toThrow(/only supported for local development/)
  })

  it('rejects invalid modes', () => {
    expect(() => resolveApiMode('offline', false)).toThrow(/Expected one of: mock, live/)
  })
})
