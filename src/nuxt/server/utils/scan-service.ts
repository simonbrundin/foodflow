import { createError } from 'h3'
import type { PoolClient } from 'pg'
import { getClient, queryOne } from './db'
import { addPackagesToScannedItems } from './scanned-items'
import { normalizeGtin } from '#shared/utils/gtin'
import { isUuid } from '#shared/utils/ingredient-names'

export interface ScanDevice {
  id: string
  user_id: string
  store_id: string
  name?: string
  store_name?: string
}

export type ScanStatus = 'added' | 'pending_mapping' | 'ignored'

export interface ScanResponse {
  status: ScanStatus
  gtin: string
  duplicate: boolean
  storeProductName?: string
  ingredientTypeName?: string
  packages?: number
  scannedItemId?: string
}

interface StoredScanRow {
  status: string
  gtin: string
  store_product_name: string | null
  ingredient_type_name: string | null
}

interface ResolvedMapping {
  ingredient_type_id: string
  store_product_id: string
  product_name: string
  ingredient_name: string
}

function mapStoredStatus(status: string): ScanStatus {
  if (status === 'added') return 'added'
  if (status === 'ignored') return 'ignored'
  return 'pending_mapping'
}

function toDuplicateResponse(row: StoredScanRow, gtin: string): ScanResponse {
  return {
    status: mapStoredStatus(row.status),
    gtin: row.gtin || gtin,
    duplicate: true,
    ...(row.store_product_name ? { storeProductName: row.store_product_name } : {}),
    ...(row.ingredient_type_name ? { ingredientTypeName: row.ingredient_type_name } : {})
  }
}

async function fetchStoredScanByKey(
  client: PoolClient,
  deviceId: string,
  idempotencyKey: string
): Promise<StoredScanRow | null> {
  const result = await client.query<StoredScanRow>(
    `SELECT bs.status, bs.gtin,
            sp.name AS store_product_name,
            it.name AS ingredient_type_name
     FROM barcode_scans bs
     LEFT JOIN store_products sp ON sp.id = bs.store_product_id
     LEFT JOIN ingredient_types it ON it.id = bs.ingredient_type_id
     WHERE bs.device_id = $1 AND bs.idempotency_key = $2
     ORDER BY bs.created_at DESC
     LIMIT 1`,
    [deviceId, idempotencyKey]
  )
  return result.rows[0] ?? null
}

async function fetchRecentScan(
  client: PoolClient,
  deviceId: string,
  gtin: string
): Promise<StoredScanRow | null> {
  const result = await client.query<StoredScanRow>(
    `SELECT bs.status, bs.gtin,
            sp.name AS store_product_name,
            it.name AS ingredient_type_name
     FROM barcode_scans bs
     LEFT JOIN store_products sp ON sp.id = bs.store_product_id
     LEFT JOIN ingredient_types it ON it.id = bs.ingredient_type_id
     WHERE bs.device_id = $1
       AND bs.gtin = $2
       AND bs.created_at > NOW() - INTERVAL '3 seconds'
     ORDER BY bs.created_at DESC
     LIMIT 1`,
    [deviceId, gtin]
  )
  return result.rows[0] ?? null
}

async function resolveMapping(
  client: PoolClient,
  device: ScanDevice,
  gtin: string
): Promise<ResolvedMapping | null> {
  const existing = await client.query<ResolvedMapping>(
    `SELECT bm.ingredient_type_id, bm.store_product_id,
            sp.name AS product_name,
            it.name AS ingredient_name
     FROM barcode_mappings bm
     JOIN store_products sp ON sp.id = bm.store_product_id
     JOIN ingredient_types it ON it.id = bm.ingredient_type_id
     WHERE bm.gtin = $1 AND bm.store_id = $2 AND sp.store_id = $2
     LIMIT 1`,
    [gtin, device.store_id]
  )
  if (existing.rows[0]) return existing.rows[0]

  // Butiksprodukten kan redan ha GTIN från butikssynken. I så fall kan vi
  // slå upp ingrediensen via användarens eller den delade produktmappningen
  // och lära in streckkodsmappningen automatiskt.
  const product = await client.query<{ id: string, name: string }>(
    `SELECT id, name FROM store_products
     WHERE store_id = $1 AND gtin = $2
     ORDER BY in_stock DESC, last_updated DESC
     LIMIT 1`,
    [device.store_id, gtin]
  )
  const foundProduct = product.rows[0]
  if (!foundProduct) return null

  const personal = await client.query<{ ingredient_type_id: string, name: string }>(
    `SELECT upm.ingredient_type_id, it.name
     FROM user_product_mappings upm
     JOIN ingredient_types it ON it.id = upm.ingredient_type_id
     WHERE upm.user_id = $1 AND upm.store_id = $2 AND upm.store_product_id = $3
     ORDER BY upm.is_default DESC, upm.priority DESC, upm.updated_at DESC
     LIMIT 1`,
    [device.user_id, device.store_id, foundProduct.id]
  )
  let ingredient = personal.rows[0]

  if (!ingredient) {
    const shared = await client.query<{ ingredient_type_id: string, name: string }>(
      `SELECT pm.ingredient_type_id, it.name
       FROM product_mappings pm
       JOIN ingredient_types it ON it.id = pm.ingredient_type_id
       WHERE pm.store_id = $1 AND pm.store_product_id = $2
       ORDER BY pm.is_default DESC, pm.priority DESC
       LIMIT 1`,
      [device.store_id, foundProduct.id]
    )
    ingredient = shared.rows[0]
  }
  if (!ingredient) return null

  await client.query(
    `INSERT INTO barcode_mappings
       (id, gtin, store_id, ingredient_type_id, store_product_id, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW(), NOW())
     ON CONFLICT (gtin, store_id) DO UPDATE SET
       ingredient_type_id = EXCLUDED.ingredient_type_id,
       store_product_id = EXCLUDED.store_product_id,
       updated_at = NOW()`,
    [gtin, device.store_id, ingredient.ingredient_type_id, foundProduct.id]
  )

  return {
    ingredient_type_id: ingredient.ingredient_type_id,
    store_product_id: foundProduct.id,
    product_name: foundProduct.name,
    ingredient_name: ingredient.name
  }
}

