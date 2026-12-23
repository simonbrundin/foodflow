/**
 * Skydda skrivande API-anrop.
 *
 * Klientmiddlewaren (app/middleware/auth.global.ts) styr bara navigeringen -
 * vem som helst kan fortfarande anropa API:t direkt. Här krävs en session för
 * allt som ändrar data (POST/PUT/PATCH/DELETE). Läsning lämnas öppen så att
 * SSR, readiness-proben (/api/settings) och hydration fungerar utan session.
 *
 * Undantag: inloggningsflödet, nuxt-auth-utils egna sessionsrutter och de
 * POST-rutter som bara läser (produkt- och ingredienssökning använder POST).
 *
 * I utvecklingsläge hoppas kontrollen över, precis som i klientmiddlewaren.
 */
import { defineEventHandler } from 'h3'
import { requireUserSession } from '#imports'

const PUBLIC_PREFIXES = ['/api/auth/', '/api/_auth/']

// POST-rutter som inte ändrar något - sökningarna används av den publika
// läsningen i UI:t och ska inte kräva session.
const PUBLIC_POST_PATHS = new Set([
  '/api/stores/search',
  '/api/ingredient-types/search'
])

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export default defineEventHandler(async (event) => {
  if (process.env.NODE_ENV === 'development') {
    return
  }

  const path = (event.path || '').split('?')[0] || ''

  if (!path.startsWith('/api/')) {
    return
  }

  if (PUBLIC_PREFIXES.some(prefix => path.startsWith(prefix))) {
    return
  }

  // Skannern autentiseras med enhets-token i rutten själv (Authorization:
  // Bearer <scanner-token>), inte med Zitadel-session.
  if (path === '/api/scan') {
    return
  }

  if (SAFE_METHODS.has(event.method)) {
    return
  }

  if (PUBLIC_POST_PATHS.has(path)) {
    return
  }

  await requireUserSession(event)
})
