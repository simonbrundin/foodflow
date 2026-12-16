import { describe, it, expect } from 'vitest'
import { ingredientMappingKey, normalizeImportedUnit } from '../../../shared/utils/recipe-import'

describe('ingredientMappingKey', () => {
  it('builds the index-based key used by the import form and save endpoint', () => {
    expect(ingredientMappingKey(0)).toBe('ing_0')
    expect(ingredientMappingKey(12)).toBe('ing_12')
  })
})

describe('normalizeImportedUnit', () => {
  it('keeps dl as dl instead of rewriting it to msk or ml', () => {
    expect(normalizeImportedUnit('dl')).toBe('dl')
    expect(normalizeImportedUnit('deciliter')).toBe('dl')
  })

  it('maps Swedish aliases to canonical units', () => {
    expect(normalizeImportedUnit('gram')).toBe('g')
    expect(normalizeImportedUnit('kilo')).toBe('kg')
    expect(normalizeImportedUnit('liter')).toBe('l')
    expect(normalizeImportedUnit('matsked')).toBe('msk')
    expect(normalizeImportedUnit('tesked')).toBe('tsk')
    expect(normalizeImportedUnit('kryddmått')).toBe('krm')
    expect(normalizeImportedUnit('stycken')).toBe('st')
  })

  it('is case-insensitive and falls back to st', () => {
    expect(normalizeImportedUnit('DL')).toBe('dl')
    expect(normalizeImportedUnit('')).toBe('st')
    expect(normalizeImportedUnit(undefined)).toBe('st')
    expect(normalizeImportedUnit('något-okänt')).toBe('st')
  })
})
