import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Week plan ID is required'
    })
  }

  const user = await requireSessionUser(event)
  const existing = await queryOne(
    'SELECT id FROM week_plans WHERE id = $1 AND user_id = $2',
    [id, user.id]
  )
  if (!existing) {
    throw createError({
      statusCode: 404,
      message: 'Week plan not found'
    })
  }

  // shopping_carts.week_plan_id saknar ON DELETE - koppla loss varukorgar
  // innan planen raderas så FK:en inte blockerar.
  await execute('UPDATE shopping_carts SET week_plan_id = NULL WHERE week_plan_id = $1', [id])
  await execute('DELETE FROM week_plans WHERE id = $1 AND user_id = $2', [id, user.id])

  return {
    success: true,
    id,
    message: 'Week plan deleted'
  }
})
