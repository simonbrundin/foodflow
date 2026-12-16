import { describe, it, expect } from 'vitest'
import { mapShoppingCart, mapShoppingCartItem } from '../../../server/utils/mappers'

describe('cart price rounding', () => {
  it('rounds the cart total to two decimals', () => {
    const cart = mapShoppingCart({
      id: 'cart-1',
      store_id: 'store-1',
      status: 'draft',
      total_price: 99.810005,
      created_at: '2026-12-16T00:00:00Z',
      updated_at: '2026-12-16T00:00:00Z'
    })

    expect(cart.totalPrice).toBe(99.81)
  })

  it('rounds item totals to two decimals', () => {
    const item = mapShoppingCartItem({
      id: 'item-1',
      cart_id: 'cart-1',
      ingredient_type_id: 'ing-1',
      ingredient_type_name: 'Mjölk',
      store_product_id: 'prod-1',
      store_product_name: 'Mjölk 1L',
      quantity: 1,
      unit: 'l',
      price_per_unit: 14.9,
      total_price: 14.899999,
      is_resolved: true,
      is_optional: false
    })

    expect(item.totalPrice).toBe(14.9)
  })
})
