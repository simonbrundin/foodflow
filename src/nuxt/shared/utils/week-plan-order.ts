export interface PositionedWeekPlanRecipe {
  id: string
  dayOfWeek?: number
  mealType?: string
  position?: number
}

export interface WeekPlanRecipeMoveTarget {
  dayOfWeek?: number | null
  mealType?: string | null
  position?: number
}

function isSameBucket(
  recipe: PositionedWeekPlanRecipe,
  dayOfWeek: number | null,
  mealType: string | null
): boolean {
  return (recipe.dayOfWeek ?? null) === dayOfWeek
    && (recipe.mealType ?? null) === mealType
}

export function compareWeekPlanPosition(
  a: PositionedWeekPlanRecipe,
  b: PositionedWeekPlanRecipe
): number {
  const diff = (a.position ?? 0) - (b.position ?? 0)
  if (diff !== 0) return diff
  return a.id.localeCompare(b.id)
}

/** Recepten i en dag/måltid, sorterade i sin sparade ordning. */
export function getBucketRecipes<T extends PositionedWeekPlanRecipe>(
  recipes: T[],
  dayOfWeek: number | null,
  mealType: string | null
): T[] {
  return recipes
    .filter(recipe => isSameBucket(recipe, dayOfWeek, mealType))
    .sort(compareWeekPlanPosition)
}

function renumber<T extends PositionedWeekPlanRecipe>(bucket: T[]): T[] {
  return bucket.map((recipe, index) => ({ ...recipe, position: index }))
}

/**
 * Flyttar ett recept till en ny dag/måltid och/eller ny position och
 * normaliserar positionerna i både käll- och mål-bucketen till 0..n-1.
 * Om target.dayOfWeek/mealType utelämnas behålls nuvarande värde. Om position
 * utelämnas behålls positionen inom samma bucket, annars läggs receptet sist.
 */
export function moveWeekPlanRecipe<T extends PositionedWeekPlanRecipe>(
  recipes: T[],
  entryId: string,
  target: WeekPlanRecipeMoveTarget
): T[] {
  const entry = recipes.find(recipe => recipe.id === entryId)
  if (!entry) return recipes

  const sourceDay = entry.dayOfWeek ?? null
  const sourceMeal = entry.mealType ?? null
  let targetDay: number | null
  if (target.dayOfWeek === undefined) {
    targetDay = sourceDay
  } else {
    targetDay = target.dayOfWeek
  }
  let targetMeal: string | null
  if (target.mealType === undefined) {
    targetMeal = sourceMeal
  } else {
    targetMeal = target.mealType
  }
  const sameBucket = sourceDay === targetDay && sourceMeal === targetMeal

  const others = recipes.filter(recipe => recipe.id !== entryId)
  const targetBucket = getBucketRecipes(others, targetDay, targetMeal)
  let desiredPosition: number
  if (target.position !== undefined) {
    desiredPosition = target.position
  } else if (sameBucket) {
    desiredPosition = entry.position ?? 0
  } else {
    desiredPosition = targetBucket.length
  }
  const insertAt = Math.max(0, Math.min(desiredPosition, targetBucket.length))

  const movedEntry: T = {
    ...entry,
    dayOfWeek: targetDay ?? undefined,
    mealType: targetMeal ?? undefined,
    position: insertAt
  }
  targetBucket.splice(insertAt, 0, movedEntry)
  const renumberedTarget = renumber(targetBucket)

  const updates = new Map<string, T>()
  for (const recipe of renumberedTarget) {
    updates.set(recipe.id, recipe)
  }

  if (!sameBucket) {
    const renumberedSource = renumber(getBucketRecipes(others, sourceDay, sourceMeal))
    for (const recipe of renumberedSource) {
      updates.set(recipe.id, recipe)
    }
  }

  const updated = others.map(recipe => updates.get(recipe.id) ?? recipe)
  const moved = updates.get(entryId)
  if (moved) {
    updated.push(moved)
  }
  return updated
}
