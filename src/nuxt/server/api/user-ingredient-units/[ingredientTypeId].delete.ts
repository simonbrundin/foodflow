import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const ingredientTypeId = getRouterParam(event, 'ingredientTypeId')
  if (!ingredientTypeId || !isUuid(ingredientTypeId)) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const user = await requireSessionUser(event)
  await execute(
    'DELETE FROM user_ingredient_units WHERE user_id = $1 AND ingredient_type_id = $2',
    [user.id, ingredientTypeId]
  )

  return { success: true, ingredientTypeId }
})
