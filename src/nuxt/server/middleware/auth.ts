/**
 * Skydda skrivande API-anrop.
 *
 * Klientmiddlewaren (app/middleware/auth.global.ts) styr bara navigeringen -
 * vem som helst kan fortfarande anropa API:t direkt. Här krävs en session för
 * allt som ändrar data (POST/PUT/PATCH/DELETE). Läsning lämnas öppen så att
 * SSR, readiness-proben (/api/settings) och hydration fungerar utan session.
 *
 * Undantag: inloggningsflödet och nuxt-auth-utils egna sessionsrutter.
 *
 * I utvecklingsläge hoppas kontrollen över, precis som i klientmiddlewaren.
 */
const PUBLIC_PREFIXES = ['/api/auth/', '/api/_auth/']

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

  if (SAFE_METHODS.has(event.method)) {
    return
  }

  await requireUserSession(event)
})
