import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { requireAdmin } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan ändra konverteringar')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Conversion ID is required' })
  }
  if (!isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Konverteringen hittades inte' })
  }

  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM ingredient_conversions WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Konverteringen hittades inte' })
  }

  await execute('DELETE FROM ingredient_conversions WHERE id = $1', [id])

  return { success: true, id }
})
