import { describe, it, expect } from 'vitest'
import { parseBulkMappings } from '../../../shared/utils/mapping-bulk'
import { mappingsToCsv } from '../../../shared/utils/mapping-export'
import { scoreProductSuggestion } from '../../../shared/utils/mapping-suggest'

describe('parseBulkMappings', () => {
  it('normaliserar giltiga rader med defaultvärden', () => {
    const result = parseBulkMappings([
      { ingredientTypeId: 'ing-1', storeId: 'store-1', storeProductId: 'prod-1' },
      {
        ingredientTypeId: 'ing-2',
        storeId: 'store-1',
        storeProductId: 'prod-2',
        isDefault: true,
        priority: '3',
        notes: ' favorit '
      }
    ])

    expect(result.errors).toEqual([])
    expect(result.mappings).toEqual([
      {
        ingredientTypeId: 'ing-1',
        storeId: 'store-1',
        storeProductId: 'prod-1',
        isDefault: false,
        priority: 0
      },
      {
        ingredientTypeId: 'ing-2',
        storeId: 'store-1',
        storeProductId: 'prod-2',
        isDefault: true,
        priority: 3,
        notes: 'favorit'
      }
    ])
  })

  it('rapporterar fel per rad och hoppar över ogiltiga rader', () => {
    const result = parseBulkMappings([
      { ingredientTypeId: 'ing-1', storeId: 'store-1' },
      'inte-ett-objekt',
      { ingredientTypeId: 'ing-2', storeId: 'store-1', storeProductId: 'prod-2' }
    ])

    expect(result.mappings).toHaveLength(1)
    expect(result.mappings[0]?.storeProductId).toBe('prod-2')
    expect(result.errors).toHaveLength(2)
    expect(result.errors[0]).toContain('1')
    expect(result.errors[1]).toContain('2')
  })

  it('ger fel när input inte är en lista', () => {
    expect(parseBulkMappings({ mappings: [] })).toEqual({
      mappings: [],
      errors: ['Expected a list of mappings']
    })
  })
})

describe('mappingsToCsv', () => {
  it('skriver header och rader med korrekt citattecken', () => {
    const csv = mappingsToCsv([
      {
        ingredientTypeId: 'ing-1',
        ingredientTypeName: 'Mjölk',
        storeId: 'store-1',
        storeName: 'Willys',
        storeProductId: 'prod-1',
        storeProductName: 'Garant "Mjölk", 3%',
        isDefault: true,
        priority: 1,
        notes: 'rad 1\nrad 2'
      }
    ])

    const lines = csv.split('\n')
    expect(lines[0]).toBe('ingredientTypeId,ingredientTypeName,storeId,storeName,storeProductId,storeProductName,isDefault,priority,notes')
    expect(lines[1]).toBe('ing-1,Mjölk,store-1,Willys,prod-1,"Garant ""Mjölk"", 3%",true,1,"rad 1')
    expect(lines[2]).toBe('rad 2"')
  })

  it('hanterar tom lista med bara header', () => {
    expect(mappingsToCsv([])).toBe('ingredientTypeId,ingredientTypeName,storeId,storeName,storeProductId,storeProductName,isDefault,priority,notes')
  })
})

describe('scoreProductSuggestion', () => {
  it('ger högst poäng för exakt namnmatch', () => {
    expect(scoreProductSuggestion('Mjölk', 'mjölk')).toEqual({ confidence: 1, reason: 'Namn-match' })
  })

  it('ger poäng när namnet ingår i produktnamnet', () => {
    const result = scoreProductSuggestion('mjölk', 'Garant Mjölk 3%')
    expect(result?.confidence).toBe(0.8)
    expect(result?.reason).toBe('Namn-match')
  })

  it('returnerar null när namnen inte matchar', () => {
    expect(scoreProductSuggestion('mjölk', 'Kaffe')).toBeNull()
  })
})
