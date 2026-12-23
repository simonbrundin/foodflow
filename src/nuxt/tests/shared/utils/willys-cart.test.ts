import { describe, it, expect } from 'vitest'
import { planWillysCart } from '../../../shared/utils/willys-cart'

describe('planWillysCart', () => {
  it('sums packages per product code and skips checked items', () => {
    const plan = planWillysCart([
      { id: 'a', quantity: 600, unit: 'g', isChecked: false, storeProductName: 'Pasta', productUnit: '500g', externalId: '111' },
      { id: 'b', quantity: 300, unit: 'g', isChecked: false, storeProductName: 'Pasta', productUnit: '500g', externalId: '111' },
      { id: 'c', quantity: 1, unit: 'st', isChecked: true, storeProductName: 'Bröd', productUnit: 'st', externalId: '222' }
    ])

    expect(plan.issues).toEqual([])
    expect(plan.desired.get('111')).toBe(3)
    expect(plan.skippedChecked).toBe(1)
    expect(plan.activeCount).toBe(2)
  })

  it('reports items missing a Willys product code', () => {
    const plan = planWillysCart([
      { id: 'a', quantity: 500, unit: 'g', isChecked: false, storeProductName: 'Körsbärstomater', productUnit: '500g', externalId: null }
    ])

    expect(plan.issues).toEqual([
      { itemId: 'a', message: 'Körsbärstomater saknar Willys-produktkod (mappa produkten igen)' }
    ])
    expect(plan.desired.size).toBe(0)
  })

  it('reports items whose package size cannot be converted', () => {
    const plan = planWillysCart([
      { id: 'a', quantity: 2, unit: 'dl', isChecked: false, storeProductName: 'Ägg', productUnit: '10p', externalId: '333' }
    ])

    expect(plan.issues).toEqual([
      { itemId: 'a', message: 'Ägg: kan inte räkna om 2 dl till förpackningar av "10p"' }
    ])
  })

  it('använder butiksetikett i felmeddelanden för ICA', () => {
    const plan = planWillysCart([
      { id: 'a', quantity: 500, unit: 'g', isChecked: false, storeProductName: 'Körsbärstomater', productUnit: '500g', externalId: null }
    ], 'ICA')

    expect(plan.issues).toEqual([
      { itemId: 'a', message: 'Körsbärstomater saknar ICA-produktkod (mappa produkten igen)' }
    ])
  })

  it('accepts Willys formats like ca-prefix and multipack', () => {
    const plan = planWillysCart([
      { id: 'a', quantity: 25, unit: 'g', isChecked: false, storeProductName: 'Basilika', productUnit: 'ca192g', externalId: '444' },
      { id: 'b', quantity: 2000, unit: 'ml', isChecked: false, storeProductName: 'Buljong', productUnit: '6p/3l', externalId: '555' }
    ])

    expect(plan.issues).toEqual([])
    expect(plan.desired.get('444')).toBe(1)
    expect(plan.desired.get('555')).toBe(1)
  })

  it('använder uttryckligt antal förpackningar för skannade varor', () => {
    const plan = planWillysCart([
      {
        id: 'scan-1',
        quantity: 2,
        unit: 'st',
        packages: 2,
        isChecked: false,
        storeProductName: 'Ägg 10-pack',
        productUnit: '10st',
        externalId: '333'
      }
    ])

    expect(plan.issues).toEqual([])
    expect(plan.desired.get('333')).toBe(2)
  })
})
