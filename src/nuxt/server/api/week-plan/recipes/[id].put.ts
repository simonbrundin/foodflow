import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { getClient, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { moveWeekPlanRecipe } from '#shared/utils/week-plan-order'

interface UpdateRecipeBody {
  servings?: number
  dayOfWeek?: number | null
  mealType?: string | null
  person?: string | null
  notes?: string | null
  position?: number
  leftoverPortions?: number
}

interface RecipePositionRow {
  id: string
  day_of_week: number | null
  meal_type: string | null
  position: number
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Recipe ID is required'
    })
  }

  const user = await requireSessionUser(event)
  const existing = await queryOne<Record<string, unknown>>(
    `SELECT wpr.*
     FROM week_plan_recipes wpr
     JOIN week_plans wp ON wp.id = wpr.week_plan_id
     WHERE wpr.id = $1 AND wp.user_id = $2`,
    [id, user.id]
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

  let dayOfWeek: number | null = null
  if (existing.day_of_week !== null && existing.day_of_week !== undefined) {
    dayOfWeek = Number(existing.day_of_week)
  }
  if (body?.dayOfWeek !== undefined) {
    if (body.dayOfWeek === null) {
      dayOfWeek = null
    } else {
      dayOfWeek = Number(body.dayOfWeek)
    }
  }
  if (dayOfWeek !== null && (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6)) {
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

  const isLeftoverEntry = Boolean(existing.leftover_source_id)
  let leftoverPortions = isLeftoverEntry ? 0 : Number(existing.leftover_portions ?? 0)
  if (body?.leftoverPortions !== undefined) {
    if (isLeftoverEntry) {
      if (Number(body.leftoverPortions) !== 0) {
        throw createError({ statusCode: 400, message: 'A leftover meal cannot save leftovers' })
      }
    } else {
      leftoverPortions = Number(body.leftoverPortions)
      if (!Number.isInteger(leftoverPortions) || leftoverPortions < 0) {
        throw createError({ statusCode: 400, message: 'leftoverPortions must be a non-negative integer' })
      }
      if (leftoverPortions > servings) {
        throw createError({ statusCode: 400, message: 'leftoverPortions cannot exceed servings' })
      }
    }
  } else if (!isLeftoverEntry && leftoverPortions > servings) {
    // Portionerna sänktes under redan undansatta rester: begränsa till lagade portioner.
    leftoverPortions = servings
  }

  let position: number | undefined
  if (body?.position !== undefined) {
    position = Number(body.position)
    if (!Number.isInteger(position) || position < 0) {
      throw createError({
        statusCode: 400,
        message: 'position must be a non-negative integer'
      })
    }
  }

  const client = await getClient()
  let updatedPosition = Number(existing.position ?? 0)
  try {
    await client.query('BEGIN')

    if (isLeftoverEntry) {
      const sourceResult = await client.query<{ leftover_portions: number }>(
        'SELECT leftover_portions FROM week_plan_recipes WHERE id = $1',
        [String(existing.leftover_source_id)]
      )
      const sourceLeftover = Number(sourceResult.rows[0]?.leftover_portions ?? 0)
      const othersResult = await client.query<{ reserved: number | string }>(
        'SELECT COALESCE(SUM(servings), 0) AS reserved FROM week_plan_recipes WHERE leftover_source_id = $1 AND id <> $2',
        [String(existing.leftover_source_id), id]
      )
      const others = Number(othersResult.rows[0]?.reserved ?? 0)
      const available = Math.max(0, sourceLeftover - others)
      if (servings > available) {
        throw createError({
          statusCode: 400,
          message: `Det finns bara ${available} portioner rester kvar att planera`
        })
      }
    } else {
      const reservedResult = await client.query<{ reserved: number | string }>(
        'SELECT COALESCE(SUM(servings), 0) AS reserved FROM week_plan_recipes WHERE leftover_source_id = $1',
        [id]
      )
      const reserved = Number(reservedResult.rows[0]?.reserved ?? 0)
      if (reserved > leftoverPortions) {
        throw createError({
          statusCode: 400,
          message: `Det finns ${reserved} portioner planerade rester - ta bort dem eller öka portionerna`
        })
      }
    }

    const planRows = await client.query<RecipePositionRow>(
      'SELECT id, day_of_week, meal_type, position FROM week_plan_recipes WHERE week_plan_id = $1 ORDER BY position, id',
      [String(existing.week_plan_id)]
    )

    const positioned = planRows.rows.map(row => ({
      id: row.id,
      dayOfWeek: row.day_of_week === null ? undefined : Number(row.day_of_week),
      mealType: row.meal_type === null ? undefined : row.meal_type,
      position: Number(row.position ?? 0)
    }))

    const moved = moveWeekPlanRecipe(positioned, id, { dayOfWeek, mealType, position })
    const originalById = new Map(positioned.map(recipe => [recipe.id, recipe]))

    for (const recipe of moved) {
      if (recipe.id === id) {
        const entryPosition = recipe.position ?? 0
        await client.query(
          'UPDATE week_plan_recipes SET servings = $1, day_of_week = $2, meal_type = $3, person = $4, notes = $5, position = $6, leftover_portions = $7 WHERE id = $8',
          [servings, dayOfWeek, mealType, person, notes, entryPosition, leftoverPortions, id]
        )
        updatedPosition = entryPosition
        continue
      }

      const original = originalById.get(recipe.id)
      if (!original) continue
      const changed = original.dayOfWeek !== recipe.dayOfWeek
        || original.mealType !== recipe.mealType
        || original.position !== recipe.position
      if (!changed) continue

      await client.query(
        'UPDATE week_plan_recipes SET day_of_week = $1, meal_type = $2, position = $3 WHERE id = $4',
        [recipe.dayOfWeek ?? null, recipe.mealType ?? null, recipe.position ?? 0, recipe.id]
      )
    }

    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }

  return {
    id,
    weekPlanId: String(existing.week_plan_id),
    recipeId: String(existing.recipe_id),
    servings,
    dayOfWeek: dayOfWeek ?? undefined,
    mealType: mealType ?? undefined,
    person: person ?? undefined,
    notes: notes ?? undefined,
    position: updatedPosition,
    leftoverPortions,
    leftoverSourceId: existing.leftover_source_id ? String(existing.leftover_source_id) : undefined,
    message: 'Week plan recipe updated'
  }
})
