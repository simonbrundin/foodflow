import { query } from './db'
import { mapProductMapping } from './mappers'
import type { ProductMapping } from '#shared/types'

interface ListMappingOptions {
  where?: string
  params?: unknown[]
  orderBy?: string
}

const MAPPING_SELECT = `
  SELECT
    pm.*,
    it.name as ingredient_type_name,
    it.category as ingredient_category,
    s.name as store_name,
    sp.name as store_product_name,
    sp.brand as product_brand,
    sp.price as product_price,
    sp.price_per_kg,
    sp.unit as product_unit
  FROM product_mappings pm
  LEFT JOIN ingredient_types it ON pm.ingredient_type_id = it.id
  LEFT JOIN stores s ON pm.store_id = s.id
  LEFT JOIN store_products sp ON pm.store_product_id = sp.id
`

/**
 * Hämtar mappningar med ingrediens-, butiks- och produktinfo. where/orderBy
 * är interna konstanter (aldrig användarinput) - värden går via params.
 */
export async function listProductMappings(options: ListMappingOptions = {}): Promise<ProductMapping[]> {
  const where = options.where ? ` ${options.where}` : ''
  const orderBy = options.orderBy ?? 'it.name, s.name'
  const rows = await query(
    `${MAPPING_SELECT}${where}\n  ORDER BY ${orderBy}`,
    options.params
  )

  return rows.map(row => mapProductMapping(row as Record<string, unknown>))
}

export async function fetchProductMappingById(id: string): Promise<ProductMapping | null> {
  const mappings = await listProductMappings({
    where: 'WHERE pm.id = $1',
    params: [id]
  })
  return mappings[0] ?? null
}
