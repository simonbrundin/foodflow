import { execute, query, queryOne } from './db'
import { mapShoppingCart, mapShoppingCartItem } from './mappers'
import type { Recipe, RecipeIngredient, ShoppingCart } from '#shared/types'

/**
 * Aggregated ingredient from multiple recipes
 */
export interface AggregatedIngredient {
  ingredientTypeId: string
  amount: number
  unit: string
  notes?: string
  sources: Array<{ recipeId: string, amount: number }>
}

/**
 * Fetch and aggregate ingredients from a week plan
 */
export async function aggregateWeekPlanIngredients(
  weekPlanId: string
): Promise<Map<string, AggregatedIngredient>> {
  const planRecipes = await query<{ recipe_id: string, servings: number }>(
    'SELECT recipe_id, servings FROM week_plan_recipes WHERE week_plan_id = $1',
    [weekPlanId]
  )

  const ingredientMap = new Map<string, AggregatedIngredient>()

  for (const pr of planRecipes) {
    const recipe = await queryOne<Recipe & { ingredients: string }>(
      'SELECT id, servings, ingredients FROM recipes WHERE id = $1',
      [pr.recipe_id]
    )

    if (!recipe) continue

    const ingredients = typeof recipe.ingredients === 'string'
      ? JSON.parse(recipe.ingredients)
      : recipe.ingredients

    const scaleFactor = pr.servings / recipe.servings

    for (const ing of ingredients as RecipeIngredient[]) {
      const scaledAmount = scaleAmount(ing.amount, scaleFactor)

      if (ingredientMap.has(ing.ingredientTypeId)) {
        const existing = ingredientMap.get(ing.ingredientTypeId)!
        existing.amount += scaledAmount
        existing.sources.push({ recipeId: recipe.id, amount: scaledAmount })
      } else {
        ingredientMap.set(ing.ingredientTypeId, {
          ingredientTypeId: ing.ingredientTypeId,
          amount: scaledAmount,
          unit: ing.unitId,
          notes: ing.notes,
          sources: [{ recipeId: recipe.id, amount: scaledAmount }]
        })
      }
    }
  }

  return ingredientMap
}

function scaleAmount(amount: number, factor: number): number {
  return amount * factor
}

/**
 * Store product with mapped fields
 */
export interface MappedStoreProduct {
  id: string
  storeId: string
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
interface ProductMappingRow {
  ingredient_type_id: string
  ingredient_type_name: string
  store_product_id: string
}

/**
 * Get all product mappings for a store
 */
export async function getStoreMappings(
  storeId: string
): Promise<ProductMappingRow[]> {
  return query<ProductMappingRow>(
    `SELECT pm.ingredient_type_id, it.name as ingredient_type_name, pm.store_product_id
     FROM product_mappings pm
     JOIN ingredient_types it ON pm.ingredient_type_id = it.id
     WHERE pm.store_id = $1
     ORDER BY pm.is_default DESC, pm.priority DESC`,
    [storeId]
  )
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


export async function getCartById(cartId: string): Promise<ShoppingCart | null> {
  const cart = await queryOne<Record<string, unknown>>(
    'SELECT * FROM shopping_carts WHERE id = $1',
    [cartId]
  )
  if (!cart) return null

  const store = await queryOne<{ name: string }>(
    'SELECT name FROM stores WHERE id = $1',
    [cart.store_id]
  )

  const items = await query(`
    SELECT sci.*, it.name as ingredient_type_name,
           sp.name as store_product_name, sp.brand
    FROM shopping_cart_items sci
    LEFT JOIN ingredient_types it ON sci.ingredient_type_id = it.id
    LEFT JOIN store_products sp ON sci.store_product_id = sp.id
    WHERE sci.cart_id = $1
    ORDER BY sci.id
  `, [cartId])

  const mappedCart = mapShoppingCart(cart)
  mappedCart.storeName = store?.name
  mappedCart.items = items.map(item => mapShoppingCartItem(item as Record<string, unknown>))
  return mappedCart
}
