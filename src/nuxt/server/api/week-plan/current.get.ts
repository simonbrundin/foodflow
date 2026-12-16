import { query, queryOne } from '~/server/utils/db'
import { mapWeekPlan, mapWeekPlanRecipe } from '~/server/utils/mappers'
import { randomUUID } from 'crypto'
import { getIsoWeek, getMonday, getSunday } from '#shared/utils/iso-week'

export default defineEventHandler(async () => {
  const today = new Date()
  const monday = getMonday(today)
  const sunday = getSunday(today)

  const { week: weekNumber, year } = getIsoWeek(today)

  // Try to find existing plan for this week
  let weekPlan = await queryOne(
    'SELECT * FROM week_plans WHERE week_number = $1 AND year = $2',
    [weekNumber, year]
  )

  if (!weekPlan) {
    const id = randomUUID()
    const now = new Date().toISOString()

    await query(
      `INSERT INTO week_plans (id, name, week_number, year, start_date, end_date, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       ON CONFLICT (year, week_number) DO NOTHING`,
      [id, `Vecka ${weekNumber}, ${year}`, weekNumber, year, monday, sunday, now]
    )

    // Två samtidiga requests kan ha skapat planen; ON CONFLICT lämnar då den
    // befintliga raden och vi hämtar den i stället för vårt eget id.
    weekPlan = await queryOne(
      'SELECT * FROM week_plans WHERE week_number = $1 AND year = $2',
      [weekNumber, year]
    )
  }

  if (!weekPlan) {
    throw createError({ statusCode: 500, message: 'Failed to create week plan' })
  }

  const weekPlanRecord = weekPlan as Record<string, unknown>
  const weekPlanId = String(weekPlanRecord.id)

  // Fetch recipes
  const planRecipes = await query(
    `SELECT wpr.*, r.title as recipe_name, r.image_url as recipe_image_url
     FROM week_plan_recipes wpr
     LEFT JOIN recipes r ON wpr.recipe_id = r.id
     WHERE wpr.week_plan_id = $1`,
    [weekPlanId]
  )

  return {
    ...mapWeekPlan(
      weekPlanRecord,
      planRecipes.map(pr => mapWeekPlanRecipe(pr as Record<string, unknown>))
    ),
    // Veckan är alltid mån–sön och knuten till ISO-veckans plan.
    planStartDate: monday,
    planEndDate: sunday,
    today: today.toISOString()
  }
})
