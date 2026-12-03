/**
 * Global auth-middleware - skickar oinloggade till /login.
 *
 * Detta är en klientmiddleware: den styr navigeringen, inte API:t.
 * Skrivande API-anrop skyddas separat i server/middleware/auth.ts.
 *
 * I utvecklingsläge hoppas kontrollen över för att göra det enkelt att testa.
 */
export default defineNuxtRouteMiddleware((to) => {
  // Skip auth in development mode
  if (process.env.NODE_ENV === 'development') {
    return
  }

  const { user } = useUserSession()

  // Publika sidor
  const publicRoutes = [
    '/',
    '/login'
  ]

  // Check if the current route is public
  if (publicRoutes.some(route => to.path === route || to.path.startsWith(route + '/'))) {
    return
  }

  // Redirect to login if not authenticated
  if (!user.value) {
    return navigateTo('/login')
  }
})
