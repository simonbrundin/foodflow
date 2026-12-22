import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { queryOne } from '~/server/utils/db'
import { requireAdmin } from '~/server/utils/authz'
import { mapIngredientType } from '~/server/utils/mappers'
import { normalizeIngredientName } from '#shared/utils/ingredient-rename'
import { isValidIngredientCategory } from '#shared/utils/ingredient-categories'
import { randomUUID } from 'crypto'

interface CreateIngredientBody {
  name?: unknown
  category?: unknown
  defaultUnitId?: unknown
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan ändra ingredienser')
  const body = await readBody<CreateIngredientBody>(event)

  const name = normalizeIngredientName(body?.name)
  if (!name) {
    throw createError({ statusCode: 400, message: 'Namn krävs' })
  }

  const category = typeof body?.category === 'string' ? body.category.trim() : ''
  if (!isValidIngredientCategory(category)) {
    throw createError({ statusCode: 400, message: 'Ogiltig kategori' })
  }

  let defaultUnitId: string | null = null
  if (body?.defaultUnitId !== undefined && body?.defaultUnitId !== null && body?.defaultUnitId !== '') {
    if (typeof body.defaultUnitId !== 'string') {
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

  const conflict = await queryOne<{ id: string }>(
    'SELECT id FROM ingredient_types WHERE name = $1',
    [name]
  )
  if (conflict) {
    throw createError({
      statusCode: 409,
      message: `Det finns redan en ingrediens med namnet "${name}"`
    })
  }

  const created = await queryOne<Record<string, unknown>>(
    `INSERT INTO ingredient_types (id, name, category, default_unit_id)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [randomUUID(), name, category, defaultUnitId]
  )

  if (!created) {
    throw createError({ statusCode: 500, message: 'Kunde inte skapa ingrediensen' })
  }

  setResponseStatus(event, 201)
  return mapIngredientType(created)
})
