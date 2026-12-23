import { packagesNeeded, parsePackageSize } from './package-count'

/**
 * Prissättning av ingredienser och varukorgsrader. Ligger i shared så att
 * både servern (varukorgsgenerering) och klienten (preview-summa) räknar
 * likadant.
 */
export interface PricedProduct {
  id: string
  storeId: string
  externalId?: string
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
 * Pris för en varukorgsrad. Butiken säljer bara hela förpackningar, så raden
 * prissätts som antal hela förpackningar × förpackningspriset - det är samma
 * belopp som Willys-varukorgen visar efter att produkterna lagts till.
 * Fallback till proportionellt ingredienspris (per kg/liter) när
 * förpackningsstorleken inte kan tolkas, t.ex. lösvikt (kr/kg).
 * Klientens eventuella pris får aldrig styra totalsumman.
 */
export function calculateCartItemPricing(
  quantity: number,
  unit: string,
  product: PricedProduct
): { pricePerUnit: number, totalPrice: number } {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { pricePerUnit: 0, totalPrice: 0 }
  }

  const packages = packagesNeeded(quantity, unit, product.unit)
  const isWeighedLoose = Boolean(product.externalId?.endsWith('_KG'))
  const pieceSize = isWeighedLoose ? parsePackageSize(product.unit) : null

  let totalPrice: number
  if (packages === null) {
    totalPrice = roundPrice(calculateIngredientPrice(quantity, unit, product))
  } else if (pieceSize?.kind === 'weight') {
    // Lösvikt (Willys _KG): priset är per kg och varje "förpackning" är en
    // bit med ungefärlig vikt ur produktens unit (t.ex. "ca: 175g").
    totalPrice = roundPrice(packages * (pieceSize.amount / 1000) * product.pricePerKg)
  } else {
    totalPrice = roundPrice(packages * product.price)
  }

  return {
    pricePerUnit: totalPrice / quantity,
    totalPrice
  }
}

/**
 * Pris för ett uttryckligt antal förpackningar (används av skannade varor där
 * användaren anger antal förpackningar, till skillnad från receptens mängd).
 * Samma förpackningsregler som calculateCartItemPricing.
 */
export function calculatePackagePricing(packages: number, product: PricedProduct): number {
  if (!Number.isFinite(packages) || packages <= 0) return 0
  const isWeighedLoose = Boolean(product.externalId?.endsWith('_KG'))
  const pieceSize = isWeighedLoose ? parsePackageSize(product.unit) : null
  if (pieceSize?.kind === 'weight') {
    return roundPrice(packages * (pieceSize.amount / 1000) * product.pricePerKg)
  }
  return roundPrice(packages * product.price)
}

export function roundPrice(value: number): number {
  return Math.round(value * 100) / 100
}
