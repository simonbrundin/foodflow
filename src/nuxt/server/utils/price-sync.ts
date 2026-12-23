import type { StoreChainId } from '#shared/utils/store-chains'
import { parsePrice } from './store-sync'
import { DEFAULT_ICA_STORE_ID } from './ica-client'

export interface PriceSnapshot {
  price: number
  originalPrice?: number
  pricePerKg?: number
  pricePerLiter?: number
  inStock: boolean
}

export interface PriceLookupInput {
  chainId: StoreChainId
  externalId?: string | null
  priceLookupId?: string | null
}

export interface PriceLookupOptions {
  fetchImpl?: typeof fetch
  icaCookie?: string
  icaStoreId?: string
}

export class IcaWafChallengeError extends Error {
  constructor(message = 'ICA svarade WAF-challenge – ICA-cookie behöver förnyas') {
    super(message)
    this.name = 'IcaWafChallengeError'
  }
}

export interface MatchableProduct {
  name: string
  unit?: string | null
}

type FetchLike = typeof fetch

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const COOP_API_KEY = '3becf0ce306f41a1ae94077c16798187'
const COOP_BASE_URL = 'https://external.api.coop.se/personalization/search/global'
const ICA_BASE_URL = 'https://handlaprivatkund.ica.se'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function parseStructuredAmount(value: unknown): number | undefined {
  if (isRecord(value)) {
    return parsePrice(value.amount)
  }
  return parsePrice(value)
}

function requireLookupId(value: string | undefined, chainLabel: string): string {
  if (!value) {
    throw new Error(`${chainLabel}-produkten saknar produktkod för prisuppslag`)
  }
  return value
}

/**
 * Axfood (/axfood/rest/p/{code}) svarar med samma prisformat som sökningen:
 * priceValue, comparePrice + comparePriceUnit, displayVolume, outOfStock.
 */
export function parseWillysProductPrice(payload: unknown): PriceSnapshot | null {
  if (!isRecord(payload)) return null
  const price = parsePrice(payload.priceValue) ?? parsePrice(payload.price)
  if (price === undefined) return null
  const compare = parsePrice(payload.comparePrice)
  const compareUnit = asString(payload.comparePriceUnit)?.toLowerCase() ?? ''
  const originalPrice = parsePrice(
    payload.originalPrice ?? payload.priceBeforeDiscount ?? payload.ordinaryPrice
  )
  let inStock = payload.online !== false
  if (payload.outOfStock === true) inStock = false
  return {
    price,
    originalPrice,
    pricePerKg: compare ?? price,
    pricePerLiter: compare !== undefined && compareUnit.includes('l') ? compare : undefined,
    inStock
  }
}

export async function fetchAxfoodProductPrice(
  host: string,
  externalId: string,
  fetchImpl: FetchLike = fetch
): Promise<PriceSnapshot> {
  const code = externalId.trim()
  if (!code) throw new Error('Axfood-produkten saknar produktkod för prisuppslag')
  const url = `${host.replace(/\/$/, '')}/axfood/rest/p/${encodeURIComponent(code)}`
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' }
  })
  if (!response.ok) {
    if (response.status === 400) {
      throw new Error('Produkten hittades inte hos Axfood (kontrollera produktkoden)')
    }
    throw new Error(`Axfood svarade ${response.status}`)
  }
  const payload = await response.json()
  const snapshot = parseWillysProductPrice(payload)
  if (!snapshot) throw new Error('Axfood svarade utan pris')
  return snapshot
}

