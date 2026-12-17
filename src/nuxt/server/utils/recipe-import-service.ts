import { query } from '~/server/utils/db'
import { parseRecipeFromUrl, matchIngredientsToTypes } from '~/server/utils/recipe-parser'
import type { ParsedRecipe } from '#shared/types'

export interface RecipeImportMatches {
  total: number
  matched: number
  highConfidence: number
  matchRate: number
}

export interface RecipeImportResult {
  recipe: ParsedRecipe
  matches: RecipeImportMatches
}

/**
 * Hämtar, parsar och matchar ett recept från en redan URL-validerad länk.
 * Delas av enkel-importen och batch-importen.
 */
export async function parseAndMatchRecipeFromUrl(url: string): Promise<RecipeImportResult> {
  const parsedRecipe = await parseRecipeFromUrl(url)

  const ingredientTypes = await query<Record<string, unknown>>('SELECT * FROM ingredient_types')
  const matches = await matchIngredientsToTypes(
    parsedRecipe.ingredients,
    ingredientTypes.map((row) => {
      return {
        id: String(row.id),
        name: String(row.name),
        aliases: row.aliases ? JSON.parse(String(row.aliases)) : [],
        category: String(row.category)
      }
    })
  )

  let matchedCount = 0
  let highConfidenceCount = 0
  for (const [, match] of matches) {
    matchedCount++
    if (match.confidence > 0.7) {
      highConfidenceCount++
    }
  }

  const matchRate = parsedRecipe.ingredients.length > 0
    ? matchedCount / parsedRecipe.ingredients.length
    : 0
  parsedRecipe.confidence = parsedRecipe.confidence * matchRate

  parsedRecipe.warnings = parsedRecipe.warnings ?? []
  for (const ing of parsedRecipe.ingredients) {
    if (!matches.has(ing.rawText ?? '')) {
      parsedRecipe.warnings.push(`Could not match: ${ing.rawText}`)
    }
  }

  return {
    recipe: parsedRecipe,
    matches: {
      total: parsedRecipe.ingredients.length,
      matched: matchedCount,
      highConfidence: highConfidenceCount,
      matchRate: Math.round(matchRate * 100)
    }
  }
}
