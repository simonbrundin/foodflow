import { describe, it, expect } from 'vitest'
import { ingredientMappingKey, MAX_BATCH_URLS, normalizeImportedUnit, parseBatchUrlInput } from '../../../shared/utils/recipe-import'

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

describe('parseBatchUrlInput', () => {
  it('delar upp en URL per rad och trimm:a bort blanksteg', () => {
    const input = ' https://a.se/r1 \n\n  https://b.se/r2\r\nhttps://c.se/r3  '
    expect(parseBatchUrlInput(input)).toEqual([
      'https://a.se/r1',
      'https://b.se/r2',
      'https://c.se/r3'
    ])
  })

  it('tar bort dubbletter och behåller ordningen', () => {
    const input = 'https://a.se/r1\nhttps://b.se/r2\nhttps://a.se/r1'
    expect(parseBatchUrlInput(input)).toEqual([
      'https://a.se/r1',
      'https://b.se/r2'
    ])
  })

  it('returnerar tom array för tom eller bara blank input', () => {
    expect(parseBatchUrlInput('')).toEqual([])
    expect(parseBatchUrlInput('   \n\n  ')).toEqual([])
  })

  it('respekterar maximalt antal batch-URL:er', () => {
    const many = Array.from({ length: MAX_BATCH_URLS + 5 }, (_, i) => `https://a.se/r${i}`)
    expect(parseBatchUrlInput(many.join('\n'))).toHaveLength(MAX_BATCH_URLS)
  })
})
