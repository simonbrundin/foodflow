import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { randomUUID } from 'crypto'
import { queryOne } from '~/server/utils/db'
import { isAdminUser, requireSessionUser } from '~/server/utils/authz'
import { generateScannerToken, hashScannerToken } from '~/server/utils/scanner-tokens'
import { mapScannerDevice } from '~/server/utils/mappers'
import { isUuid } from '#shared/utils/ingredient-names'

interface CreateDeviceBody {
  name?: unknown
  storeId?: unknown
  userId?: unknown
}

export default defineEventHandler(async (event) => {
  const user = await requireSessionUser(event)
  const body: CreateDeviceBody = await readBody<CreateDeviceBody>(event).catch(() => ({}))

  const storeId = typeof body?.storeId === 'string' ? body.storeId.trim() : ''
  if (!storeId || !isUuid(storeId)) {
    throw createError({ statusCode: 400, message: 'storeId är obligatoriskt' })
  }
  const store = await queryOne<{ id: string, name: string }>(
    'SELECT id, name FROM stores WHERE id = $1 AND is_active = true',
    [storeId]
  )
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }

  let ownerId = user.id
  const requestedUserId = typeof body?.userId === 'string' ? body.userId.trim() : ''
  if (requestedUserId && requestedUserId !== user.id) {
    if (!isAdminUser(event, user)) {
      throw createError({ statusCode: 403, message: 'Endast admin kan koppla en läsare till en annan användare' })
    }
    ownerId = requestedUserId
  }

  const rawName = typeof body?.name === 'string' ? body.name.trim() : ''
  const name = (rawName || 'Skanner').slice(0, 80)
  const id = randomUUID()
  const token = generateScannerToken()
  const tokenHash = hashScannerToken(token)
  const now = new Date().toISOString()

  const row = await queryOne<Record<string, unknown>>(
    `INSERT INTO scanner_devices
       (id, user_id, store_id, name, token_hash, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     RETURNING *`,
    [id, ownerId, storeId, name, tokenHash, now]
  )
  if (!row) {
    throw createError({ statusCode: 500, message: 'Kunde inte skapa skannern' })
  }
  setResponseStatus(event, 201)
  return {
    device: mapScannerDevice({ ...row, store_name: store.name }),
    // Klartexten visas bara här en gång; servern sparar bara hashen.
    token
  }
})
