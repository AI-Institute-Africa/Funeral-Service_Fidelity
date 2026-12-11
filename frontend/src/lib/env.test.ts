import { describe, expect, it } from 'vitest'
import { resolveApiMode } from './env'

describe('API mode configuration', () => {
  it('defaults to demo mock mode for local development', () => {
    expect(resolveApiMode(undefined, false)).toBe('mock')
  })

  it('defaults to the live API for production', () => {
    expect(resolveApiMode(undefined, true)).toBe('live')
  })

  it('allows mock mode for local development only', () => {
    expect(resolveApiMode('mock', false)).toBe('mock')
    expect(() => resolveApiMode('mock', true)).toThrow(/only supported for local development/)
  })

  it('allows production mock mode only when the explicit demo flag is enabled', () => {
    expect(resolveApiMode('mock', true, true)).toBe('mock')
    expect(() => resolveApiMode('mock', true, false)).toThrow(/only supported for local development/)
    expect(() => resolveApiMode('live', true, true)).toThrow(/requires VITE_API_MODE=mock/)
  })

  it('rejects invalid modes', () => {
    expect(() => resolveApiMode('offline', false)).toThrow(/Expected one of: mock, live/)
  })
})
