import { defineEventHandler } from 'h3'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
import { getIsoWeek } from '#shared/utils/iso-week'

export default defineEventHandler(async () => {
  const today = new Date()
  const { week: weekNumber, year } = getIsoWeek(today)
  const plan = await getOrCreateWeekPlan(weekNumber, year)

  return buildWeekPlanResponse(plan, today)
})
