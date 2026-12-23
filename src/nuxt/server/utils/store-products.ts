import { randomUUID } from 'crypto'
import { query } from '~/server/utils/db'
import type { SyncedProduct } from '~/server/utils/store-sync'

export async function upsertStoreProduct(
  storeId: string,
  product: SyncedProduct,
  syncedAt: string
): Promise<Record<string, unknown> | null> {
  const rows = await query<Record<string, unknown>>(
    `INSERT INTO store_products (id, store_id, external_id, price_lookup_id, gtin, name, brand, category, price, unit, price_per_kg, price_per_liter, image_url, product_url, in_stock, is_available, last_updated)
     VALUES ($1, $2, $3, $16, $15, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, true, $14)
     ON CONFLICT (store_id, name, unit) DO UPDATE SET
       external_id = EXCLUDED.external_id,
       price_lookup_id = COALESCE(EXCLUDED.price_lookup_id, store_products.price_lookup_id),
       gtin = COALESCE(EXCLUDED.gtin, store_products.gtin),
       brand = EXCLUDED.brand,
       category = EXCLUDED.category,
       price = EXCLUDED.price,
       price_per_kg = EXCLUDED.price_per_kg,
       price_per_liter = EXCLUDED.price_per_liter,
       image_url = EXCLUDED.image_url,
       product_url = EXCLUDED.product_url,
       in_stock = EXCLUDED.in_stock,
       is_available = true,
       last_updated = EXCLUDED.last_updated
     RETURNING *`,
    [
      randomUUID(),
      storeId,
      product.externalId ?? null,
      product.name,
      product.brand ?? null,
      product.category ?? null,
      product.price,
      product.unit || 'st',
      product.pricePerKg ?? product.price,
      product.pricePerLiter ?? null,
      product.imageUrl ?? null,
      product.productUrl ?? null,
      product.inStock,
      syncedAt,
      product.gtin ?? null,
      product.priceLookupId ?? null
    ]
  )
  return rows[0] ?? null
}
