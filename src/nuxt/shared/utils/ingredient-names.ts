import type { Recipe } from '#shared/types'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string | undefined | null): boolean {
  return typeof value === 'string' && UUID_RE.test(value)
}

/**
 * Fyller på ingredientTypeName från en id->namn-karta för ingredienser som
 * saknar namn (t.ex. importerade recept där bara UUID:t sparats i jsonb).
 */
export function applyIngredientNames(
  recipes: Recipe[],
  namesById: Map<string, string>
): Recipe[] {
  return recipes.map((recipe) => ({
    ...recipe,
    ingredients: (recipe.ingredients || []).map((ingredient) => {
      if (ingredient.ingredientTypeName) return ingredient
      const name = namesById.get(ingredient.ingredientTypeId)
      return name ? { ...ingredient, ingredientTypeName: name } : ingredient
    })
  }))
}
