import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { queryOne } from '~/server/utils/db'
import { mapStoreProduct } from '~/server/utils/mappers'
import { requireAdmin } from '~/server/utils/authz'

interface LookupBody {
  externalId?: unknown
  priceLookupId?: unknown
}

function parseOptionalString(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') {
    throw createError({ statusCode: 400, message: `${field} måste vara en sträng` })
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan ändra produktkoder')
  const productId = getRouterParam(event, 'id')
  if (!productId) {
    throw createError({ statusCode: 400, message: 'Product ID is required' })
  }

  const body = await readBody<LookupBody>(event).catch(() => ({} as LookupBody))
  const externalId = parseOptionalString(body?.externalId, 'externalId')
  const priceLookupId = parseOptionalString(body?.priceLookupId, 'priceLookupId')
  if (externalId === undefined && priceLookupId === undefined) {
    throw createError({ statusCode: 400, message: 'Ange externalId och/eller priceLookupId' })
  }

  const updated = await queryOne<Record<string, unknown>>(
    `UPDATE store_products SET
       external_id = CASE WHEN $2::boolean THEN $3 ELSE external_id END,
       price_lookup_id = CASE WHEN $4::boolean THEN $5 ELSE price_lookup_id END
     WHERE id = $1
     RETURNING *`,
    [
      productId,
      externalId !== undefined,
      externalId ?? null,
      priceLookupId !== undefined,
      priceLookupId ?? null
    ]
  )
  if (!updated) {
    throw createError({ statusCode: 404, message: 'Product not found' })
  }

  return mapStoreProduct(updated)
})
