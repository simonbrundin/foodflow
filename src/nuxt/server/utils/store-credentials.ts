import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

const FORMAT_VERSION = 'v1'
const IV_BYTES = 12
const HKDF_INFO = 'foodflow:store-credentials:v1'
const DEV_FALLBACK_SECRET = 'foodflow-dev-insecure-store-credentials'

export interface StoreCredentials {
  username: string
  password: string
}

export type StoreCredentialSource = 'user' | 'development-env'

export interface ResolvedStoreCredentials {
  credentials: StoreCredentials
  source: StoreCredentialSource
}

/**
 * Härleder en 32-byte AES-nyckel ur en hemlighet. Hemligheten är antingen
 * STORE_CREDENTIALS_KEY eller NUXT_SESSION_PASSWORD (se getStoreCredentialsKey).
 */
export function deriveStoreCredentialsKey(secret: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), HKDF_INFO, 32))
}

/**
 * Nyckel för att kryptera butikskonton (Willys-lösenord) i databasen.
 *
 * Prioritet:
 *  1. STORE_CREDENTIALS_KEY (dedikerad nyckel, t.ex. i SOPS)
 *  2. NUXT_SESSION_PASSWORD via HKDF (finns redan i både nuxt- och api-podden)
 *  3. I utvecklingsläge en fast osäker nyckel så lokal utveckling fungerar
 *     utan miljövariabler.
 *
 * Att byta nyckel gör att redan sparade konton inte längre går att dekryptera
 * – användarna får koppla om sina butikskonton.
 */
export function getStoreCredentialsKey(): Buffer {
  const explicit = process.env.STORE_CREDENTIALS_KEY
  if (explicit) return deriveStoreCredentialsKey(explicit)

  const sessionPassword = process.env.NUXT_SESSION_PASSWORD
  if (sessionPassword) return deriveStoreCredentialsKey(sessionPassword)

  if (process.env.NODE_ENV === 'development') {
    return deriveStoreCredentialsKey(DEV_FALLBACK_SECRET)
  }

  throw new Error(
    'Ingen nyckel för butikskonton är konfigurerad (sätt STORE_CREDENTIALS_KEY eller NUXT_SESSION_PASSWORD)'
  )
}

export function encryptStoreSecret(plaintext: string, key: Buffer = getStoreCredentialsKey()): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [
    FORMAT_VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    ciphertext.toString('base64')
  ].join(':')
}

export function decryptStoreSecret(encrypted: string, key: Buffer = getStoreCredentialsKey()): string {
  const parts = encrypted.split(':')
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new Error('Okänt format för krypterad butiksuppgift')
  }
  const [, ivPart, tagPart, cipherPart] = parts
  if (!ivPart || !tagPart || !cipherPart) {
    throw new Error('Ofullständig krypterad butiksuppgift')
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64'), { authTagLength: 16 })
    decipher.setAuthTag(Buffer.from(tagPart, 'base64'))
    return Buffer.concat([
      decipher.update(Buffer.from(cipherPart, 'base64')),
      decipher.final()
    ]).toString('utf8')
  } catch {
    throw new Error('Kunde inte dekryptera butiksuppgiften (fel nyckel eller manipulerad data)')
  }
}

/**
 * Väljer vilka Willys-uppgifter som ska användas för ett varukorgs-anrop.
 *
 * En inloggad användares egen koppling har alltid företräde. Den gemensamma
 * WILLYS_USERNAME/WILLYS_PASSWORD-miljövariabeln används ENDAST i
 * utvecklingsläge, så att lokalt arbete utan Zitadel-inloggning fungerar –
 * i produktion delar aldrig två användare på samma Willys-konto.
 */
export function resolveWillysCredentials(
  userCredentials: StoreCredentials | null,
  env: Record<string, string | undefined>,
  isDevelopment: boolean
): ResolvedStoreCredentials | null {
  if (userCredentials) {
    return { credentials: userCredentials, source: 'user' }
  }

  if (isDevelopment && env.WILLYS_USERNAME && env.WILLYS_PASSWORD) {
    return {
      credentials: { username: env.WILLYS_USERNAME, password: env.WILLYS_PASSWORD },
      source: 'development-env'
    }
  }

  return null
}
