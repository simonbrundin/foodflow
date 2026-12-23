import { createError, defineEventHandler, getQuery } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { listScannedItems } from '~/server/utils/scanned-items'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const user = await requireSessionUser(event)
  const query = getQuery(event)
  const storeId = typeof query.storeId === 'string' ? query.storeId.trim() : ''
  if (storeId && !isUuid(storeId)) {
    throw createError({ statusCode: 400, message: 'Invalid storeId' })
  }
  return listScannedItems(user.id, storeId || undefined)
})
