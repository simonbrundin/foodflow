// https://nuxt.com/docs/api/configuration/nuxt-config
// Trigger workflow for multi-platform build

import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  modules: [
    // '@nuxt/eslint', // Disabled: eslint-typegen bug causes build failure
    '@nuxt/ui',
    '@nuxt/image',
    '@pinia/nuxt',
    'nuxt-auth-utils'
  ],
  // `~` / `~~` hanteras automatiskt av Nuxt 4 från rootDir — inga absoluta paths.

  devtools: {
    enabled: false
  },

  app: {
    head: {
      title: 'Foodflow - Planera mat veckan',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Foodflow' },
        { name: 'theme-color', content: '#091310' }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        {
          rel: 'preconnect',
          href: 'https://fonts.gstatic.com',
          crossorigin: ''
        },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
        }
      ]
    }
  },

  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    public: {
      appUrl: process.env.APP_URL || ''
    },
    // E-postadresser / Zitadel-subbar som får ändra delade mappningar.
    adminEmails: process.env.NUXT_ADMIN_EMAILS || '',
    adminUserIds: process.env.NUXT_ADMIN_USER_IDS || '',
    oauth: {
      // Zitadel OAuth provider configuration (PKCE - no secret)
      zitadel: {
        clientId: process.env.NUXT_OAUTH_ZITADEL_CLIENT_ID || '',
        clientSecret: process.env.NUXT_OAUTH_ZITADEL_CLIENT_SECRET || '',
        domain: process.env.NUXT_OAUTH_ZITADEL_DOMAIN || '',
        // Full absolute callback URL registered with the Zitadel client
        redirectUrl: process.env.NUXT_OAUTH_ZITADEL_REDIRECT_URL || ''
      }
    }
  },

  // Alias-override: i Nuxt 4 antas `~/server` peka på `app/server`, men det här
  // projektet har `server/` direkt i rootDir. Vi åsidosätter bara `~/server` och
  // låter `~` / `~~` hanteras automatiskt av Nuxt.
  alias: {
    '~/server': fileURLToPath(new URL('./server', import.meta.url))
  },

  icon: {
    serverBundle: 'local',
    clientBundle: {
      scan: true
    }
  },

  routeRules: {
    // Startsidan prerendrades vid bygget, men den läser veckoplan, recept och
    // varukorg. I CI finns ingen databas, så den statiska sidan bakade in
    // 500-fel och visade nollor. SSR:en har DB-anslutning i drift - låt den
    // rendera sidan per request i stället.
    '/': { prerender: false },
    '/login/**': { prerender: false },
    '/recipes/**': { prerender: false },
    '/week-plan/**': { prerender: false },
    '/cart/**': { prerender: false },
    '/settings/**': { prerender: false }
  },

  future: {
    compatibilityVersion: 4
  },

  compatibilityDate: '2026-06-30'
})
