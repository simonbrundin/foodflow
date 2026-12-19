import { describe, it, expect } from 'vitest'
import { INGREDIENT_CATEGORIES, isValidIngredientCategory } from '../../../shared/utils/ingredient-categories'

describe('isValidIngredientCategory', () => {
  it('accepterar kategorier som finns i listan', () => {
    expect(isValidIngredientCategory('grönsaker')).toBe(true)
    expect(isValidIngredientCategory('övrigt')).toBe(true)
    expect(isValidIngredientCategory('baljväxter')).toBe(true)
  })

  it('avvisar okända, tomma och felaktiga värden', () => {
    expect(isValidIngredientCategory('okänd')).toBe(false)
    expect(isValidIngredientCategory('Grönsaker')).toBe(false)
    expect(isValidIngredientCategory('')).toBe(false)
    expect(isValidIngredientCategory(undefined)).toBe(false)
    expect(isValidIngredientCategory(42)).toBe(false)
  })

  it('har inga dubbletter', () => {
    expect(new Set(INGREDIENT_CATEGORIES).size).toBe(INGREDIENT_CATEGORIES.length)
  })
})
