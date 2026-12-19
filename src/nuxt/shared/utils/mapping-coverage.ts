import type { IngredientType, ProductMapping, Store } from '../types'

export interface SharedStoreCoverage {
  storeId: string
  storeName: string
  totalIngredients: number
  mappedCount: number
  missingCount: number
  missingIngredientIds: string[]
  missingIngredientNames: string[]
}

/**
 * Räknar hur många ingredienser som har en delad standardmappning per butik.
 * Personliga mappningar räknas inte: de är användarens egna överridningar och
 * täcker inte den gemensamma basen.
 */
export function computeSharedMappingCoverage(
  stores: Store[],
  ingredients: IngredientType[],
  mappings: ProductMapping[]
): SharedStoreCoverage[] {
  const sharedDefaultsByStore = new Map<string, Set<string>>()
  for (const mapping of mappings) {
    if (mapping.scope !== 'shared' || !mapping.isDefault) {
      continue
    }
    let mapped = sharedDefaultsByStore.get(mapping.storeId)
    if (!mapped) {
      mapped = new Set<string>()
      sharedDefaultsByStore.set(mapping.storeId, mapped)
    }
    mapped.add(mapping.ingredientTypeId)
  }

  const sortedIngredients = [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'sv'))

  return stores.map((store) => {
    const mappedIds = sharedDefaultsByStore.get(store.id) ?? new Set<string>()
    const missingIngredients = sortedIngredients.filter(ingredient => !mappedIds.has(ingredient.id))
    return {
      storeId: store.id,
      storeName: store.name,
      totalIngredients: sortedIngredients.length,
      mappedCount: sortedIngredients.length - missingIngredients.length,
      missingCount: missingIngredients.length,
      missingIngredientIds: missingIngredients.map(ingredient => ingredient.id),
      missingIngredientNames: missingIngredients.map(ingredient => ingredient.name)
    }
  })
}
