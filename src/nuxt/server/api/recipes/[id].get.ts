import { queryOne } from '~/server/utils/db'
import { mapRecipe } from '~/server/utils/mappers'
import { enrichRecipeIngredientNames } from '~/server/utils/recipe-enrichment'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Recipe ID is required'
    })
  }

  const recipe = await queryOne(
    'SELECT * FROM recipes WHERE id = $1',
    [id]
  )

  if (!recipe) {
    throw createError({
      statusCode: 404,
      message: 'Recipe not found'
    })
  }

  return enrichRecipeIngredientNames(mapRecipe(recipe as Record<string, unknown>))
})
