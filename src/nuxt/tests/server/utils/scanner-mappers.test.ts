import { describe, it, expect } from 'vitest'
import {
  mapScannerDevice,
  mapPendingBarcodeScanRow,
  mapScannedItem,
  mapStoreProduct
} from '../../../server/utils/mappers'

describe('streckkodsmappare', () => {
  it('mappar en scanner device', () => {
    const device = mapScannerDevice({
      id: 'dev-1',
      user_id: 'user-1',
      store_id: 'store-1',
      store_name: 'Willys',
      name: 'Köksskannern',
      created_at: '2024-01-01T00:00:00.000Z',
      last_seen_at: '2024-01-02T00:00:00.000Z',
      revoked_at: null
    })
    expect(device).toMatchObject({
      id: 'dev-1',
      userId: 'user-1',
      storeId: 'store-1',
      storeName: 'Willys',
      name: 'Köksskannern',
      lastSeenAt: new Date('2024-01-02T00:00:00.000Z')
    })
    expect(device.revokedAt).toBeUndefined()
  })

  it('mappar en väntande streckkod', () => {
    const scan = mapPendingBarcodeScanRow({
      id: 'scan-1',
      user_id: 'user-1',
      store_id: 'store-1',
      store_name: 'ICA',
      device_id: 'dev-1',
      device_name: 'Köksskannern',
      gtin: '07340083443886',
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z'
    })
    expect(scan).toMatchObject({
      id: 'scan-1',
      gtin: '07340083443886',
      storeName: 'ICA',
      deviceName: 'Köksskannern'
    })
  })

  it('mappar en skannad vara och räknar pris per förpackning', () => {
    const item = mapScannedItem({
      id: 'item-1',
      user_id: 'user-1',
      store_id: 'store-1',
      store_name: 'Willys',
      ingredient_type_id: 'ing-1',
      ingredient_type_name: 'Pasta',
      store_product_id: 'prod-1',
      store_product_name: 'Garant Pasta Spaghetti',
      external_id: '101233931_ST',
      product_unit: '500g',
      brand: 'Garant',
      image_url: 'https://img.example/pasta.jpg',
      gtin: '07340083443886',
      packages: 2,
      product_price: 19.9,
      price_per_kg: 39.8,
      is_checked: false,
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z'
    })
    expect(item).toMatchObject({
      id: 'item-1',
      storeId: 'store-1',
      storeName: 'Willys',
      ingredientTypeName: 'Pasta',
      storeProductName: 'Garant Pasta Spaghetti',
      productUnit: '500g',
      gtin: '07340083443886',
      packages: 2,
      totalPrice: 39.8,
      isChecked: false
    })
  })

  it('mappar GTIN på store product', () => {
    const product = mapStoreProduct({
      id: 'prod-1',
      store_id: 'store-1',
      external_id: '101233931_ST',
      gtin: '07340083443886',
      name: 'Mjölk',
      price: 17.5,
      unit: '1,5l',
      price_per_kg: 11.67,
      in_stock: true,
      is_available: true
    })
    expect(product.gtin).toBe('07340083443886')
  })
})
