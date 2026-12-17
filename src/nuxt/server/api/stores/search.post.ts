import { createError, defineEventHandler, readBody } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { mapStoreProduct } from '~/server/utils/mappers'
import { searchStoreProducts } from '~/server/utils/store-sync'
import type { SyncedProduct } from '~/server/utils/store-sync'
import { upsertStoreProduct } from '~/server/utils/store-products'
import { isValidStoreChain } from '#shared/utils/store-chains'
import type { StoreChainId } from '#shared/utils/store-chains'

const RESULT_LIMIT = 50

interface SearchBody {
  storeId?: unknown
  searchQuery?: unknown
}

interface StoreRow {
  id: string
  chain_id: string
}

async function searchLocalProducts(storeId: string, searchQuery: string) {
  const products = await query(`
    SELECT * FROM store_products
    WHERE store_id = $1
      AND (name ILIKE $2 OR brand ILIKE $2 OR category ILIKE $2)
      AND in_stock = true
    ORDER BY price_per_kg ASC
    LIMIT $3
  `, [storeId, `%${searchQuery}%`, RESULT_LIMIT])

  return products.map(p => mapStoreProduct(p as Record<string, unknown>))
}

async function searchLiveProducts(storeId: string, chainId: StoreChainId, searchQuery: string) {
  const liveProducts = await searchStoreProducts(chainId, searchQuery, RESULT_LIMIT)
  if (liveProducts.length === 0) return []

  const byKey = new Map<string, SyncedProduct>()
  for (const product of liveProducts) {
    byKey.set(`${product.name.toLowerCase()}|${product.unit.toLowerCase()}`, product)
  }

  const syncedAt = new Date().toISOString()
  const rows: Record<string, unknown>[] = []
  for (const product of byKey.values()) {
    const row = await upsertStoreProduct(storeId, product, syncedAt)
    if (row) rows.push(row)
  }

  return rows
    .map(row => mapStoreProduct(row))
    .filter(product => product.inStock)
    .sort((a, b) => a.pricePerKg - b.pricePerKg)
    .slice(0, RESULT_LIMIT)
}

export default defineEventHandler(async (event) => {
  const body = await readBody<SearchBody>(event)
  const storeId = typeof body?.storeId === 'string' ? body.storeId.trim() : ''
  const searchQuery = typeof body?.searchQuery === 'string' ? body.searchQuery.trim() : ''

  if (!storeId || !searchQuery) {
    throw createError({
      statusCode: 400,
      message: 'storeId and searchQuery are required'
    })
  }

  const store = await queryOne<StoreRow>(
    'SELECT id, chain_id FROM stores WHERE id = $1',
    [storeId]
  )

  const chainId = store?.chain_id
  if (chainId && isValidStoreChain(chainId)) {
    try {
      const results = await searchLiveProducts(storeId, chainId, searchQuery)
      if (results.length > 0) return results
    } catch (error) {
      console.warn(
        '[stores/search] Live search failed, falling back to local products:',
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  return searchLocalProducts(storeId, searchQuery)
})
