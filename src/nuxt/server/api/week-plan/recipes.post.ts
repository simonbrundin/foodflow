import { createError, defineEventHandler, readBody } from 'h3'
import { query, queryOne, execute } from '~/server/utils/db'
import { randomUUID } from 'crypto'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)

  const { weekPlanId: bodyWeekPlanId, recipeId, servings = 4, dayOfWeek, mealType, person, notes } = body
  let weekPlanId = bodyWeekPlanId

  // Om ingen weekPlanId skickas: använd samma vecka som /api/week-plan/current
  // (ISO-vecka + ISO-veckoår). Tidigare matchades bara week_number, vilket
  // kunde välja en plan från fel år - eller en dubblett.
  if (!weekPlanId) {
    const currentWeek = await query(
      `SELECT id FROM week_plans
       WHERE week_number = date_part('week', CURRENT_DATE)
         AND year = date_part('isoyear', CURRENT_DATE)
       ORDER BY year DESC
       LIMIT 1`
    )

    if (!currentWeek.length) {
      throw createError({
        statusCode: 404,
        message: 'No current week plan found. Please create one first.'
      })
    }

    weekPlanId = (currentWeek[0] as Record<string, unknown>).id as string
  }

  if (!recipeId) {
    throw createError({
      statusCode: 400,
      message: 'recipeId is required'
    })
  }

  const id = randomUUID()

  const positionRow = await queryOne<{ next_position: number | string }>(
    `SELECT COALESCE(MAX(position) + 1, 0) AS next_position
     FROM week_plan_recipes
     WHERE week_plan_id = $1
       AND day_of_week IS NOT DISTINCT FROM $2
       AND meal_type IS NOT DISTINCT FROM $3`,
    [weekPlanId, dayOfWeek ?? null, mealType ?? null]
  )
  const position = Number(positionRow?.next_position ?? 0)

  await execute(
    `INSERT INTO week_plan_recipes (id, week_plan_id, recipe_id, servings, day_of_week, meal_type, person, notes, position)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, weekPlanId, recipeId, servings, dayOfWeek ?? null, mealType ?? null, person ?? null, notes ?? null, position]
  )

  return {
    id,
    weekPlanId,
    recipeId,
    servings,
    dayOfWeek,
    mealType,
    person,
    notes,
    position,
    message: 'Recipe added to week plan'
  }
})
