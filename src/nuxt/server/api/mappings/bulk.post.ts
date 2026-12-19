import { createError, defineEventHandler, readBody } from 'h3'
import { randomUUID } from 'crypto'
import { execute, query } from '~/server/utils/db'
import { parseBulkMappings } from '#shared/utils/mapping-bulk'
import { requireAdmin } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const body = await readBody<{ mappings?: unknown }>(event)
  if (!Array.isArray(body?.mappings)) {
    throw createError({
      statusCode: 400,
      message: 'mappings must be an array'
    })
  }

  const { mappings, errors } = parseBulkMappings(body.mappings)

  const [ingredientRows, storeRows, productRows] = await Promise.all([
    query<{ id: string }>('SELECT id FROM ingredient_types'),
    query<{ id: string }>('SELECT id FROM stores'),
    query<{ id: string, store_id: string }>('SELECT id, store_id FROM store_products')
  ])

  const ingredientIds = new Set(ingredientRows.map(row => row.id))
  const storeIds = new Set(storeRows.map(row => row.id))
  const productStores = new Map(productRows.map(row => [row.id, row.store_id]))

  let inserted = 0

  for (const mapping of mappings) {
    if (!ingredientIds.has(mapping.ingredientTypeId)) {
      errors.push(`Mapping ${mapping.ingredientTypeId}: ingredient type not found`)
      continue
    }
    if (!storeIds.has(mapping.storeId)) {
      errors.push(`Mapping ${mapping.ingredientTypeId}: store not found`)
      continue
    }
    const productStoreId = productStores.get(mapping.storeProductId)
    if (!productStoreId) {
      errors.push(`Mapping ${mapping.ingredientTypeId}: store product not found`)
      continue
    }
    if (productStoreId !== mapping.storeId) {
      errors.push(`Mapping ${mapping.ingredientTypeId}: store product belongs to another store`)
      continue
    }

    const id = randomUUID()
    const now = new Date().toISOString()

    if (mapping.isDefault) {
      await execute(`
        UPDATE product_mappings
        SET is_default = false, updated_at = $1
        WHERE ingredient_type_id = $2 AND store_id = $3
      `, [now, mapping.ingredientTypeId, mapping.storeId])
    }

    await execute(`
      INSERT INTO product_mappings (
        id, ingredient_type_id, store_id, store_product_id, is_default, priority, notes, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
      ON CONFLICT (ingredient_type_id, store_id, store_product_id)
      DO UPDATE SET
        is_default = EXCLUDED.is_default,
        priority = EXCLUDED.priority,
        notes = EXCLUDED.notes,
        updated_at = EXCLUDED.updated_at
    `, [
      id,
      mapping.ingredientTypeId,
      mapping.storeId,
      mapping.storeProductId,
      mapping.isDefault,
      mapping.priority,
      mapping.notes ?? null,
      now
    ])

    inserted += 1
  }

  return {
    success: true,
    inserted,
    errors
  }
})
