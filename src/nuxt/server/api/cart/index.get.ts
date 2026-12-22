import { defineEventHandler } from 'h3'
import { queryOne } from '~/server/utils/db'
import { getCartById } from '~/server/utils/cart-helpers'
import { getOptionalSessionUser } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  if (!user) return null

  const latest = await queryOne<{ id: string }>(
    'SELECT id FROM shopping_carts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
    [user.id]
  )

  if (!latest) {
    return null
  }

  return getCartById(latest.id, user.id)
})
