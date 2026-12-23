import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { fetchScannedItemById } from '~/server/utils/scanned-items'
import { isUuid } from '#shared/utils/ingredient-names'

interface UpdateScannedItemBody {
  packages?: unknown
  isChecked?: unknown
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id || !isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Scanned item not found' })
  }
  const user = await requireSessionUser(event)
  const body: UpdateScannedItemBody = await readBody<UpdateScannedItemBody>(event).catch(() => ({}))
  const existing = await queryOne<{ id: string, packages: number, is_checked: boolean }>(
    'SELECT id, packages, is_checked FROM scanned_items WHERE id = $1 AND user_id = $2',
    [id, user.id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Scanned item not found' })
  }

  const packages = body?.packages === undefined ? Number(existing.packages) : Number(body.packages)
  if (!Number.isFinite(packages) || packages < 1 || !Number.isInteger(packages)) {
    throw createError({ statusCode: 400, message: 'packages must be a positive integer' })
  }
  const isChecked = body?.isChecked === undefined ? Boolean(existing.is_checked) : Boolean(body.isChecked)

  await queryOne(
    `UPDATE scanned_items
     SET packages = $1, is_checked = $2, updated_at = NOW()
     WHERE id = $3 AND user_id = $4
     RETURNING id`,
    [packages, isChecked, id, user.id]
  )
  return fetchScannedItemById(id, user.id)
})
