/**
 * Trimmar ett ingrediensnamn från klienten. Returnerar null när värdet inte
 * är en sträng eller blir tomt efter trimning.
 */
export function normalizeIngredientName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}
