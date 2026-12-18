import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { queryOne } from '~/server/utils/db'
import { mapIngredientType } from '~/server/utils/mappers'
import { isUuid } from '#shared/utils/ingredient-names'
import { normalizeIngredientName } from '#shared/utils/ingredient-rename'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Ingredient ID is required' })
  }
  if (!isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const body = await readBody<{ name?: unknown }>(event)
  const name = normalizeIngredientName(body?.name)
  if (!name) {
    throw createError({ statusCode: 400, message: 'Namn krävs' })
  }

  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM ingredient_types WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  if (name !== existing.name) {
    const conflict = await queryOne<{ id: string }>(
      'SELECT id FROM ingredient_types WHERE name = $1 AND id <> $2',
      [name, id]
    )
    if (conflict) {
      throw createError({
        statusCode: 409,
        message: `Det finns redan en ingrediens med namnet "${name}"`
      })
    }
  }

  const updated = await queryOne<Record<string, unknown>>(
    `UPDATE ingredient_types
     SET name = $1
     WHERE id = $2
     RETURNING *`,
    [name, id]
  )

  return mapIngredientType(updated as Record<string, unknown>)
})
