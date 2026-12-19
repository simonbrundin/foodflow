export interface OrderWindowRecipe {
  dayOfWeek?: number | null
}

export interface OrderWindowRange {
  planStartDate: Date | string
  today: Date | string
}

function toLocalDay(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** Antal hela dagar mellan planens början och idag (negativt = framtida vecka). */
export function getDayOffsetFromStart(planStartDate: Date | string, today: Date | string): number {
  const start = toLocalDay(planStartDate)
  const now = toLocalDay(today)
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((now.getTime() - start.getTime()) / msPerDay)
}

/**
 * Vilken dag (0 = måndag .. 6 = söndag) en inköpslista för veckan börjar från.
 * Pågående vecka: dagens dag, så att dagar som redan passerat inte handlas.
 * Framtida eller passerad vecka: hela veckan (måndag).
 */
export function getDefaultOrderStartDay(range: OrderWindowRange): number {
  const offset = getDayOffsetFromStart(range.planStartDate, range.today)
  if (offset < 0 || offset > 6) return 0
  return offset
}

/** Sant om en måltid ligger från och med vald startdag och framåt. */
export function isDayInOrderWindow(
  dayOfWeek: number | null | undefined,
  fromDayOfWeek: number | null | undefined
): boolean {
  if (fromDayOfWeek === null || fromDayOfWeek === undefined) return true
  if (dayOfWeek === null || dayOfWeek === undefined) return true
  return dayOfWeek >= fromDayOfWeek
}

/** Filtrerar måltider till de som ska handlas när man beställer från en vald dag. */
export function filterRecipesForOrderWindow<T extends OrderWindowRecipe>(
  recipes: T[],
  fromDayOfWeek: number | null | undefined
): T[] {
  return recipes.filter(recipe => isDayInOrderWindow(recipe.dayOfWeek, fromDayOfWeek))
}

export function isValidOrderStartDay(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= 6
}
