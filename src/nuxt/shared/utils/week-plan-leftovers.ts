export interface LeftoverRecipeLike {
  id: string
  dayOfWeek?: number | null
  mealType?: string | null
  servings: number
  leftoverPortions?: number | null
  leftoverSourceId?: string | null
}

export interface LeftoverPool<T extends LeftoverRecipeLike> {
  source: T
  portions: number
  reserved: number
  remaining: number
}

const MEAL_ORDER: Record<string, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2,
  snack: 3
}

/** En post i veckoplanen är en rester-måltid när den pekar på en källmåltid. */
export function isLeftoverRecipe(recipe: LeftoverRecipeLike): boolean {
  return Boolean(recipe.leftoverSourceId)
}

/** Portioner som redan är planerade att ätas som rester från en källmåltid. */
export function getReservedLeftoverPortions<T extends LeftoverRecipeLike>(
  recipes: T[],
  sourceId: string,
  excludeEntryId?: string
): number {
  return recipes.reduce((sum, recipe) => {
    if (recipe.leftoverSourceId !== sourceId) return sum
    if (excludeEntryId && recipe.id === excludeEntryId) return sum
    return sum + Number(recipe.servings || 0)
  }, 0)
}

/** Portioner som är undansatta som rester men ännu inte planerade i veckan. */
export function getRemainingLeftoverPortions<T extends LeftoverRecipeLike>(
  recipes: T[],
  sourceId: string
): number {
  const source = recipes.find(recipe => recipe.id === sourceId)
  if (!source) return 0
  const setAside = Math.max(0, Number(source.leftoverPortions ?? 0))
  return Math.max(0, setAside - getReservedLeftoverPortions(recipes, sourceId))
}

/** Alla källmåltider som har rester undansatta, i veckans ordning. */
export function getLeftoverPools<T extends LeftoverRecipeLike>(recipes: T[]): LeftoverPool<T>[] {
  return recipes
    .filter(recipe => !recipe.leftoverSourceId && Number(recipe.leftoverPortions ?? 0) > 0)
    .map((source) => {
      const portions = Number(source.leftoverPortions ?? 0)
      const reserved = getReservedLeftoverPortions(recipes, source.id)
      return { source, portions, reserved, remaining: Math.max(0, portions - reserved) }
    })
    .sort(compareLeftoverPools)
}

/** Källmåltider som har rester kvar att planera. */
export function getAvailableLeftoverPools<T extends LeftoverRecipeLike>(recipes: T[]): LeftoverPool<T>[] {
  return getLeftoverPools(recipes).filter(pool => pool.remaining > 0)
}

/** Standardmål för rester: dagen efter, och lunch efter middag (annars middag). */
export function getDefaultLeftoverTarget(
  sourceDayOfWeek?: number | null,
  sourceMealType?: string | null
): { dayOfWeek: number, mealType: 'lunch' | 'dinner' } {
  const baseDay = Math.max(0, sourceDayOfWeek ?? 0)
  const dayOfWeek = Math.min(6, baseDay + 1)
  const mealType = sourceMealType === 'dinner' ? 'lunch' : 'dinner'
  return { dayOfWeek, mealType }
}

function compareLeftoverPools<T extends LeftoverRecipeLike>(a: LeftoverPool<T>, b: LeftoverPool<T>): number {
  const dayA = a.source.dayOfWeek ?? 99
  const dayB = b.source.dayOfWeek ?? 99
  if (dayA !== dayB) return dayA - dayB

  const mealA = MEAL_ORDER[a.source.mealType ?? ''] ?? 99
  const mealB = MEAL_ORDER[b.source.mealType ?? ''] ?? 99
  if (mealA !== mealB) return mealA - mealB

  return a.source.id.localeCompare(b.source.id)
}
