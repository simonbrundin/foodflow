import { createError, defineEventHandler, readBody } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import {
  getIngredientTypes,
  getStoreMappings,
  getStoreProducts,
  type MappedStoreProduct,
  type ProductMappingRow
} from '~/server/utils/cart-helpers'
import { requireSessionUser } from '~/server/utils/authz'
import { calculateCartItemPricing } from '#shared/utils/pricing'
import { selectProductForIngredient } from '#shared/utils/product-selection'
import {
  aggregateIngredients,
  type AggregatedIngredient,
  type RecipeIngredientInput,
  type RecipeWithScale
} from '#shared/utils/ingredient-aggregate'
import type { UnitConversionRule, UnitConversionUnit } from '#shared/utils/unit-conversion'
import { isValidOrderStartDay } from '#shared/utils/order-window'
import { loadUnitConversionData } from '~/server/utils/unit-conversions'

interface GeneratedCartResult {
  success: boolean
  mappedIngredients: MappedIngredient[]
  unmappedIngredients: UnmappedIngredient[]
  summary: CartSummary
}

interface MappedIngredient {
  ingredientTypeId: string
  ingredientTypeName: string
  category: string
  amount: number
  unit: string
  notes?: string
  storeProductId: string
  storeProductName: string
  brand?: string
  price: number
  totalPrice: number
  sources: Array<{ recipeId: string, amount: number }>
}

interface UnmappedIngredient {
  ingredientTypeId: string
  ingredientTypeName: string
  category: string
  amount: number
  unit: string
  notes?: string
  sources: Array<{ recipeId: string, amount: number }>
}

interface CartSummary {
  storeId: string
  storeName: string
  totalMapped: number
  totalUnmapped: number
  estimatedPrice: number
  weekPlanId: string
  weekPlanName: string
  fromDayOfWeek: number | null
}

interface WeekPlanRecipeRow {
  recipe_id: string
  servings: number
}

interface RecipeRow {
  id: string
  servings: number
  ingredients: unknown
}

export default defineEventHandler(async (event): Promise<GeneratedCartResult> => {
  const body = await readBody(event)
  const { weekPlanId, storeId } = body

  validateRequest(weekPlanId, storeId)
  const user = await requireSessionUser(event)
  const fromDayOfWeek = normalizeFromDayOfWeek(body?.fromDayOfWeek)

  const weekPlan = await fetchWeekPlan(weekPlanId, user.id)
  const store = await fetchStore(storeId)
  const unitsAndConversions = await loadUnitConversionData()
  const weekPlanIngredients = await fetchWeekPlanIngredients(
    weekPlanId,
    unitsAndConversions.units,
    unitsAndConversions.conversions,
    fromDayOfWeek
  )

  const mappings = await getStoreMappings(storeId, user.id)
  const products = await getStoreProducts(storeId)
  const ingredientTypes = await getIngredientTypes()

  return buildCartResponse(
    weekPlanIngredients,
    mappings,
    products,
    ingredientTypes,
    weekPlan,
    store,
    fromDayOfWeek
  )
})

function normalizeFromDayOfWeek(value: unknown): number | null {
  if (value === undefined || value === null) return null
  if (!isValidOrderStartDay(value)) {
    throw createError({
      statusCode: 400,
      message: 'fromDayOfWeek must be an integer between 0 and 6'
    })
  }
  return value
}

function validateRequest(weekPlanId: unknown, storeId: unknown): void {
  if (!weekPlanId || !storeId) {
    throw createError({
      statusCode: 400,
      message: 'weekPlanId and storeId are required'
    })
  }
}

async function fetchWeekPlan(weekPlanId: unknown, userId: string) {
  const weekPlan = await queryOne(
    'SELECT * FROM week_plans WHERE id = $1 AND user_id = $2',
    [weekPlanId, userId]
  )

  if (!weekPlan) {
    throw createError({ statusCode: 404, message: 'Week plan not found' })
  }

  return weekPlan as Record<string, unknown>
}

async function fetchStore(storeId: unknown) {
  const store = await queryOne(
    'SELECT * FROM stores WHERE id = $1',
    [storeId]
  )

  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }

  return store as Record<string, unknown>
}

