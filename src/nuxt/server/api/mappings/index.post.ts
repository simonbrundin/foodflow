import { createError, defineEventHandler, readBody } from 'h3'
import { execute, query, queryOne } from '~/server/utils/db'
import { fetchProductMappingById } from '~/server/utils/product-mappings'
import { randomUUID } from 'crypto'

interface CreateMappingBody {
  ingredientTypeId?: unknown
  storeId?: unknown
  storeProductId?: unknown
  isDefault?: unknown
  priority?: unknown
  notes?: unknown
}

export default defineEventHandler(async (event) => {
  const body = await readBody<CreateMappingBody>(event)

  const ingredientTypeId = typeof body?.ingredientTypeId === 'string' ? body.ingredientTypeId.trim() : ''
  const storeId = typeof body?.storeId === 'string' ? body.storeId.trim() : ''
  const storeProductId = typeof body?.storeProductId === 'string' ? body.storeProductId.trim() : ''

  if (!ingredientTypeId || !storeId || !storeProductId) {
    throw createError({
      statusCode: 400,
      message: 'ingredientTypeId, storeId, and storeProductId are required'
    })
  }

  const product = await queryOne<{ id: string, store_id: string }>(
    'SELECT id, store_id FROM store_products WHERE id = $1',
    [storeProductId]
  )
  if (!product) {
    throw createError({ statusCode: 404, message: 'Store product not found' })
  }
  if (product.store_id !== storeId) {
    throw createError({ statusCode: 400, message: 'storeProductId belongs to another store' })
  }

  const isDefault = body?.isDefault === undefined ? true : body.isDefault === true
  const parsedPriority = Number(body?.priority)
  const priority = Number.isFinite(parsedPriority) ? parsedPriority : 0
  const notes = typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null
  const now = new Date().toISOString()

  // Om mappningen blir standard, ta bort standardflaggan från övriga
  // mappningar för samma ingrediens och butik.
  if (isDefault) {
    await execute(`
      UPDATE product_mappings
      SET is_default = false, updated_at = $1
      WHERE ingredient_type_id = $2 AND store_id = $3
    `, [now, ingredientTypeId, storeId])
  }

  const rows = await query<{ id: string }>(`
    INSERT INTO product_mappings (id, ingredient_type_id, store_id, store_product_id, is_default, priority, notes, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
    ON CONFLICT (ingredient_type_id, store_id, store_product_id) DO UPDATE SET
      is_default = EXCLUDED.is_default,
      priority = EXCLUDED.priority,
      notes = COALESCE(EXCLUDED.notes, product_mappings.notes),
      updated_at = EXCLUDED.updated_at
    RETURNING id
  `, [randomUUID(), ingredientTypeId, storeId, storeProductId, isDefault, priority, notes, now])

  const id = rows[0]?.id
  const mapping = id ? await fetchProductMappingById(id) : null
  if (!mapping) {
    throw createError({ statusCode: 500, message: 'Failed to create mapping' })
  }

  return mapping
})
