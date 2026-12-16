/**
 * Prissättning av ingredienser och varukorgsrader. Ligger i shared så att
 * både servern (varukorgsgenerering) och klienten (preview-summa) räknar
 * likadant.
 */
export interface PricedProduct {
  id: string
  storeId: string
  name: string
  brand?: string
  unit: string
  price: number
  pricePerKg: number
  inStock: boolean
}

/**
 * Unit conversion multipliers to grams
 * Used for price calculations across different units
 */
export const UNIT_TO_GRAMS: Record<string, number> = {
  g: 1,
  kg: 1000,
  ml: 1,
  dl: 100,
  l: 1000,
  krm: 1,
  tsk: 5,
  msk: 15,
  st: 100 // Default assumption for pieces
}

/**
 * Calculate price for an ingredient based on unit and product
 */
export function calculateIngredientPrice(
  amount: number,
  unit: string,
  product: PricedProduct
): number {
  if (unit === 'st') {
    // For pieces - calculate price per piece
    const match = product.unit.match(/(\d+)/)
    const piecesInProduct = match && match[1] ? parseInt(match[1]) : 1
    const pricePerPiece = product.price / piecesInProduct
    return pricePerPiece * amount
  }

  // For weight/liquid units - convert to grams
  const gramsMultiplier = UNIT_TO_GRAMS[unit] ?? 1
  const gramsNeeded = amount * gramsMultiplier

  // Price per gram from product
  const pricePerGram = product.pricePerKg / 1000
  return pricePerGram * gramsNeeded
}

/**
 * Pris för en varukorgsrad, beräknat på samma sätt som i varukorgs-
 * genereringen. Klientens eventuella pris får aldrig styra totalsumman.
 */
export function calculateCartItemPricing(
  quantity: number,
  unit: string,
  product: PricedProduct
): { pricePerUnit: number, totalPrice: number } {
  const totalPrice = roundPrice(calculateIngredientPrice(quantity, unit, product))

  return {
    pricePerUnit: quantity > 0 ? totalPrice / quantity : 0,
    totalPrice
  }
}

export function roundPrice(value: number): number {
  return Math.round(value * 100) / 100
}
