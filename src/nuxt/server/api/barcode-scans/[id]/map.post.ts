import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { mapPendingBarcodeScan } from '~/server/utils/scan-service'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Scan ID is required' })
  }
  const user = await requireSessionUser(event)
  const body: { ingredientTypeId?: unknown, storeProductId?: unknown } = await readBody<{ ingredientTypeId?: unknown, storeProductId?: unknown }>(event)
    .catch(() => ({}))
  return mapPendingBarcodeScan(user.id, id, body?.ingredientTypeId, body?.storeProductId)
})
