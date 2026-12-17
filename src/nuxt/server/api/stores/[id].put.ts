import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { queryOne } from '~/server/utils/db'
import { mapStore } from '~/server/utils/mappers'
import { isValidStoreChain } from '#shared/utils/store-chains'

interface UpdateStoreBody {
  name?: unknown
  chainId?: unknown
  address?: unknown
  isActive?: unknown
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Store ID is required' })
  }
  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM stores WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }
  const body = await readBody<UpdateStoreBody>(event)
  let name = String(existing.name)
  if (body?.name !== undefined) {
    name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) {
      throw createError({ statusCode: 400, message: 'name is required' })
    }
  }
  let chainId = String(existing.chain_id)
  if (body?.chainId !== undefined) {
    chainId = typeof body.chainId === 'string' ? body.chainId.trim().toLowerCase() : ''
    if (!isValidStoreChain(chainId)) {
      throw createError({ statusCode: 400, message: 'Invalid chainId' })
    }
  }
  let address = existing.address as string | null
  if (body?.address !== undefined) {
    address = typeof body.address === 'string' && body.address.trim() ? body.address.trim() : null
  }
  let isActive = Boolean(existing.is_active)
  if (body?.isActive !== undefined) {
    isActive = Boolean(body.isActive)
  }
  if (name !== existing.name) {
    const conflict = await queryOne<{ id: string }>(
      'SELECT id FROM stores WHERE name = $1 AND id <> $2',
      [name, id]
    )
    if (conflict) {
      throw createError({ statusCode: 409, message: 'Store already exists' })
    }
  }
  const updated = await queryOne<Record<string, unknown>>(
    `UPDATE stores
     SET name = $1, chain_id = $2, address = $3, is_active = $4
     WHERE id = $5
     RETURNING *`,
    [name, chainId, address, isActive, id]
  )
  return mapStore(updated as Record<string, unknown>)
})
