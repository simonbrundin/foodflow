import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { mapStore } from '~/server/utils/mappers'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const store = await queryOne<Record<string, unknown>>(
    'SELECT * FROM stores WHERE id = $1',
    [id]
  )
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }
  return mapStore(store)
})
