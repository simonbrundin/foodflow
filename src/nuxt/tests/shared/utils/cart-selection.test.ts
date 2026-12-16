import { describe, it, expect } from 'vitest'
import type { StoreProduct } from '../../../shared/types'
import {
  allUnmappedIngredientsSelected,
  estimateSelectedProductsPrice
} from '../../../shared/utils/cart-selection'

function makeProduct(overrides: Partial<StoreProduct> = {}): StoreProduct {
  return {
    id: 'prod-1',
    storeId: 'store-1',
    name: 'Test Product',
    price: 42.9,
    unit: '10st',
    pricePerKg: 85.8,
    inStock: true,
    isAvailable: true,
    lastUpdated: new Date(),
    ...overrides
  }
}

const unmapped = [
  { ingredientTypeId: 'ing-1', amount: 4, unit: 'st' },
  { ingredientTypeId: 'ing-2', amount: 2, unit: 'dl' }
]

describe('allUnmappedIngredientsSelected', () => {
  it('is true when the generated list has no unmapped ingredients', () => {
    expect(allUnmappedIngredientsSelected([], {})).toBe(true)
  })

  it('is false until every unmapped ingredient has a selected product', () => {
    expect(allUnmappedIngredientsSelected(unmapped, {
      'ing-1': { selectedProduct: makeProduct() }
    })).toBe(false)
  })

  it('is true when every unmapped ingredient has a selected product', () => {
    expect(allUnmappedIngredientsSelected(unmapped, {
      'ing-1': { selectedProduct: makeProduct() },
      'ing-2': { selectedProduct: makeProduct({ id: 'prod-2' }) }
    })).toBe(true)
  })
})

describe('estimateSelectedProductsPrice', () => {
  it('adds prices for selected products using the same pricing rules as the server', () => {
    const price = estimateSelectedProductsPrice(unmapped, {
      'ing-1': { selectedProduct: makeProduct({ price: 42.9, unit: '10st', pricePerKg: 85.8 }) },
      'ing-2': { selectedProduct: makeProduct({ id: 'prod-2', price: 20, unit: '1L', pricePerKg: 100 }) }
    }, 'store-1')

    // 4 av 10-pack för 42,90 = 17,16 kr; 2 dl till 100 kr/kg = 20 kr
    expect(price).toBeCloseTo(37.16, 2)
  })

  it('ignores unmapped ingredients without a selection', () => {
    const price = estimateSelectedProductsPrice(unmapped, {
      'ing-1': { selectedProduct: makeProduct() }
    }, 'store-1')

    expect(price).toBeCloseTo(17.16, 2)
  })
})
