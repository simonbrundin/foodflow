import { query, queryOne } from '~/server/utils/db'
import { mapWeekPlan, mapWeekPlanRecipe } from '~/server/utils/mappers'
import { randomUUID } from 'crypto'

/**
 * ISO 8601-vecka och veckoår.
 *
 * Måste räknas likadant här som i Postgres (date_part('isoyear') och
 * date_part('week')), annars pekar "aktuell vecka" på olika planer i olika
 * lager - runt årsskiftet blev vecka 53/2026 i stället vecka 1/2027.
 */
function getIsoWeek(date: Date): { week: number, year: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const isoYear = d.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return { week, year: isoYear }
}

function getMonday(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  return new Date(d.setDate(diff))
}

function getSunday(date: Date): Date {
  const monday = getMonday(date)
  return new Date(monday.getTime() + 6 * 86400000)
}

export default defineEventHandler(async () => {
  const today = new Date()
  // Today at midnight for start
  const startDate = new Date(today)
  startDate.setHours(0, 0, 0, 0)

  // 7 days from startDate (Mon–Sun inclusive)
  const endDate = new Date(startDate)
  endDate.setDate(endDate.getDate() + 7)

  const { week: weekNumber, year } = getIsoWeek(today)

  // Try to find existing plan for this week
  let weekPlan = await queryOne(
    'SELECT * FROM week_plans WHERE week_number = $1 AND year = $2',
    [weekNumber, year]
  )

  if (!weekPlan) {
    const id = randomUUID()
    const now = new Date().toISOString()
    const monday = getMonday(today)
    const sunday = getSunday(today)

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
    // Add rolling 9-day period info
    planStartDate: startDate,
    planEndDate: endDate,
    today: today.toISOString()
  }
})
