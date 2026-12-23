import type { PoolClient } from 'pg'
import type { StoreChainId } from '#shared/utils/store-chains'
import { getClient, query } from './db'
import { solveIcaWafCookie } from './ica-session'
import {
  IcaWafChallengeError,
  lookupProductPrice,
  type PriceLookupOptions,
  type PriceSnapshot
} from './price-sync'

/** Fast nyckel för pg_try_advisory_lock så bara en prisspårningskörning går åt gången. */
const PRICE_SNAPSHOT_LOCK_KEY = 8145723
/** Stödda kedjor för daglig prisspårning (övriga saknar uppslag ännu). */
const SUPPORTED_CHAINS = ['willys', 'hemkop', 'coop', 'ica'] as const
const STOCKHOLM_TZ = 'Europe/Stockholm'

const STOCKHOLM_DATE = new Intl.DateTimeFormat('sv-SE', {
  timeZone: STOCKHOLM_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

export function stockholmDate(now: Date = new Date()): string {
  const parts = STOCKHOLM_DATE.formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export interface TrackedProductRow {
  id: string
  store_id: string
  chain_id: StoreChainId
  external_id: string | null
  price_lookup_id: string | null
  name: string
  unit: string
}

interface UnlinkedProductRow {
  id: string
  external_id: string | null
  price_lookup_id: string | null
  name: string
  unit: string
  price: number
  chain_id: StoreChainId
}

export interface UnlinkedProduct {
  id: string
  externalId: string | null
  priceLookupId: string | null
  name: string
  unit: string
  price: number
  chainId: StoreChainId
}

export interface PriceSnapshotError {
  productId: string
  chainId: string
  name: string
  message: string
}

export interface PriceSnapshotRunResult {
  runId?: string
  skipped: boolean
  status: 'skipped' | 'succeeded' | 'partial' | 'failed'
  productsChecked: number
  productsUpdated: number
  errors: PriceSnapshotError[]
}

type QueryExecutor = Pick<PoolClient, 'query'>

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function loadStoredScrapeCookie(
  executor: QueryExecutor,
  chainId: string
): Promise<string | undefined> {
  const result = await executor.query<{ cookie: string }>(
    'SELECT cookie FROM store_scrape_sessions WHERE chain_id = $1',
    [chainId]
  )
  const cookie = result.rows[0]?.cookie?.trim()
  return cookie || undefined
}

async function saveStoredScrapeCookie(
  executor: QueryExecutor,
  chainId: string,
  cookie: string
): Promise<void> {
  await executor.query(
    `INSERT INTO store_scrape_sessions (chain_id, cookie, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (chain_id) DO UPDATE SET cookie = EXCLUDED.cookie, updated_at = NOW()`,
    [chainId, cookie]
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function recordPriceSnapshot(
  client: QueryExecutor,
  storeProductId: string,
  snapshot: PriceSnapshot,
  capturedOn: string
): Promise<void> {
  await client.query(
    `INSERT INTO product_price_history
       (store_product_id, price, original_price, price_per_kg, price_per_liter, in_stock, captured_on)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (store_product_id, captured_on) DO UPDATE SET
       price = EXCLUDED.price,
       original_price = EXCLUDED.original_price,
       price_per_kg = EXCLUDED.price_per_kg,
       price_per_liter = EXCLUDED.price_per_liter,
       in_stock = EXCLUDED.in_stock`,
    [
      storeProductId,
      snapshot.price,
      snapshot.originalPrice ?? null,
      snapshot.pricePerKg ?? snapshot.price,
      snapshot.pricePerLiter ?? null,
      snapshot.inStock,
      capturedOn
    ]
  )

  await client.query(
    `UPDATE store_products SET
       price = $2,
       original_price = $3,
       price_per_kg = $4,
       price_per_liter = $5,
       in_stock = $6,
       is_available = true,
       last_updated = NOW()
     WHERE id = $1`,
    [
      storeProductId,
      snapshot.price,
      snapshot.originalPrice ?? null,
      snapshot.pricePerKg ?? snapshot.price,
      snapshot.pricePerLiter ?? null,
      snapshot.inStock
    ]
  )
}

/**
 * Produkter som används i minst en mappning (delad eller personlig) och har
 * en produktkod som går att slå upp priset med.
 */
async function listTrackedProducts(client: QueryExecutor): Promise<TrackedProductRow[]> {
  const result = await client.query<TrackedProductRow>(
    `WITH mapped AS (
       SELECT store_product_id AS id FROM product_mappings
       UNION
       SELECT store_product_id AS id FROM user_product_mappings
     )
     SELECT DISTINCT sp.id, sp.store_id, s.chain_id, sp.external_id,
                     sp.price_lookup_id, sp.name, sp.unit
     FROM mapped m
     JOIN store_products sp ON sp.id = m.id
     JOIN stores s ON s.id = sp.store_id
     WHERE s.is_active = true
       AND s.chain_id = ANY($1::text[])
       AND (
         (s.chain_id = 'ica' AND COALESCE(NULLIF(sp.price_lookup_id, ''), '') <> '')
         OR (s.chain_id <> 'ica' AND COALESCE(NULLIF(sp.price_lookup_id, ''), NULLIF(sp.external_id, '')) IS NOT NULL)
       )
     ORDER BY s.chain_id, sp.name`,
    [SUPPORTED_CHAINS]
  )
  return result.rows
}

/**
 * Mappade produkter i en butik som saknar det produkt-id som prisspårningen
 * (eller varukorgspushen) behöver. För ICA krävs både external_id (Handlas
 * productId för varukorgen) och price_lookup_id (retailerProductId för bop).
 */
export async function listUnlinkedProducts(storeId: string): Promise<UnlinkedProduct[]> {
  const rows = await query<UnlinkedProductRow>(
    `WITH mapped AS (
       SELECT store_product_id AS id FROM product_mappings WHERE store_id = $1
       UNION
       SELECT store_product_id AS id FROM user_product_mappings WHERE store_id = $1
     )
     SELECT DISTINCT sp.id, sp.external_id, sp.price_lookup_id, sp.name, sp.unit,
                     sp.price, s.chain_id
     FROM mapped m
     JOIN store_products sp ON sp.id = m.id
     JOIN stores s ON s.id = sp.store_id
     WHERE s.id = $1
       AND (
         (s.chain_id = 'ica' AND (
           COALESCE(NULLIF(sp.external_id, ''), '') = ''
           OR COALESCE(NULLIF(sp.price_lookup_id, ''), '') = ''
         ))
         OR (s.chain_id <> 'ica' AND COALESCE(NULLIF(sp.price_lookup_id, ''), NULLIF(sp.external_id, '')) IS NULL)
       )
     ORDER BY sp.name`,
    [storeId]
  )
  return rows.map(row => ({
    id: row.id,
    externalId: row.external_id,
    priceLookupId: row.price_lookup_id,
    name: row.name,
    unit: row.unit,
    price: Number(row.price),
    chainId: row.chain_id
  }))
}

export interface CapturePriceSnapshotsOptions extends PriceLookupOptions {
  now?: Date
  delayMs?: number
  /** Override för tester; default startar stealth-Chromium och löser WAF. */
  refreshIcaCookie?: (storeId?: string, probeRetailerProductId?: string) => Promise<string>
}

/**
 * Tar dagens prissnapshot för alla spårade produkter. Använder en Postgres
 * advisory lock så att flera api-repliker (eller manuell trigger + cron) inte
 * kör samtidigt. Varje produkts fel fångas och sparas i price_scrape_runs.
 */
export async function capturePriceSnapshots(
  options: CapturePriceSnapshotsOptions = {}
): Promise<PriceSnapshotRunResult> {
  const now = options.now ?? new Date()
  const capturedOn = stockholmDate(now)
  const delayMs = options.delayMs ?? 150
  const refreshIcaCookie = options.refreshIcaCookie
    ?? ((storeId?: string, probeRetailerProductId?: string) =>
      solveIcaWafCookie({ storeId, probeRetailerProductId }))
  let icaCookie = options.icaCookie ?? process.env.ICA_WAF_COOKIE ?? process.env.ICA_COOKIE
  let icaCookieRefreshError: Error | null = null
  let lookedUpOptions: PriceLookupOptions = {
    fetchImpl: options.fetchImpl,
    icaCookie,
    icaStoreId: options.icaStoreId
  }

  let client: PoolClient | null = null
  let locked = false
  let productsChecked = 0
  let productsUpdated = 0
  const errors: PriceSnapshotError[] = []

  try {
    client = await getClient()
    const lockResult = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [PRICE_SNAPSHOT_LOCK_KEY]
    )
    if (!lockResult.rows[0]?.locked) {
      return {
        skipped: true,
        status: 'skipped',
        productsChecked: 0,
        productsUpdated: 0,
        errors: []
      }
    }
    locked = true

    const runResult = await client.query<{ id: string }>(
      `INSERT INTO price_scrape_runs (status) VALUES ('running') RETURNING id`
    )
    const runId = runResult.rows[0]?.id
    if (!runId) throw new Error('Kunde inte skapa price_scrape_runs-rad')

    try {
      if (!icaCookie) {
        icaCookie = await loadStoredScrapeCookie(client, 'ica')
        lookedUpOptions = { ...lookedUpOptions, icaCookie }
      }

      const ensureIcaCookie = async (
        forceRefresh: boolean,
        probeRetailerProductId?: string
      ): Promise<string> => {
        if (!forceRefresh && icaCookie && !icaCookieRefreshError) return icaCookie
        if (icaCookieRefreshError) throw icaCookieRefreshError
        try {
          const fresh = (await refreshIcaCookie(options.icaStoreId, probeRetailerProductId)).trim()
          if (!fresh) throw new Error('ICA-cookie-refresh gav tom cookie')
          icaCookie = fresh
          lookedUpOptions = { ...lookedUpOptions, icaCookie: fresh }
          await saveStoredScrapeCookie(client as PoolClient, 'ica', fresh)
          return fresh
        } catch (error) {
          icaCookieRefreshError = error instanceof Error ? error : new Error(String(error))
          throw icaCookieRefreshError
        }
      }

      const products = await listTrackedProducts(client)
      for (const product of products) {
        productsChecked++
        try {
          const lookupInput = {
            chainId: product.chain_id,
            externalId: product.external_id,
            priceLookupId: product.price_lookup_id
          }
          const probeId = product.price_lookup_id ?? product.external_id ?? undefined
          if (product.chain_id === 'ica') {
            await ensureIcaCookie(false, probeId)
          }
          let snapshot: PriceSnapshot
          try {
            snapshot = await lookupProductPrice(lookupInput, lookedUpOptions)
          } catch (lookupError) {
            if (product.chain_id !== 'ica' || !(lookupError instanceof IcaWafChallengeError)) {
              throw lookupError
            }
            await ensureIcaCookie(true, probeId)
            snapshot = await lookupProductPrice(lookupInput, lookedUpOptions)
          }
          await recordPriceSnapshot(client, product.id, snapshot, capturedOn)
          productsUpdated++
        } catch (error) {
          errors.push({
            productId: product.id,
            chainId: product.chain_id,
            name: product.name,
            message: errorMessage(error)
          })
        }
        if (delayMs > 0) await sleep(delayMs)
      }

      let status: PriceSnapshotRunResult['status'] = 'succeeded'
      if (errors.length > 0) {
        status = productsUpdated > 0 ? 'partial' : 'failed'
      }
      await client.query(
        `UPDATE price_scrape_runs SET
           finished_at = NOW(),
           status = $2,
           products_checked = $3,
           products_updated = $4,
           errors = $5::jsonb,
           error_message = $6
         WHERE id = $1`,
        [
          runId,
          status,
          productsChecked,
          productsUpdated,
          JSON.stringify(errors),
          errors.length > 0 ? `${errors.length} produkter misslyckades` : null
        ]
      )
      return { runId, skipped: false, status, productsChecked, productsUpdated, errors }
    } catch (runError) {
      await client.query(
        `UPDATE price_scrape_runs SET
           finished_at = NOW(),
           status = 'failed',
           products_checked = $2,
           products_updated = $3,
           errors = $4::jsonb,
           error_message = $5
         WHERE id = $1`,
        [
          runId,
          productsChecked,
          productsUpdated,
          JSON.stringify(errors),
          errorMessage(runError)
        ]
      ).catch(() => {})
      throw runError
    }
  } finally {
    if (client) {
      if (locked) {
        await client.query('SELECT pg_advisory_unlock($1)', [PRICE_SNAPSHOT_LOCK_KEY]).catch(() => {})
      }
      client.release()
    }
  }
}

/**
 * Kör bara om det inte redan finns en lyckad/partiell körning i dag
 * (Europe/Stockholm). En misslyckad körning får försöka igen tidigast efter
 * en timme och högst tre gånger per dag.
 */
export async function runScheduledSnapshotIfDue(
  now: Date = new Date()
): Promise<PriceSnapshotRunResult | null> {
  const recent = await query<{ started_at: string | Date, status: string }>(
    `SELECT started_at, status FROM price_scrape_runs ORDER BY started_at DESC LIMIT 5`
  )
  const today = stockholmDate(now)
  const nowMs = now.getTime()
  const todaysRuns = recent.filter(run => stockholmDate(new Date(run.started_at)) === today)

  if (todaysRuns.length > 0) {
    const done = todaysRuns.some((run) => {
      if (run.status === 'succeeded' || run.status === 'partial') return true
      if (run.status !== 'running') return false
      const startedAt = new Date(run.started_at).getTime()
      return Number.isFinite(startedAt) && nowMs - startedAt < 60 * 60 * 1000
    })
    if (done) return null
    if (todaysRuns.length >= 3) return null
    const lastRunMs = new Date(recent[0]?.started_at ?? 0).getTime()
    if (Number.isFinite(lastRunMs) && nowMs - lastRunMs < 60 * 60 * 1000) return null
  }

  return capturePriceSnapshots({ now })
}
