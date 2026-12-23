import { defineEventHandler } from 'h3'
import { query } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { mapScannerDevice } from '~/server/utils/mappers'

export default defineEventHandler(async (event) => {
  const user = await requireSessionUser(event)
  const rows = await query(
    `SELECT sd.*, s.name AS store_name
     FROM scanner_devices sd
     JOIN stores s ON s.id = sd.store_id
     WHERE sd.user_id = $1 AND sd.revoked_at IS NULL
     ORDER BY sd.created_at DESC`,
    [user.id]
  )
  return rows.map(row => mapScannerDevice(row as Record<string, unknown>))
})
