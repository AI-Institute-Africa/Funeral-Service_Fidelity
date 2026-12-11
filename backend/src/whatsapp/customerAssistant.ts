import { answerCustomerQuery } from '../services/ragService'

const WINDOW_MS = 60_000
const MAX_MESSAGES_PER_WINDOW = 8
const MAX_TRACKED_SENDERS = 10_000
const senderWindows = new Map<string, { startedAt: number; count: number }>()

const PRIVACY_NOTE =
  'Automated general information only. Please do not send policy numbers, national ID details, or private claim documents here. Fidelity staff must verify claims and provide formal quotations.'

function isWithinMessageLimit(sender: string, now: number): boolean {
  const current = senderWindows.get(sender)
  if (current && now - current.startedAt < WINDOW_MS) {
    if (current.count >= MAX_MESSAGES_PER_WINDOW) return false
    senderWindows.set(sender, { ...current, count: current.count + 1 })
    return true
  }

  for (const [key, window] of senderWindows) {
    if (now - window.startedAt >= WINDOW_MS) senderWindows.delete(key)
  }
  if (senderWindows.size >= MAX_TRACKED_SENDERS) {
    const oldestSender = senderWindows.keys().next().value
    if (oldestSender) senderWindows.delete(oldestSender)
  }
  senderWindows.set(sender, { startedAt: now, count: 1 })
  return true
}

export async function answerWhatsAppCustomerMessage(sender: string, text: string, now = Date.now()): Promise<string> {
  const query = text.trim()
  if (!query) return 'Please send a question so I can help.'
  if (!isWithinMessageLimit(sender, now)) {
    return 'You have sent several messages in a short time. Please wait a minute or contact a Fidelity adviser.'
  }
  if (/^[+\d\s()-]+$/.test(query) && query.replace(/\D/g, '').length >= 6) {
    return `I cannot verify or use one-time codes or identifiers in this chat. Enter sign-in codes only on Fidelity's secure website. ${PRIVACY_NOTE}`
  }

  const response = await answerCustomerQuery({
    query: query.slice(0, 2000),
    useExternalModel: false,
  })
  const sourceLine = response.sources.length
    ? `\n\nInformation source: ${response.sources.map(({ title }) => title).join('; ')}.`
    : ''
  return `${response.answer}${sourceLine}\n\n${PRIVACY_NOTE}`
}
