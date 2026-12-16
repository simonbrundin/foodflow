import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { queryOne } from '~/server/utils/db'
import { buildWeekPlanResponse, findWeekPlan } from '~/server/utils/week-plan'
import { getIsoWeekRange, isValidIsoWeek } from '#shared/utils/iso-week'
import { randomUUID } from 'crypto'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const weekNumber = Number(body?.weekNumber)
  const year = Number(body?.year)

  if (!isValidIsoWeek(year, weekNumber)) {
    throw createError({
      statusCode: 400,
      message: 'Valid year and weekNumber are required'
    })
  }

  const existing = await findWeekPlan(weekNumber, year)
  if (existing) {
    throw createError({
      statusCode: 409,
      message: 'Week plan already exists'
    })
  }

  const { monday, sunday } = getIsoWeekRange(year, weekNumber)
  const id = randomUUID()
  const now = new Date().toISOString()
  const name = typeof body?.name === 'string' && body.name.trim()
    ? body.name.trim()
    : `Vecka ${weekNumber}, ${year}`

  const plan = await queryOne<Record<string, unknown>>(
    `INSERT INTO week_plans (id, name, week_number, year, start_date, end_date, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
     RETURNING *`,
    [id, name, weekNumber, year, monday, sunday, now]
  )

  if (!plan) {
    throw createError({
      statusCode: 500,
      message: 'Failed to create week plan'
    })
  }

  setResponseStatus(event, 201)
  return buildWeekPlanResponse(plan)
})
