import type { H3Event } from 'h3'
import { createError } from 'h3'
import { query, queryOne } from './db'
import { mapProductMapping } from './mappers'
import { requireAdmin, requireSessionUser } from './authz'
import { isUuid } from '#shared/utils/ingredient-names'
import type { MappingScope, ProductMapping } from '#shared/types'

interface ListMappingOptions {
  where?: string
  params?: unknown[]
  orderBy?: string
}

export interface MappingFilter {
  ingredientTypeId?: string
  storeId?: string
}

const MAPPING_JOINS = `
  LEFT JOIN ingredient_types it ON pm.ingredient_type_id = it.id
  LEFT JOIN stores s ON pm.store_id = s.id
  LEFT JOIN store_products sp ON pm.store_product_id = sp.id
`

const MAPPING_COLUMNS = `
    pm.*,
    it.name as ingredient_type_name,
    it.category as ingredient_category,
    s.name as store_name,
    sp.name as store_product_name,
    sp.brand as product_brand,
    sp.price as product_price,
    sp.price_per_kg,
    sp.unit as product_unit
`

const SHARED_SELECT = `SELECT ${MAPPING_COLUMNS}, 'shared' AS scope FROM product_mappings pm${MAPPING_JOINS}`
const PERSONAL_SELECT = `SELECT ${MAPPING_COLUMNS}, 'personal' AS scope FROM user_product_mappings pm${MAPPING_JOINS}`

/**
 * Hämtar delade mappningar med ingrediens-, butiks- och produktinfo.
 * where/orderBy är interna konstanter (aldrig användarinput) - värden går via params.
 */
export async function listProductMappings(options: ListMappingOptions = {}): Promise<ProductMapping[]> {
  const where = options.where ? ` ${options.where}` : ''
  const orderBy = options.orderBy ?? 'it.name, s.name'
  const rows = await query(
    `${SHARED_SELECT}${where}\n  ORDER BY ${orderBy}`,
    options.params
  )

  return rows.map(row => mapProductMapping(row as Record<string, unknown>))
}

function buildSharedFilter(filter: MappingFilter): { clause: string, params: unknown[] } {
  const conditions: string[] = []
  const params: unknown[] = []
  if (filter.ingredientTypeId) {
    params.push(filter.ingredientTypeId)
    conditions.push(`pm.ingredient_type_id = $${params.length}`)
  }
  if (filter.storeId) {
    params.push(filter.storeId)
    conditions.push(`pm.store_id = $${params.length}`)
  }
  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params
  }
}

function buildPersonalFilter(userId: string, filter: MappingFilter): { clause: string, params: unknown[] } {
  const params: unknown[] = [userId]
  const conditions: string[] = ['pm.user_id = $1']
  if (filter.ingredientTypeId) {
    params.push(filter.ingredientTypeId)
    conditions.push(`pm.ingredient_type_id = $${params.length}`)
  }
  if (filter.storeId) {
    params.push(filter.storeId)
    conditions.push(`pm.store_id = $${params.length}`)
  }
  return {
    clause: `WHERE ${conditions.join(' AND ')}`,
    params
  }
}

function sortMappings(mappings: ProductMapping[]): ProductMapping[] {
  return mappings.sort((a, b) =>
    (a.ingredientTypeName ?? '').localeCompare(b.ingredientTypeName ?? '', 'sv')
    || (a.storeName ?? '').localeCompare(b.storeName ?? '', 'sv')
    || (a.scope === b.scope ? 0 : a.scope === 'shared' ? -1 : 1)
    || Number(b.isDefault) - Number(a.isDefault)
    || b.priority - a.priority
  )
}

/**
 * Delade mappningar plus, om användare finns, dennes personliga mappningar.
 */
export async function listMappingsForUser(
  userId: string | null,
  filter: MappingFilter = {}
): Promise<ProductMapping[]> {
  const sharedFilter = buildSharedFilter(filter)
  const sharedRows = await query(
    `${SHARED_SELECT}${sharedFilter.clause ? ` ${sharedFilter.clause}` : ''}`,
    sharedFilter.params
  )
  const mappings = sharedRows.map(row => mapProductMapping(row as Record<string, unknown>))

  if (userId) {
    const personalFilter = buildPersonalFilter(userId, filter)
    const personalRows = await query(
      `${PERSONAL_SELECT} ${personalFilter.clause}`,
      personalFilter.params
    )
    mappings.push(...personalRows.map(row => mapProductMapping(row as Record<string, unknown>)))
  }

  return sortMappings(mappings)
}

export async function fetchProductMappingById(id: string): Promise<ProductMapping | null> {
  const rows = await query(`${SHARED_SELECT} WHERE pm.id = $1`, [id])
  return rows[0] ? mapProductMapping(rows[0] as Record<string, unknown>) : null
}

export async function fetchProductMappingByIdForUser(
  id: string,
  userId: string | null
): Promise<ProductMapping | null> {
  const shared = await fetchProductMappingById(id)
  if (shared) return shared
  if (!userId) return null
  const rows = await query(
    `${PERSONAL_SELECT} WHERE pm.id = $1 AND pm.user_id = $2`,
    [id, userId]
  )
  return rows[0] ? mapProductMapping(rows[0] as Record<string, unknown>) : null
}

export interface MappingMutationTarget {
  table: 'product_mappings' | 'user_product_mappings'
  scope: MappingScope
  id: string
  ingredientTypeId: string
  storeId: string
  userId?: string
}

/**
 * Slår upp en mappning för ändring och kontrollerar behörighet: delade
 * mappningar kräver admin, personliga får bara ägaren ändra.
 */
export async function resolveMappingForMutation(
  event: H3Event,
  id: string
): Promise<MappingMutationTarget> {
  if (!isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Mapping not found' })
  }

  const shared = await queryOne<{ id: string, ingredient_type_id: string, store_id: string }>(
    'SELECT id, ingredient_type_id, store_id FROM product_mappings WHERE id = $1',
    [id]
  )
  if (shared) {
    await requireAdmin(event)
    return {
      table: 'product_mappings',
      scope: 'shared',
      id: shared.id,
      ingredientTypeId: shared.ingredient_type_id,
      storeId: shared.store_id
    }
  }

  const personal = await queryOne<{
    id: string
    user_id: string
    ingredient_type_id: string
    store_id: string
  }>(
    'SELECT id, user_id, ingredient_type_id, store_id FROM user_product_mappings WHERE id = $1',
    [id]
  )
  if (personal) {
    const user = await requireSessionUser(event)
    if (String(personal.user_id) !== user.id) {
      throw createError({ statusCode: 404, message: 'Mapping not found' })
    }
    return {
      table: 'user_product_mappings',
      scope: 'personal',
      id: personal.id,
      ingredientTypeId: personal.ingredient_type_id,
      storeId: personal.store_id,
      userId: user.id
    }
  }

  throw createError({ statusCode: 404, message: 'Mapping not found' })
}
