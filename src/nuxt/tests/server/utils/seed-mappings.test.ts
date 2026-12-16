import { describe, it, expect } from 'vitest'
import { selectProductForRule, type MappingRule } from '../../../server/utils/seed-mappings'

const rule: MappingRule = {
  ingredientNames: ['Tomat'],
  productIncludes: 'tomater',
  productExcludes: ['körsbär']
}

describe('selectProductForRule', () => {
  const products = [
    { id: 'p1', name: 'Tomater', price: 39.9, price_per_kg: 39.9 },
    { id: 'p2', name: 'Körsbärstomater', price: 29.9, price_per_kg: 59.8 },
    { id: 'p3', name: 'Tomater', price: 35.9, price_per_kg: 35.9 }
  ]

  it('picks the cheapest matching product and honours exclusions', () => {
    expect(selectProductForRule(products, rule)?.id).toBe('p3')
  })

  it('returns null when no product matches', () => {
    expect(selectProductForRule(products, {
      ingredientNames: ['Keso'],
      productIncludes: 'keso'
    })).toBeNull()
  })

  it('does not map kokosmjölk as milk', () => {
    const milkRule: MappingRule = {
      ingredientNames: ['Mjölk'],
      productIncludes: 'mjölk',
      productExcludes: ['kokos']
    }
    const milkProducts = [
      { id: 'p1', name: 'Kokosmjölk', price: 20, price_per_kg: 20 },
      { id: 'p2', name: 'ICA Mjölk 3%', price: 15.9, price_per_kg: 15.9 }
    ]
    expect(selectProductForRule(milkProducts, milkRule)?.id).toBe('p2')
  })
})
