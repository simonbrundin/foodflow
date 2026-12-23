import type { PoolClient } from 'pg'
import { query } from './db'
import { mapScannedItem } from './mappers'
import type { ScannedItem } from '#shared/types'

const SCANNED_ITEM_SELECT = `
  SELECT si.*,
         s.name AS store_name,
         it.name AS ingredient_type_name,
         sp.name AS store_product_name,
         sp.external_id,
         sp.unit AS product_unit,
         sp.brand,
         sp.image_url,
         sp.price AS product_price,
         sp.price_per_kg
  FROM scanned_items si
  JOIN stores s ON s.id = si.store_id
  JOIN ingredient_types it ON it.id = si.ingredient_type_id
  JOIN store_products sp ON sp.id = si.store_product_id
`

/** Hämta användarens beständiga "att köpa"-lista (valfritt filtrerad på butik). */
export async function listScannedItems(userId: string, storeId?: string): Promise<ScannedItem[]> {
  const params: unknown[] = [userId]
  let storeClause = ''
  if (storeId) {
    params.push(storeId)
    storeClause = ` AND si.store_id = $${params.length}`
  }
  const rows = await query(
    `${SCANNED_ITEM_SELECT} WHERE si.user_id = $1${storeClause} ORDER BY si.is_checked ASC, si.created_at DESC`,
    params
  )
  return rows.map(row => mapScannedItem(row as Record<string, unknown>))
}

export async function fetchScannedItemById(id: string, userId: string): Promise<ScannedItem | null> {
  const rows = await query(
    `${SCANNED_ITEM_SELECT} WHERE si.id = $1 AND si.user_id = $2`,
    [id, userId]
  )
  return rows[0] ? mapScannedItem(rows[0] as Record<string, unknown>) : null
}

export interface AddScannedItemInput {
  userId: string
  storeId: string
  ingredientTypeId: string
  storeProductId: string
  gtin?: string | null
  packages?: number
}

/**
 * Lägg till förpackningar i den beständiga listan. Om samma produkt redan
 * ligger unchecked för användaren/butiken ökas antalet i stället för att en
 * dubblettrad skapas. Måste köras i en transaktion (klienten skickas in).
 */
export async function addPackagesToScannedItems(
  client: PoolClient,
  input: AddScannedItemInput
): Promise<{ id: string, packages: number }> {
  const packagesToAdd = Math.max(1, Math.trunc(input.packages ?? 1))
  const existing = await client.query<{ id: string, packages: number }>(
    `SELECT id, packages FROM scanned_items
     WHERE user_id = $1 AND store_id = $2 AND store_product_id = $3
       AND ingredient_type_id = $4 AND is_checked = false
     ORDER BY created_at ASC
     LIMIT 1
     FOR UPDATE`,
    [input.userId, input.storeId, input.storeProductId, input.ingredientTypeId]
  )

  if (existing.rows[0]) {
    const updated = await client.query<{ id: string, packages: number }>(
      `UPDATE scanned_items
       SET packages = packages + $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, packages`,
      [packagesToAdd, existing.rows[0].id]
    )
    const row = updated.rows[0]
    return { id: row!.id, packages: Number(row!.packages) }
  }

  const inserted = await client.query<{ id: string, packages: number }>(
    `INSERT INTO scanned_items
       (id, user_id, store_id, ingredient_type_id, store_product_id, gtin, packages, is_checked, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, false, NOW(), NOW())
     RETURNING id, packages`,
    [input.userId, input.storeId, input.ingredientTypeId, input.storeProductId, input.gtin ?? null, packagesToAdd]
  )
  const row = inserted.rows[0]
  return { id: row!.id, packages: Number(row!.packages) }
}
