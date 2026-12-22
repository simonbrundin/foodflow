import { defineEventHandler } from 'h3'
import { getOrCreateWeekPlan, buildWeekPlanResponse } from '~/server/utils/week-plan'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { getIsoWeek } from '#shared/utils/iso-week'

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  if (!user) return null

  const today = new Date()
  const { week: weekNumber, year } = getIsoWeek(today)
  const plan = await getOrCreateWeekPlan(weekNumber, year, user.id)

  return buildWeekPlanResponse(plan, today)
})
