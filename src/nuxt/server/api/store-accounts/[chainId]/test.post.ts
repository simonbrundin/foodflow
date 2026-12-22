import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { getUserStoreAccountCredentials, markUserStoreAccountVerified } from '~/server/utils/store-accounts'
import { isAccountConnectableChain } from '#shared/utils/store-chains'
import { WillysApiError, WillysClient } from '~/server/utils/willys-client'
import { IcaApiError, IcaClient } from '~/server/utils/ica-client'

/**
 * Testar den sparade kopplingen genom att logga in igen (för Willys även ut).
 * Uppdaterar last_verified_at när inloggningen lyckas.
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

  try {
    if (chainId === 'ica') {
      const client = new IcaClient()
      await client.login(credentials.username, credentials.password)
      await client.getCart()
    } else {
      const client = new WillysClient()
      await client.login(credentials.username, credentials.password)
      await client.logout()
    }
    await markUserStoreAccountVerified(user.id, chainId)
    return { success: true, chainId, username: credentials.username }
  } catch (error) {
    if (error instanceof WillysApiError) {
      throw createError({ statusCode: 502, message: `Willys: ${error.message}` })
    }
    if (error instanceof IcaApiError) {
      throw createError({ statusCode: 502, message: `ICA: ${error.message}` })
    }
    throw error
  }
})
