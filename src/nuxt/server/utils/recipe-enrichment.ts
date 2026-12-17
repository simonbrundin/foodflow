import { query } from './db'
import { applyIngredientNames, isUuid } from '#shared/utils/ingredient-names'
import type { Recipe } from '#shared/types'

async function fetchIngredientNames(ids: string[]): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter(id => isUuid(id))))
  if (uniqueIds.length === 0) return new Map()

  const rows = await query<{ id: string, name: string }>(
    'SELECT id, name FROM ingredient_types WHERE id = ANY($1::uuid[])',
    [uniqueIds]
  )

  return new Map(rows.map(row => [String(row.id), String(row.name)]))
}

export async function enrichRecipeIngredientNames(recipe: Recipe): Promise<Recipe> {
  const ids = (recipe.ingredients || []).map(ingredient => ingredient.ingredientTypeId)
  const names = await fetchIngredientNames(ids)
  return applyIngredientNames([recipe], names)[0] ?? recipe
}

export async function enrichRecipesIngredientNames(recipes: Recipe[]): Promise<Recipe[]> {
  const ids = recipes.flatMap(recipe => (recipe.ingredients || []).map(ingredient => ingredient.ingredientTypeId))
  const names = await fetchIngredientNames(ids)
  return applyIngredientNames(recipes, names)
}
