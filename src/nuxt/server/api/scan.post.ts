import { createError, defineEventHandler, getHeader, readBody } from 'h3'
import { extractBearerToken } from '~/server/utils/scanner-tokens'
import { resolveScannerDeviceByToken } from '~/server/utils/scanner-devices'
import { performScan } from '~/server/utils/scan-service'

/**
 * POST /api/scan – tar emot streckkoder från en registrerad läsare.
 * Autentiseras med läsarens bearer-token (inte Zitadel-session).
 */
export default defineEventHandler(async (event) => {
  const token = extractBearerToken(getHeader(event, 'authorization'))
  if (!token) {
    throw createError({ statusCode: 401, message: 'Skanner-token saknas' })
  }
  const device = await resolveScannerDeviceByToken(token)
  if (!device) {
    throw createError({ statusCode: 401, message: 'Ogiltig eller återkallad skanner-token' })
  }

  const body: { barcode?: unknown, scanId?: unknown } = await readBody<{ barcode?: unknown, scanId?: unknown }>(event).catch(() => ({}))
  return performScan(device, body?.barcode, body?.scanId)
})
