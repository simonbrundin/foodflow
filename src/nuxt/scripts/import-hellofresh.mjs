#!/usr/bin/env node
/**
 * Importerar recept från HelloFresh Sveriges sitemap till Foodflow.
 *
 *   HF_LIMIT=20 node scripts/import-hellofresh.mjs      # trial
 *   node scripts/import-hellofresh.mjs                  # allt (6174 sidor)
 *
 * Kräver PG* i miljön (samma variabler som appen). Recepten cachas under
 * ~/.cache/foodflow-hf så att en avbruten körning kan återupptas utan att
 * sidorna hämtas igen. Dedupe sker på source_url.
 *
 * Enheter: HelloFresh anger oftast bara en siffra ("250 Broccoli") utan enhet.
 * Vi tolkar >= 20 som gram och mindre som styck, och använder den matchade
 * ingredienstypens default-enhet när den finns.
 */
import { Client } from 'pg'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'

const SITEMAP_URL = 'https://www.hellofresh.se/sitemap_recipe_pages.xml'
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const TAG = 'hello-fresh'
const SOURCE_NAME = 'Hello Fresh'

const CONCURRENCY = Number(process.env.HF_CONCURRENCY || 2)
const LIMIT = Number(process.env.HF_LIMIT || 0)
const REQUEST_DELAY_MS = Number(process.env.HF_DELAY_MS || 250)
const CACHE_DIR = process.env.HF_CACHE_DIR || path.join(os.homedir(), '.cache', 'foodflow-hf')
const DRY_RUN = process.env.HF_DRY === '1'

const UNIT_ALIASES = {
  gram: 'g',
  g: 'g',
  hg: 'hg',
  kilo: 'kg',
  kg: 'kg',
  milliliter: 'ml',
  ml: 'ml',
  cl: 'cl',
  deciliter: 'dl',
  dl: 'dl',
  liter: 'l',
  l: 'l',
  matsked: 'msk',
  msk: 'msk',
  tesked: 'tsk',
  tsk: 'tsk',
  kryddmått: 'krm',
  krm: 'krm',
  styck: 'st',
  stycken: 'st',
  st: 'st',
  paket: 'st',
  pkt: 'st',
  förpackning: 'st',
  förp: 'st',
  burk: 'st',
  burkar: 'st',
  näve: 'st',
  klyfta: 'st',
  klyftor: 'st',
  skiva: 'st',
  skivor: 'st'
}

const FRACTIONS = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875
}

const ENTITIES = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': '\'',
  '&apos;': '\'',
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&ouml;': 'ö',
  '&auml;': 'ä',
  '&aring;': 'å',
  '&Ouml;': 'Ö',
  '&Auml;': 'Ä',
  '&Aring;': 'Å',
  '&eacute;': 'é'
}

const stats = { total: 0, imported: 0, skipped: 0, failed: 0, noRecipe: 0 }

