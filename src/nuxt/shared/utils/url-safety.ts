export interface RecipeUrlValidation {
  valid: boolean
  error?: string
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(part => Number(part))
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false
  }

  const [a, b] = parts as [number, number, number, number]

  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
}

function isPrivateIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase()
  return bare === '::1'
    || bare === '::'
    || bare.startsWith('fc')
    || bare.startsWith('fd')
    || bare.startsWith('fe80')
}

/**
 * Tillåter bara http(s) mot publika värdnamn. Recipe-importen hämtar
 * godtyckliga URL:er från servern, så interna adresser/metadata-endpoints
 * måste nekas.
 */
export function validateRecipeUrl(raw: unknown): RecipeUrlValidation {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { valid: false, error: 'URL saknas' }
  }

  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { valid: false, error: 'Ogiltig URL' }
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, error: 'Endast http- och https-länkar stöds' }
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')

  const blockedHostname = host === 'localhost'
    || host === 'metadata.google.internal'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || isPrivateIpv4(host)
    || isPrivateIpv6(host)

  if (blockedHostname) {
    return { valid: false, error: 'Länken pekar på en intern adress' }
  }

  return { valid: true }
}
