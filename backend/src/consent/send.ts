import { createSmsProvider } from '../alerts/providers/sms'
import { getSmsSelection } from '../alerts/smsSettings'
import { sendWhatsAppAlert } from '../services/whatsappGateway'
import { authoriseMarketing } from './check'
import type { ConsentPermit } from './permit'
import type { CheckResult, ConsentStore, MarketingSend } from './types'

export interface AdvertSenders {
  whatsapp(phone: string, body: string, permit: ConsentPermit): Promise<{ ok: boolean; error?: string }>
  sms(phone: string, body: string): Promise<{ ok: boolean; error?: string }>
  email?(phone: string, body: string): Promise<{ ok: boolean; error?: string }>
}

export const liveSenders: AdvertSenders = {
  whatsapp: (phone, body, permit) => sendWhatsAppAlert(phone, 'campaign.advert', { customMessage: body }, { permit }),
  sms: async (phone, body) => createSmsProvider(fetch, await getSmsSelection()).send(phone, body),
}

/**
 * The one door for adverts, deals, partner offers and research invitations, from any screen or campaign. It runs the
 * nine-step check, writes the send log, and only then hands the message to a channel sender. A blocked message is not
 * queued for later. Service messages (policy and funeral-case messages, sign-in codes) do not come through here.
 */
export async function sendAdvert(
  deps: { store: ConsentStore; senders?: AdvertSenders },
  input: MarketingSend,
): Promise<{ sent: boolean; check: CheckResult; error?: string }> {
  const { result, permit } = await authoriseMarketing({ store: deps.store }, input)
  if (!result.allowed || !permit) return { sent: false, check: result }
  const senders = deps.senders ?? liveSenders
  const outcome = input.channel === 'WHATSAPP'
    ? await senders.whatsapp(result.phone, input.body, permit)
    : input.channel === 'SMS'
      ? await senders.sms(result.phone, input.body)
      : senders.email
        ? await senders.email(result.phone, input.body)
        : { ok: false, error: 'No email provider is configured.' }
  return { sent: outcome.ok, check: result, error: outcome.ok ? undefined : outcome.error }
}
