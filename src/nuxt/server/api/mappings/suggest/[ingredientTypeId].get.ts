import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { mapStoreProduct } from '~/server/utils/mappers'
import { scoreProductSuggestion } from '#shared/utils/mapping-suggest'

export default defineEventHandler(async (event) => {
  const ingredientTypeId = getRouterParam(event, 'ingredientTypeId')
  if (!ingredientTypeId) {
    throw createError({
      statusCode: 400,
      message: 'ingredientTypeId is required'
    })
  }

  const ingredient = await queryOne<{ id: string, name: string, category: string }>(
    'SELECT id, name, category FROM ingredient_types WHERE id = $1',
    [ingredientTypeId]
  )
  if (!ingredient) {
    throw createError({
      statusCode: 404,
      message: 'Ingredient type not found'
    })
  }

  const queryParams = getQuery(event)
  const storeId = typeof queryParams.storeId === 'string' && queryParams.storeId.trim()
    ? queryParams.storeId.trim()
    : null

  const params: unknown[] = [`%${ingredient.name}%`]
  let sql = `
    SELECT * FROM store_products
    WHERE (name ILIKE $1 OR brand ILIKE $1 OR category ILIKE $1)
      AND in_stock = true
  `
  if (storeId) {
    sql += ' AND store_id = $2'
    params.push(storeId)
  }
  sql += ' ORDER BY price_per_kg ASC LIMIT 50'

  const rows = await query<Record<string, unknown>>(sql, params)

  const suggestions = rows
    .map((row) => {
      const product = mapStoreProduct(row)
      const score = scoreProductSuggestion(ingredient.name, product.name)
        ?? { confidence: 0.5, reason: 'Kategori-match' }
      return { product, confidence: score.confidence, reason: score.reason }
    })
    .sort((a, b) =>
      b.confidence - a.confidence || a.product.pricePerKg - b.product.pricePerKg
    )
    .slice(0, 10)

  return {
    ingredientType: {
      id: ingredient.id,
      name: ingredient.name,
      category: ingredient.category
    },
    suggestions
  }
})
