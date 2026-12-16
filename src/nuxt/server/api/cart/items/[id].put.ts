import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { calculateCartItemPricing } from '#shared/utils/pricing'
import { recalculateCartTotal } from '~/server/utils/cart-helpers'

interface CartItemUpdate {
  quantity?: number
}

interface CartItemRow {
  id: string
  cart_id: string
  quantity: number
  unit: string
  store_product_id: string
}

interface StoreProductRow {
  price: number
  unit: string
  price_per_kg: number
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const body = await readBody<CartItemUpdate>(event)

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Cart item ID is required'
    })
  }

  const item = await queryOne<CartItemRow>(
    'SELECT id, cart_id, quantity, unit, store_product_id FROM shopping_cart_items WHERE id = $1',
    [id]
  )

  if (!item) {
    throw createError({ statusCode: 404, message: 'Cart item not found' })
  }

  const newQuantity = body.quantity ?? item.quantity

  if (newQuantity <= 0) {
    await execute('DELETE FROM shopping_cart_items WHERE id = $1', [id])
    await recalculateCartTotal(item.cart_id)
    return { success: true, deleted: true, id }
  }

  const product = await queryOne<StoreProductRow>(
    'SELECT price, unit, price_per_kg FROM store_products WHERE id = $1',
    [item.store_product_id]
  )

  // Samma beräkning som i generate/add-item. Den gamla koden använde alltid
  // price_per_kg/1000, vilket gjorde st-enheter ~200 gånger för billiga.
  const { pricePerUnit, totalPrice } = product
    ? calculateCartItemPricing(newQuantity, item.unit, {
        id: item.store_product_id,
        storeId: '',
        name: '',
        price: Number(product.price),
        unit: product.unit,
        pricePerKg: Number(product.price_per_kg),
        inStock: true
      })
    : { pricePerUnit: 0, totalPrice: 0 }

  await execute(
    `UPDATE shopping_cart_items
     SET quantity = $1, price_per_unit = $2, total_price = $3
     WHERE id = $4`,
    [newQuantity, pricePerUnit, totalPrice, id]
  )

  await recalculateCartTotal(item.cart_id)

  return {
    success: true,
    deleted: false,
    id,
    quantity: newQuantity,
    pricePerUnit,
    totalPrice
  }
})
