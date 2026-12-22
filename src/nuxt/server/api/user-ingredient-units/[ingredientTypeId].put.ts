import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const ingredientTypeId = getRouterParam(event, 'ingredientTypeId')
  if (!ingredientTypeId || !isUuid(ingredientTypeId)) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const body = await readBody<{ unitId?: unknown }>(event)
  if (typeof body?.unitId !== 'string' || !body.unitId.trim()) {
    throw createError({ statusCode: 400, message: 'Ogiltig enhet' })
  }
  const unitId = body.unitId.trim()

  const [ingredient, unit] = await Promise.all([
    queryOne<{ id: string }>('SELECT id FROM ingredient_types WHERE id = $1', [ingredientTypeId]),
    queryOne<{ id: string }>('SELECT id FROM units WHERE id = $1', [unitId])
  ])
  if (!ingredient) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }
  if (!unit) {
    throw createError({ statusCode: 400, message: 'Enheten finns inte' })
  }

  const user = await requireSessionUser(event)
  await execute(
    `INSERT INTO user_ingredient_units
       (user_id, ingredient_type_id, unit_id, created_at, updated_at)
     VALUES ($1, $2, $3, NOW(), NOW())
     ON CONFLICT (user_id, ingredient_type_id) DO UPDATE SET
       unit_id = EXCLUDED.unit_id,
       updated_at = NOW()`,
    [user.id, ingredientTypeId, unitId]
  )

  return { ingredientTypeId, unitId }
})
