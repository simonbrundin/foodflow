import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { execute, queryOne } from '~/server/utils/db'

interface UpdateRecipeBody {
  servings?: number
  dayOfWeek?: number | null
  mealType?: string | null
  person?: string | null
  notes?: string | null
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Recipe ID is required'
    })
  }

  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM week_plan_recipes WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({
      statusCode: 404,
      message: 'Recipe not found in week plan'
    })
  }

  const body: UpdateRecipeBody = await readBody(event)
  let servings = Number(existing.servings)
  if (body?.servings !== undefined) {
    servings = Number(body.servings)
  }
  if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
    throw createError({
      statusCode: 400,
      message: 'servings must be a positive integer'
    })
  }

  let dayOfWeek = existing.day_of_week as number | null
  if (body?.dayOfWeek !== undefined) {
    dayOfWeek = body.dayOfWeek
  }
  if (dayOfWeek !== null && dayOfWeek !== undefined && (!Number.isInteger(Number(dayOfWeek)) || Number(dayOfWeek) < 0 || Number(dayOfWeek) > 6)) {
    throw createError({
      statusCode: 400,
      message: 'dayOfWeek must be between 0 and 6'
    })
  }

  let mealType = existing.meal_type as string | null
  if (body?.mealType !== undefined) {
    mealType = body.mealType
  }
  let person = existing.person as string | null
  if (body?.person !== undefined) {
    person = body.person
  }
  let notes = existing.notes as string | null
  if (body?.notes !== undefined) {
    notes = body.notes
  }

  await execute(
    `UPDATE week_plan_recipes
     SET servings = $1, day_of_week = $2, meal_type = $3, person = $4, notes = $5
     WHERE id = $6`,
    [servings, dayOfWeek ?? null, mealType ?? null, person ?? null, notes ?? null, id]
  )

  return {
    id,
    weekPlanId: String(existing.week_plan_id),
    recipeId: String(existing.recipe_id),
    servings,
    dayOfWeek: dayOfWeek ?? undefined,
    mealType: mealType ?? undefined,
    person: person ?? undefined,
    notes: notes ?? undefined,
    message: 'Week plan recipe updated'
  }
})
