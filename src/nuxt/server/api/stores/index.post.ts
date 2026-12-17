import { createError, defineEventHandler, readBody, setResponseStatus } from 'h3'
import { queryOne } from '~/server/utils/db'
import { mapStore } from '~/server/utils/mappers'
import { isValidStoreChain } from '#shared/utils/store-chains'
import { randomUUID } from 'crypto'

interface CreateStoreBody {
  name?: unknown
  chainId?: unknown
  address?: unknown
  isActive?: unknown
}

export default defineEventHandler(async (event) => {
  const body = await readBody<CreateStoreBody>(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const chainId = typeof body?.chainId === 'string' ? body.chainId.trim().toLowerCase() : ''
  if (!name) {
    throw createError({ statusCode: 400, message: 'name is required' })
  }
  if (!isValidStoreChain(chainId)) {
    throw createError({ statusCode: 400, message: 'Invalid chainId' })
  }
  const existing = await queryOne<{ id: string }>('SELECT id FROM stores WHERE name = $1', [name])
  if (existing) {
    throw createError({ statusCode: 409, message: 'Store already exists' })
  }
  const address = typeof body?.address === 'string' && body.address.trim() ? body.address.trim() : null
  const isActive = body?.isActive !== false
  const id = randomUUID()
  const store = await queryOne<Record<string, unknown>>(
    `INSERT INTO stores (id, name, chain_id, address, is_active)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [id, name, chainId, address, isActive]
  )
  if (!store) {
    throw createError({ statusCode: 500, message: 'Failed to create store' })
  }
  setResponseStatus(event, 201)
  return mapStore(store)
})
