import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PrismaClient } from '@prisma/client'

const database = { $transaction: async (_work: unknown) => {} }
globalThis.__fidelityPrisma = database as unknown as PrismaClient
const service = import('./fidelitySolutionsDescription')

test('adds the official link once and preserves the existing group description', async () => {
  const { withFidelitySolutionsLink } = await service
  const current = 'Please use this group for funeral coordination.'
  const link = 'Fidelity Life — Our Solutions\nhttps://fidelitylife.co.zw/our-solutions/'
  assert.equal(withFidelitySolutionsLink(''), link)
  assert.equal(withFidelitySolutionsLink(current), current + '\n\n' + link)
  assert.equal(withFidelitySolutionsLink(current + '\n\n' + link), current + '\n\n' + link)
})

test('retries a failed description update and clears it on success', async (t) => {
  const { syncDueFidelitySolutionsDescription } = await service
  const at = new Date('2026-12-02T10:00:00Z')
  const group = { id: 'group-1', jid: '120363000000000001@g.us' }
  const writes: unknown[] = []
  const tx = {
    $queryRaw: async (query: TemplateStringsArray) => {
      assert.match(query.join(''), /g\.status = 'ACTIVE'/)
      assert.match(query.join(''), /f\.whatsapp_consent_at IS NOT NULL/)
      assert.match(query.join(''), /FOR UPDATE OF g SKIP LOCKED/)
      return [group]
    },
    whatsAppCaseGroup: { update: async (input: unknown) => { writes.push(input) } },
  }
  t.mock.method(database, '$transaction', async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx))
  await syncDueFidelitySolutionsDescription(async () => false, () => at)
  await syncDueFidelitySolutionsDescription(async (jid) => jid === group.jid, () => at)
  assert.deepEqual(writes, [
    { where: { id: group.id }, data: { solutionsDescriptionNextAttemptAt: new Date('2026-12-02T10:05:00Z') } },
    { where: { id: group.id }, data: { solutionsDescriptionNextAttemptAt: null } },
  ])
})
