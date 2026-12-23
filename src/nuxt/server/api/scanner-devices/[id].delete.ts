import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id || !isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Scanner device not found' })
  }
  const user = await requireSessionUser(event)
  const device = await queryOne<{ id: string }>(
    `UPDATE scanner_devices
     SET revoked_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [id, user.id]
  )
  if (!device) {
    throw createError({ statusCode: 404, message: 'Scanner device not found' })
  }
  return { success: true, id }
})
