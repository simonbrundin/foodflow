import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { mapStoreProduct } from '~/server/utils/mappers'

interface PriceHistoryRow {
  date: string
  price: number
  original_price: number | null
  price_per_kg: number | null
  price_per_liter: number | null
  in_stock: boolean
}

export default defineEventHandler(async (event) => {
  const productId = getRouterParam(event, 'id')
  if (!productId) {
    throw createError({ statusCode: 400, message: 'Product ID is required' })
  }

  const queryParams = getQuery(event)
  const requestedDays = Number(queryParams.days ?? 90)
  const days = Number.isFinite(requestedDays)
    ? Math.min(365, Math.max(1, Math.trunc(requestedDays)))
    : 90

  const productRow = await queryOne<Record<string, unknown>>(
    'SELECT * FROM store_products WHERE id = $1',
    [productId]
  )
  if (!productRow) {
    throw createError({ statusCode: 404, message: 'Product not found' })
  }

  const rows = await query<PriceHistoryRow>(
    `SELECT to_char(captured_on, 'YYYY-MM-DD') AS date,
            price, original_price, price_per_kg, price_per_liter, in_stock
     FROM product_price_history
     WHERE store_product_id = $1
       AND captured_on >= CURRENT_DATE - ($2::int - 1)
     ORDER BY captured_on ASC`,
    [productId, days]
  )

  return {
    product: mapStoreProduct(productRow),
    days,
    points: rows.map(row => ({
      date: row.date,
      price: Number(row.price),
      originalPrice: row.original_price === null ? null : Number(row.original_price),
      pricePerKg: row.price_per_kg === null ? null : Number(row.price_per_kg),
      pricePerLiter: row.price_per_liter === null ? null : Number(row.price_per_liter),
      inStock: Boolean(row.in_stock)
    }))
  }
})
