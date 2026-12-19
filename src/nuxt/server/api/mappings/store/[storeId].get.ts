import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { listMappingsForUser } from '~/server/utils/product-mappings'

export default defineEventHandler(async (event) => {
  const storeId = getRouterParam(event, 'storeId')
  if (!storeId) {
    throw createError({
      statusCode: 400,
      message: 'storeId is required'
    })
  }

  const store = await queryOne('SELECT id FROM stores WHERE id = $1', [storeId])
  if (!store) {
    throw createError({
      statusCode: 404,
      message: 'Store not found'
    })
  }

  const user = await getOptionalSessionUser(event)
  return listMappingsForUser(user?.id ?? null, { storeId })
})
