import { query } from '~/server/utils/db'
import { mapIngredientType } from '~/server/utils/mappers'

export default defineEventHandler(async () => {
  const ingredients = await query(`
    SELECT * FROM ingredient_types 
    ORDER BY category, name
  `)

  return ingredients.map(i => mapIngredientType(i as Record<string, unknown>))
})
