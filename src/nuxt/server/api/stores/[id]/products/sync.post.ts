import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { searchStoreProducts } from '~/server/utils/store-sync'
import type { SyncedProduct } from '~/server/utils/store-sync'
import { upsertStoreProduct } from '~/server/utils/store-products'
import { isValidStoreChain } from '#shared/utils/store-chains'

interface SyncBody {
  queries?: unknown
  limit?: unknown
}

interface StoreRow {
  id: string
  chain_id: string
}

const DEFAULT_QUERIES = ['mjölk', 'pasta', 'ägg']

function normalizeQueries(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) {
    return value
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .map(q => q.trim())
  }
  return []
}

export default defineEventHandler(async (event) => {
  const storeId = getRouterParam(event, 'id')
  if (!storeId) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const body: SyncBody = await readBody<SyncBody>(event).catch(() => ({}))
  const store = await queryOne<StoreRow>(
    'SELECT id, chain_id FROM stores WHERE id = $1',
    [storeId]
  )
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }
  const chainId = String(store.chain_id)
  if (!isValidStoreChain(chainId)) {
    throw createError({
      statusCode: 400,
      message: `Synk stöds inte för kedjan ${chainId}`
    })
  }

  const requested = normalizeQueries(body?.queries)
  const queries = requested.length > 0 ? requested : DEFAULT_QUERIES
  const rawLimit = Number(body?.limit ?? 20)
  const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.trunc(rawLimit))) : 20

  const byKey = new Map<string, SyncedProduct>()
  const errors: string[] = []
  for (const query of queries) {
    try {
      const products = await searchStoreProducts(chainId, query, limit)
      for (const product of products) {
        const key = `${product.name.toLowerCase()}|${product.unit.toLowerCase()}`
        byKey.set(key, product)
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }

  if (byKey.size === 0) {
    const detail = errors.length > 0 ? errors.join('; ') : 'Inga produkter returnerades'
    throw createError({
      statusCode: 502,
      message: `Synk misslyckades: ${detail}`
    })
  }
  const syncedAt = new Date().toISOString()
  for (const product of byKey.values()) {
    await upsertStoreProduct(storeId, product, syncedAt)
  }
  await execute('UPDATE stores SET last_scraped = $1 WHERE id = $2', [syncedAt, storeId])
  return { success: true, storeId, chainId, syncedProducts: byKey.size, queries, errors }
})
