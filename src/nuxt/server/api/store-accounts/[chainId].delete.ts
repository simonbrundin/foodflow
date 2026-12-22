import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { deleteUserStoreAccount } from '~/server/utils/store-accounts'
import { isAccountConnectableChain } from '#shared/utils/store-chains'

export default defineEventHandler(async (event) => {
  const chainId = (getRouterParam(event, 'chainId') ?? '').trim().toLowerCase()
  if (!isAccountConnectableChain(chainId)) {
    throw createError({
      statusCode: 400,
      message: `Butikskedjan ${chainId || '(tom)'} stöder inte kontokoppling ännu`
    })
  }

  const user = await requireSessionUser(event)
  const deleted = await deleteUserStoreAccount(user.id, chainId)
  if (!deleted) {
    throw createError({ statusCode: 404, message: 'Ingen koppling finns för butikskedjan' })
  }

  return { success: true, chainId }
})
