import { queryOne, execute } from '~/server/utils/db'
import { calculateCartItemPricing } from '#shared/utils/pricing'
import { recalculateCartTotal } from '~/server/utils/cart-helpers'
import { requireSessionUser } from '~/server/utils/authz'
import { randomUUID } from 'crypto'

interface CartItemRequest {
  cartId: string
  ingredientTypeId: string
  storeId: string
  storeProductId: string
  quantity: number
  unit?: string
  notes?: string
}

interface StoreProductRow {
  name: string
  brand: string | null
  price: number
  unit: string
  price_per_kg: number
  external_id: string | null
}

interface IngredientTypeRow {
  name: string
}

export default defineEventHandler(async (event) => {
  const body = await readBody<CartItemRequest>(event)

  const { cartId, ingredientTypeId, storeId, storeProductId, quantity, unit, notes } = body

  if (!cartId || !ingredientTypeId || !storeProductId) {
    throw createError({
      statusCode: 400,
      message: 'cartId, ingredientTypeId, and storeProductId are required'
    })
  }

  const user = await requireSessionUser(event)
  const ownedCart = await queryOne<{ id: string }>(
    'SELECT id FROM shopping_carts WHERE id = $1 AND user_id = $2',
    [cartId, user.id]
  )
  if (!ownedCart) {
    throw createError({ statusCode: 404, message: 'Cart not found' })
  }

  // Get product
  const product = await queryOne<StoreProductRow>(
    'SELECT name, brand, price, unit, price_per_kg, external_id FROM store_products WHERE id = $1',
    [storeProductId]
  )

  if (!product) {
    throw createError({ statusCode: 404, message: 'Product not found' })
  }

  const cartUnit = unit || 'g'
  // Priset räknas alltid ut på servern. Klienten skickade tidigare ett
  // pricePerUnit som /api/cart/generate aldrig returnerade, vilket gjorde att
  // fallbacken price_per_kg/1000 användes - och 4 ägg kostade 0,34 kr.
  const { pricePerUnit, totalPrice } = calculateCartItemPricing(quantity, cartUnit, {
    id: storeProductId,
    storeId,
    externalId: product.external_id ?? undefined,
    name: product.name,
    price: Number(product.price),
    unit: product.unit,
    pricePerKg: Number(product.price_per_kg),
    inStock: true
  })

  // Get ingredient type name
  const ingType = await queryOne<IngredientTypeRow>(
    'SELECT name FROM ingredient_types WHERE id = $1',
    [ingredientTypeId]
  )

  const id = randomUUID()
  const now = new Date().toISOString()

  // Insert cart item
  await execute(`
    INSERT INTO shopping_cart_items 
    (id, cart_id, ingredient_type_id, store_product_id, quantity, unit, price_per_unit, total_price, is_resolved, is_optional, notes)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false, $9)
  `, [id, cartId, ingredientTypeId, storeProductId, quantity, cartUnit, pricePerUnit, totalPrice, notes || null])

  // Update cart total
  await recalculateCartTotal(cartId)

  // Spara valet som personlig default-mappning för användarens framtida
  // varukorgar. Delade mappningar ändras bara av admin via inställningarna.
  await execute(`
    UPDATE user_product_mappings
    SET is_default = false, updated_at = $1
    WHERE user_id = $2 AND ingredient_type_id = $3 AND store_id = $4
  `, [now, user.id, ingredientTypeId, storeId])

  await execute(`
    INSERT INTO user_product_mappings (id, user_id, ingredient_type_id, store_id, store_product_id, is_default, priority, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, true, 0, $6, $6)
    ON CONFLICT (user_id, ingredient_type_id, store_id, store_product_id) DO UPDATE SET
      is_default = true,
      updated_at = EXCLUDED.updated_at
  `, [randomUUID(), user.id, ingredientTypeId, storeId, storeProductId, now])

  return {
    id,
    cartId,
    ingredientTypeId,
    ingredientTypeName: ingType?.name || '',
    storeProductId,
    storeProductName: product.name,
    brand: product.brand,
    quantity,
    unit: cartUnit,
    pricePerUnit,
    totalPrice,
    isResolved: true
  }
})
