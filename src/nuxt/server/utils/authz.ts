import type { H3Event } from 'h3'
import { createError } from 'h3'

export interface SessionIdentity {
  id: string
  email?: string
}

function isDevelopment(): boolean {
  return process.env.NODE_ENV === 'development'
}

function parseList(value: unknown): string[] {
  return typeof value === 'string'
    ? value.split(',').map(item => item.trim()).filter(Boolean)
    : []
}

/**
 * Hämtar inloggad användare utan att kräva session. I utvecklingsläge beter
 * sig appen som en inloggad dev-användare så att UI och API går att testa
 * lokalt utan Zitadel.
 */
export async function getOptionalSessionUser(event: H3Event): Promise<SessionIdentity | null> {
  if (isDevelopment()) {
    return { id: 'dev-user', email: 'dev@localhost' }
  }

  const session = await getUserSession(event)
  const user = (session as { user?: { id?: unknown, sub?: unknown, email?: unknown } } | undefined)?.user
  if (!user) return null

  const id = typeof user.id === 'string' && user.id
    ? user.id
    : typeof user.sub === 'string' && user.sub
      ? user.sub
      : ''
  if (!id) return null

  return {
    id,
    email: typeof user.email === 'string' ? user.email : undefined
  }
}

export function isAdminUser(event: H3Event, user: SessionIdentity | null): boolean {
  if (isDevelopment()) return true
  if (!user) return false

  const config = useRuntimeConfig(event)
  const adminEmails = parseList(config.adminEmails).map(email => email.toLowerCase())
  const adminUserIds = parseList(config.adminUserIds)

  if (user.email && adminEmails.includes(user.email.toLowerCase())) return true
  return adminUserIds.includes(user.id)
}

export async function requireAdmin(
  event: H3Event,
  message = 'Endast admin kan ändra delade mappningar'
): Promise<SessionIdentity> {
  const user = await getOptionalSessionUser(event)
  if (!user) {
    throw createError({ statusCode: 401, message: 'Inloggning krävs' })
  }
  if (!isAdminUser(event, user)) {
    throw createError({ statusCode: 403, message })
  }
  return user
}

export async function requireSessionUser(event: H3Event): Promise<SessionIdentity> {
  const user = await getOptionalSessionUser(event)
  if (!user) {
    throw createError({ statusCode: 401, message: 'Inloggning krävs' })
  }
  return user
}
