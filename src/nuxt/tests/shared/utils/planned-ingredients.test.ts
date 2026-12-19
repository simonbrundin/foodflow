import { describe, it, expect } from 'vitest'
import { collectPlannedIngredientTypeIds } from '../../../shared/utils/planned-ingredients'

describe('collectPlannedIngredientTypeIds', () => {
  it('samlar unika ingredientTypeId från arrayer och JSON-strängar', () => {
    const ids = collectPlannedIngredientTypeIds([
      {
        ingredients: [
          { ingredientTypeId: 'ing-1', amount: 2 },
          { ingredientTypeId: 'ing-2', amount: 1 }
        ]
      },
      {
        ingredients: JSON.stringify([
          { ingredientTypeId: 'ing-1', amount: 4 },
          { ingredientTypeId: 'ing-3', amount: 1 }
        ])
      }
    ])

    expect(ids.sort()).toEqual(['ing-1', 'ing-2', 'ing-3'])
  })

  it('hoppar över tomma, saknade och ogiltiga värden', () => {
    const ids = collectPlannedIngredientTypeIds([
      { ingredients: [{ ingredientTypeId: '  ' }, { ingredientTypeId: 'ing-1' }, null, 'text'] },
      { ingredients: 'inte json' },
      { ingredients: { ingredientTypeId: 'ing-2' } },
      { ingredients: null },
      { ingredients: [{ amount: 1 }] }
    ])

    expect(ids).toEqual(['ing-1'])
  })

  it('ger tom lista för recept utan ingredienser', () => {
    expect(collectPlannedIngredientTypeIds([{ ingredients: [] }])).toEqual([])
    expect(collectPlannedIngredientTypeIds([])).toEqual([])
  })
})
