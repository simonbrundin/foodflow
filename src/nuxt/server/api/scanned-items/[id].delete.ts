import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id || !isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Scanned item not found' })
  }
  const user = await requireSessionUser(event)
  const deleted = await queryOne<{ id: string }>(
    'DELETE FROM scanned_items WHERE id = $1 AND user_id = $2 RETURNING id',
    [id, user.id]
  )
  if (!deleted) {
    throw createError({ statusCode: 404, message: 'Scanned item not found' })
  }
  return { success: true, id }
})
