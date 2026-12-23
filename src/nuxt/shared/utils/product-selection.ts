import { calculateCartItemPricing, roundPrice, type PricedProduct } from './pricing'

export interface ProductSelectionResult<T extends PricedProduct = PricedProduct> {
  product: T
  totalPrice: number
  usedAlternative: boolean
  savings: number
}

export interface ProductSelectionOptions<T extends PricedProduct = PricedProduct> {
  preferredProductId?: string | null
  /** Hur priset för den behövda mängden räknas; default är hela förpackningar. */
  totalPrice?: (amount: number, unit: string, product: T) => number
}

/**
 * Väljer vilken butiksprodukt en ingrediens ska köpas som. När flera
 * alternativa mappningar finns (och auto-val är påslaget) väljs den produkt
 * som ger lägst totalpris för den mängd som faktiskt behövs - hela förpackningar
 * räknas, inte bara jämförelsepris per kg. Slut i lager hoppas över och
 * standardprodukten används som fallback.
 */
export function selectProductForIngredient<T extends PricedProduct>(
  amount: number,
  unit: string,
  candidates: T[],
  options: ProductSelectionOptions<T> = {}
): ProductSelectionResult<T> | null {
  const unique: T[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate.id)) continue
    seen.add(candidate.id)
    unique.push(candidate)
  }
  if (unique.length === 0) return null

  const preferredId = options.preferredProductId ?? null
  const calcTotal = options.totalPrice
    ?? ((quantity: number, qtyUnit: string, product: T) =>
      calculateCartItemPricing(quantity, qtyUnit, product).totalPrice)
  const preferred = preferredId
    ? unique.find(candidate => candidate.id === preferredId) ?? null
    : null

  const inStock = unique.filter(candidate => candidate.inStock !== false)
  if (inStock.length === 0) {
    const fallback = preferred ?? unique[0]!
    return {
      product: fallback,
      totalPrice: roundPrice(calcTotal(amount, unit, fallback)),
      usedAlternative: false,
      savings: 0
    }
  }

  const priced = inStock
    .map((product, index) => ({
      product,
      totalPrice: roundPrice(calcTotal(amount, unit, product)),
      pricePerKg: Number.isFinite(product.pricePerKg) ? product.pricePerKg : 0,
      index
    }))
    .sort((a, b) => {
      if (a.totalPrice !== b.totalPrice) return a.totalPrice - b.totalPrice
      if (a.pricePerKg !== b.pricePerKg) return a.pricePerKg - b.pricePerKg
      if (preferredId) {
        if (a.product.id === preferredId) return -1
        if (b.product.id === preferredId) return 1
      }
      return a.index - b.index
    })

  const best = priced[0]!
  const preferredTotal = preferred && preferred.inStock !== false
    ? roundPrice(calcTotal(amount, unit, preferred))
    : null
  return {
    product: best.product,
    totalPrice: best.totalPrice,
    usedAlternative: Boolean(preferred && best.product.id !== preferred.id),
    savings: preferredTotal !== null
      ? Math.max(0, roundPrice(preferredTotal - best.totalPrice))
      : 0
  }
}