export function parseCoopProductPrice(payload: unknown, externalId?: string): PriceSnapshot | null {
  if (!isRecord(payload) || !isRecord(payload.results)) return null
  const items = payload.results.items
  if (!Array.isArray(items)) return null

  let item: Record<string, unknown> | undefined
  for (const raw of items) {
    if (!isRecord(raw)) continue
    const id = asString(raw.ean) ?? asString(raw.id)
    if (externalId) {
      if (id === externalId) {
        item = raw
        break
      }
      continue
    }
    item = raw
    break
  }
  if (!item) return null

  const sales = isRecord(item.salesPriceData) ? item.salesPriceData : {}
  const price = parsePrice(sales.b2cPrice)
  if (price === undefined) return null
  const comparative = isRecord(item.comparativePriceData) ? item.comparativePriceData : {}
  const compare = parsePrice(comparative.b2cPrice)
  const compareUnit = isRecord(item.comparativePriceUnit)
    ? asString(item.comparativePriceUnit.unit)?.toLowerCase() ?? ''
    : ''
  const originalPrice = isRecord(item.ordinaryPriceData)
    ? parsePrice(item.ordinaryPriceData.b2cPrice)
    : parsePrice(item.ordinaryPrice)
  return {
    price,
    originalPrice,
    pricePerKg: compare ?? price,
    pricePerLiter: compare !== undefined && compareUnit.includes('liter') ? compare : undefined,
    inStock: item.availableOnline !== false
  }
}