function log(message) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`)
}

function decodeEntities(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&[a-zA-Z]+;/g, match => ENTITIES[match] ?? match)
}

function stripHtml(value) {
  return decodeEntities(String(value).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function parseDuration(value) {
  if (!value) return 0
  const match = String(value).match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/)
  if (!match) return 0
  const days = Number(match[1] || 0)
  const hours = Number(match[2] || 0)
  const minutes = Number(match[3] || 0)
  return days * 24 * 60 + hours * 60 + minutes
}

function normalizeText(value) {
  return decodeEntities(value)
    .replace(/[*_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseIngredient(rawText) {
  let text = normalizeText(rawText)

  // "(steg 5)" är en referens till instruktionssteget, inte en ingrediens
  let notes = ''
  const stepNote = text.match(/\((?:steg|stege)\s*([^)]*)\)/i)
  if (stepNote) {
    notes = stepNote[1].trim()
    text = text.replace(stepNote[0], ' ').replace(/\s+/g, ' ').trim()
  }

  // Unicode-bråk -> decimaltal
  text = text.replace(/[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, char => ` ${FRACTIONS[char]} `).replace(/\s+/g, ' ').trim()

  let amount = 1
  const amountMatch = text.match(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)?)/)
  if (amountMatch) {
    const raw = amountMatch[1].replace(',', '.')
    if (raw.includes('/')) {
      const [num, den] = raw.split('/').map(Number)
      amount = den ? num / den : num
    } else {
      amount = Number(raw)
    }
    text = text.slice(amountMatch[0].length).trim()
  }

  let unit
  const unitMatch = text.match(/^(gram|kilo|kilogram|milliliter|deciliter|centiliter|liter|matsked|tesked|kryddmått|stycken|styck|paket|förpackning|burkar|burk|näve|klyftor|klyfta|skivor|skiva|pkt|förp|hg|kg|g|ml|cl|dl|l|msk|tsk|krm|st)\b\.?/i)
  if (unitMatch) {
    unit = UNIT_ALIASES[unitMatch[1].toLowerCase()] || unitMatch[1].toLowerCase()
    text = text.slice(unitMatch[0].length).trim()
  }

  if (unit === 'cl') {
    // cl finns inte i units-tabellen: räkna om till ml
    amount *= 10
    unit = 'ml'
  }
  if (unit === 'hg') {
    amount *= 100
    unit = 'g'
  }

  let name = text.replace(/^[,;:\s-]+/, '').replace(/\s+/g, ' ').trim()

  // "Salt till panering", "Olja till dressing" osv. är samma ingrediens som
  // basnamnet; suffixet hör hemma i noten, inte i en egen ingredienstyp.
  const tillMatch = name.match(/^(.*?)\s+till\s+(.+)$/i)
  if (tillMatch) {
    name = tillMatch[1].trim()
    notes = [notes, `till ${tillMatch[2].trim()}`].filter(Boolean).join(', ')
  }

  // Ekologisk/Ekologiska är en egenskap, inte en egen ingrediens.
  name = name.replace(/^ekologiska?\s+/i, '').trim()

  // "Fläskkotlett, örtmarinerad" / "Sesamfrön, rostade": det efter kommat är
  // en beredning, inte en del av ingrediensnamnet.
  const commaMatch = name.match(/^(.*?)\s*,\s*(.+)$/)
  if (commaMatch) {
    name = commaMatch[1].trim()
    notes = [notes, commaMatch[2].trim()].filter(Boolean).join(', ')
  }

  if (!name || name.length < 2) return null

  // HelloFresh utelämnar oftast enhet: stora mängder är gram, små är styck
  if (!unit) {
    unit = amount >= 20 ? 'g' : 'st'
  }

  return {
    rawText: String(rawText),
    name,
    amount: Number.isFinite(amount) && amount > 0 ? amount : 1,
    unit,
    notes: notes || undefined
  }
}

function extractJsonLd(html) {
  const blocks = []
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let match
  while ((match = regex.exec(html)) !== null) {
    try {
      const data = JSON.parse(match[1])
      if (Array.isArray(data)) blocks.push(...data)
      else blocks.push(data)
    } catch {
      // ignorera trasig JSON
    }
  }
  return blocks
}

function findRecipe(blocks) {
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue
    if (block['@type'] === 'Recipe') return block
    if (Array.isArray(block['@graph'])) {
      const found = block['@graph'].find(item => item && item['@type'] === 'Recipe')
      if (found) return found
    }
  }
  return null
}

function normalizeInstructions(value) {
  const steps = []
  const walk = (node) => {
    if (!node) return
    if (typeof node === 'string') {
      const text = stripHtml(node)
      if (text) steps.push(text)
      return
    }
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (typeof node === 'object') {
      if (node.itemListElement) walk(node.itemListElement)
      else if (node.text) {
        const text = stripHtml(node.text)
        if (text) steps.push(text)
      }
    }
  }
  walk(value)
  return steps
}

function parseServings(value) {
  if (Array.isArray(value)) value = value[0]
  const match = String(value ?? '').match(/\d+/)
  return match ? Number(match[0]) : 2
}

function parseRecipe(html, url) {
  const recipe = findRecipe(extractJsonLd(html))
  if (!recipe) return null

  const image = Array.isArray(recipe.image) ? recipe.image[0] : recipe.image
  const imageUrl = typeof image === 'string' ? image : image?.url

  const totalMinutes = parseDuration(recipe.totalTime)
  const cookTime = parseDuration(recipe.cookTime) || totalMinutes
  const prepTime = parseDuration(recipe.prepTime)
    || (totalMinutes > 10 ? 10 : 0)

  const ingredients = (recipe.recipeIngredient || [])
    .map(parseIngredient)
    .filter(Boolean)

  return {
    title: stripHtml(recipe.name || 'Untitled'),
    description: stripHtml(recipe.description || ''),
    imageUrl: imageUrl || null,
    sourceUrl: url,
    sourceName: SOURCE_NAME,
    servings: parseServings(recipe.recipeYield),
    difficulty: 'easy',
    prepTime,
    cookTime,
    ingredients,
    instructions: normalizeInstructions(recipe.recipeInstructions),
    tags: [TAG]
  }
}

async function fetchWithRetry(url, attempt = 1) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'sv-SE,sv;q=0.9,en;q=0.5'
      },
      signal: AbortSignal.timeout(60000)
    })
    if (response.status === 429 || response.status >= 500) {
      throw new Error(`HTTP ${response.status}`)
    }
    if (!response.ok) {
      return { error: `HTTP ${response.status}` }
    }
    return { html: await response.text() }
  } catch (error) {
    if (attempt < 3) {
      await sleep(1500 * attempt)
      return fetchWithRetry(url, attempt + 1)
    }
    return { error: error.message }
  }
}

function cacheKey(url) {
  const id = url.match(/-([0-9a-f]{24})$/)?.[1] || Buffer.from(url).toString('hex').slice(0, 32)
  return path.join(CACHE_DIR, `${id}.json`)
}

async function loadCached(url) {
  try {
    return JSON.parse(await fs.readFile(cacheKey(url), 'utf8'))
  } catch {
    return null
  }
}

async function saveCached(url, value) {
  await fs.mkdir(CACHE_DIR, { recursive: true })
  await fs.writeFile(cacheKey(url), JSON.stringify(value))
}

async function fetchSitemap() {
  log('Hämtar sitemap...')
  const response = await fetch(SITEMAP_URL, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(30000)
  })
  if (!response.ok) throw new Error(`Sitemap: HTTP ${response.status}`)

  const xml = await response.text()
  const entries = [...xml.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)]
    .map(([, loc, lastmod]) => ({ url: loc, lastmod }))
    .filter(({ url }) => /\/recipes\/[^/]+-[0-9a-f]{24}$/.test(url))

  // Nyast först: en avbruten/trial-körning tar de aktuella recepten först.
  entries.sort((a, b) => b.lastmod.localeCompare(a.lastmod))

  const seen = new Set()
  return entries.filter(({ url }) => !seen.has(url) && seen.add(url))
}

async function main() {
  // En serialiserad anslutning med återanslutning: en port-forward kan dö
  // mitt i en lång körning, och då ska importern fortsätta i stället för att
  // krascha på ett "Connection terminated unexpectedly".
  let client = null
  let queue = Promise.resolve()

  async function connectDb() {
    client = new Client({
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || 'foodflow',
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD || 'postgres'
    })
    client.on('error', (error) => {
      console.error(`DB-anslutning: ${error.message}`)
      client = null
    })
    await client.connect()
  }

  function isConnectionError(error) {
    return /terminated|ECONNRESET|ECONNREFUSED|not queryable|connection/i.test(error.message)
  }

  function dbQuery(sql, params) {
    const run = queue.then(async () => {
      if (!client) await connectDb()
      try {
        return await client.query(sql, params)
      } catch (error) {
        if (!isConnectionError(error)) throw error

        // Port-forward kan startas om mitt i en körning. Försök igen en stund
        // innan raden räknas som misslyckad.
        let lastError = error
        for (let attempt = 1; attempt <= 10; attempt++) {
          console.error(`DB-fel (${lastError.message}), återansluter (${attempt}/10)...`)
          try { await client?.end() } catch {}
          client = null
          await sleep(2000)
          try {
            await connectDb()
            return await client.query(sql, params)
          } catch (retryError) {
            if (!isConnectionError(retryError)) throw retryError
            lastError = retryError
          }
        }
        throw lastError
      }
    })
    queue = run.then(() => {}, () => {})
    return run
  }

  await connectDb()

  const types = await dbQuery('SELECT id, name, aliases, default_unit_id FROM ingredient_types')
  const typeCache = new Map(
    types.rows.map(row => [row.name.toLowerCase(), {
      id: row.id,
      name: row.name,
      aliases: row.aliases ? JSON.parse(row.aliases) : [],
      defaultUnitId: row.default_unit_id
    }])
  )
  const allTypes = () => [...typeCache.values()]

  function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  function findType(name) {
    const needle = name.toLowerCase()
    let best = null

    const consider = (type, confidence) => {
      if (confidence <= 0) return
      if (!best || confidence > best.confidence
        || (confidence === best.confidence && type.name.length > best.type.name.length)) {
        best = { type, confidence }
      }
    }

    for (const type of allTypes()) {
      const typeName = type.name.toLowerCase()
      if (typeName.length < 3) continue

      if (needle === typeName) {
        consider(type, 1)
        continue
      }

      // Bara början av namnet eller ett helt ord. "saltinnehåll" ska inte
      // matcha "Salt", men "vitlöksklyfta" ska matcha "Vitlök".
      if (needle.startsWith(typeName)) {
        consider(type, 0.85)
      } else if (new RegExp(`(^|[^a-zåäö0-9])${escapeRegex(typeName)}([^a-zåäö0-9]|$)`).test(needle)) {
        consider(type, 0.8)
      }

      for (const alias of type.aliases) {
        const aliasLower = alias.toLowerCase()
        if (aliasLower.length < 3) continue
        if (needle === aliasLower) consider(type, 0.9)
        else if (needle.startsWith(aliasLower)) consider(type, 0.8)
      }
    }

    return best && best.confidence >= 0.8 ? best.type : null
  }

  async function createType(name, unit) {
    const key = name.toLowerCase()
    const existing = typeCache.get(key)
    if (existing) return existing

    const row = await dbQuery(
      `INSERT INTO ingredient_types (name, category, default_unit_id)
       VALUES ($1, 'övrigt', $2)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name, default_unit_id`,
      [name, unit]
    )

    const type = {
      id: row.rows[0].id,
      name: row.rows[0].name,
      aliases: [],
      defaultUnitId: row.rows[0].default_unit_id
    }
    typeCache.set(key, type)
    return type
  }

  async function saveRecipe(recipe) {
    const existing = await dbQuery('SELECT 1 FROM recipes WHERE source_url = $1 LIMIT 1', [recipe.sourceUrl])
    if (existing.rowCount > 0) {
      stats.skipped++
      return
    }

    const ingredients = []
    for (const ingredient of recipe.ingredients) {
      if (!ingredient.name) continue

      const displayName = ingredient.name.charAt(0).toUpperCase() + ingredient.name.slice(1)
      const matched = findType(ingredient.name)
        || await createType(displayName, ingredient.unit)

      const unit = ingredient.unit
        || (['g', 'kg', 'ml', 'dl', 'l', 'msk', 'tsk', 'krm'].includes(matched.defaultUnitId)
          ? matched.defaultUnitId
          : 'st')

      ingredients.push({
        ingredientTypeId: matched.id,
        ingredientTypeName: matched.name,
        amount: ingredient.amount,
        unit,
        notes: ingredient.notes
      })
    }

    if (DRY_RUN) {
      stats.imported++
      return
    }

    await dbQuery(
      `INSERT INTO recipes
        (id, title, description, image_url, prep_time, cook_time, servings,
         difficulty, source_url, source_name, ingredients, instructions, tags,
         created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())`,
      [
        randomUUID(),
        recipe.title,
        recipe.description,
        recipe.imageUrl,
        recipe.prepTime,
        recipe.cookTime,
        recipe.servings,
        recipe.difficulty,
        recipe.sourceUrl,
        recipe.sourceName,
        JSON.stringify(ingredients),
        JSON.stringify(recipe.instructions),
        JSON.stringify(recipe.tags)
      ]
    )
    stats.imported++
  }

  async function processUrl(entry) {
    stats.total++
    if (stats.total % 50 === 0) {
      log(`${stats.total}/${LIMIT || 'alla'}  importerade=${stats.imported} fanns=${stats.skipped} fel=${stats.failed} utan recept=${stats.noRecipe}`)
    }

    let recipe = await loadCached(entry.url)

    // Cachade nätverksfel (timeout/5xx) är inte permanenta - försök igen.
    // Bara "no-recipe" (sidan saknar JSON-LD) är ett bestående svar.
    if (recipe?.error && recipe.error !== 'no-recipe') recipe = null

    if (!recipe) {
      await sleep(REQUEST_DELAY_MS + Math.floor(Math.random() * 150))
      const result = await fetchWithRetry(entry.url)
      if (result.error) {
        stats.failed++
        console.error(`Hämtning misslyckades för ${entry.url}: ${result.error}`)
        return
      }

      recipe = parseRecipe(result.html, entry.url)
      if (!recipe || !recipe.ingredients.length) {
        stats.noRecipe++
        await saveCached(entry.url, { error: 'no-recipe' })
        return
      }

      await saveCached(entry.url, { recipe })
    }

    if (recipe.error) {
      if (recipe.error === 'no-recipe') stats.noRecipe++
      else stats.failed++
      return
    }

    try {
      await saveRecipe(recipe.recipe ?? recipe)
    } catch (error) {
      stats.failed++
      console.error(`Fel för ${entry.url}: ${error.message}`)
    }
  }

  const entries = await fetchSitemap()
  const skip = Number(process.env.HF_SKIP || 0)
  const selected = LIMIT > 0 ? entries.slice(skip, skip + LIMIT) : entries.slice(skip)
  log(`Sitemap: ${entries.length} recept. Kör ${selected.length} (från index ${skip}) med concurrency=${CONCURRENCY}${DRY_RUN ? ' (dry run)' : ''}.`)

  let cursor = 0
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (true) {
      const index = cursor++
      if (index >= selected.length) return
      await processUrl(selected[index])
    }
  })

  await Promise.all(workers)
  if (client) await client.end()

  log(`Klart: total=${stats.total} importerade=${stats.imported} fanns_sedan=${stats.skipped} fel=${stats.failed} utan_recept=${stats.noRecipe}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
