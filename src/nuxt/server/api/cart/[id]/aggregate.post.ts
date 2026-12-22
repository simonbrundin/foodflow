import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getClient } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { calculateCartItemPricing } from '#shared/utils/pricing'
import { planCartAggregate } from '#shared/utils/cart-aggregate'

interface CartItemAggregateRow {
  id: string
  store_product_id: string
  ingredient_type_id: string
  quantity: number
  unit: string
  store_id: string
  name: string
  price: number
  product_unit: string
  price_per_kg: number
  external_id: string | null
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Cart ID is required' })
  }

  const user = await requireSessionUser(event)
  const client = await getClient()
  try {
    await client.query('BEGIN')

    const cartResult = await client.query(
      'SELECT id FROM shopping_carts WHERE id = $1 AND user_id = $2',
      [id, user.id]
    )
    if (!cartResult.rowCount) {
      throw createError({ statusCode: 404, message: 'Cart not found' })
    }

    const itemsResult = await client.query<CartItemAggregateRow>(
      `SELECT sci.id, sci.store_product_id, sci.ingredient_type_id,
              sci.quantity, sci.unit, sp.store_id, sp.name, sp.price,
              sp.unit as product_unit, sp.price_per_kg, sp.external_id
       FROM shopping_cart_items sci
       JOIN store_products sp ON sp.id = sci.store_product_id
       WHERE sci.cart_id = $1
       ORDER BY sci.id`,
      [id]
    )

    const plans = planCartAggregate(itemsResult.rows.map(row => ({
      id: row.id,
      storeProductId: row.store_product_id,
      ingredientTypeId: row.ingredient_type_id,
      quantity: Number(row.quantity),
      unit: row.unit
    })))

    let mergedGroups = 0
    let removedItems = 0

    for (const plan of plans) {
      if (plan.deleteIds.length === 0) continue
      const first = itemsResult.rows.find(row => row.id === plan.keepId)
      if (!first) continue

      const { pricePerUnit, totalPrice } = calculateCartItemPricing(plan.quantity, plan.unit, {
        id: first.store_product_id,
        storeId: first.store_id,
        externalId: first.external_id ?? undefined,
        name: first.name,
        price: Number(first.price),
        unit: first.product_unit,
        pricePerKg: Number(first.price_per_kg),
        inStock: true
      })

      await client.query(
        'UPDATE shopping_cart_items SET quantity = $1, price_per_unit = $2, total_price = $3 WHERE id = $4',
        [plan.quantity, pricePerUnit, totalPrice, plan.keepId]
      )
      await client.query(
        'DELETE FROM shopping_cart_items WHERE id = ANY($1::uuid[])',
        [plan.deleteIds]
      )
      mergedGroups += 1
      removedItems += plan.deleteIds.length
    }

    await client.query(
      `UPDATE shopping_carts
       SET total_price = (
         SELECT COALESCE(SUM(total_price), 0)
         FROM shopping_cart_items
         WHERE cart_id = $1
       ),
       updated_at = NOW()
       WHERE id = $1`,
      [id]
    )

    await client.query('COMMIT')

    return { success: true, mergedGroups, removedItems }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
})
