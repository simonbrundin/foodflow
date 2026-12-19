import { defineEventHandler } from 'h3'
import { query } from '~/server/utils/db'
import { collectPlannedIngredientTypeIds } from '#shared/utils/planned-ingredients'

export default defineEventHandler(async () => {
  const rows = await query<{ ingredients: unknown }>(`
    SELECT DISTINCT r.ingredients
    FROM week_plan_recipes wpr
    JOIN recipes r ON r.id = wpr.recipe_id
  `)

  return {
    ingredientTypeIds: collectPlannedIngredientTypeIds(rows)
  }
})
