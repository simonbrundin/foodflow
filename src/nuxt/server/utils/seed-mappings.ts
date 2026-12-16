import { execute, query } from './db'
import { randomUUID } from 'crypto'

interface SeedStoreRow {
  id: string
  name: string
}

interface SeedProductRow {
  id: string
  store_id: string
  name: string
  price: number
  price_per_kg: number
}

interface SeedIngredientRow {
  id: string
  name: string
}

export interface MappingRule {
  ingredientNames: string[]
  productIncludes: string
  productExcludes?: string[]
}

interface RuleProduct {
  id: string
  name: string
  price: number
  price_per_kg: number
}

/**
 * Ger första varukorgen rimliga standardmappningar för de vanligaste
 * ingredienserna i de butiker vi har exempelprodukter för. Användarens egna
 * mappningar vinner: seedningen lägger bara till om ingrediensen saknar
 * mappning i butiken.
 */
const MAPPING_RULES: MappingRule[] = [
  { ingredientNames: ['Mjölk'], productIncludes: 'mjölk', productExcludes: ['kokos'] },
  { ingredientNames: ['Ägg'], productIncludes: 'ägg' },
  { ingredientNames: ['Pasta', 'Spaghetti'], productIncludes: 'pasta' },
  { ingredientNames: ['Ris', 'Jasminris'], productIncludes: 'ris' },
  { ingredientNames: ['Tomat'], productIncludes: 'tomater', productExcludes: ['körsbär'] },
  { ingredientNames: ['Körsbärstomater', 'Körsbärstomatmix'], productIncludes: 'körsbärstomater' },
  { ingredientNames: ['Lök'], productIncludes: 'lök', productExcludes: ['vitlök'] },
  { ingredientNames: ['Vitlök'], productIncludes: 'vitlök' },
  { ingredientNames: ['Olivolja'], productIncludes: 'olivolja' },
  { ingredientNames: ['Parmesan'], productIncludes: 'parmesan' },
  { ingredientNames: ['Bacon'], productIncludes: 'bacon' },
  { ingredientNames: ['Smör'], productIncludes: 'smör' },
  { ingredientNames: ['Salt'], productIncludes: 'salt' },
  { ingredientNames: ['Svartpeppar'], productIncludes: 'svartpeppar' },
  { ingredientNames: ['Kyckling', 'Strimlad kycklingbröstfilé', 'Strimlad kycklinglårfilé'], productIncludes: 'kyckling' },
  { ingredientNames: ['Avokado'], productIncludes: 'avokado' },
  { ingredientNames: ['Lime'], productIncludes: 'lime' },
  { ingredientNames: ['Citron'], productIncludes: 'citron' },
  { ingredientNames: ['Koriander'], productIncludes: 'koriander' },
  { ingredientNames: ['Kikärtor'], productIncludes: 'kikärtor' },
  { ingredientNames: ['Tahini'], productIncludes: 'tahini' },
  { ingredientNames: ['Sojasås'], productIncludes: 'sojasås' },
  { ingredientNames: ['Majs'], productIncludes: 'majs' },
  { ingredientNames: ['Röda bönor'], productIncludes: 'röda bönor' },
  { ingredientNames: ['Inlagd ingefära'], productIncludes: 'ingefära' }
]

export function selectProductForRule<T extends RuleProduct>(
  products: T[],
  rule: MappingRule
): T | null {
  const includes = rule.productIncludes.toLowerCase()
  const excludes = (rule.productExcludes ?? []).map(item => item.toLowerCase())

  const candidates = products.filter(product => {
    const name = product.name.toLowerCase()
    return name.includes(includes)
      && !excludes.some(exclude => name.includes(exclude))
  })

  if (candidates.length === 0) return null

  return candidates.reduce((best, candidate) => {
    const bestPrice = best.price_per_kg > 0 ? best.price_per_kg : best.price
    const candidatePrice = candidate.price_per_kg > 0 ? candidate.price_per_kg : candidate.price
    return candidatePrice < bestPrice ? candidate : best
  })
}

export async function seedMappings(): Promise<void> {
  const stores = await query<SeedStoreRow>('SELECT id, name FROM stores')
  const products = await query<SeedProductRow>(
    'SELECT id, store_id, name, price, price_per_kg FROM store_products'
  )
  const ingredients = await query<SeedIngredientRow>(
    'SELECT id, name FROM ingredient_types'
  )

  const ingredientByName = new Map(
    ingredients.map(ingredient => [ingredient.name.toLowerCase(), ingredient.id])
  )

  const now = new Date().toISOString()
  let insertedCount = 0

  for (const store of stores) {
    const storeProducts = products.filter(product => product.store_id === store.id)

    for (const rule of MAPPING_RULES) {
      const product = selectProductForRule(storeProducts, rule)
      if (!product) continue

      for (const ingredientName of rule.ingredientNames) {
        const ingredientTypeId = ingredientByName.get(ingredientName.toLowerCase())
        if (!ingredientTypeId) continue

        const result = await execute(`
          INSERT INTO product_mappings
            (id, ingredient_type_id, store_id, store_product_id, is_default, priority, created_at, updated_at)
          SELECT $1, $2, $3, $4, true, 0, $5, $5
          WHERE NOT EXISTS (
            SELECT 1 FROM product_mappings
            WHERE ingredient_type_id = $2 AND store_id = $3
          )
          ON CONFLICT DO NOTHING
        `, [randomUUID(), ingredientTypeId, store.id, product.id, now])

        if (result.rowCount > 0) insertedCount++
      }
    }
  }

  if (insertedCount > 0) {
    console.log(`  Seeded ${insertedCount} product mappings`)
  }
}
