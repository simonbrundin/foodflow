import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { recalculateCartTotal } from '~/server/utils/cart-helpers'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Cart item ID is required'
    })
  }

  const item = await queryOne<{ cart_id: string }>(
    'SELECT cart_id FROM shopping_cart_items WHERE id = $1',
    [id]
  )

  await execute('DELETE FROM shopping_cart_items WHERE id = $1', [id])

  // Utan detta stannar varukorgens total på det gamla värdet.
  if (item) {
    await recalculateCartTotal(item.cart_id)
  }

  return { success: true, id }
})
