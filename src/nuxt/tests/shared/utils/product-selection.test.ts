import { describe, it, expect } from 'vitest'
import type { PricedProduct } from '../../../shared/utils/pricing'
import { selectProductForIngredient } from '../../../shared/utils/product-selection'

function product(overrides: Partial<PricedProduct> & { id: string }): PricedProduct {
  return {
    storeId: 'store-1',
    name: overrides.id,
    unit: '500g',
    price: 20,
    pricePerKg: 40,
    inStock: true,
    ...overrides
  }
}

describe('selectProductForIngredient', () => {
  it('väljer lägst totalpris för behövda förpackningar, inte bara kr/kg', () => {
    // 500 g behövs: 400g-paketet behöver 2 st (100 kr), 600g-paketet räcker med 1 (80 kr)
    const smallPack = product({ id: 'liten', unit: '400g', price: 50, pricePerKg: 125 })
    const largePack = product({ id: 'stor', unit: '600g', price: 80, pricePerKg: 133.33 })

    const result = selectProductForIngredient(500, 'g', [smallPack, largePack], {
      preferredProductId: 'liten'
    })
    expect(result?.product.id).toBe('stor')
    expect(result?.totalPrice).toBe(80)
    expect(result?.usedAlternative).toBe(true)
    expect(result?.savings).toBe(20)
  })

  it('hoppar över slut i lager och använder nästa billigaste', () => {
    const cheapOutOfStock = product({ id: 'slut', price: 10, inStock: false })
    const inStock = product({ id: 'finns', price: 15, inStock: true })
    const result = selectProductForIngredient(500, 'g', [cheapOutOfStock, inStock], {
      preferredProductId: 'slut'
    })
    expect(result?.product.id).toBe('finns')
    expect(result?.totalPrice).toBe(15)
    expect(result?.savings).toBe(0)
  })

  it('väljer standardprodukten vid lika pris och räknar inte det som ett alternativ', () => {
    const a = product({ id: 'standard', price: 20, pricePerKg: 40 })
    const b = product({ id: 'alt', price: 20, pricePerKg: 40 })
    const result = selectProductForIngredient(500, 'g', [b, a], {
      preferredProductId: 'standard'
    })
    expect(result?.product.id).toBe('standard')
    expect(result?.usedAlternative).toBe(false)
    expect(result?.savings).toBe(0)
  })

  it('faller tillbaka på standardprodukten om allt är slut i lager', () => {
    const standard = product({ id: 'standard', price: 20, inStock: false })
    const alt = product({ id: 'alt', price: 10, inStock: false })
    const result = selectProductForIngredient(500, 'g', [alt, standard], {
      preferredProductId: 'standard'
    })
    expect(result?.product.id).toBe('standard')
    expect(result?.usedAlternative).toBe(false)
  })

  it('hanterar tom lista, dubbletter och egen prisberäkning', () => {
    expect(selectProductForIngredient(500, 'g', [])).toBeNull()
    const one = product({ id: 'a', price: 20 })
    const duplicate = product({ id: 'a', price: 5 })
    const result = selectProductForIngredient(500, 'g', [one, duplicate])
    expect(result?.product.price).toBe(20)
    expect(result?.totalPrice).toBe(20)

    const custom = selectProductForIngredient(500, 'g', [one], {
      totalPrice: () => 42
    })
    expect(custom?.totalPrice).toBe(42)
  })
})
