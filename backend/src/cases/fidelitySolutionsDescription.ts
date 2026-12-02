import { prisma } from '../lib/prisma'

const SOLUTIONS_URL = 'https://fidelitylife.co.zw/our-solutions/'
const RETRY_DELAY_MS = 5 * 60_000

export function withFidelitySolutionsLink(current: string): string {
  if (current.includes(SOLUTIONS_URL)) return current
  const link = `Fidelity Life — Our Solutions\n${SOLUTIONS_URL}`
  return current.trim() ? `${current.trimEnd()}\n\n${link}` : link
}

export async function syncDueFidelitySolutionsDescription(
  update: (jid: string) => Promise<boolean>, now = () => new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const [group] = await tx.$queryRaw<{ id: string; jid: string }[]>`
      SELECT g.id, g.group_jid AS jid FROM whatsapp_case_groups g
      JOIN funeral_cases f ON f.id = g.case_id
      WHERE g.status = 'ACTIVE' AND g.group_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'
        AND f.whatsapp_consent_at IS NOT NULL AND f.status NOT IN ('CANCELLED', 'COMPLETED')
        AND g.solutions_description_next_attempt_at <= ${now()}
        AND NOT EXISTS (
          SELECT 1 FROM operation_cases o
          WHERE (o.id = g.case_id::text OR o.reference = f.reference) AND o.status IN ('completed', 'closed', 'cancelled')
        )
      ORDER BY g.solutions_description_next_attempt_at LIMIT 1 FOR UPDATE OF g SKIP LOCKED
    `
    if (!group) return false
    const synced = await update(group.jid).catch(() => false)
    await tx.whatsAppCaseGroup.update({
      where: { id: group.id },
      data: { solutionsDescriptionNextAttemptAt: synced ? null : new Date(now().getTime() + RETRY_DELAY_MS) },
    })
    return true
  }, { timeout: 60_000 })
}
