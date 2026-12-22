import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { calculateCartItemPricing } from '#shared/utils/pricing'
import { recalculateCartTotal } from '~/server/utils/cart-helpers'

interface CartItemUpdate {
  quantity?: number
  storeProductId?: string
  isChecked?: boolean
}

interface CartItemRow {
  id: string
  cart_id: string
  quantity: number
  unit: string
  store_product_id: string
  is_checked: boolean
}

interface CartStoreRow {
  store_id: string
}

interface StoreProductRow {
  id: string
  store_id: string
  price: number
  unit: string
  price_per_kg: number
  external_id: string | null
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
    'SELECT * FROM shopping_cart_items WHERE id = $1',
    [id]
  )
  if (!item) {
    throw createError({
      statusCode: 404,
      message: 'Cart item not found'
    })
  }

  const cart = await queryOne<CartStoreRow>(
    'SELECT store_id FROM shopping_carts WHERE id = $1',
    [item.cart_id]
  )
  if (!cart) {
    throw createError({
      statusCode: 404,
      message: 'Cart not found'
    })
  }

  const newQuantity = body.quantity !== undefined ? Number(body.quantity) : Number(item.quantity)
  if (newQuantity <= 0) {
    await execute('DELETE FROM shopping_cart_items WHERE id = $1', [id])
    await recalculateCartTotal(item.cart_id)
    return { success: true, deleted: true, id }
  }

  let storeProductId = item.store_product_id
  if (body.storeProductId !== undefined) {
    const candidate = await queryOne<{ id: string }>(
      'SELECT id FROM store_products WHERE id = $1 AND store_id = $2',
      [body.storeProductId, cart.store_id]
    )
    if (!candidate) {
      throw createError({
        statusCode: 400,
        message: 'Product does not belong to the cart store'
      })
    }
    storeProductId = candidate.id
  }

  const product = await queryOne<StoreProductRow>(
    'SELECT id, store_id, price, unit, price_per_kg, external_id FROM store_products WHERE id = $1',
    [storeProductId]
  )
  if (!product) {
    throw createError({
      statusCode: 404,
      message: 'Product not found'
    })
  }

  const { pricePerUnit, totalPrice } = calculateCartItemPricing(newQuantity, item.unit, {
    id: product.id,
    storeId: product.store_id,
    externalId: product.external_id ?? undefined,
    name: '',
    price: Number(product.price),
    unit: product.unit,
    pricePerKg: Number(product.price_per_kg),
    inStock: true
  })

  const isChecked = body.isChecked === undefined ? Boolean(item.is_checked) : Boolean(body.isChecked)

  await execute(
    `UPDATE shopping_cart_items
     SET quantity = $1, store_product_id = $2, price_per_unit = $3,
         total_price = $4, is_checked = $5
     WHERE id = $6`,
    [newQuantity, storeProductId, pricePerUnit, totalPrice, isChecked, id]
  )

  await recalculateCartTotal(item.cart_id)

  return {
    success: true,
    deleted: false,
    id,
    storeProductId,
    quantity: newQuantity,
    isChecked,
    pricePerUnit,
    totalPrice
  }
})
