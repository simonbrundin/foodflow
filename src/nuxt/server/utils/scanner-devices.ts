import { execute, queryOne } from './db'
import { hashScannerToken } from './scanner-tokens'

export interface ResolvedScannerDevice {
  id: string
  user_id: string
  store_id: string
  name: string
  store_name: string
}

export async function resolveScannerDeviceByToken(token: string): Promise<ResolvedScannerDevice | null> {
  return queryOne<ResolvedScannerDevice>(
    `SELECT sd.id, sd.user_id, sd.store_id, sd.name, s.name AS store_name
     FROM scanner_devices sd
     JOIN stores s ON s.id = sd.store_id
     WHERE sd.token_hash = $1 AND sd.revoked_at IS NULL`,
    [hashScannerToken(token)]
  )
}

export async function touchScannerDevice(deviceId: string): Promise<void> {
  await execute(
    'UPDATE scanner_devices SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1',
    [deviceId]
  )
}
