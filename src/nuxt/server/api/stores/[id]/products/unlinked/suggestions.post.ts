import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAdmin } from '~/server/utils/authz'
import { queryOne } from '~/server/utils/db'
import { listUnlinkedProducts, type UnlinkedProduct } from '~/server/utils/price-history'
import { rankProductCandidates } from '~/server/utils/price-sync'
import { searchStoreProducts } from '~/server/utils/store-sync'
import { isValidStoreChain } from '#shared/utils/store-chains'
import type { StoreChainId } from '#shared/utils/store-chains'

interface SuggestBody {
  productIds?: unknown
}

interface StoreRow {
  id: string
  chain_id: string
}

interface CandidateRow {
  externalId: string | null
  priceLookupId: string | null
  name: string
  brand: string | null
  unit: string
  price: number
  pricePerKg: number
  inStock: boolean
  confidence: number
}

interface SuggestedProduct {
  product: UnlinkedProduct
  candidates: CandidateRow[]
  error?: string
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan föreslå produktkoder')
  const storeId = getRouterParam(event, 'id')
  if (!storeId) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const store = await queryOne<StoreRow>(
    'SELECT id, chain_id FROM stores WHERE id = $1',
    [storeId]
  )
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }
  if (!isValidStoreChain(store.chain_id)) {
    throw createError({ statusCode: 400, message: `Kedjan ${store.chain_id} stöds inte` })
  }
  const chainId = store.chain_id as StoreChainId

  const body = await readBody<SuggestBody>(event).catch(() => ({} as SuggestBody))
  const productIds = Array.isArray(body?.productIds)
    ? body.productIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : null

  let products = await listUnlinkedProducts(storeId)
  if (productIds && productIds.length > 0) {
    const allowed = new Set(productIds)
    products = products.filter(product => allowed.has(product.id))
  }

  const results: SuggestedProduct[] = []
  const batchSize = 3
  for (let index = 0; index < products.length; index += batchSize) {
    const batch = products.slice(index, index + batchSize)
    const batchResults = await Promise.all(batch.map(async (product): Promise<SuggestedProduct> => {
      try {
        const found = await searchStoreProducts(chainId, product.name, 6)
        const ranked = rankProductCandidates(
          { name: product.name, unit: product.unit },
          found,
          5
        )
        return {
          product,
          candidates: ranked.map(({ candidate, confidence }) => ({
            externalId: candidate.externalId ?? null,
            priceLookupId: candidate.priceLookupId ?? null,
            name: candidate.name,
            brand: candidate.brand ?? null,
            unit: candidate.unit,
            price: candidate.price,
            pricePerKg: candidate.pricePerKg ?? candidate.price,
            inStock: candidate.inStock,
            confidence
          }))
        }
      } catch (error) {
        return { product, candidates: [], error: errorMessage(error) }
      }
    }))
    results.push(...batchResults)
  }

  return {
    storeId,
    chainId,
    totalUnlinked: products.length,
    products: results
  }
})
