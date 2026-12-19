import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import {
  fetchProductMappingByIdForUser,
  resolveMappingForMutation
} from '~/server/utils/product-mappings'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Mapping ID is required'
    })
  }

  const target = await resolveMappingForMutation(event, id)

  const body = await readBody<Record<string, unknown>>(event)
  let storeProductId: string | null = null
  let isDefault: boolean | null = null
  let priority: number | null = null
  let hasNotes = false
  let notesValue: string | null = null

  if (body.storeProductId !== undefined) {
    const value = typeof body.storeProductId === 'string' ? body.storeProductId.trim() : ''
    if (!value) {
      throw createError({ statusCode: 400, message: 'storeProductId must be a non-empty string' })
    }

    const product = await queryOne<{ id: string, store_id: string }>(
      'SELECT id, store_id FROM store_products WHERE id = $1',
      [value]
    )
    if (!product) {
      throw createError({ statusCode: 404, message: 'Store product not found' })
    }
    if (product.store_id !== target.storeId) {
      throw createError({ statusCode: 400, message: 'storeProductId belongs to another store' })
    }

    storeProductId = value
  }

  if (body.isDefault !== undefined) {
    isDefault = body.isDefault === true
  }

  if (body.priority !== undefined) {
    const value = Number(body.priority)
    if (!Number.isFinite(value)) {
      throw createError({ statusCode: 400, message: 'priority must be a number' })
    }
    priority = value
  }

  if (body.notes !== undefined) {
    hasNotes = true
    notesValue = typeof body.notes === 'string' && body.notes.trim()
      ? body.notes.trim()
      : null
  }

  if (storeProductId === null && isDefault === null && priority === null && !hasNotes) {
    throw createError({
      statusCode: 400,
      message: 'No fields to update'
    })
  }

  if (isDefault === true) {
    if (target.scope === 'shared') {
      await execute(`
        UPDATE product_mappings
        SET is_default = false, updated_at = NOW()
        WHERE ingredient_type_id = $1 AND store_id = $2 AND id != $3
      `, [target.ingredientTypeId, target.storeId, id])
    } else {
      await execute(`
        UPDATE user_product_mappings
        SET is_default = false, updated_at = NOW()
        WHERE user_id = $1 AND ingredient_type_id = $2 AND store_id = $3 AND id != $4
      `, [target.userId, target.ingredientTypeId, target.storeId, id])
    }
  }

  if (target.scope === 'shared') {
    await execute(`
      UPDATE product_mappings
      SET store_product_id = COALESCE($1::uuid, store_product_id),
          is_default = COALESCE($2::boolean, is_default),
          priority = COALESCE($3::integer, priority),
          notes = CASE WHEN $4::boolean THEN $5 ELSE notes END,
          updated_at = NOW()
      WHERE id = $6::uuid
    `, [storeProductId, isDefault, priority, hasNotes, notesValue, id])
  } else {
    await execute(`
      UPDATE user_product_mappings
      SET store_product_id = COALESCE($1::uuid, store_product_id),
          is_default = COALESCE($2::boolean, is_default),
          priority = COALESCE($3::integer, priority),
          notes = CASE WHEN $4::boolean THEN $5 ELSE notes END,
          updated_at = NOW()
      WHERE id = $6::uuid
    `, [storeProductId, isDefault, priority, hasNotes, notesValue, id])
  }

  const mapping = await fetchProductMappingByIdForUser(id, target.userId ?? null)
  if (!mapping) {
    throw createError({
      statusCode: 404,
      message: 'Mapping not found after update'
    })
  }

  return mapping
})
