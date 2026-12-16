import { describe, it, expect } from 'vitest'
import { planCartAggregate } from '../../../shared/utils/cart-aggregate'

const items = [
  { id: 'a', storeProductId: 'p1', ingredientTypeId: 'i1', quantity: 500, unit: 'g' },
  { id: 'b', storeProductId: 'p1', ingredientTypeId: 'i2', quantity: 300, unit: 'g' },
  { id: 'c', storeProductId: 'p1', ingredientTypeId: 'i1', quantity: 1, unit: 'kg' },
  { id: 'd', storeProductId: 'p2', ingredientTypeId: 'i1', quantity: 2, unit: 'st' },
  { id: 'e', storeProductId: 'p1', ingredientTypeId: 'i1', quantity: 100, unit: 'g' }
]

describe('planCartAggregate', () => {
  it('merges duplicate products with the same unit and sums quantities', () => {
    const grams = planCartAggregate(items).find(g => g.storeProductId === 'p1' && g.unit === 'g')
    expect(grams).toEqual({
      keepId: 'a',
      deleteIds: ['b', 'e'],
      quantity: 900,
      storeProductId: 'p1',
      unit: 'g',
      ingredientTypeId: 'i1'
    })
  })

  it('keeps different units and products as separate groups', () => {
    const groups = planCartAggregate(items)
    expect(groups).toHaveLength(3)
    expect(groups.find(g => g.unit === 'kg')).toEqual({
      keepId: 'c',
      deleteIds: [],
      quantity: 1,
      storeProductId: 'p1',
      unit: 'kg',
      ingredientTypeId: 'i1'
    })
    expect(groups.find(g => g.storeProductId === 'p2')).toEqual({
      keepId: 'd',
      deleteIds: [],
      quantity: 2,
      storeProductId: 'p2',
      unit: 'st',
      ingredientTypeId: 'i1'
    })
  })

  it('returns an empty list for an empty cart', () => {
    expect(planCartAggregate([])).toEqual([])
  })
})
