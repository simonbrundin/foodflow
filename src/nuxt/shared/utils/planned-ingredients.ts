/**
 * Samlar unika ingredientTypeId från receptrader (recipes.ingredients är JSONB
 * men kan komma som JSON-sträng från äldre rader). Används för att filtrera
 * produktmappningar till ingredienser som finns i planerade recept.
 */
export function collectPlannedIngredientTypeIds(
  recipeRows: Array<{ ingredients: unknown }>
): string[] {
  const ids = new Set<string>()

  for (const row of recipeRows) {
    let ingredients: unknown = row.ingredients
    if (typeof ingredients === 'string') {
      try {
        ingredients = JSON.parse(ingredients)
      } catch {
        continue
      }
    }
    if (!Array.isArray(ingredients)) continue

    for (const ingredient of ingredients) {
      if (typeof ingredient !== 'object' || ingredient === null) continue
      const ingredientTypeId = (ingredient as { ingredientTypeId?: unknown }).ingredientTypeId
      if (typeof ingredientTypeId === 'string' && ingredientTypeId.trim()) {
        ids.add(ingredientTypeId)
      }
    }
  }

  return [...ids]
}
