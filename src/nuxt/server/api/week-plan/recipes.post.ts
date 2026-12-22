import { createError, defineEventHandler, readBody } from 'h3'
import { getClient } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { randomUUID } from 'crypto'

interface LeftoverSourceRow {
  id: string
  week_plan_id: string
  recipe_id: string
  leftover_portions: number
  leftover_source_id: string | null
}

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const {
    weekPlanId: bodyWeekPlanId,
    recipeId: bodyRecipeId,
    servings: rawServings = 4,
    dayOfWeek,
    mealType,
    person,
    notes,
    leftoverPortions: rawLeftoverPortions = 0,
    leftoverSourceId
  } = body ?? {}

  const servings = Number(rawServings)
  if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
    throw createError({
      statusCode: 400,
      message: 'servings must be a positive integer'
    })
  }

  const user = await requireSessionUser(event)
  const sourceId = leftoverSourceId ? String(leftoverSourceId) : null
  let weekPlanId = bodyWeekPlanId ? String(bodyWeekPlanId) : ''
  let recipeId = bodyRecipeId ? String(bodyRecipeId) : ''
  let leftoverPortions = Number(rawLeftoverPortions ?? 0)

  const client = await getClient()
  try {
    await client.query('BEGIN')

    if (sourceId) {
      const sourceResult = await client.query<LeftoverSourceRow>(
        `SELECT wpr.id, wpr.week_plan_id, wpr.recipe_id, wpr.leftover_portions, wpr.leftover_source_id
         FROM week_plan_recipes wpr
         JOIN week_plans wp ON wp.id = wpr.week_plan_id
         WHERE wpr.id = $1 AND wp.user_id = $2
         FOR UPDATE OF wpr`,
        [sourceId, user.id]
      )
      const sourceRow = sourceResult.rows[0]
      if (!sourceRow) {
        throw createError({ statusCode: 404, message: 'Leftover source not found' })
      }
      if (sourceRow.leftover_source_id) {
        throw createError({ statusCode: 400, message: 'Cannot plan leftovers of a leftover meal' })
      }
      if (weekPlanId && weekPlanId !== String(sourceRow.week_plan_id)) {
        throw createError({ statusCode: 400, message: 'Leftover source belongs to another week plan' })
      }

      weekPlanId = String(sourceRow.week_plan_id)
      recipeId = String(sourceRow.recipe_id)
      leftoverPortions = 0

      const reservedResult = await client.query<{ reserved: number | string }>(
        'SELECT COALESCE(SUM(servings), 0) AS reserved FROM week_plan_recipes WHERE leftover_source_id = $1',
        [sourceId]
      )
      const reserved = Number(reservedResult.rows[0]?.reserved ?? 0)
      const available = Math.max(0, Number(sourceRow.leftover_portions) - reserved)
      if (servings > available) {
        throw createError({
          statusCode: 400,
          message: `Det finns bara ${available} portioner rester kvar att planera`
        })
      }
    } else {
      if (!Number.isInteger(leftoverPortions) || leftoverPortions < 0) {
        throw createError({ statusCode: 400, message: 'leftoverPortions must be a non-negative integer' })
      }
      if (leftoverPortions > servings) {
        throw createError({ statusCode: 400, message: 'leftoverPortions cannot exceed servings' })
      }

      if (weekPlanId) {
        const ownedPlan = await client.query<{ id: string }>(
          'SELECT id FROM week_plans WHERE id = $1 AND user_id = $2',
          [weekPlanId, user.id]
        )
        if (!ownedPlan.rowCount) {
          throw createError({ statusCode: 404, message: 'Week plan not found' })
        }
      }
    }

    // Om ingen weekPlanId skickas: använd samma vecka som /api/week-plan/current
    // (ISO-vecka + ISO-veckoår). Tidigare matchades bara week_number, vilket
    // kunde välja en plan från fel år - eller en dubblett.
    if (!weekPlanId) {
      const currentWeek = await client.query<{ id: string }>(
        `SELECT id FROM week_plans
         WHERE user_id = $1
           AND week_number = date_part('week', CURRENT_DATE)
           AND year = date_part('isoyear', CURRENT_DATE)
         ORDER BY year DESC
         LIMIT 1`,
        [user.id]
      )
      const currentRow = currentWeek.rows[0]

      if (!currentRow) {
        throw createError({
          statusCode: 404,
          message: 'No current week plan found. Please create one first.'
        })
      }

      weekPlanId = currentRow.id
    }

    if (!recipeId) {
      throw createError({
        statusCode: 400,
        message: 'recipeId is required'
      })
    }

    const id = randomUUID()

    const positionResult = await client.query<{ next_position: number | string }>(
      `SELECT COALESCE(MAX(position) + 1, 0) AS next_position
       FROM week_plan_recipes
       WHERE week_plan_id = $1
         AND day_of_week IS NOT DISTINCT FROM $2
         AND meal_type IS NOT DISTINCT FROM $3`,
      [weekPlanId, dayOfWeek ?? null, mealType ?? null]
    )
    const position = Number(positionResult.rows[0]?.next_position ?? 0)

    await client.query(
      `INSERT INTO week_plan_recipes
         (id, week_plan_id, recipe_id, servings, day_of_week, meal_type, person, notes, position, leftover_portions, leftover_source_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id,
        weekPlanId,
        recipeId,
        servings,
        dayOfWeek ?? null,
        mealType ?? null,
        person ?? null,
        notes ?? null,
        position,
        leftoverPortions,
        sourceId
      ]
    )

    await client.query('COMMIT')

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
      leftoverPortions,
      leftoverSourceId: sourceId ?? undefined,
      message: sourceId ? 'Leftover meal added to week plan' : 'Recipe added to week plan'
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
})
