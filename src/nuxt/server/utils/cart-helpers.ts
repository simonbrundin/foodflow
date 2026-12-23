import { execute, query, queryOne } from './db'
import { calculateCartItemPricing, roundPrice } from '#shared/utils/pricing'
import { mapShoppingCart, mapShoppingCartItem } from './mappers'
import { loadUnitConversionData } from './unit-conversions'
import type { ShoppingCart } from '#shared/types'
import {
  aggregateIngredients,
  type AggregatedIngredient,
  type RecipeIngredientInput,
  type RecipeWithScale
} from '#shared/utils/ingredient-aggregate'

/**
 * Fetch and aggregate ingredients from a week plan. Mängder i olika enheter
 * konverteras när en konverteringsregel finns, annars hålls de isär.
 */
export async function aggregateWeekPlanIngredients(
  weekPlanId: string
): Promise<Map<string, AggregatedIngredient>> {
  const planRecipes = await query<{ recipe_id: string, servings: number }>(
    'SELECT recipe_id, servings FROM week_plan_recipes WHERE week_plan_id = $1 AND leftover_source_id IS NULL',
    [weekPlanId]
  )

  const { units, conversions } = await loadUnitConversionData()
  const recipes: RecipeWithScale[] = []

  for (const pr of planRecipes) {
    const recipe = await queryOne<{ id: string, servings: number, ingredients: unknown }>(
      'SELECT id, servings, ingredients FROM recipes WHERE id = $1',
      [pr.recipe_id]
    )

    if (!recipe) continue

    const ingredients = typeof recipe.ingredients === 'string'
      ? JSON.parse(recipe.ingredients)
      : recipe.ingredients

    recipes.push({
      recipeId: recipe.id,
      servings: Number(pr.servings),
      recipeServings: Number(recipe.servings),
      ingredients: ingredients as RecipeIngredientInput[]
    })
  }

  return aggregateIngredients(recipes, units, conversions)
}

/**
 * Store product with mapped fields
 */
export interface MappedStoreProduct {
  id: string
  storeId: string
  externalId?: string
  name: string
  brand?: string
  category?: string
  price: number
  unit: string
  pricePerKg: number
  imageUrl?: string
  inStock: boolean
}

/**
 * Räkna om varukorgens total från raderna. Anropas efter varje ändring av
 * en rad - annars stannar total_price på det gamla värdet när en rad tas bort.
 */
export async function recalculateCartTotal(cartId: string): Promise<void> {
  await execute(`
    UPDATE shopping_carts
    SET total_price = (
      SELECT COALESCE(SUM(total_price), 0) FROM shopping_cart_items WHERE cart_id = $1
    ), updated_at = NOW()
    WHERE id = $1
  `, [cartId])
}

/**
 * Product mapping with store info
 */
export interface ProductMappingRow {
  id: string
  ingredient_type_id: string
  ingredient_type_name: string
  store_product_id: string
  is_default: boolean
  auto_select_cheapest: boolean
  priority: number
}

/**
 * Get effective product mappings for a store. Personliga mappningar för
 * användaren går före delade mappningar för samma ingrediens.
 */
export async function getStoreMappings(
  storeId: string,
  userId: string | null = null
): Promise<ProductMappingRow[]> {
  const shared = await query<ProductMappingRow>(
    `SELECT pm.id, pm.ingredient_type_id, it.name as ingredient_type_name,
            pm.store_product_id, pm.is_default, pm.auto_select_cheapest, pm.priority
     FROM product_mappings pm
     JOIN ingredient_types it ON pm.ingredient_type_id = it.id
     WHERE pm.store_id = $1
     ORDER BY pm.is_default DESC, pm.priority DESC`,
    [storeId]
  )

  if (!userId) return shared

  const personal = await query<ProductMappingRow>(
    `SELECT pm.id, pm.ingredient_type_id, it.name as ingredient_type_name,
            pm.store_product_id, pm.is_default, pm.auto_select_cheapest, pm.priority
     FROM user_product_mappings pm
     JOIN ingredient_types it ON pm.ingredient_type_id = it.id
     WHERE pm.store_id = $1 AND pm.user_id = $2
     ORDER BY pm.is_default DESC, pm.priority DESC`,
    [storeId, userId]
  )
  const overridden = new Set(personal.map(mapping => mapping.ingredient_type_id))
  return [...personal, ...shared.filter(mapping => !overridden.has(mapping.ingredient_type_id))]
}

