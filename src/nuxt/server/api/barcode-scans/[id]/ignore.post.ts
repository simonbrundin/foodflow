import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { ignorePendingBarcodeScan } from '~/server/utils/scan-service'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Scan ID is required' })
  }
  const user = await requireSessionUser(event)
  await ignorePendingBarcodeScan(user.id, id)
  return { success: true, id }
})
