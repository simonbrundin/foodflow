import { createError, defineEventHandler, getHeader } from 'h3'
import { requireAdmin } from '~/server/utils/authz'
import { capturePriceSnapshots } from '~/server/utils/price-history'

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan köra prisspårningen')

  // Extern /api-trafik landar i rust-api-podden (256 MiB). Den automatiska
  // ICA-cookie-refreshen startar Chromium (~370 MiB) och måste därför köras i
  // nuxt-app-podden (512 MiB) via den interna routen på port 80.
  if (process.env.PORT === '8080') {
    const internalUrl = process.env.NUXT_APP_INTERNAL_URL || 'http://nuxt-app-service:80'
    let response: Response
    try {
      response = await fetch(`${internalUrl}/internal/price-history/capture`, {
        method: 'POST',
        headers: {
          cookie: getHeader(event, 'cookie') ?? '',
          'content-type': 'application/json'
        }
      })
    } catch (error) {
      throw createError({
        statusCode: 502,
        message: `Kunde inte nå nuxt-app för prisspårning: ${error instanceof Error ? error.message : String(error)}`
      })
    }
    const text = await response.text()
    if (!response.ok) {
      throw createError({
        statusCode: response.status,
        message: text.slice(0, 300) || 'Prisspårningen misslyckades'
      })
    }
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  return capturePriceSnapshots()
})
