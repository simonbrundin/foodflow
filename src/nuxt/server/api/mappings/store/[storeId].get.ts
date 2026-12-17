import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { listProductMappings } from '~/server/utils/product-mappings'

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

  return listProductMappings({
    where: 'WHERE pm.store_id = $1',
    params: [storeId],
    orderBy: 'it.name, pm.is_default DESC, pm.priority DESC'
  })
})
