import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { getUserStoreAccountCredentials, markUserStoreAccountVerified } from '~/server/utils/store-accounts'
import { isAccountConnectableChain } from '#shared/utils/store-chains'
import { WillysApiError, WillysClient } from '~/server/utils/willys-client'

/**
 * Testar den sparade kopplingen genom att logga in och ut igen. Uppdaterar
 * last_verified_at när inloggningen lyckas.
 */
export default defineEventHandler(async (event) => {
  const chainId = (getRouterParam(event, 'chainId') ?? '').trim().toLowerCase()
  if (!isAccountConnectableChain(chainId)) {
    throw createError({
      statusCode: 400,
      message: `Butikskedjan ${chainId || '(tom)'} stöder inte kontokoppling ännu`
    })
  }

  const user = await requireSessionUser(event)
  const credentials = await getUserStoreAccountCredentials(user.id, chainId)
  if (!credentials) {
    throw createError({
      statusCode: 400,
      message: 'Inget konto är kopplat för den här butikskedjan'
    })
  }

  const client = new WillysClient()
  try {
    await client.login(credentials.username, credentials.password)
    await client.logout()
    await markUserStoreAccountVerified(user.id, chainId)
    return { success: true, chainId, username: credentials.username }
  } catch (error) {
    if (error instanceof WillysApiError) {
      throw createError({ statusCode: 502, message: `Willys: ${error.message}` })
    }
    throw error
  }
})
