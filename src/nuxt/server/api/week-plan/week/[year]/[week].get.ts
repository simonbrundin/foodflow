import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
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

  const plan = await getOrCreateWeekPlan(week, year)
  return buildWeekPlanResponse(plan)
})
