import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { isValidIsoWeek } from '#shared/utils/iso-week'

export default defineEventHandler(async (event) => {
  const year = Number(getRouterParam(event, 'year'))
  const week = Number(getRouterParam(event, 'week'))

  if (!isValidIsoWeek(year, week)) {
    throw createError({
      statusCode: 400,
      message: 'Invalid ISO week'
    })
  }

  const user = await getOptionalSessionUser(event)
  if (!user) return null

  const plan = await getOrCreateWeekPlan(week, year, user.id)
  return buildWeekPlanResponse(plan)
})