/**
 * Hanterar en skanning från en autentiserad läsare. Idempotent per scanId och
 * dämpar dubbletter från samma läsare inom 3 sekunder (kontinuerlig skanning).
 */
export async function performScan(
  device: ScanDevice,
  rawBarcode: unknown,
  rawScanId?: unknown
): Promise<ScanResponse> {
  const raw = typeof rawBarcode === 'string' ? rawBarcode : ''
  const gtin = normalizeGtin(raw)
  if (!gtin) {
    throw createError({
      statusCode: 400,
      message: 'Ogiltig streckkod – förväntar en giltig EAN/GTIN'
    })
  }
  const scanId = typeof rawScanId === 'string' && rawScanId.trim()
    ? rawScanId.trim().slice(0, 200)
    : null

  const client = await getClient()
  try {
    await client.query('BEGIN')
    await client.query(
      'UPDATE scanner_devices SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1',
      [device.id]
    )

    if (scanId) {
      const existing = await fetchStoredScanByKey(client, device.id, scanId)
      if (existing) {
        await client.query('COMMIT')
        return toDuplicateResponse(existing, gtin)
      }
    }

    const recent = await fetchRecentScan(client, device.id, gtin)
    if (recent) {
      await client.query('COMMIT')
      return toDuplicateResponse(recent, gtin)
    }

    const resolved = await resolveMapping(client, device, gtin)
    if (resolved) {
      const item = await addPackagesToScannedItems(client, {
        userId: device.user_id,
        storeId: device.store_id,
        ingredientTypeId: resolved.ingredient_type_id,
        storeProductId: resolved.store_product_id,
        gtin,
        packages: 1
      })
      await client.query(
        `INSERT INTO barcode_scans
           (id, user_id, device_id, store_id, gtin, idempotency_key, status,
            store_product_id, ingredient_type_id, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'added', $6, $7, NOW(), NOW())`,
        [
          device.user_id,
          device.id,
          device.store_id,
          gtin,
          scanId,
          resolved.store_product_id,
          resolved.ingredient_type_id
        ]
      )
      await client.query('COMMIT')
      return {
        status: 'added',
        gtin,
        duplicate: false,
        storeProductName: resolved.product_name,
        ingredientTypeName: resolved.ingredient_name,
        packages: item.packages,
        scannedItemId: item.id
      }
    }

    const ignored = await client.query(
      `SELECT 1 FROM barcode_scans
       WHERE user_id = $1 AND store_id = $2 AND gtin = $3 AND status = 'ignored'
       LIMIT 1`,
      [device.user_id, device.store_id, gtin]
    )
    if (ignored.rows.length > 0) {
      await client.query('COMMIT')
      return { status: 'ignored', gtin, duplicate: false }
    }

    const pending = await client.query<{ id: string }>(
      `SELECT id FROM barcode_scans
       WHERE user_id = $1 AND store_id = $2 AND gtin = $3 AND status = 'pending'
       LIMIT 1`,
      [device.user_id, device.store_id, gtin]
    )
    if (pending.rows[0]) {
      await client.query(
        `UPDATE barcode_scans
         SET updated_at = NOW(), device_id = $1,
             idempotency_key = COALESCE($2, idempotency_key)
         WHERE id = $3`,
        [device.id, scanId, pending.rows[0].id]
      )
    } else {
      await client.query(
        `INSERT INTO barcode_scans
           (id, user_id, device_id, store_id, gtin, idempotency_key, status, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'pending', NOW(), NOW())`,
        [device.user_id, device.id, device.store_id, gtin, scanId]
      )
    }
    await client.query('COMMIT')
    return { status: 'pending_mapping', gtin, duplicate: false }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export interface MapPendingScanResult {
  mappingId: string
  gtin: string
  storeId: string
  storeProductId: string
  ingredientTypeId: string
  storeProductName: string
  ingredientTypeName: string
  scannedItemId: string
  packages: number
}

/** Koppla en väntande okänd streckkod till ingrediens + butiksprodukt. */
export async function mapPendingBarcodeScan(
  userId: string,
  scanId: string,
  rawIngredientTypeId: unknown,
  rawStoreProductId: unknown
): Promise<MapPendingScanResult> {
  if (!isUuid(scanId)) {
    throw createError({ statusCode: 404, message: 'Barcode scan not found' })
  }
  const ingredientTypeId = typeof rawIngredientTypeId === 'string' ? rawIngredientTypeId.trim() : ''
  const storeProductId = typeof rawStoreProductId === 'string' ? rawStoreProductId.trim() : ''
  if (!ingredientTypeId || !storeProductId) {
    throw createError({ statusCode: 400, message: 'ingredientTypeId and storeProductId are required' })
  }
  if (!isUuid(ingredientTypeId) || !isUuid(storeProductId)) {
    throw createError({ statusCode: 400, message: 'Invalid id in barcode mapping' })
  }

  const client = await getClient()
  try {
    await client.query('BEGIN')
    const scanResult = await client.query<{ store_id: string, gtin: string }>(
      `SELECT store_id, gtin FROM barcode_scans
       WHERE id = $1 AND user_id = $2 AND status = 'pending'
       FOR UPDATE`,
      [scanId, userId]
    )
    const scan = scanResult.rows[0]
    if (!scan) {
      throw createError({ statusCode: 404, message: 'Barcode scan not found' })
    }

    const ingredientResult = await client.query<{ id: string, name: string }>(
      'SELECT id, name FROM ingredient_types WHERE id = $1',
      [ingredientTypeId]
    )
    const ingredient = ingredientResult.rows[0]
    if (!ingredient) {
      throw createError({ statusCode: 404, message: 'Ingredient type not found' })
    }

    const productResult = await client.query<{ id: string, store_id: string, name: string }>(
      'SELECT id, store_id, name FROM store_products WHERE id = $1',
      [storeProductId]
    )
    const product = productResult.rows[0]
    if (!product) {
      throw createError({ statusCode: 404, message: 'Store product not found' })
    }
    if (product.store_id !== scan.store_id) {
      throw createError({ statusCode: 400, message: 'storeProductId belongs to another store' })
    }

    const mappingResult = await client.query<{ id: string }>(
      `INSERT INTO barcode_mappings
         (id, gtin, store_id, ingredient_type_id, store_product_id, created_by_user_id, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, NOW(), NOW())
       ON CONFLICT (gtin, store_id) DO UPDATE SET
         ingredient_type_id = EXCLUDED.ingredient_type_id,
         store_product_id = EXCLUDED.store_product_id,
         created_by_user_id = EXCLUDED.created_by_user_id,
         updated_at = NOW()
       RETURNING id`,
      [scan.gtin, scan.store_id, ingredient.id, product.id, userId]
    )
    const mappingId = mappingResult.rows[0]!.id

    const item = await addPackagesToScannedItems(client, {
      userId,
      storeId: scan.store_id,
      ingredientTypeId: ingredient.id,
      storeProductId: product.id,
      gtin: scan.gtin,
      packages: 1
    })

    await client.query(
      `UPDATE barcode_scans
       SET status = 'added', store_product_id = $1, ingredient_type_id = $2, updated_at = NOW()
       WHERE user_id = $3 AND store_id = $4 AND gtin = $5 AND status = 'pending'`,
      [product.id, ingredient.id, userId, scan.store_id, scan.gtin]
    )

    await client.query('COMMIT')
    return {
      mappingId,
      gtin: scan.gtin,
      storeId: scan.store_id,
      storeProductId: product.id,
      ingredientTypeId: ingredient.id,
      storeProductName: product.name,
      ingredientTypeName: ingredient.name,
      scannedItemId: item.id,
      packages: item.packages
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function ignorePendingBarcodeScan(userId: string, scanId: string): Promise<void> {
  if (!isUuid(scanId)) {
    throw createError({ statusCode: 404, message: 'Barcode scan not found' })
  }
  const scan = await queryOne<{ store_id: string, gtin: string }>(
    `SELECT store_id, gtin FROM barcode_scans
     WHERE id = $1 AND user_id = $2 AND status = 'pending'`,
    [scanId, userId]
  )
  if (!scan) {
    throw createError({ statusCode: 404, message: 'Barcode scan not found' })
  }
  const client = await getClient()
  try {
    await client.query(
      `UPDATE barcode_scans
       SET status = 'ignored', updated_at = NOW()
       WHERE user_id = $1 AND store_id = $2 AND gtin = $3 AND status = 'pending'`,
      [userId, scan.store_id, scan.gtin]
    )
  } finally {
    client.release()
  }
}
