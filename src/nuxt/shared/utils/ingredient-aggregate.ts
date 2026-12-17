import { convertUnits, type UnitConversionRule, type UnitConversionUnit } from './unit-conversion'

export interface RecipeIngredientInput {
  ingredientTypeId: string
  amount: number
  unitId?: string
  unit?: string
  notes?: string
}

export interface RecipeWithScale {
  recipeId: string
  servings: number
  recipeServings: number
  ingredients: RecipeIngredientInput[]
}

export interface AggregatedIngredient {
  ingredientTypeId: string
  amount: number
  unit: string
  notes?: string
  sources: Array<{ recipeId: string, amount: number }>
}

/**
 * Aggregerar ingredienser från recepten i en veckoplan. Mängder i olika
 * enheter konverteras till den befintliga radens enhet när en konvertering
 * finns; annars läggs de som separata rader så att inget summeras fel.
 */
export function aggregateIngredients(
  recipes: RecipeWithScale[],
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[]
): Map<string, AggregatedIngredient> {
  const result = new Map<string, AggregatedIngredient>()

  for (const recipe of recipes) {
    const scaleFactor = recipe.recipeServings > 0 ? recipe.servings / recipe.recipeServings : 1

    for (const ing of recipe.ingredients) {
      const scaledAmount = ing.amount * scaleFactor
      const unit = ing.unitId ?? ing.unit ?? 'st'

      const converted = addToConvertibleEntry(
        result,
        ing.ingredientTypeId,
        scaledAmount,
        unit,
        recipe.recipeId,
        units,
        conversions
      )
      if (converted) continue

      const key = result.has(ing.ingredientTypeId)
        ? `${ing.ingredientTypeId}|${unit}`
        : ing.ingredientTypeId

      result.set(key, {
        ingredientTypeId: ing.ingredientTypeId,
        amount: scaledAmount,
        unit,
        notes: ing.notes,
        sources: [{ recipeId: recipe.recipeId, amount: scaledAmount }]
      })
    }
  }

  return result
}

function addToConvertibleEntry(
  entries: Map<string, AggregatedIngredient>,
  ingredientTypeId: string,
  scaledAmount: number,
  unit: string,
  recipeId: string,
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[]
): boolean {
  for (const entry of entries.values()) {
    if (entry.ingredientTypeId !== ingredientTypeId) continue

    const convertedAmount = convertUnits(
      scaledAmount,
      unit,
      entry.unit,
      ingredientTypeId,
      units,
      conversions
    )
    if (convertedAmount === null) continue

    entry.amount += convertedAmount
    entry.sources.push({ recipeId, amount: scaledAmount })
    return true
  }

  return false
}
