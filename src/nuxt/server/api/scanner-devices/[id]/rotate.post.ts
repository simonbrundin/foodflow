import { createError, defineEventHandler, getRouterParam } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { generateScannerToken, hashScannerToken } from '~/server/utils/scanner-tokens'
import { mapScannerDevice } from '~/server/utils/mappers'
import { isUuid } from '#shared/utils/ingredient-names'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id || !isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Scanner device not found' })
  }
  const user = await requireSessionUser(event)
  const device = await queryOne<{ id: string }>(
    'SELECT id FROM scanner_devices WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL',
    [id, user.id]
  )
  if (!device) {
    throw createError({ statusCode: 404, message: 'Scanner device not found' })
  }

  const token = generateScannerToken()
  const rows = await query<Record<string, unknown>>(
    `UPDATE scanner_devices
     SET token_hash = $1, updated_at = NOW()
     WHERE id = $2 AND user_id = $3
     RETURNING *, (SELECT name FROM stores WHERE id = scanner_devices.store_id) AS store_name`,
    [hashScannerToken(token), id, user.id]
  )
  const row = rows[0]
  if (!row) {
    throw createError({ statusCode: 500, message: 'Kunde inte rotera token' })
  }
  return { device: mapScannerDevice(row), token }
})
