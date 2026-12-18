import { describe, it, expect } from 'vitest'
import type { Recipe } from '../../../shared/types'
import { applyIngredientNames, isUuid } from '../../../shared/utils/ingredient-names'

describe('applyIngredientNames', () => {
  const recipe = {
    id: 'r1',
    title: 'Test',
    description: '',
    prepTime: 0,
    cookTime: 0,
    servings: 4,
    difficulty: 'easy',
    ingredients: [
      { id: '', recipeId: '', ingredientTypeId: '11111111-1111-1111-1111-111111111111', amount: 2, unitId: 'st' },
      { id: '', recipeId: '', ingredientTypeId: '22222222-2222-2222-2222-222222222222', amount: 1, unitId: 'g', ingredientTypeName: 'Redan namngiven' }
    ],
    instructions: [],
    tags: [],
    createdAt: new Date(),
    updatedAt: new Date()
  } as Recipe

  const names = new Map([
    ['11111111-1111-1111-1111-111111111111', 'Bacon'],
    ['22222222-2222-2222-2222-222222222222', 'Annan']
  ])

  it('fyller på saknat namn och uppdaterar sparade namn från id-kartan', () => {
    const [result] = applyIngredientNames([recipe], names)
    expect(result?.ingredients[0]?.ingredientTypeName).toBe('Bacon')
    expect(result?.ingredients[1]?.ingredientTypeName).toBe('Annan')
  })

  it('lämnar ingredienser utan träff oförändrade', () => {
    const [result] = applyIngredientNames([recipe], new Map())
    expect(result?.ingredients[0]?.ingredientTypeName).toBeUndefined()
    expect(result?.ingredients[1]?.ingredientTypeName).toBe('Redan namngiven')
  })

  it('känner igen UUID:er', () => {
    expect(isUuid('11111111-1111-1111-1111-111111111111')).toBe(true)
    expect(isUuid('något-namn')).toBe(false)
    expect(isUuid(undefined)).toBe(false)
  })
})
