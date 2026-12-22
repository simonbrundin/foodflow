/** Handla-butiken som Foodflows ICA-produktsynk och ICA-varukorg använder. */
export const DEFAULT_ICA_STORE_ID = '1004599'

const DEFAULT_HANDLA_BASE_URL = 'https://handlaprivatkund.ica.se'
const DEFAULT_IMS_BASE_URL = 'https://ims.icagruppen.se'
const HANDLA_CLIENT_ID = 'OcadoB2C'
const ICA_CUSTOMERS_ACR = 'urn:se:curity:authentication:html-form:IcaCustomers'
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
const CSRF_TOKEN_RE = /"csrf"\s*:\s*\{\s*"token"\s*:\s*"([^"]+)"/i

export class IcaApiError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'IcaApiError'
    this.status = status
  }
}

export interface IcaClientOptions {
  fetchImpl?: typeof fetch
  handlaBaseUrl?: string
  imsBaseUrl?: string
  storeId?: string
  now?: () => Date
}

export function normalizeIcaPersonalNumber(input: string, now: Date = new Date()): string {
  const cleaned = input.trim().replace(/[-\s]/g, '')
  if (!/^\d{10}$/.test(cleaned) && !/^\d{12}$/.test(cleaned)) {
    throw new IcaApiError('Personnumret måste anges som ååååmmddnnnn eller ååmmdd-nnnn')
  }
  if (cleaned.length === 12) return cleaned

  const shortYear = Number(cleaned.slice(0, 2))
  let fullYear = 2000 + shortYear
  if (now.getFullYear() - fullYear < 16) fullYear -= 100
  return `${fullYear}${cleaned.slice(2)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readQuantity(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  if (isRecord(value)) {
    return readQuantity(value.quantityInBasket ?? value.quantity ?? value.amount)
  }
  return undefined
}

export type IcaCartPayload = Record<string, unknown>

function unwrapCart(payload: unknown): IcaCartPayload | null {
  if (!isRecord(payload)) return null
  if (Array.isArray(payload.items) || Array.isArray(payload.itemGroups)) return payload
  if (isRecord(payload.basket)) return payload.basket
  if (isRecord(payload.cart)) return payload.cart
  return payload
}

/**
 * Läser ut productId -> antal ur Handlas aktiva varukorg. Handla svarar med
 * antingen `items` (vanligast) eller `itemGroups[].items`. Returnerar null om
 * strukturen inte känns igen så att anroparen kan avbryta innan något skrivs.
 */
export function extractIcaCartQuantities(payload: unknown): Map<string, number> | null {
  const cart = unwrapCart(payload)
  if (!cart) return null
  const quantities = new Map<string, number>()

  if (Array.isArray(cart.items)) {
    for (const raw of cart.items) {
      if (!isRecord(raw)) return null
      const productId = asString(raw.productId)
      const quantity = readQuantity(raw.quantity) ?? readQuantity(raw.quantityInBasket)
      if (!productId || quantity === undefined) return null
      quantities.set(productId, (quantities.get(productId) ?? 0) + quantity)
    }
    return quantities
  }

  if (Array.isArray(cart.itemGroups)) {
    for (const group of cart.itemGroups) {
      if (!isRecord(group)) return null
      if (!Array.isArray(group.items)) continue
      for (const raw of group.items) {
        // itemGroups kan bara innehålla produkt-id-strängar i vissa svar; då
        // saknas antal och vi kan inte räkna ut en säker diff.
        if (typeof raw === 'string' || !isRecord(raw)) return null
        const productId = asString(raw.productId)
        const quantity = readQuantity(raw.quantity) ?? readQuantity(raw.quantityInBasket)
        if (!productId || quantity === undefined) return null
        quantities.set(productId, (quantities.get(productId) ?? 0) + quantity)
      }
    }
    return quantities
  }

  return null
}

function decodeBasicHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&aring;/gi, 'å')
    .replace(/&auml;/gi, 'ä')
    .replace(/&ouml;/gi, 'ö')
    .replace(/&#39;/gi, '\'')
}

function stripHtml(value: string): string {
  return decodeBasicHtml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function parseIcaLoginError(html: string): string | undefined {
  const danger = /class="[^"]*alert-danger[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(html)
  if (danger?.[1]) {
    const text = stripHtml(danger[1])
    if (text) return text
  }

  const errorMessage = /class="[^"]*error-message[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(html)
  if (errorMessage?.[1]) {
    const text = stripHtml(errorMessage[1])
    if (text) return text
  }

  return undefined
}

function extractHiddenInputValue(html: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tag = new RegExp(`<input\\b[^>]*\\bname=["']${escaped}["'][^>]*>`, 'i').exec(html)?.[0]
  if (!tag) return undefined
  const value = /\bvalue=["']([^"']*)["']/i.exec(tag)?.[1]
  return value ? decodeBasicHtml(value) : undefined
}

function parseHandlaCsrf(html: string): string | undefined {
  return CSRF_TOKEN_RE.exec(html)?.[1]
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

function hostMatchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

function pathMatches(requestPath: string, cookiePath: string): boolean {
  if (!cookiePath || cookiePath === '/') return true
  if (requestPath === cookiePath) return true
  if (!requestPath.startsWith(cookiePath)) return false
  return cookiePath.endsWith('/') || requestPath.charAt(cookiePath.length) === '/'
}

function defaultCookiePath(pathname: string): string {
  if (!pathname.startsWith('/')) return '/'
  const lastSlash = pathname.lastIndexOf('/')
  return lastSlash <= 0 ? '/' : pathname.slice(0, lastSlash)
}

interface StoredCookie {
  name: string
  value: string
  domain: string
  hostOnly: boolean
  path: string
}

/**
 * Ren HTTP-klient mot ICA:s onlinehandel (Handla). Inloggningen går via
 * IMS `IcaCustomers` (personnummer + lösenord) och ger en sessionscookie på
 * handlaprivatkund.ica.se. Varukorgsanropen använder X-CSRF-TOKEN och
 * apply-quantity tar relativa kvantitetsändringar.
 */
export class IcaClient {
  private readonly fetchImpl: typeof fetch
  private readonly handlaBaseUrl: string
  private readonly imsBaseUrl: string
  private readonly storeId: string
  private readonly now: () => Date
  private readonly cookies: StoredCookie[] = []
  private csrfToken: string | null = null

  constructor(options: IcaClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.handlaBaseUrl = (options.handlaBaseUrl ?? DEFAULT_HANDLA_BASE_URL).replace(/\/+$/, '')
    this.imsBaseUrl = (options.imsBaseUrl ?? DEFAULT_IMS_BASE_URL).replace(/\/+$/, '')
    this.storeId = options.storeId ?? DEFAULT_ICA_STORE_ID
    this.now = options.now ?? (() => new Date())
  }

  private get storeBaseUrl(): string {
    return `${this.handlaBaseUrl}/stores/${encodeURIComponent(this.storeId)}`
  }

  private storeCookies(response: Response, requestUrl: URL): void {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] }
    const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : []
    for (const header of setCookies) {
      const segments = header.split(';')
      const first = segments.shift()
      if (!first) continue
      const equalsIndex = first.indexOf('=')
      if (equalsIndex <= 0) continue

      const name = first.slice(0, equalsIndex).trim()
      const value = first.slice(equalsIndex + 1).trim()
      let domainAttribute: string | undefined
      let path = defaultCookiePath(requestUrl.pathname)
      let maxAge: number | undefined

      for (const segment of segments) {
        const attrEqualsIndex = segment.indexOf('=')
        const key = (attrEqualsIndex >= 0 ? segment.slice(0, attrEqualsIndex) : segment).trim().toLowerCase()
        const attrValue = attrEqualsIndex >= 0 ? segment.slice(attrEqualsIndex + 1).trim() : ''
        if (key === 'domain' && attrValue) {
          domainAttribute = attrValue.toLowerCase().replace(/^\./, '')
        } else if (key === 'path' && attrValue) {
          path = attrValue
        } else if (key === 'max-age') {
          const parsed = Number(attrValue)
          if (Number.isFinite(parsed)) maxAge = parsed
        }
      }

      const host = requestUrl.hostname.toLowerCase()
      const domain = domainAttribute ?? host
      const hostOnly = !domainAttribute
      if (domainAttribute && !hostMatchesDomain(host, domain)) continue

      const existingIndex = this.cookies.findIndex(cookie =>
        cookie.name === name && cookie.domain === domain && cookie.path === path
      )
      if (maxAge !== undefined && maxAge <= 0) {
        if (existingIndex >= 0) this.cookies.splice(existingIndex, 1)
        continue
      }

      const stored: StoredCookie = { name, value, domain, hostOnly, path }
      if (existingIndex >= 0) this.cookies[existingIndex] = stored
      else this.cookies.push(stored)
    }
  }

  private cookieHeader(url: URL): string {
    const host = url.hostname.toLowerCase()
    return this.cookies
      .filter((cookie) => {
        const domainMatches = cookie.hostOnly
          ? host === cookie.domain
          : hostMatchesDomain(host, cookie.domain)
        return domainMatches && pathMatches(url.pathname, cookie.path)
      })
      .map(cookie => `${cookie.name}=${cookie.value}`)
      .join('; ')
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const parsed = new URL(url)
    const headers = new Headers(init.headers)
    if (!headers.has('User-Agent')) headers.set('User-Agent', BROWSER_UA)
    if (!headers.has('Accept-Language')) headers.set('Accept-Language', 'sv-SE,sv;q=0.9,en;q=0.8')
    const cookie = this.cookieHeader(parsed)
    if (cookie) headers.set('Cookie', cookie)

    const response = await this.fetchImpl(url, { ...init, headers, redirect: 'manual' })
    this.storeCookies(response, parsed)
    return response
  }

  private isAllowedRedirectOrigin(url: URL): boolean {
    const allowed = new Set([
      new URL(this.handlaBaseUrl).origin,
      new URL(this.imsBaseUrl).origin
    ])
    return allowed.has(url.origin)
  }

  private async continueRedirects(
    initialResponse: Response,
    initialUrl: string,
    initialInit: RequestInit
  ): Promise<{ response: Response, url: string }> {
    let response = initialResponse
    let currentUrl = initialUrl
    let currentInit = initialInit
    let hops = 0

    while (isRedirectStatus(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new IcaApiError('ICA svarade med en omdirigering utan mål')

      let nextUrl: URL
      try {
        nextUrl = new URL(location, currentUrl)
      } catch {
        throw new IcaApiError('ICA svarade med en ogiltig omdirigering')
      }
      if (!this.isAllowedRedirectOrigin(nextUrl)) {
        throw new IcaApiError('ICA försökte omdirigera inloggningen till en oväntad adress')
      }
      if (++hops > 10) throw new IcaApiError('För många omdirigeringar vid ICA-inloggningen')

      const method = (currentInit.method ?? 'GET').toUpperCase()
      const nextInit: RequestInit = { ...currentInit }
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')) {
        nextInit.method = 'GET'
        delete nextInit.body
        const headers = new Headers(currentInit.headers)
        headers.delete('content-type')
        headers.delete('content-length')
        nextInit.headers = headers
      }

      currentUrl = nextUrl.toString()
      currentInit = nextInit
      response = await this.request(currentUrl, currentInit)
    }

    return { response, url: currentUrl }
  }

  private async fetchFollowingRedirects(
    url: string,
    init: RequestInit
  ): Promise<{ response: Response, url: string }> {
    const response = await this.request(url, init)
    return await this.continueRedirects(response, url, init)
  }

  private assertLoggedIntoHandla(response: Response, url: string): void {
    const parsed = new URL(url)
    if (parsed.origin !== new URL(this.handlaBaseUrl).origin) {
      throw new IcaApiError('ICA-inloggningen gick inte att slutföra')
    }
    if (parsed.pathname.endsWith('/login')) {
      throw new IcaApiError('ICA avvisade inloggningen – kontrollera personnummer och lösenord', 401)
    }
    if (!response.ok) {
      throw new IcaApiError(`ICA-inloggningen misslyckades (${response.status})`, response.status)
    }
  }

  async login(username: string, password: string): Promise<void> {
    const personNumber = normalizeIcaPersonalNumber(username, this.now())
    if (!password) throw new IcaApiError('Lösenord krävs')

    const start = await this.fetchFollowingRedirects(`${this.storeBaseUrl}/login`, {
      method: 'GET',
      headers: { Accept: HTML_ACCEPT }
    })
    if (!start.response.ok) {
      throw new IcaApiError(`Kunde inte starta ICA-inloggningen (${start.response.status})`, start.response.status)
    }

    const formUrl = `${this.imsBaseUrl}/authn/authenticate/IcaCustomers`
    const formResponse = await this.request(formUrl, {
      method: 'GET',
      headers: { Accept: HTML_ACCEPT }
    })
    if (!formResponse.ok) {
      throw new IcaApiError(`Kunde inte öppna ICA-inloggningen (${formResponse.status})`, formResponse.status)
    }
    await formResponse.text().catch(() => '')

    const loginInit: RequestInit = {
      method: 'POST',
      headers: {
        Accept: HTML_ACCEPT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: this.imsBaseUrl,
        Referer: formUrl
      },
      body: new URLSearchParams({ userName: personNumber, password }).toString()
    }
    let response = await this.request(formUrl, loginInit)
    let currentUrl = formUrl
    let finalResponse: Response

    if (isRedirectStatus(response.status)) {
      const followed = await this.continueRedirects(response, currentUrl, loginInit)
      finalResponse = followed.response
      currentUrl = followed.url
      this.assertLoggedIntoHandla(finalResponse, currentUrl)
    } else if (response.status >= 400) {
      const body = await response.text().catch(() => '')
      const message = parseIcaLoginError(body) ?? 'ICA avvisade inloggningen – kontrollera personnummer och lösenord'
      throw new IcaApiError(message, response.status === 400 ? 401 : response.status)
    } else {
      const body = await response.text().catch(() => '')
      const errorMessage = parseIcaLoginError(body)
      if (errorMessage) throw new IcaApiError(errorMessage, 401)

      const state = extractHiddenInputValue(body, 'state')
      const token = extractHiddenInputValue(body, 'token')
      if (!state || !token) throw new IcaApiError('Kunde inte slutföra ICA-inloggningen')

      const authorizeUrl = `${this.imsBaseUrl}/oauth/v2/authorize?${new URLSearchParams({
        client_id: HANDLA_CLIENT_ID,
        forceAuthN: 'true',
        acr: ICA_CUSTOMERS_ACR
      }).toString()}`
      const authorizeInit: RequestInit = {
        method: 'POST',
        headers: {
          Accept: HTML_ACCEPT,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: this.imsBaseUrl
        },
        body: new URLSearchParams({ token, state }).toString()
      }
      response = await this.request(authorizeUrl, authorizeInit)
      if (isRedirectStatus(response.status)) {
        const followed = await this.continueRedirects(response, authorizeUrl, authorizeInit)
        finalResponse = followed.response
        currentUrl = followed.url
        this.assertLoggedIntoHandla(finalResponse, currentUrl)
      } else {
        const authorizeBody = await response.text().catch(() => '')
        const message = parseIcaLoginError(authorizeBody) ?? 'Kunde inte slutföra ICA-inloggningen'
        throw new IcaApiError(message, response.status)
      }
    }

    if ((finalResponse.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) {
      const html = await finalResponse.text().catch(() => '')
      const csrf = parseHandlaCsrf(html)
      if (csrf) this.csrfToken = csrf
    }
  }

  private apiHeaders(): Record<string, string> {
    return {
      Accept: 'application/json',
      Origin: this.handlaBaseUrl,
      Referer: `${this.storeBaseUrl}/`,
      'ecom-request-source': 'web',
      'ecom-request-source-version': '2.0.0'
    }
  }

  private assertApiResponse(response: Response, context: string): void {
    if (response.headers.has('x-amzn-waf-action')) {
      throw new IcaApiError('ICA:s bot-skydd blockerade förfrågan – försök igen om en stund', response.status)
    }
    if (response.status === 401 || response.status === 403) {
      throw new IcaApiError('ICA-inloggningen har gått ut – testa anslutningen igen', response.status)
    }
    if (!response.ok) {
      throw new IcaApiError(`${context} (${response.status})`, response.status)
    }
  }

  async getCsrfToken(): Promise<string> {
    if (this.csrfToken) return this.csrfToken

    const response = await this.request(`${this.storeBaseUrl}/`, {
      method: 'GET',
      headers: { Accept: HTML_ACCEPT, Referer: `${this.storeBaseUrl}/` }
    })
    if (isRedirectStatus(response.status) || response.status === 401 || response.status === 403) {
      throw new IcaApiError('ICA-inloggningen har gått ut – testa anslutningen igen', 401)
    }
    if (!response.ok) {
      throw new IcaApiError(`Kunde inte hämta ICA-butikssidan (${response.status})`, response.status)
    }
    const html = await response.text().catch(() => '')
    const token = parseHandlaCsrf(html)
    if (!token) throw new IcaApiError('Kunde inte hitta CSRF-token för ICA-varukorgen')
    this.csrfToken = token
    return token
  }

  async getCart(): Promise<IcaCartPayload> {
    const response = await this.request(`${this.storeBaseUrl}/api/cart/v1/carts/active`, {
      method: 'GET',
      headers: this.apiHeaders()
    })
    this.assertApiResponse(response, 'Kunde inte hämta ICA-varukorgen')
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (contentType.includes('text/html')) {
      throw new IcaApiError('ICA-inloggningen har gått ut – testa anslutningen igen', 401)
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      throw new IcaApiError('ICA svarade med ogiltig varukorgsdata')
    }
    if (!isRecord(payload)) throw new IcaApiError('ICA svarade med ogiltig varukorgsdata')
    return payload
  }

  /**
   * Skickar relativa kvantitetsändringar (delta). Handla lägger till positiva
   * värden och drar ifrån negativa; 0 tar bort raden. Produkter som inte finns
   * i listan skickas aldrig, så övriga varor i kundens ICA-varukorg lämnas orörda.
   */
  async applyQuantities(updates: Array<{ productId: string, quantity: number }>): Promise<void> {
    if (updates.length === 0) return
    const url = `${this.storeBaseUrl}/api/cart/v1/carts/active/apply-quantity`

    for (let attempt = 0; attempt < 2; attempt++) {
      const csrf = await this.getCsrfToken()
      const response = await this.request(url, {
        method: 'POST',
        headers: {
          ...this.apiHeaders(),
          'Content-Type': 'application/json',
          'X-CSRF-TOKEN': csrf
        },
        body: JSON.stringify(updates)
      })

      if (response.status === 403 && attempt === 0) {
        this.csrfToken = null
        await response.text().catch(() => '')
        continue
      }

      this.assertApiResponse(response, 'Kunde inte uppdatera ICA-varukorgen')
      const text = await response.text().catch(() => '')
      if (text.trim()) {
        try {
          JSON.parse(text)
        } catch {
          throw new IcaApiError('ICA svarade med ogiltig varukorgsdata')
        }
      }
      return
    }

    throw new IcaApiError('Kunde inte uppdatera ICA-varukorgen')
  }
}
