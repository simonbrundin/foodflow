/**
 * GTIN/EAN-hantering för streckkodsskanning.
 *
 * Butiks- och skannervärden kan förekomma som EAN-8 (8 siffror), UPC-A (12),
 * EAN-13 (13) eller GTIN-14 (14). Alla normaliseras till en 14-siffrig GTIN
 * (vänsterpaddade med nollor) så att en skannad EAN-13 matchar samma produkt
 * som butiks-API:ets GTIN-14.
 */

const ALLOWED_LENGTHS = new Set([8, 12, 13, 14])

/**
 * Beräkna kontrollsiffran för en GTIN-kropp (alla siffror utom den sista).
 * GS1-mod-10: växla vikt 3 och 1 från höger.
 */
export function calculateGtinCheckDigit(body: string): number {
  let sum = 0
  let weight = 3
  for (let index = body.length - 1; index >= 0; index--) {
    sum += Number(body[index]) * weight
    weight = weight === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10
}

export function isValidGtin(value: string): boolean {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed) || !ALLOWED_LENGTHS.has(trimmed.length)) {
    return false
  }
  const expected = calculateGtinCheckDigit(trimmed.slice(0, -1))
  return Number(trimmed[trimmed.length - 1]) === expected
}

/**
 * Validera och normalisera en skannad eller synkad streckkod till GTIN-14.
 * Returnerar null för ogiltiga värden (fel längd, icke-siffror, fel kontrollsiffra).
 */
export function normalizeGtin(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!isValidGtin(trimmed)) return null
  return trimmed.padStart(14, '0')
}

/**
 * Plocka ut en giltig GTIN ur en text/URL, t.ex. Axfoods bild-URL:er
 * (…/07340083443886_C1L1_s05). Används som fallback när butiks-API:et inte
 * exponerar EAN som eget fält.
 */
export function extractGtinFromText(value: string | null | undefined): string | null {
  if (!value) return null
  const segments = value.split(/\D+/).filter(Boolean)
  for (const segment of segments) {
    if (!ALLOWED_LENGTHS.has(segment.length)) continue
    const normalized = normalizeGtin(segment)
    if (normalized) return normalized
  }
  return null
}
