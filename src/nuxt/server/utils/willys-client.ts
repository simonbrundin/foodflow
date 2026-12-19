import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'

const DEFAULT_BASE_URL = 'https://www.willys.se'
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36'

export interface EncryptedWillysCredential {
  key: string
  str: string
}

/**
 * Willys webbklient krypterar användarnamn och lösenord i webbläsaren innan
 * POST /login. Algoritmen är deras egen (modul 513029 i Next-bundlen):
 * 16-siffrig slumpad nyckel, PBKDF2-SHA1 (1000 iterationer) med 16-byte salt
 * till AES-128-CBC, radformat base64(hex(iv)::hex(salt)::base64(chiffertext)).
 * Servern dekrypterar med nyckeln som skickas bredvid (j_username_key).
 */
export function encryptWillysCredential(plaintext: string): EncryptedWillysCredential {
  const iv = randomBytes(16)
  const salt = randomBytes(16)
  let key = ''
  for (const byte of randomBytes(16)) key += String(byte % 10)
  const derivedKey = pbkdf2Sync(key, salt, 1000, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', derivedKey, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const combined = `${iv.toString('hex')}::${salt.toString('hex')}::${encrypted.toString('base64')}`
  return { key, str: Buffer.from(combined).toString('base64') }
}

export class WillysApiError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'WillysApiError'
    this.status = status
  }
}

export interface WillysCartProduct {
  code: string
  name?: string
  quantity?: number
  pickQuantity?: number
}

export interface WillysCart {
  products?: WillysCartProduct[]
  totalPrice?: string
  totalUnitCount?: number
  totalItems?: number
}

interface LoginResponse {
  login_successful?: string
  message?: string
}

export interface WillysClientOptions {
  fetchImpl?: typeof fetch
  baseUrl?: string
}

export class WillysClient {
  private readonly fetchImpl: typeof fetch
  private readonly baseUrl: string
  private readonly cookies = new Map<string, string>()
  private csrfToken: string | null = null

  constructor(options: WillysClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
  }

  private cookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ')
  }

  private storeCookies(response: Response): void {
    const setCookies = response.headers.getSetCookie?.() ?? []
    for (const header of setCookies) {
      const pair = header.split(';')[0]
      if (!pair) continue
      const index = pair.indexOf('=')
      if (index <= 0) continue
      this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim())
    }
  }

  private async request(path: string, options: RequestInit = {}): Promise<Response> {
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`
    const headers = new Headers(options.headers)
    headers.set('Accept', 'application/json')
    headers.set('User-Agent', USER_AGENT)
    const cookie = this.cookieHeader()
    if (cookie) headers.set('Cookie', cookie)
    const method = (options.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && this.csrfToken && !path.startsWith('/login')) {
      headers.set('X-CSRF-TOKEN', this.csrfToken)
    }
    const response = await this.fetchImpl(url, { ...options, headers, redirect: 'manual' })
    this.storeCookies(response)
    return response
  }

  /** Hämtar en färsk CSRF-token (krävs för alla varukorgsanrop). */
  async getCsrfToken(): Promise<string> {
    if (!this.cookies.has('JSESSIONID')) {
      await this.request('/api/config')
    }
    const response = await this.request('/axfood/rest/csrf-token')
    if (!response.ok) {
      throw new WillysApiError(`Kunde inte hämta CSRF-token (${response.status})`, response.status)
    }
    const token = await response.json() as string
    if (typeof token !== 'string' || !token) {
      throw new WillysApiError('Oväntat CSRF-token-svar från Willys')
    }
    this.csrfToken = token
    return token
  }

  async login(username: string, password: string): Promise<void> {
    await this.getCsrfToken()
    const encryptedUsername = encryptWillysCredential(username)
    const encryptedPassword = encryptWillysCredential(password)
    const response = await this.request('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        j_username: encryptedUsername.str,
        j_username_key: encryptedUsername.key,
        j_password: encryptedPassword.str,
        j_password_key: encryptedPassword.key,
        j_remember_me: true
      })
    })
    const body = await response.json().catch(() => null) as LoginResponse | null
    if (!response.ok || body?.login_successful !== 'true') {
      throw new WillysApiError(
        'Willys avvisade inloggningen – kontrollera WILLYS_USERNAME/WILLYS_PASSWORD',
        response.ok ? 401 : response.status
      )
    }
    const location = response.headers.get('location')
    if (location) await this.request(location)
    await this.getCsrfToken()
  }

  async getCart(): Promise<WillysCart> {
    const response = await this.request('/axfood/rest/cart')
    if (!response.ok) {
      throw new WillysApiError(`Kunde inte hämta Willys-varukorgen (${response.status})`, response.status)
    }
    return await response.json() as WillysCart
  }

  /**
   * Sätter antalet för varje produktkod. Willys tolkar qty som absolut antal
   * (inte en ökning) och qty 0 tar bort raden.
   */
  async addToCart(products: Array<{ code: string, qty: number }>): Promise<WillysCart> {
    if (products.length === 0) return this.getCart()
    await this.getCsrfToken()
    const body = {
      products: products.map(product => ({
        productCodePost: product.code,
        qty: product.qty,
        pickUnit: 'pieces',
        hideDiscountToolTip: false,
        noReplacementFlag: false
      }))
    }
    const response = await this.request('/axfood/rest/cart/addProducts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (!response.ok) {
      throw new WillysApiError(`Kunde inte uppdatera Willys-varukorgen (${response.status})`, response.status)
    }
    return this.getCart()
  }

  async logout(): Promise<void> {
    try {
      await this.request('/logout')
    } catch {
      // Utloggning är städning – ett fel får inte dölja att varukorgen fylldes.
    }
    this.cookies.clear()
    this.csrfToken = null
  }
}
