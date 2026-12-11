import assert from 'node:assert/strict'
import test from 'node:test'
import { answerWhatsAppCustomerMessage } from './customerAssistant'

test('answers customer questions from general knowledge and includes a privacy boundary', async () => {
  const answer = await answerWhatsAppCustomerMessage(
    '+263770000021',
    'What documents are needed for a funeral claim?',
    Date.UTC(2026, 11, 10),
  )

  assert.match(answer, /Burial Order/i)
  assert.match(answer, /Automated general information only/)
  assert.match(answer, /do not send policy numbers/i)
})

test('limits repeated customer messages in a short window', async () => {
  const sender = '+263770000022'
  const now = Date.UTC(2026, 11, 10, 12)
  for (let index = 0; index < 8; index += 1) {
    await answerWhatsAppCustomerMessage(sender, 'How can I get funeral support?', now + index)
  }

  const limited = await answerWhatsAppCustomerMessage(sender, 'What is the next step?', now + 9)
  assert.match(limited, /wait a minute/i)
})

test('does not process numeric verification codes or identifiers as assistant queries', async () => {
  const answer = await answerWhatsAppCustomerMessage(
    '+263770000023',
    '123456',
    Date.UTC(2026, 11, 10, 13),
  )

  assert.match(answer, /cannot verify or use one-time codes/i)
  assert.match(answer, /secure website/i)
})
