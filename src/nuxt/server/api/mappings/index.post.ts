import { createError, defineEventHandler, readBody } from 'h3'
import { execute, query, queryOne } from '~/server/utils/db'
import { fetchProductMappingByIdForUser } from '~/server/utils/product-mappings'
import { requireAdmin, requireSessionUser } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'
import { randomUUID } from 'crypto'

interface CreateMappingBody {
  ingredientTypeId?: unknown
  storeId?: unknown
  storeProductId?: unknown
  isDefault?: unknown
  autoSelectCheapest?: unknown
  priority?: unknown
  notes?: unknown
  scope?: unknown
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
  if (!isUuid(ingredientTypeId) || !isUuid(storeId) || !isUuid(storeProductId)) {
    throw createError({ statusCode: 400, message: 'Invalid id in mapping' })
  }

  const scope = body?.scope === undefined ? 'shared' : body.scope
  if (scope !== 'shared' && scope !== 'personal') {
    throw createError({ statusCode: 400, message: 'scope must be shared or personal' })
  }

  let userId: string | null = null
  if (scope === 'shared') {
    await requireAdmin(event)
  } else {
    userId = (await requireSessionUser(event)).id
  }

  const ingredient = await queryOne<{ id: string }>(
    'SELECT id FROM ingredient_types WHERE id = $1',
    [ingredientTypeId]
  )
  if (!ingredient) {
    throw createError({ statusCode: 404, message: 'Ingredient type not found' })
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
  let hasAutoSelectCheapest = false
  let autoSelectCheapest = false
  if (body?.autoSelectCheapest !== undefined) {
    if (typeof body.autoSelectCheapest !== 'boolean') {
      throw createError({ statusCode: 400, message: 'autoSelectCheapest must be a boolean' })
    }
    hasAutoSelectCheapest = true
    autoSelectCheapest = body.autoSelectCheapest
  }
  const parsedPriority = Number(body?.priority)
  const priority = Number.isFinite(parsedPriority) ? parsedPriority : 0
  const notes = typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null
  const now = new Date().toISOString()

  let mappingId: string | undefined

  if (scope === 'shared') {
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
    mappingId = rows[0]?.id
  } else {
    if (isDefault) {
      await execute(`
        UPDATE user_product_mappings
        SET is_default = false, updated_at = $1
        WHERE user_id = $2 AND ingredient_type_id = $3 AND store_id = $4
      `, [now, userId, ingredientTypeId, storeId])
    }

    const rows = await query<{ id: string }>(`
      INSERT INTO user_product_mappings (id, user_id, ingredient_type_id, store_id, store_product_id, is_default, priority, notes, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
      ON CONFLICT (user_id, ingredient_type_id, store_id, store_product_id) DO UPDATE SET
        is_default = EXCLUDED.is_default,
        priority = EXCLUDED.priority,
        notes = COALESCE(EXCLUDED.notes, user_product_mappings.notes),
        updated_at = EXCLUDED.updated_at
      RETURNING id
    `, [randomUUID(), userId, ingredientTypeId, storeId, storeProductId, isDefault, priority, notes, now])
    mappingId = rows[0]?.id
  }

  // Auto-valet är en inställning per ingrediens/butik (och scope/användare),
  // så alla mappningar i gruppen får samma flagga.
  if (hasAutoSelectCheapest) {
    if (scope === 'shared') {
      await execute(`
        UPDATE product_mappings
        SET auto_select_cheapest = $1, updated_at = $2
        WHERE ingredient_type_id = $3 AND store_id = $4
      `, [autoSelectCheapest, now, ingredientTypeId, storeId])
    } else {
      await execute(`
        UPDATE user_product_mappings
        SET auto_select_cheapest = $1, updated_at = $2
        WHERE user_id = $3 AND ingredient_type_id = $4 AND store_id = $5
      `, [autoSelectCheapest, now, userId, ingredientTypeId, storeId])
    }
  }

  const mapping = mappingId ? await fetchProductMappingByIdForUser(mappingId, userId) : null
  if (!mapping) {
    throw createError({ statusCode: 500, message: 'Failed to create mapping' })
  }

  return mapping
})
