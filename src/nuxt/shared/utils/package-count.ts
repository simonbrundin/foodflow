/**
 * Omvandling från en varukorgsrads mängd (ingrediensens enhet) till antal
 * förpackningar av butiksprodukten. Willys lagrar förpackningsstorleken i
 * store_products.unit, t.ex. "1l", "500ml", "1,5l", "1kg", "500g", "10p", "st".
 *
 * Basenheterna följer samma antaganden som prissättningen (UNIT_TO_GRAMS i
 * pricing.ts): vikt i gram och volym i ml, 1:1. Man kan bara köpa hela
 * förpackningar, så resultatet avrundas alltid uppåt.
 */

const INGREDIENT_UNIT_TO_BASE: Record<string, number> = {
  g: 1,
  kg: 1000,
  ml: 1,
  dl: 100,
  l: 1000,
  krm: 1,
  tsk: 5,
  msk: 15
}

export interface PackageSize {
  kind: 'weight' | 'volume' | 'count'
  /** gram (weight), ml (volume) eller styck (count) */
  amount: number
}

/**
 * Tolka butikens förpackningsstorlek ur produktens unit-sträng.
 * Returnerar null när formatet inte kan tolkas.
 */
function parseSizeToken(token: string): PackageSize | null {
  if (!token) return null
  if (token === 'st') return { kind: 'count', amount: 1 }
  if (token === 'kg') return { kind: 'weight', amount: 1000 }
  if (token === 'l') return { kind: 'volume', amount: 1000 }

  const match = token.match(/^(\d+(?:[.,]\d+)?)(kg|g|ml|cl|dl|l|pack|st|p)$/)
  if (!match) return null

  const numberText = match[1]
  const suffix = match[2]
  if (!numberText || !suffix) return null
  const amount = Number(numberText.replace(',', '.'))
  if (!Number.isFinite(amount) || amount <= 0) return null

  switch (suffix) {
    case 'g':
      return { kind: 'weight', amount }
    case 'kg':
      return { kind: 'weight', amount: amount * 1000 }
    case 'ml':
      return { kind: 'volume', amount }
    case 'cl':
      return { kind: 'volume', amount: amount * 10 }
    case 'dl':
      return { kind: 'volume', amount: amount * 100 }
    case 'l':
      return { kind: 'volume', amount: amount * 1000 }
    case 'p':
    case 'st':
    case 'pack':
      return { kind: 'count', amount }
    default:
      return null
  }
}

export function parsePackageSize(productUnit: string): PackageSize | null {
  let normalised = productUnit.trim().toLowerCase().replace(/\s+/g, '')
  if (!normalised) return null

  // Willys skriver ungefärliga vikter som "ca192g", "ca150g" och "ca: 1.2kg".
  normalised = normalised.replace(/^ca(?::|\.)?/, '')

  // Multipack: "12p/33cl", "12p 33cl", "12x33cl", "3x140g", "24p st".
  // Willys skriver "6p/50cl" för 6 burkar à 50 cl (antal × styckvolym),
  // men "6p/3l" och "3p/7,5dl" för totalmängden. cl räknas per styck,
  // l/dl/ml är totalmängd.
  const multi = normalised.match(/^(\d+)(?:p|x)\/?(.+)$/)
  if (multi) {
    const countText = multi[1]
    const unitPart = multi[2]
    const count = countText ? parseInt(countText, 10) : NaN
    const size = unitPart ? parseSizeToken(unitPart) : null
    if (!Number.isFinite(count) || count <= 0 || !size) return null
    const isPerPiece = size.kind !== 'volume' || /cl$/.test(unitPart ?? '')
    return isPerPiece
      ? { kind: size.kind, amount: size.amount * count }
      : size
  }

  // Dubbla storlekar: "170/360g", "61g/6dl", "2dl/1l", "1,55/720".
  const dual = normalised.match(/^(\d[^/]*)\/(.+)$/)
  if (dual) {
    const last = dual[2]
    if (!last) return null
    const lastSize = parseSizeToken(last)
    if (lastSize) return lastSize
    // Sista delen utan enhet (t.ex. "1,55/720") är vikt i gram.
    if (/^\d+(?:[.,]\d+)?$/.test(last)) {
      const amount = Number(last.replace(',', '.'))
      return Number.isFinite(amount) && amount > 0
        ? { kind: 'weight', amount }
        : null
    }
    return null
  }

  return parseSizeToken(normalised)
}

/**
 * Antal förpackningar som behövs för en varukorgsrad.
 *
 * - Ingrediens i styck (`st`) mot en förpackning: samma antagande som
 *   prissättningen – första siffran i förpackningsstorleken är antal styck
 *   (t.ex. "10p" = 10 ägg), annars 1.
 * - Ingrediens i vikt/volym: konverteras till gram/ml och delas med
 *   förpackningens storlek. En styckförpackning kan inte omvandlas säkert och
 *   ger null.
 */
export function packagesNeeded(
  quantity: number,
  ingredientUnit: string,
  productUnit: string
): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null
  const unit = ingredientUnit.trim().toLowerCase()

  if (unit === 'st') {
    const match = productUnit.match(/(\d+)/)
    const pieces = match && match[1] ? parseInt(match[1], 10) : 1
    if (!Number.isFinite(pieces) || pieces <= 0) return null
    return Math.max(1, Math.ceil((quantity - 1e-9) / pieces))
  }

  const pack = parsePackageSize(productUnit)
  if (!pack || pack.kind === 'count') return null

  const factor = INGREDIENT_UNIT_TO_BASE[unit]
  if (!factor) return null

  const neededBase = quantity * factor
  return Math.max(1, Math.ceil((neededBase - 1e-9) / pack.amount))
}
