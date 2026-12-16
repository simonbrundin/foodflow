import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, query, queryOne } from '~/server/utils/db'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
import { isValidIsoWeek, shiftIsoWeek } from '#shared/utils/iso-week'
import { randomUUID } from 'crypto'

interface CopyRecipeRow {
  recipe_id: string
  servings: number
  day_of_week: number | null
  meal_type: string | null
  person: string | null
  notes: string | null
  position: number
}

interface CopyRequestBody {
  targetYear?: number
  targetWeek?: number
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Week plan ID is required'
    })
  }

  const source = await queryOne<Record<string, unknown>>(
    'SELECT * FROM week_plans WHERE id = $1',
    [id]
  )
  if (!source) {
    throw createError({
      statusCode: 404,
      message: 'Week plan not found'
    })
  }

  const body: CopyRequestBody = await readBody<CopyRequestBody>(event).catch(() => ({}))
  const sourceYear = Number(source.year)
  const sourceWeek = Number(source.week_number)
  const defaultTarget = shiftIsoWeek(sourceYear, sourceWeek, 1)
  let targetYear = defaultTarget.year
  let targetWeek = defaultTarget.week
  if (body?.targetYear !== undefined) {
    targetYear = Number(body.targetYear)
  }
  if (body?.targetWeek !== undefined) {
    targetWeek = Number(body.targetWeek)
  }

  if (!isValidIsoWeek(targetYear, targetWeek)) {
    throw createError({
      statusCode: 400,
      message: 'Invalid target ISO week'
    })
  }

  if (targetYear === sourceYear && targetWeek === sourceWeek) {
    throw createError({
      statusCode: 400,
      message: 'Cannot copy a week plan onto itself'
    })
  }

  const target = await getOrCreateWeekPlan(targetWeek, targetYear)

  const sourceRecipes = await query<CopyRecipeRow>(
    `SELECT recipe_id, servings, day_of_week, meal_type, person, notes, position
     FROM week_plan_recipes WHERE week_plan_id = $1`,
    [String(source.id)]
  )

  for (const recipe of sourceRecipes) {
    await execute(
      `INSERT INTO week_plan_recipes (id, week_plan_id, recipe_id, servings, day_of_week, meal_type, person, notes, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        String(target.id),
        recipe.recipe_id,
        recipe.servings,
        recipe.day_of_week,
        recipe.meal_type,
        recipe.person,
        recipe.notes,
        recipe.position
      ]
    )
  }

  return {
    ...(await buildWeekPlanResponse(target)),
    copiedRecipes: sourceRecipes.length
  }
})
