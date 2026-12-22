import { createError } from 'h3'
import { execute, query, queryOne } from '~/server/utils/db'
import { mapWeekPlan, mapWeekPlanRecipe } from '~/server/utils/mappers'
import { randomUUID } from 'crypto'
import { getIsoWeekRange } from '#shared/utils/iso-week'

export async function findWeekPlan(
  weekNumber: number,
  year: number,
  userId: string
): Promise<Record<string, unknown> | null> {
  return queryOne<Record<string, unknown>>(
    'SELECT * FROM week_plans WHERE week_number = $1 AND year = $2 AND user_id = $3',
    [weekNumber, year, userId]
  )
}

/**
 * Hittar veckoplanen för en ISO-vecka, eller skapar en tom plan om den inte finns.
 * Använder ON CONFLICT så två samtidiga requests inte skapar dubbletter.
 */
export async function getOrCreateWeekPlan(
  weekNumber: number,
  year: number,
  userId: string
): Promise<Record<string, unknown>> {
  const existing = await findWeekPlan(weekNumber, year, userId)
  if (existing) return existing

  const { monday, sunday } = getIsoWeekRange(year, weekNumber)
  const id = randomUUID()
  const now = new Date().toISOString()

  await execute(
    `INSERT INTO week_plans (id, user_id, name, week_number, year, start_date, end_date, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
     ON CONFLICT (user_id, year, week_number) DO NOTHING`,
    [id, userId, `Vecka ${weekNumber}, ${year}`, weekNumber, year, monday, sunday, now]
  )

  // Två samtidiga requests kan ha skapat planen; ON CONFLICT lämnar då den
  // befintliga raden och vi hämtar den i stället för vårt eget id.
  const created = await findWeekPlan(weekNumber, year, userId)
  if (!created) {
    throw createError({ statusCode: 500, message: 'Failed to create week plan' })
  }
  return created
}

/**
 * Bygger API-svaret för en veckoplan: planen, dess recept och mån–sön-datumen
 * räknade från ISO-veckan (inte från DB:ns tidszonsberoende timestamps).
 */
export async function buildWeekPlanResponse(
  plan: Record<string, unknown>,
  today = new Date()
) {
  const weekPlanId = String(plan.id)
  const planRecipes = await query(
    `SELECT wpr.*, r.title as recipe_name, r.image_url as recipe_image_url
     FROM week_plan_recipes wpr
     LEFT JOIN recipes r ON wpr.recipe_id = r.id
     WHERE wpr.week_plan_id = $1
     ORDER BY wpr.day_of_week NULLS LAST, wpr.meal_type, wpr.position, wpr.id`,
    [weekPlanId]
  )

  const weekNumber = Number(plan.week_number)
  const year = Number(plan.year)
  const { monday, sunday } = getIsoWeekRange(year, weekNumber)

  return {
    ...mapWeekPlan(
      plan,
      planRecipes.map(pr => mapWeekPlanRecipe(pr as Record<string, unknown>))
    ),
    planStartDate: monday,
    planEndDate: sunday,
    today: today.toISOString()
  }
}
