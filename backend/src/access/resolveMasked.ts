import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../lib/prisma'
import { KNOWN_STAFF } from '../services/multiChannelNotifier'
import { maskPhone } from './mask'

const PHONE_FIELDS = ['phone', 'familyPhone', 'customerPhone', 'coordinatorPhone', 'staffPhone', 'recipientPhone']

/**
 * Staff screens only ever hold masked numbers. When one is sent back to a messaging route, swap it for the real number
 * of the case contact or staff member it stands for. A mask that matches no known person, or more than one, is refused.
 */
export async function resolveMaskedPhones(body: Record<string, unknown>): Promise<{ ok: true } | { ok: false; field: string }> {
  const reference = typeof body.caseReference === 'string' ? body.caseReference : typeof body.reference === 'string' ? body.reference : undefined
  let candidates: string[] | undefined
  const load = async () => {
    if (candidates) return candidates
    const found = new Set<string>()
    if (reference) {
      const operation = await prisma.operationCase.findUnique({ where: { reference }, select: { phone: true } })
      if (operation?.phone) found.add(operation.phone)
      const funeral = await prisma.funeralCase.findUnique({ where: { reference }, select: { contactPhone: true } })
      if (funeral?.contactPhone) found.add(funeral.contactPhone)
    }
    const staff = await prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { phoneNumber: true } })
    for (const person of staff) if (person.phoneNumber) found.add(person.phoneNumber)
    for (const person of KNOWN_STAFF) found.add(person.phone)
    candidates = [...found]
    return candidates
  }

  for (const field of PHONE_FIELDS) {
    const value = body[field]
    if (typeof value !== 'string' || !value.includes('*')) continue
    const matches = (await load()).filter((real) => maskPhone(real) === value)
    if (matches.length !== 1) return { ok: false, field }
    body[field] = matches[0]
  }
  return { ok: true }
}

export async function restoreMaskedPhones(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.body && typeof req.body === 'object') {
      const result = await resolveMaskedPhones(req.body as Record<string, unknown>)
      if (!result.ok) {
        res.status(422).json({ code: 'masked_number', message: 'That phone number is hidden. Reveal it first or pick the person again.' })
        return
      }
    }
    next()
  } catch (error) {
    next(error)
  }
}
