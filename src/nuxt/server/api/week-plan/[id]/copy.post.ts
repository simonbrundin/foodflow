import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, query, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
import { isValidIsoWeek, shiftIsoWeek } from '#shared/utils/iso-week'
import { randomUUID } from 'crypto'

interface CopyRecipeRow {
  id: string
  recipe_id: string
  servings: number
  day_of_week: number | null
  meal_type: string | null
  person: string | null
  notes: string | null
  position: number
  leftover_portions: number
  leftover_source_id: string | null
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

  const user = await requireSessionUser(event)
  const source = await queryOne<Record<string, unknown>>(
    'SELECT * FROM week_plans WHERE id = $1 AND user_id = $2',
    [id, user.id]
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

  const target = await getOrCreateWeekPlan(targetWeek, targetYear, user.id)

  const sourceRecipes = await query<CopyRecipeRow>(
    `SELECT id, recipe_id, servings, day_of_week, meal_type, person, notes, position, leftover_portions, leftover_source_id
     FROM week_plan_recipes WHERE week_plan_id = $1`,
    [String(source.id)]
  )

  const idMap = new Map<string, string>()

  async function insertRecipe(recipe: CopyRecipeRow, leftoverSourceId: string | null) {
    await execute(
      `INSERT INTO week_plan_recipes
         (id, week_plan_id, recipe_id, servings, day_of_week, meal_type, person, notes, position, leftover_portions, leftover_source_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        randomUUID(),
        String(target.id),
        recipe.recipe_id,
        recipe.servings,
        recipe.day_of_week,
        recipe.meal_type,
        recipe.person,
        recipe.notes,
        recipe.position,
        recipe.leftover_portions,
        leftoverSourceId
      ]
    )
  }

  // Kopiera först lagade måltider så rester-måltider kan peka på kopians källa.
  const cooked = sourceRecipes.filter(recipe => !recipe.leftover_source_id)
  const leftovers = sourceRecipes.filter(recipe => recipe.leftover_source_id)

  for (const recipe of cooked) {
    const newId = randomUUID()
    idMap.set(recipe.id, newId)
    await execute(
      `INSERT INTO week_plan_recipes
         (id, week_plan_id, recipe_id, servings, day_of_week, meal_type, person, notes, position, leftover_portions, leftover_source_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL)`,
      [
        newId,
        String(target.id),
        recipe.recipe_id,
        recipe.servings,
        recipe.day_of_week,
        recipe.meal_type,
        recipe.person,
        recipe.notes,
        recipe.position,
        recipe.leftover_portions
      ]
    )
  }

  for (const recipe of leftovers) {
    const mappedSource = idMap.get(String(recipe.leftover_source_id))
    if (!mappedSource) continue
    idMap.set(recipe.id, randomUUID())
    await insertRecipe(recipe, mappedSource)
  }

  return {
    ...(await buildWeekPlanResponse(target)),
    copiedRecipes: sourceRecipes.length
  }
})