export async function fetchCoopProductPrice(
  externalId: string,
  fetchImpl: FetchLike = fetch
): Promise<PriceSnapshot> {
  const ean = externalId.trim()
  if (!ean) throw new Error('Coop-produkten saknar EAN för prisuppslag')
  const params = new URLSearchParams({
    'api-version': 'v1',
    store: '251300',
    groups: 'CUSTOMER_PRIVATE',
    device: 'desktop',
    direct: 'false'
  })
  const headers = new Headers()
  headers.set('Content-Type', 'application/json')
  headers.set('Accept', 'application/json')
  headers.set('Ocp-Apim-Subscription-Key', COOP_API_KEY)
  headers.set('User-Agent', BROWSER_UA)
  const response = await fetchImpl(`${COOP_BASE_URL}?${params.toString()}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: ean, resultsOptions: { skip: 0, take: 3 } })
  })
  if (!response.ok) throw new Error(`Coop svarade ${response.status}`)
  const payload = await response.json()
  const snapshot = parseCoopProductPrice(payload, ean)
  if (!snapshot) throw new Error(`Coop hittade ingen produkt för EAN ${ean}`)
  return snapshot
}

/**
 * ICA Handlas bop-svar innehåller product.price.amount och unitPrice.
 */
export function parseIcaProductPrice(payload: unknown): PriceSnapshot | null {
  if (!isRecord(payload) || !isRecord(payload.product)) return null
  const product = payload.product
  const price = parseStructuredAmount(product.price)
  if (price === undefined) return null

  const unitPrice = isRecord(product.unitPrice) ? product.unitPrice : {}
  const unitAmount = parseStructuredAmount(unitPrice.price ?? unitPrice)
  const unitName = (
    asString(unitPrice.unitName) ?? asString(unitPrice.unit) ?? ''
  ).toUpperCase()
  const inStock = product.available !== false && product.isInCurrentCatalog !== false
  return {
    price,
    pricePerKg: unitAmount ?? price,
    pricePerLiter: unitAmount !== undefined && unitName.includes('LITRE') ? unitAmount : undefined,
    inStock
  }
}

export async function fetchIcaProductPrice(
  retailerProductId: string,
  options: PriceLookupOptions = {}
): Promise<PriceSnapshot> {
  const cookie = options.icaCookie?.trim()
  if (!cookie) {
    throw new Error('ICA saknar session-cookie för prisuppslag')
  }
  const storeId = options.icaStoreId?.trim() || DEFAULT_ICA_STORE_ID
  const url = `${ICA_BASE_URL}/stores/${encodeURIComponent(storeId)}/api/webproductpagews/v5/products/bop?retailerProductId=${encodeURIComponent(retailerProductId)}`
  const response = await (options.fetchImpl ?? fetch)(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json',
      Cookie: cookie,
      Referer: `${ICA_BASE_URL}/stores/${storeId}/`
    }
  })
  if (response.status === 202) {
    throw new IcaWafChallengeError('ICA svarade 202 (WAF-challenge – ICA-cookie behöver förnyas)')
  }
  if (!response.ok) {
    if (response.status === 403 || response.status === 405) {
      const bodyText = await response.text().catch(() => '')
      if (response.status === 405 || /awsWaf|Human Verification|gokuProps/i.test(bodyText)) {
        throw new IcaWafChallengeError(`ICA svarade ${response.status} (WAF-challenge – ICA-cookie behöver förnyas)`)
      }
    }
    throw new Error(`ICA svarade ${response.status}`)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/html')) {
    throw new IcaWafChallengeError('ICA svarade WAF-challenge (HTML)')
  }
  const payload = await response.json()
  const snapshot = parseIcaProductPrice(payload)
  if (!snapshot) throw new Error('ICA svarade utan pris')
  return snapshot
}

export async function lookupProductPrice(
  input: PriceLookupInput,
  options: PriceLookupOptions = {}
): Promise<PriceSnapshot> {
  const lookupId = input.priceLookupId?.trim() || input.externalId?.trim() || undefined
  switch (input.chainId) {
    case 'willys':
      return fetchAxfoodProductPrice('https://www.willys.se', requireLookupId(lookupId, 'Willys'), options.fetchImpl)
    case 'hemkop':
      return fetchAxfoodProductPrice('https://www.hemkop.se', requireLookupId(lookupId, 'Hemköp'), options.fetchImpl)
    case 'coop':
      return fetchCoopProductPrice(requireLookupId(lookupId, 'Coop'), options.fetchImpl)
    case 'ica':
      return fetchIcaProductPrice(requireLookupId(lookupId, 'ICA'), options)
    default:
      throw new Error(`Prisspårning stöds inte för kedjan ${input.chainId}`)
  }
}

export function normalizeProductText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[®™]/g, '')
    .replace(/[^a-z0-9åäö]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

export function normalizeProductUnit(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^a-z0-9.]/g, '')
}

export function scoreProductCandidate(
  source: MatchableProduct,
  candidate: MatchableProduct
): number {
  const sourceName = normalizeProductText(source.name)
  const candidateName = normalizeProductText(candidate.name)
  let score = 0
  if (sourceName && candidateName) {
    if (sourceName === candidateName) {
      score = 0.85
    } else if (sourceName.includes(candidateName) || candidateName.includes(sourceName)) {
      score = 0.65
    } else {
      const sourceTokens = new Set(sourceName.split(' '))
      const candidateTokens = new Set(candidateName.split(' '))
      let intersection = 0
      for (const token of sourceTokens) {
        if (candidateTokens.has(token)) intersection++
      }
      const union = new Set([...sourceTokens, ...candidateTokens]).size
      if (union > 0) score = 0.5 * (intersection / union)
    }
  }
  const sourceUnit = normalizeProductUnit(source.unit)
  const candidateUnit = normalizeProductUnit(candidate.unit)
  if (sourceUnit && candidateUnit) {
    if (sourceUnit === candidateUnit) score += 0.15
    else if (sourceUnit.includes(candidateUnit) || candidateUnit.includes(sourceUnit)) score += 0.05
  }
  return Math.min(1, Math.round(score * 100) / 100)
}

export function rankProductCandidates<T extends MatchableProduct>(
  source: MatchableProduct,
  candidates: T[],
  limit = 5
): Array<{ candidate: T, confidence: number }> {
  return candidates
    .map((candidate, index) => ({
      candidate,
      confidence: scoreProductCandidate(source, candidate),
      index
    }))
    .filter(entry => entry.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence || a.index - b.index)
    .slice(0, limit)
    .map(({ candidate, confidence }) => ({ candidate, confidence }))
}
