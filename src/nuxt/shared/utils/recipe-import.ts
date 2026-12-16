const VALID_UNITS = new Set(['g', 'kg', 'ml', 'dl', 'l', 'st', 'msk', 'tsk', 'krm'])

const UNIT_ALIASES: Record<string, string> = {
  gram: 'g',
  kilo: 'kg',
  kilogram: 'kg',
  milliliter: 'ml',
  deciliter: 'dl',
  liter: 'l',
  styck: 'st',
  stycken: 'st',
  matsked: 'msk',
  matskedar: 'msk',
  tesked: 'tsk',
  teskedar: 'tsk',
  kryddmått: 'krm'
}

/**
 * Normaliserar enheter från receptimport (AI och URL) utan att tappa dl.
 * dl, msk, tsk och krm är alla volymsenheter men olika stora - att mappa
 * dl till msk/ml ändrar mängden i receptet.
 */
export function normalizeImportedUnit(unit: unknown): string {
  if (typeof unit !== 'string') return 'st'
  const key = unit.trim().toLowerCase()
  if (!key) return 'st'
  if (VALID_UNITS.has(key)) return key
  return UNIT_ALIASES[key] ?? 'st'
}

/**
 * Gemensam nyckel för ingrediensmappningar mellan importformuläret och
 * /api/recipes/save-import. Nyckeln är indexbaserad, inte råtextbaserad.
 */
export function ingredientMappingKey(index: number): string {
  return `ing_${index}`
}