/**
 * Get all products for a store
 */
export async function getStoreProducts(storeId: string): Promise<MappedStoreProduct[]> {
  const rows = await query(
    'SELECT * FROM store_products WHERE store_id = $1',
    [storeId]
  )
  return rows.map((r) => {
    const row = r as Record<string, unknown>
    return {
      id: String(row.id),
      storeId: String(row.store_id),
      externalId: row.external_id ? String(row.external_id) : undefined,
      name: String(row.name),
      brand: row.brand ? String(row.brand) : undefined,
      category: row.category ? String(row.category) : undefined,
      price: Number(row.price),
      unit: String(row.unit),
      pricePerKg: Number(row.price_per_kg),
      imageUrl: row.image_url ? String(row.image_url) : undefined,
      inStock: Boolean(row.in_stock)
    }
  })
}

/**
 * Get all ingredient types
 */
export async function getIngredientTypes(): Promise<Array<{
  id: string
  name: string
  category: string
}>> {
  return query('SELECT id, name, category FROM ingredient_types')
}

/**
 * Find mapped product for an ingredient
 */
export function findMappedProduct(
  ingredientTypeId: string,
  mappings: ProductMappingRow[],
  products: MappedStoreProduct[]
): MappedStoreProduct | null {
  const mapping = mappings.find(m => m.ingredient_type_id === ingredientTypeId)
  if (!mapping) return null
  return products.find(p => p.id === mapping.store_product_id) ?? null
}


export async function getCartById(cartId: string, userId: string): Promise<ShoppingCart | null> {
  const cart = await queryOne<Record<string, unknown>>(
    'SELECT * FROM shopping_carts WHERE id = $1 AND user_id = $2',
    [cartId, userId]
  )
  if (!cart) return null

  const store = await queryOne<{ name: string }>(
    'SELECT name FROM stores WHERE id = $1',
    [cart.store_id]
  )

  const items = await query(`
    SELECT sci.*, it.name as ingredient_type_name,
           sp.name as store_product_name, sp.brand, sp.image_url,
           sp.external_id, sp.unit as product_unit,
           sp.price as product_price, sp.price_per_kg
    FROM shopping_cart_items sci
    LEFT JOIN ingredient_types it ON sci.ingredient_type_id = it.id
    LEFT JOIN store_products sp ON sci.store_product_id = sp.id
    WHERE sci.cart_id = $1
    ORDER BY sci.id
  `, [cartId])

  const mappedCart = mapShoppingCart(cart)
  mappedCart.storeName = store?.name
  mappedCart.items = items.map((row) => {
    const record = row as Record<string, unknown>
    const item = mapShoppingCartItem(record)
    const productPrice = Number(record.product_price)
    if (record.product_price !== null && record.product_price !== undefined && Number.isFinite(productPrice)) {
      const { pricePerUnit, totalPrice } = calculateCartItemPricing(item.quantity, item.unit, {
        id: item.storeProductId,
        storeId: mappedCart.storeId,
        externalId: item.externalId,
        name: item.storeProductName,
        brand: item.brand,
        unit: item.productUnit ?? '',
        price: productPrice,
        pricePerKg: Number(record.price_per_kg ?? 0),
        inStock: true
      })
      item.pricePerUnit = pricePerUnit
      item.totalPrice = totalPrice
    }
    return item
  })
  mappedCart.totalPrice = roundPrice(mappedCart.items.reduce((sum, item) => sum + item.totalPrice, 0))
  return mappedCart
}
