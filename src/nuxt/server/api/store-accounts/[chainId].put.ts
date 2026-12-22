import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { upsertUserStoreAccount } from '~/server/utils/store-accounts'
import { isAccountConnectableChain } from '#shared/utils/store-chains'

interface PutStoreAccountBody {
  username?: unknown
  password?: unknown
}

export default defineEventHandler(async (event) => {
  const chainId = (getRouterParam(event, 'chainId') ?? '').trim().toLowerCase()
  if (!isAccountConnectableChain(chainId)) {
    throw createError({
      statusCode: 400,
      message: `Butikskedjan ${chainId || '(tom)'} stöder inte kontokoppling ännu`
    })
  }

  const user = await requireSessionUser(event)
  const body = await readBody<PutStoreAccountBody>(event)
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!username) {
    throw createError({ statusCode: 400, message: 'Användarnamn krävs' })
  }
  if (!password) {
    throw createError({ statusCode: 400, message: 'Lösenord krävs' })
  }

  return await upsertUserStoreAccount(user.id, chainId, username, password)
})
