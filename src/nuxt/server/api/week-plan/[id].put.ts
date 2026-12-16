import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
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

  const body = await readBody(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''

  if (!name) {
    throw createError({
      statusCode: 400,
      message: 'name is required'
    })
  }

  const plan = await queryOne<Record<string, unknown>>(
    `UPDATE week_plans SET name = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
    [name, id]
  )

  if (!plan) {
    throw createError({
      statusCode: 404,
      message: 'Week plan not found'
    })
  }

  return buildWeekPlanResponse(plan)
})
