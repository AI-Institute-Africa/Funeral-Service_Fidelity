import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OrderTracker } from './OrderTracker'

const states = (page: string) => Array.from(page.matchAll(/tracker__step is-(\w+)/g), (match) => match[1])

describe('order tracker', () => {
  it.each(['delivered', 'closed'] as const)('shows every step done for a %s order', (status) => {
    expect(states(renderToStaticMarkup(<OrderTracker status={status} />))).toEqual(['done', 'done', 'done', 'done'])
  })

  it('marks the step an order is on', () => {
    expect(states(renderToStaticMarkup(<OrderTracker status="in_progress" />))).toEqual(['done', 'done', 'current', 'todo'])
  })

  it.each(['awaiting_payment', 'payment_failed', 'cancelled'] as const)('shows nothing for a %s order', (status) => {
    expect(renderToStaticMarkup(<OrderTracker status={status} />)).toBe('')
  })
})
