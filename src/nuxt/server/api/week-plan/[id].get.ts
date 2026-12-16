import { createError, defineEventHandler, getRouterParam } from 'h3'
import { queryOne } from '~/server/utils/db'
import { buildWeekPlanResponse } from '~/server/utils/week-plan'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Week plan ID is required'
    })
  }

  const plan = await queryOne<Record<string, unknown>>(
    'SELECT * FROM week_plans WHERE id = $1',
    [id]
  )

  if (!plan) {
    throw createError({
      statusCode: 404,
      message: 'Week plan not found'
    })
  }

  return buildWeekPlanResponse(plan)
})
