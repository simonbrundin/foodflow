import { defineEventHandler } from 'h3'
import { query } from '~/server/utils/db'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { collectPlannedIngredientTypeIds } from '#shared/utils/planned-ingredients'

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  if (!user) return { ingredientTypeIds: [] }

  const rows = await query<{ ingredients: unknown }>(
    `SELECT DISTINCT r.ingredients
     FROM week_plan_recipes wpr
     JOIN recipes r ON r.id = wpr.recipe_id
     JOIN week_plans wp ON wp.id = wpr.week_plan_id
     WHERE wp.user_id = $1`,
    [user.id]
  )

  return {
    ingredientTypeIds: collectPlannedIngredientTypeIds(rows)
  }
})
