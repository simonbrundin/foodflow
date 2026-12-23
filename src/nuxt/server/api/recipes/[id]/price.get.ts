import { query } from '~/server/utils/db'
import { mapRecipe } from '~/server/utils/mappers'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { calculateIngredientPrice } from '#shared/utils/pricing'
import { selectProductForIngredient } from '#shared/utils/product-selection'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const queryParams = getQuery(event)

  const storeId = queryParams.storeId as string | undefined

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Recipe ID is required'
    })
  }

  // Get the recipe
  const recipes = await query(
    'SELECT * FROM recipes WHERE id = $1',
    [id]
  )

  if (!recipes.length) {
    throw createError({
      statusCode: 404,
      message: 'Recipe not found'
    })
  }

  const recipe = mapRecipe(recipes[0] as Record<string, unknown>)
  const userId = (await getOptionalSessionUser(event))?.id ?? null

  // Default till receptets egna portioner; tidigare blev 1 portion standard,
  // vilket gjorde totalPrice till priset för en fjärdedels recept.
  const requestedServings = Number(queryParams.servings) || recipe.servings || 1

  // Get all ingredient type IDs from the recipe. Importer kan lämna kvar
  // ingrediensnamn som id när en ingredienstyp inte matchats - filtrera bort
  // dem innan Postgres uuid-jämförelsen så prisberäkningen inte kraschar.
  const ingredientTypeIds = recipe.ingredients
    .map(ing => ing.ingredientTypeId)
    .filter(id => Boolean(id) && UUID_RE.test(id))

  if (!ingredientTypeIds.length) {
    return {
      totalPrice: 0,
      pricePerServing: 0,
      servings: requestedServings,
      currency: 'kr',
      mapped: 0,
      unmapped: 0,
      hasPrice: false
    }
  }

  // If no storeId provided, find the best store (most mappings)
  let targetStoreId = storeId
  if (!targetStoreId) {
    const storeRanking = await query<{ store_id: string, mapping_count: string }>(`
      SELECT m.store_id, COUNT(DISTINCT m.ingredient_type_id) as mapping_count
      FROM (
        SELECT pm.store_id, pm.ingredient_type_id
        FROM product_mappings pm
        WHERE pm.ingredient_type_id = ANY($1)
        UNION ALL
        SELECT upm.store_id, upm.ingredient_type_id
        FROM user_product_mappings upm
        WHERE upm.user_id = $2 AND upm.ingredient_type_id = ANY($1)
      ) m
      GROUP BY m.store_id
      ORDER BY COUNT(DISTINCT m.ingredient_type_id) DESC
      LIMIT 1
    `, [ingredientTypeIds, userId ?? ''])

    const bestStore = storeRanking[0]
    if (bestStore) {
      targetStoreId = bestStore.store_id
    }
  }

  if (!targetStoreId) {
    return {
      totalPrice: 0,
      pricePerServing: 0,
      servings: requestedServings,
      currency: 'kr',
      mapped: 0,
      unmapped: ingredientTypeIds.length,
      hasPrice: false
    }
  }

  // Get mappings and products for the target store. Personliga mappningar
  // för användaren prioriteras före delade mappningar.
  interface PriceMappingRow {
    id: string
    ingredient_type_id: string
    store_product_id: string
    product_name: string
    product_price: number
    product_unit: string
    product_price_per_kg: number
    product_external_id: string | null
    product_in_stock: boolean
    is_default: boolean
    auto_select_cheapest: boolean
    priority: number
  }

  const sharedMappings = await query<PriceMappingRow>(`
    SELECT 
      pm.id,
      pm.ingredient_type_id,
      pm.store_product_id,
      pm.is_default,
      pm.auto_select_cheapest,
      pm.priority,
      sp.name as product_name,
      sp.price as product_price,
      sp.unit as product_unit,
      sp.price_per_kg as product_price_per_kg,
      sp.external_id as product_external_id,
      sp.in_stock as product_in_stock
    FROM product_mappings pm
    LEFT JOIN store_products sp ON pm.store_product_id = sp.id
    WHERE pm.ingredient_type_id = ANY($1)
      AND pm.store_id = $2
    ORDER BY pm.is_default DESC, pm.priority DESC
  `, [ingredientTypeIds, targetStoreId])

  const personalMappings = userId
    ? await query<PriceMappingRow>(`
        SELECT 
          pm.id,
          pm.ingredient_type_id,
          pm.store_product_id,
          pm.is_default,
          pm.auto_select_cheapest,
          pm.priority,
          sp.name as product_name,
          sp.price as product_price,
          sp.unit as product_unit,
          sp.price_per_kg as product_price_per_kg,
          sp.external_id as product_external_id,
          sp.in_stock as product_in_stock
        FROM user_product_mappings pm
        LEFT JOIN store_products sp ON pm.store_product_id = sp.id
        WHERE pm.ingredient_type_id = ANY($1)
          AND pm.store_id = $2
          AND pm.user_id = $3
        ORDER BY pm.is_default DESC, pm.priority DESC
      `, [ingredientTypeIds, targetStoreId, userId])
    : []

  const personalByIngredient = new Map<string, PriceMappingRow[]>()
  for (const mapping of personalMappings) {
    const list = personalByIngredient.get(mapping.ingredient_type_id) ?? []
    list.push(mapping)
    personalByIngredient.set(mapping.ingredient_type_id, list)
  }
  const sharedByIngredient = new Map<string, PriceMappingRow[]>()
  for (const mapping of sharedMappings) {
    const list = sharedByIngredient.get(mapping.ingredient_type_id) ?? []
    list.push(mapping)
    sharedByIngredient.set(mapping.ingredient_type_id, list)
  }
  const effectiveMappings = (ingredientTypeId: string): PriceMappingRow[] => {
    const personal = personalByIngredient.get(ingredientTypeId)
    if (personal && personal.length > 0) return personal
    return sharedByIngredient.get(ingredientTypeId) ?? []
  }

  // Calculate total price
  let totalPrice = 0
  let mapped = 0
  let unmapped = 0

  for (const ingredient of recipe.ingredients) {
    if (!ingredient.ingredientTypeId) continue
    const quantity = (ingredient.amount || 1) * (requestedServings / recipe.servings)
    const unit = ingredient.unitId || 'st'
    const ingredientMappings = effectiveMappings(ingredient.ingredientTypeId)
    const defaultMapping = ingredientMappings[0]
    let mapping = defaultMapping

    if (defaultMapping && ingredientMappings.some(m => m.auto_select_cheapest) && ingredientMappings.length > 1) {
      const candidates = ingredientMappings
        .filter(m => m.product_price !== null && m.product_price !== undefined && Boolean(m.product_name))
        .map(m => ({
          id: m.store_product_id,
          storeId: targetStoreId!,
          externalId: m.product_external_id ?? undefined,
          name: m.product_name,
          price: Number(m.product_price),
          unit: m.product_unit || 'st',
          pricePerKg: Number(m.product_price_per_kg) || 0,
          inStock: m.product_in_stock !== false
        }))
      const selection = selectProductForIngredient(quantity, unit, candidates, {
        preferredProductId: defaultMapping.store_product_id,
        totalPrice: (qty, qtyUnit, product) => calculateIngredientPrice(qty, qtyUnit, product)
      })
      if (selection) {
        mapping = ingredientMappings.find(m => m.store_product_id === selection.product.id) ?? mapping
      }
    }

    if (mapping && mapping.product_price) {
      const price = calculateIngredientPrice(
        quantity,
        unit,
        {
          id: mapping.store_product_id,
          storeId: targetStoreId!,
          externalId: mapping.product_external_id ?? undefined,
          name: mapping.product_name,
          price: Number(mapping.product_price),
          unit: mapping.product_unit || 'st',
          pricePerKg: Number(mapping.product_price_per_kg) || 0,
          inStock: mapping.product_in_stock !== false
        }
      )

      totalPrice += price
      mapped++
    } else {
      unmapped++
    }
  }

  const pricePerServing = totalPrice / requestedServings

  // Only show price if at least 50% of ingredients are mapped
  const totalIngredients = mapped + unmapped
  const hasPrice = totalIngredients > 0 && (mapped / totalIngredients) >= 0.5

  return {
    totalPrice: Math.round(totalPrice * 100) / 100,
    pricePerServing: Math.round(pricePerServing * 100) / 100,
    servings: requestedServings,
    currency: 'kr',
    mapped,
    unmapped,
    hasPrice,
    storeId: targetStoreId
  }
})
