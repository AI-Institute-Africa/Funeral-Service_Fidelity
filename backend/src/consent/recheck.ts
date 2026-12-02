import { prisma } from '../lib/prisma'
import type { OutboxRow } from '../alerts/types'
import { recheckBeforeSending } from './check'
import { PrismaConsentStore } from './prismaStore'

/** For the SMS worker and the WhatsApp bridge: re-checks an advert-class outbox row right before it is sent. */
export function recheckOutboxRow(): (row: OutboxRow) => Promise<string | undefined> {
  const store = new PrismaConsentStore(prisma)
  return async (row) => {
    if (!row.marketingPurpose) return undefined
    return recheckBeforeSending({ store }, {
      phone: row.recipient,
      channel: row.channel === 'sms' ? 'SMS' : 'WHATSAPP',
      purpose: row.marketingPurpose,
      body: row.body,
      campaignId: row.campaignId,
    })
  }
}
