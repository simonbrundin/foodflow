import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { recalculateCartTotal } from '~/server/utils/cart-helpers'
import { requireSessionUser } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Cart item ID is required'
    })
  }

  const user = await requireSessionUser(event)
  const item = await queryOne<{ cart_id: string }>(
    `SELECT sci.cart_id
     FROM shopping_cart_items sci
     JOIN shopping_carts sc ON sc.id = sci.cart_id
     WHERE sci.id = $1 AND sc.user_id = $2`,
    [id, user.id]
  )
  if (!item) {
    throw createError({
      statusCode: 404,
      message: 'Cart item not found'
    })
  }

  await execute('DELETE FROM shopping_cart_items WHERE id = $1', [id])

  // Utan detta stannar varukorgens total på det gamla värdet.
  await recalculateCartTotal(item.cart_id)

  return { success: true, id }
})