async function fetchWeekPlanIngredients(
  weekPlanId: unknown,
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[],
  fromDayOfWeek: number | null
) {
  // Rester lagas redan en gång och hoppas över. fromDayOfWeek gör att man kan
  // beställa vilken veckodag som helst utan att handla för passerade dagar;
  // oplanerade recept (utan dag) ingår alltid.
  const planRecipes = await query<WeekPlanRecipeRow>(
    `SELECT recipe_id, servings FROM week_plan_recipes
     WHERE week_plan_id = $1 AND leftover_source_id IS NULL
       AND ($2::integer IS NULL OR day_of_week IS NULL OR day_of_week >= $2)`,
    [weekPlanId, fromDayOfWeek]
  )

  const recipes: RecipeWithScale[] = []
  for (const pr of planRecipes) {
    const recipe = await queryOne<RecipeRow>(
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

function buildCartResponse(
  ingredientMap: Map<string, AggregatedIngredient>,
  mappings: ProductMappingRow[],
  products: MappedStoreProduct[],
  ingredientTypes: Array<{ id: string, name: string, category: string }>,
  weekPlan: Record<string, unknown>,
  store: Record<string, unknown>,
  fromDayOfWeek: number | null
): GeneratedCartResult {
  const mappedIngredients: MappedIngredient[] = []
  const unmappedIngredients: UnmappedIngredient[] = []
  let totalPrice = 0

  for (const { ingredientTypeId, amount, unit, notes, sources } of ingredientMap.values()) {
    const ingType = ingredientTypes.find(i => i.id === ingredientTypeId)
    const ingredientMappings = mappings.filter(m => m.ingredient_type_id === ingredientTypeId)
    const mapping = ingredientMappings[0]

    if (mapping) {
      const candidateProducts = new Map<string, MappedStoreProduct>()
      for (const candidate of ingredientMappings) {
        const product = products.find(p => p.id === candidate.store_product_id)
        if (product) candidateProducts.set(product.id, product)
      }
      const defaultProduct = products.find(p => p.id === mapping.store_product_id)
        ?? candidateProducts.values().next().value
      let product = defaultProduct

      if (product) {
        if (candidateProducts.size > 1 && ingredientMappings.some(m => m.auto_select_cheapest)) {
          const candidates = [...candidateProducts.values()]
          const selection = selectProductForIngredient(
            amount,
            unit,
            candidates.map(item => ({
              id: item.id,
              storeId: item.storeId,
              externalId: item.externalId,
              name: item.name,
              brand: item.brand,
              unit: item.unit,
              price: item.price,
              pricePerKg: item.pricePerKg,
              inStock: item.inStock
            })),
            { preferredProductId: defaultProduct?.id ?? mapping.store_product_id }
          )
          if (selection) {
            product = candidates.find(item => item.id === selection.product.id) ?? product
          }
        }

        if (product) {
          const { totalPrice: roundedTotal } = calculateCartItemPricing(
            amount,
            unit,
            {
              id: product.id,
              storeId: product.storeId,
              externalId: product.externalId,
              name: product.name,
              brand: product.brand,
              unit: product.unit,
              price: product.price,
              pricePerKg: product.pricePerKg,
              inStock: true
            }
          )

          mappedIngredients.push({
            ingredientTypeId,
            ingredientTypeName: ingType?.name ?? mapping.ingredient_type_name,
            category: ingType?.category ?? '',
            amount,
            unit,
            notes,
            storeProductId: product.id,
            storeProductName: product.name,
            brand: product.brand,
            price: product.price,
            totalPrice: roundedTotal,
            sources
          })

          totalPrice += roundedTotal
        }
      }
    } else {
      unmappedIngredients.push({
        ingredientTypeId,
        ingredientTypeName: ingType?.name ?? ingredientTypeId,
        category: ingType?.category ?? '',
        amount,
        unit,
        notes,
        sources
      })
    }
  }

  return {
    success: true,
    mappedIngredients,
    unmappedIngredients,
    summary: {
      storeId: String(store.id),
      storeName: String(store.name),
      totalMapped: mappedIngredients.length,
      totalUnmapped: unmappedIngredients.length,
      estimatedPrice: Math.round(totalPrice * 100) / 100,
      weekPlanId: String(weekPlan.id),
      weekPlanName: String(weekPlan.name),
      fromDayOfWeek
    }
  }
}
