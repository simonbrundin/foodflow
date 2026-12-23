import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { listUnlinkedProducts } from '~/server/utils/price-history'

export default defineEventHandler(async (event) => {
  const storeId = getRouterParam(event, 'id')
  if (!storeId) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const store = await queryOne<{ id: string, chain_id: string }>(
    'SELECT id, chain_id FROM stores WHERE id = $1',
    [storeId]
  )
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }

  const products = await listUnlinkedProducts(storeId)
  return { storeId, chainId: store.chain_id, products }
})
