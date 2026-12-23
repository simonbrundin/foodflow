import { createHash, randomBytes } from 'crypto'

const TOKEN_PREFIX = 'ffscan_'

/** Skapa en ny hemlig enhets-token. Klartexten visas bara en gång för användaren. */
export function generateScannerToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
}

/** Enhetens token lagras aldrig i klartext - bara SHA-256-hashen. */
export function hashScannerToken(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex')
}

/** Plocka ut bearer-token ur Authorization-huvudet. */
export function extractBearerToken(header: string | undefined | null): string | null {
  if (!header) return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  return token || null
}
