import { createError, defineEventHandler, getRouterParam } from 'h3'
import { findStoreChain } from '#shared/utils/store-chains'

export default defineEventHandler((event) => {
  const chainId = getRouterParam(event, 'chainId')
  const chain = chainId ? findStoreChain(chainId) : undefined
  if (!chain) {
    throw createError({
      statusCode: 404,
      message: 'Store chain not found'
    })
  }
  return chain
})
