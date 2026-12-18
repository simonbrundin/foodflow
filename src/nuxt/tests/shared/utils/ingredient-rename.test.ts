import { describe, it, expect } from 'vitest'
import { normalizeIngredientName } from '../../../shared/utils/ingredient-rename'

describe('normalizeIngredientName', () => {
  it('trimmar giltiga namn', () => {
    expect(normalizeIngredientName('  Rädisor  ')).toBe('Rädisor')
  })

  it('avvisar tomma värden och icke-strängar', () => {
    expect(normalizeIngredientName('')).toBeNull()
    expect(normalizeIngredientName('   ')).toBeNull()
    expect(normalizeIngredientName(undefined)).toBeNull()
    expect(normalizeIngredientName(123)).toBeNull()
  })
})
