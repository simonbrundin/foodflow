import { describe, it, expect } from 'vitest'
import type { IngredientType, ProductMapping, Store } from '../../../shared/types'
import { computeSharedMappingCoverage } from '../../../shared/utils/mapping-coverage'

function ingredient(id: string, name: string): IngredientType {
  return {
    id,
    name,
    category: 'annat',
    defaultUnitId: 'st',
    createdAt: new Date()
  } as IngredientType
}

function mapping(partial: Partial<ProductMapping>): ProductMapping {
  return {
    id: 'map',
    scope: 'shared',
    ingredientTypeId: 'i1',
    storeId: 's1',
    storeProductId: 'p1',
    isDefault: true,
    priority: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial
  }
}

describe('computeSharedMappingCoverage', () => {
  const stores = [
    { id: 's1', name: 'Willys' },
    { id: 's2', name: 'Coop' }
  ] as Store[]
  const ingredients = [ingredient('i1', 'Tomat'), ingredient('i2', 'Lök'), ingredient('i3', 'Ägg')]

  it('räknar bara delade standardmappningar per butik', () => {
    const mappings = [
      mapping({ storeId: 's1', ingredientTypeId: 'i1' }),
      mapping({ storeId: 's1', ingredientTypeId: 'i2', isDefault: false }),
      mapping({ storeId: 's2', ingredientTypeId: 'i1', scope: 'personal' })
    ]

    const [willys, coop] = computeSharedMappingCoverage(stores, ingredients, mappings)

    expect(willys?.mappedCount).toBe(1)
    expect(willys?.missingCount).toBe(2)
    expect(willys?.missingIngredientNames).toEqual(['Lök', 'Ägg'])
    expect(coop?.mappedCount).toBe(0)
    expect(coop?.missingCount).toBe(3)
  })

  it('ger full täckning när alla har en delad standardmappning', () => {
    const mappings = ingredients.map((ing, index) =>
      mapping({ id: `m${index}`, storeId: 's2', ingredientTypeId: ing.id })
    )
    const [, coop] = computeSharedMappingCoverage(stores, ingredients, mappings)
    expect(coop?.mappedCount).toBe(3)
    expect(coop?.missingCount).toBe(0)
    expect(coop?.missingIngredientIds).toEqual([])
  })
})
