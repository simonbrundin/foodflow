import type { StoreChainId } from '#shared/utils/store-chains'
import { normalizeGtin, extractGtinFromText } from '#shared/utils/gtin'
import { DEFAULT_ICA_STORE_ID } from './ica-client'

export interface SyncedProduct {
  externalId?: string
  priceLookupId?: string
  gtin?: string
  name: string
  brand?: string
  category?: string
  price: number
  unit: string
  pricePerKg?: number
  pricePerLiter?: number
  imageUrl?: string
  productUrl?: string
  inStock: boolean
}

type FetchLike = typeof fetch
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * Plocka fram en normaliserad GTIN ur ett butikssvar. Föredrar explicita
 * fält och faller tillbaka på bild-URL:en (Axfood lägger EAN i filnamnet).
 */
function extractProductGtin(raw: Record<string, unknown>, imageUrl?: string): string | undefined {
  for (const value of [raw.gtin, raw.ean, raw.barcode]) {
    const str = asString(value)
    if (!str) continue
    const normalized = normalizeGtin(str)
    if (normalized) return normalized
  }
  return extractGtinFromText(imageUrl) ?? undefined
}

export function parsePrice(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(',', '.').replace(/[^0-9.-]/g, '')
  if (!cleaned) return undefined
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function parseWillysProducts(payload: unknown, limit = 50): SyncedProduct[] {
  if (!isRecord(payload)) return []
  const results = payload.results
  if (!Array.isArray(results)) return []
  const products: SyncedProduct[] = []
  for (const raw of results) {
    if (!isRecord(raw)) continue
    const name = asString(raw.name)
    const price = parsePrice(raw.priceValue ?? raw.price)
    if (!name || price === undefined) continue
    const compare = parsePrice(raw.comparePrice)
    const compareUnit = asString(raw.comparePriceUnit)?.toLowerCase() ?? ''
    const unit = asString(raw.displayVolume) ?? asString(raw.priceUnit) ?? ''
    const image = isRecord(raw.image) ? asString(raw.image.url) : undefined
    let inStock = raw.online !== false
    if (raw.outOfStock === true) inStock = false
    const product: SyncedProduct = {
      externalId: asString(raw.code),
      gtin: extractProductGtin(raw, image),
      name,
      brand: asString(raw.manufacturer),
      category: asString(payload.categoryName),
      price,
      unit,
      imageUrl: image,
      inStock,
      pricePerKg: compare
    }
    if (compare !== undefined && compareUnit.includes('l')) {
      product.pricePerLiter = compare
    }
    products.push(product)
    if (products.length >= limit) break
  }
  return products
}

function formatCoopUnit(size: number | undefined, unit: string): string {
  if (size === undefined) return unit.toLowerCase()
  const lower = unit.toLowerCase()
  if (lower.includes('milliliter')) {
    if (size >= 1000) return `${size / 1000} l`
    return `${size} ml`
  }
  if (lower.includes('liter')) return `${size} l`
  if (lower.includes('kilogram')) return `${size} kg`
  if (lower.includes('gram')) return `${size} g`
  if (lower.includes('styck')) return `${size} st`
  return `${size} ${lower}`.trim()
}

export function parseCoopProducts(payload: unknown, limit = 50): SyncedProduct[] {
  if (!isRecord(payload) || !isRecord(payload.results)) return []
  const items = payload.results.items
  if (!Array.isArray(items)) return []
  const products: SyncedProduct[] = []
  for (const raw of items) {
    if (!isRecord(raw)) continue
    const name = asString(raw.name)
    if (!name) continue
    const sales = isRecord(raw.salesPriceData) ? raw.salesPriceData : {}
    const price = parsePrice(sales.b2cPrice)
    if (price === undefined) continue
    const comparative = isRecord(raw.comparativePriceData) ? raw.comparativePriceData : {}
    const compare = parsePrice(comparative.b2cPrice)
    const compareUnit = isRecord(raw.comparativePriceUnit) ? asString(raw.comparativePriceUnit.unit) ?? '' : ''
    const size = typeof raw.packageSize === 'number' ? raw.packageSize : undefined
    const packageUnit = asString(raw.packageSizeUnit) ?? ''
    const categories = Array.isArray(raw.navCategories) ? raw.navCategories : []
    let category: string | undefined
    const first = categories[0]
    if (isRecord(first)) category = asString(first.name)
    const ean = asString(raw.ean)
    const id = asString(raw.id)
    const externalId = ean ?? id
    const imageUrl = asString(raw.imageUrl)
    const product: SyncedProduct = {
      externalId,
      gtin: extractProductGtin(raw, imageUrl),
      name,
      brand: asString(raw.manufacturerName),
      category,
      price,
      unit: formatCoopUnit(size, packageUnit),
      imageUrl,
      productUrl: externalId ? `https://www.coop.se/handla/varor/produkt-${externalId}/` : undefined,
      inStock: raw.availableOnline !== false,
      pricePerKg: compare
    }
    if (compare !== undefined && compareUnit.toLowerCase().includes('liter')) {
      product.pricePerLiter = compare
    }
    products.push(product)
    if (products.length >= limit) break
  }
  return products
}

function parseStructuredPrice(value: unknown): number | undefined {
  if (isRecord(value)) {
    return parsePrice(value.value ?? value.price ?? value.amount)
  }
  return parsePrice(value)
}

export function parseIcaProducts(payload: unknown, limit = 50): SyncedProduct[] {
  if (!isRecord(payload) || !Array.isArray(payload.productGroups)) return []
  const products: SyncedProduct[] = []
  for (const group of payload.productGroups) {
    if (!isRecord(group) || !Array.isArray(group.decoratedProducts)) continue
    for (const raw of group.decoratedProducts) {
      if (!isRecord(raw)) continue
      const name = asString(raw.name) ?? asString(raw.title)
      const price = parseStructuredPrice(raw.price)
      if (!name || price === undefined) continue
      const unitPrice = parseStructuredPrice(raw.unitPrice)
      const image = isRecord(raw.image) ? asString(raw.image.url) : asString(raw.imageUrl)
      const productId = asString(raw.productId)
      const retailerProductId = asString(raw.retailerProductId)
      const externalId = productId ?? retailerProductId ?? asString(raw.id)
      const product: SyncedProduct = {
        externalId,
        // Handla-varukorgen kräver productId (UUID) i external_id, men
        // produktdetaljer/pris slås upp med retailerProductId.
        priceLookupId: retailerProductId,
        gtin: extractProductGtin(raw, image),
        name,
        brand: asString(raw.brand) ?? asString(raw.brandName),
        category: asString(raw.category),
        price,
        unit: asString(raw.packSizeDescription) ?? asString(raw.packSize) ?? '',
        imageUrl: image,
        productUrl: asString(raw.url),
        inStock: raw.inStock !== false,
        pricePerKg: unitPrice
      }
      products.push(product)
      if (products.length >= limit) break
    }
  }
  return products
}

export async function fetchAxfoodProducts(
  host: string,
  query: string,
  limit: number,
  fetchImpl: FetchLike = fetch
): Promise<SyncedProduct[]> {
  const url = new URL(`${host}/search`)
  url.searchParams.set('q', query)
  url.searchParams.set('size', String(limit))
  const response = await fetchImpl(url.toString(), {
    headers: { "User-Agent": BROWSER_UA, "Accept": "application/json" }
  })
  if (!response.ok) throw new Error(`Axfood svarade ${response.status}`)
  const payload = await response.json()
  return parseWillysProducts(payload, limit)
}

export async function fetchCoopProducts(
  query: string,
  limit: number,
  fetchImpl: FetchLike = fetch
): Promise<SyncedProduct[]> {
  const params = new URLSearchParams({
    'api-version': 'v1',
    store: '251300',
    groups: 'CUSTOMER_PRIVATE',
    device: 'desktop',
    direct: 'false'
  })
  const url = `https://external.api.coop.se/personalization/search/global?${params.toString()}`
  const headers = new Headers()
  headers.set('Content-Type', 'application/json')
  headers.set('Ocp-Apim-Subscription-Key', '3becf0ce306f41a1ae94077c16798187')
  headers.set('User-Agent', BROWSER_UA)
  const body = JSON.stringify({ query, resultsOptions: { skip: 0, take: limit } })
  const init: RequestInit = { method: 'POST', headers, body }
  const response = await fetchImpl(url, init)
  if (!response.ok) throw new Error(`Coop svarade ${response.status}`)
  const payload = await response.json()
  return parseCoopProducts(payload, limit)
}

export async function fetchIcaProducts(
  query: string,
  limit: number,
  fetchImpl: FetchLike = fetch
): Promise<SyncedProduct[]> {
  const params = new URLSearchParams({ q: query, tag: 'web', maxPageSize: String(limit) })
  const url = `https://handlaprivatkund.ica.se/stores/${DEFAULT_ICA_STORE_ID}/api/webproductpagews/v6/product-pages/search?${params.toString()}`
  const headers = new Headers()
  headers.set('Accept', 'application/json')
  headers.set('User-Agent', BROWSER_UA)
  const init: RequestInit = { headers }
  const response = await fetchImpl(url, init)
  if (!response.ok) throw new Error(`ICA svarade ${response.status}`)
  const payload = await response.json()
  const products = parseIcaProducts(payload, limit)
  if (products.length === 0) {
    throw new Error('ICA svarade utan produkter (kan vara bot-skydd)')
  }
  return products
}

export async function searchStoreProducts(
  chainId: StoreChainId,
  query: string,
  limit: number,
  fetchImpl: FetchLike = fetch
): Promise<SyncedProduct[]> {
  if (chainId === 'willys') return fetchAxfoodProducts('https://www.willys.se', query, limit, fetchImpl)
  if (chainId === 'hemkop') return fetchAxfoodProducts('https://www.hemkop.se', query, limit, fetchImpl)
  if (chainId === 'coop') return fetchCoopProducts(query, limit, fetchImpl)
  if (chainId === 'ica') return fetchIcaProducts(query, limit, fetchImpl)
  throw new Error(`Synkronisering stöds inte för kedjan ${chainId}`)
}
