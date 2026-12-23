import { createError, defineEventHandler, getMethod } from 'h3'
import { requireAdmin } from '~/server/utils/authz'
import { capturePriceSnapshots } from '~/server/utils/price-history'

/**
 * Intern route på nuxt-app-podden (512 MiB) där Chromium för ICA-cookie-refresh
 * får plats. Nås externt via samma host (skyddad av requireAdmin) och internt
 * från /api/price-history/capture när den körs i api-podden.
 */
export default defineEventHandler(async (event) => {
  if (getMethod(event) !== 'POST') {
    throw createError({ statusCode: 405, message: 'Method not allowed' })
  }
  await requireAdmin(event, 'Endast admin kan köra prisspårningen')
  return capturePriceSnapshots()
})
