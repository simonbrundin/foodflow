import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { randomUUID } from 'crypto'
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

  const body = await readBody<{ title?: unknown }>(event)

  const existing = await queryOne<Record<string, unknown>>(
    'SELECT id, title FROM recipes WHERE id = $1',
    [id]
  )

  if (!existing) {
    throw createError({
      statusCode: 404,
      message: 'Recipe not found'
    })
  }

  const newId = randomUUID()
  const customTitle = typeof body?.title === 'string' && body.title.trim()
    ? body.title.trim()
    : null
  const newTitle = customTitle ?? `${String(existing.title)} (kopia)`

  const created = await queryOne<Record<string, unknown>>(`
    INSERT INTO recipes (
      id, title, description, image_url, prep_time, cook_time, servings,
      difficulty, source_url, source_name, ingredients, instructions, rating,
      tags, nutrition_info, created_at, updated_at
    )
    SELECT
      $1, $2, description, image_url, prep_time, cook_time, servings,
      difficulty, source_url, source_name, ingredients, instructions, rating,
      tags, nutrition_info, NOW(), NOW()
    FROM recipes
    WHERE id = $3
    RETURNING *
  `, [newId, newTitle, id])

  if (!created) {
    throw createError({
      statusCode: 500,
      message: 'Could not duplicate recipe'
    })
  }

  return enrichRecipeIngredientNames(mapRecipe(created))
})
