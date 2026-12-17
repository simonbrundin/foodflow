export interface StoreIdentity {
  id: string
}

/**
 * Returnerar konfigurerad standardbutik om den finns bland butikerna,
 * annars första butiken, annars tom sträng.
 */
export function resolveDefaultStoreId(
  stores: StoreIdentity[],
  configuredStoreId?: string | null
): string {
  const configured = configuredStoreId?.trim()
  if (configured && stores.some(store => store.id === configured)) return configured
  return stores[0]?.id ?? ''
}
