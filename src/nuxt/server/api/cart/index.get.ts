import { defineEventHandler } from 'h3'
import { queryOne } from '~/server/utils/db'
import { getCartById } from '~/server/utils/cart-helpers'

export default defineEventHandler(async () => {
  const latest = await queryOne<{ id: string }>(
    'SELECT id FROM shopping_carts ORDER BY created_at DESC LIMIT 1'
  )

  if (!latest) {
    return null
  }

  return getCartById(latest.id)
})
