// Which status an order may move to next. Mirrors ORDER_TRANSITIONS in frontend/src/features/marketplace/order-flow.ts:
// change both together.
const ORDER_TRANSITIONS = {
  awaiting_payment: ['cancelled'],
  payment_failed: ['cancelled'],
  paid: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['delivered', 'cancelled'],
  // 'delivered' is the finished state, shown as "Closed". 'closed' only exists on older records.
  delivered: [],
  closed: [],
  cancelled: [],
} as const satisfies Record<string, readonly string[]>

export type OrderStatus = keyof typeof ORDER_TRANSITIONS

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && Object.hasOwn(ORDER_TRANSITIONS, value)
}

export function nextOrderStatuses(status: string): string[] {
  return isOrderStatus(status) ? [...ORDER_TRANSITIONS[status]] : []
}

/** Stored orders carry an `actions` list that can be out of date, so it is always worked out from the status. */
export function withOrderActions<T extends { status: string }>(order: T): T & { actions: string[] } {
  return { ...order, actions: nextOrderStatuses(order.status) }
}
