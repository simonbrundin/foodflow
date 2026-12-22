import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { queryOne } from '~/server/utils/db'
import { requireAdmin } from '~/server/utils/authz'
import { mapIngredientType } from '~/server/utils/mappers'
import { isUuid } from '#shared/utils/ingredient-names'
import { normalizeIngredientName } from '#shared/utils/ingredient-rename'

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan ändra ingredienser')
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Ingredient ID is required' })
  }
  if (!isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const body = await readBody<{ name?: unknown, defaultUnitId?: unknown }>(event)

  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM ingredient_types WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const name = body?.name !== undefined && body?.name !== null
    ? normalizeIngredientName(body.name)
    : String(existing.name)
  if (!name) {
    throw createError({ statusCode: 400, message: 'Namn krävs' })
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

  let defaultUnitId = existing.default_unit_id ? String(existing.default_unit_id) : null
  if (body?.defaultUnitId !== undefined) {
    if (typeof body.defaultUnitId !== 'string' || !body.defaultUnitId.trim()) {
      throw createError({ statusCode: 400, message: 'Ogiltig enhet' })
    }
    const unit = await queryOne<{ id: string }>(
      'SELECT id FROM units WHERE id = $1',
      [body.defaultUnitId.trim()]
    )
    if (!unit) {
      throw createError({ statusCode: 400, message: 'Enheten finns inte' })
    }
    defaultUnitId = unit.id
  }

  const updated = await queryOne<Record<string, unknown>>(
    `UPDATE ingredient_types
     SET name = $1, default_unit_id = $2
     WHERE id = $3
     RETURNING *`,
    [name, defaultUnitId, id]
  )

  return mapIngredientType(updated as Record<string, unknown>)
})
