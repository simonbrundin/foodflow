import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import {
  INGREDIENT_IMAGE_SLUGS,
  ingredientImageUrl,
  normalizeIngredientImageName,
  resolveIngredientImageSlug
} from '../../../shared/utils/ingredient-images'

describe('ingredient images', () => {
  it('normalizes names for lookup (case, whitespace, NFC)', () => {
    expect(normalizeIngredientImageName('  KOKOSMJO\u0308LK  ')).toBe('kokosmjölk')
  })

  it('resolves known names', () => {
    expect(resolveIngredientImageSlug(' Tomat ')).toBe('tomato')
    expect(resolveIngredientImageSlug('KOKOSMJO\u0308LK')).toBe('coconut-milk')
    expect(resolveIngredientImageSlug("Za'atar")).toBe('zaatar-blend')
    expect(resolveIngredientImageSlug('Dragon')).toBe('tarragon')
  })

  it('returns undefined for unknown or empty names', () => {
    expect(resolveIngredientImageSlug('Finns inte alls')).toBeUndefined()
    expect(resolveIngredientImageSlug(undefined)).toBeUndefined()
    expect(resolveIngredientImageSlug('')).toBeUndefined()
  })

  it('prefers stored slug when provided', () => {
    expect(resolveIngredientImageSlug('Nytt namn', 'tomato')).toBe('tomato')
  })

  it('builds image URLs', () => {
    expect(ingredientImageUrl('tomato')).toBe('/ingredient-images/tomato.webp')
    expect(ingredientImageUrl()).toBeUndefined()
  })

  it('has a webp file for every mapped slug', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
    const dir = join(root, 'public', 'ingredient-images')
    const files = new Set(readdirSync(dir).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)))
    const missing = [...new Set(Object.values(INGREDIENT_IMAGE_SLUGS))].filter(slug => !files.has(slug))
    expect(missing).toEqual([])
  })
})
