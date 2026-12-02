import { createHash } from 'node:crypto'
import type { Request } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'

export type AuditInput = {
  action: string
  entityType: string
  entityId?: string | null
  reason?: string | null
  detail?: Record<string, unknown> | null
  actorId?: string | null
  actorRole?: string | null
  ip?: string | null
}

const GENESIS = '0'.repeat(64)

type HashFields = {
  at: string; actorId: string; actorRole: string; action: string
  entityType: string; entityId: string; reason: string; detail: unknown; ip: string
}

export function computeAuditHash(prevHash: string, e: HashFields): string {
  return createHash('sha256')
    .update(JSON.stringify([prevHash, e.at, e.actorId, e.actorRole, e.action, e.entityType, e.entityId, e.reason, e.detail ?? null, e.ip]))
    .digest('hex')
}

/**
 * Appends one entry to the audit chain. Writers are serialised with an advisory lock so each hash covers the one before it;
 * rewriting history breaks every later hash, and database triggers refuse UPDATE and DELETE.
 * Failure is thrown: callers that must not proceed without a record (reveals, role changes) rely on that.
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  const at = new Date()
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7260001)`
    const last = await tx.auditEvent.findFirst({ orderBy: { seq: 'desc' }, select: { hash: true } })
    const prevHash = last?.hash ?? GENESIS
    const fields: HashFields = {
      at: at.toISOString(),
      actorId: input.actorId ?? '',
      actorRole: input.actorRole ?? '',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? '',
      reason: input.reason ?? '',
      detail: input.detail ?? null,
      ip: input.ip ?? '',
    }
    await tx.auditEvent.create({
      data: {
        at,
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        reason: input.reason ?? null,
        detail: (input.detail ?? undefined) as Prisma.InputJsonValue | undefined,
        ip: input.ip ?? null,
        prevHash,
        hash: computeAuditHash(prevHash, fields),
      },
    })
  })
}

/** Convenience for route handlers: fills in actor, roles and address from the request. */
export function auditFromRequest(req: Request, input: Omit<AuditInput, 'actorId' | 'actorRole' | 'ip'>): Promise<void> {
  return recordAudit({
    ...input,
    actorId: req.sessionUser?.userId ?? null,
    actorRole: req.sessionUser?.assignments.map((a) => a.role).join(',') || req.sessionUser?.role || null,
    ip: req.ip ?? null,
  })
}

/** Re-computes the chain from the start. Returns the first broken sequence number, or null if intact. */
export async function verifyAuditChain(): Promise<bigint | null> {
  let prev = GENESIS
  let cursor = 0n
  for (;;) {
    const rows = await prisma.auditEvent.findMany({ where: { seq: { gt: cursor } }, orderBy: { seq: 'asc' }, take: 500 })
    if (rows.length === 0) return null
    for (const row of rows) {
      const expected = computeAuditHash(prev, {
        at: row.at.toISOString(), actorId: row.actorId ?? '', actorRole: row.actorRole ?? '', action: row.action,
        entityType: row.entityType, entityId: row.entityId ?? '', reason: row.reason ?? '', detail: row.detail, ip: row.ip ?? '',
      })
      if (row.prevHash !== prev || row.hash !== expected) return row.seq
      prev = row.hash
      cursor = row.seq
    }
  }
}
