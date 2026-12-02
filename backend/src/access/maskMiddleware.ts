import type { NextFunction, Request, Response } from 'express'
import { maskEmail, maskId, maskPhone } from './mask'

const PHONE_KEYS = new Set(['phone', 'phoneNumber', 'contactPhone', 'familyPhone'])
const ID_KEYS = new Set(['idNumber', 'nationalId', 'nationalIdOrPassport'])
const EMAIL_KEYS = new Set(['email'])

function isMaskedValue(value: unknown): boolean {
  return typeof value === 'string' && value.includes('*')
}

function transform(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== 'object') return value
  if (value instanceof Date) return value
  if (Array.isArray(value)) return value.map((item) => transform(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (typeof inner === 'string' && PHONE_KEYS.has(key)) out[key] = maskPhone(inner)
    else if (typeof inner === 'string' && ID_KEYS.has(key)) out[key] = maskId(inner)
    else if (typeof inner === 'string' && EMAIL_KEYS.has(key)) out[key] = maskEmail(inner)
    else out[key] = transform(inner, depth + 1)
  }
  return out
}

function stripMasked(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((item) => stripMasked(item, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    const sensitive = PHONE_KEYS.has(key) || ID_KEYS.has(key) || EMAIL_KEYS.has(key)
    // A masked value echoed back by the browser must never overwrite the stored real value.
    if (sensitive && isMaskedValue(inner)) continue
    out[key] = stripMasked(inner, depth + 1)
  }
  return out
}

/**
 * Staff responses carry masked phone numbers, ID numbers and emails. The real value is only available through the
 * logged reveal endpoint. Masked values sent back in a request body are dropped so a save cannot overwrite real data.
 */
export function maskPersonalData(req: Request, res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object') req.body = stripMasked(req.body)
  const json = res.json.bind(res)
  res.json = (body?: unknown) => json(transform(body))
  next()
}
