import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Recipe ID is required'
    })
  }

  const user = await requireSessionUser(event)
  const result = await execute(
    `DELETE FROM week_plan_recipes
     WHERE id = $1
       AND week_plan_id IN (SELECT id FROM week_plans WHERE user_id = $2)`,
    [id, user.id]
  )

  if (!result.rowCount) {
    throw createError({
      statusCode: 404,
      message: 'Recipe not found in week plan'
    })
  }

  return {
    success: true,
    message: 'Recipe removed from week plan',
    id
  }
})
