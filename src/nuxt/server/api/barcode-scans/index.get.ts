import { defineEventHandler } from 'h3'
import { query } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { mapPendingBarcodeScanRow } from '~/server/utils/mappers'

export default defineEventHandler(async (event) => {
  const user = await requireSessionUser(event)
  const rows = await query(
    `SELECT bs.id, bs.user_id, bs.store_id, s.name AS store_name,
            bs.device_id, sd.name AS device_name,
            bs.gtin, bs.created_at, bs.updated_at
     FROM barcode_scans bs
     JOIN stores s ON s.id = bs.store_id
     LEFT JOIN scanner_devices sd ON sd.id = bs.device_id
     WHERE bs.user_id = $1 AND bs.status = 'pending'
     ORDER BY bs.updated_at DESC`,
    [user.id]
  )
  return rows.map(row => mapPendingBarcodeScanRow(row as Record<string, unknown>))
})
