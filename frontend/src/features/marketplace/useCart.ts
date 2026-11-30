import { useMemo } from 'react'
import { useCartLines } from './cart'
import { summariseCart, type CartSummary } from './cart-logic'
import { useMarketplaceItems } from './queries'

/** The cart joined with the catalogue, priced for display. */
export function useCartSummary(): CartSummary & { isPending: boolean; catalogueError: unknown; reloadCatalogue: () => void } {
  const lines = useCartLines()
  const { data: items, isPending, error, refetch } = useMarketplaceItems()
  const summary = useMemo(() => summariseCart(lines, items ?? []), [lines, items])
  // Until the catalogue arrives every line would look "unavailable", so say nothing yet.
  return {
    ...summary,
    unavailable: items ? summary.unavailable : [],
    isPending,
    catalogueError: items ? null : error,
    reloadCatalogue: () => void refetch(),
  }
}
