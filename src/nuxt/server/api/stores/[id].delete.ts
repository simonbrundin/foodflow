import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM stores WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }
  await execute('UPDATE stores SET is_active = false WHERE id = $1', [id])
  return { success: true, id, message: 'Store deactivated' }
})
