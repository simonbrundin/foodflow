import { describe, it, expect } from 'vitest'
import {
  IcaApiError,
  IcaClient,
  extractIcaCartQuantities,
  normalizeIcaPersonalNumber
} from '../../../server/utils/ica-client'

const HANDLA = 'handlaprivatkund.ica.se'
const IMS = 'ims.icagruppen.se'
const STORE_ID = '1004599'

interface RecordedRequest {
  url: string
  path: string
  method: string
  headers: Headers
  body?: string
}

function createFakeFetch(handler: (request: RecordedRequest, rawRequest: string) => Response) {
  const calls: RecordedRequest[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const parsed = new URL(url)
    const request: RecordedRequest = {
      url,
      path: parsed.pathname,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined
    }
    calls.push(request)
    return handler(request, url)
  }) as typeof fetch
  return { fetchImpl, calls }
}

function redirect(location: string, setCookies: string[] = []): Response {
  const response = new Response(null, {
    status: 302,
    headers: { location }
  })
  for (const cookie of setCookies) response.headers.append('set-cookie', cookie)
  return response
}

function html(body: string, status = 200, setCookies: string[] = []): Response {
  const response = new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  })
  for (const cookie of setCookies) response.headers.append('set-cookie', cookie)
  return response
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

interface IcaFakeOptions {
  loginPost?: (request: RecordedRequest) => Response
  csrfTokens?: string[]
  cartPayload?: unknown
  applyHandler?: (request: RecordedRequest) => Response
}

function createIcaFakeFetch(options: IcaFakeOptions = {}) {
  const csrfTokens = options.csrfTokens ?? ['csrf-token-1']
  let csrfCalls = 0
  let oauthCalls = 0

  return createFakeFetch((request) => {
    const url = new URL(request.url)

    if (url.hostname === HANDLA && url.pathname === `/stores/${STORE_ID}/login`) {
      return redirect(
        `https://${IMS}/oauth/v2/authorize?response_type=code&client_id=OcadoB2C&redirect_uri=https%3A%2F%2F${HANDLA}%2Fsso-login`,
        [
          `global_sid=handla-session; Path=/; Domain=${HANDLA}; HttpOnly`,
          `basePath=/stores/${STORE_ID}; Path=/sso-login; Domain=${HANDLA}`
        ]
      )
    }

    if (url.hostname === IMS && url.pathname === '/oauth/v2/authorize' && request.method === 'GET') {
      oauthCalls += 1
      if (oauthCalls === 1) {
        return redirect(`/authn/authenticate?serviceProviderId=oauth&state=R_abc&client_id=OcadoB2C`, [
          `sessionid=ims-session; Path=/; Domain=.${IMS}; HttpOnly`,
          `ims-path=only-authn; Path=/authn/authenticate; Domain=.${IMS}`
        ])
      }
      return redirect(`https://${HANDLA}/sso-login?code=abc&state=web__1`)
    }

    if (url.hostname === IMS && url.pathname === '/authn/authenticate') {
      return html('<html>chooser</html>')
    }

    if (url.hostname === IMS && url.pathname === '/authn/authenticate/IcaCustomers') {
      if (request.method === 'GET') {
        return html('<form method="post" action="/authn/authenticate/IcaCustomers"><input name="userName"><input name="password"></form>')
      }
      if (options.loginPost) return options.loginPost(request)
      return redirect('/oauth/v2/authorize?client_id=OcadoB2C&state=R_abc')
    }

    if (url.hostname === IMS && url.pathname === '/oauth/v2/authorize' && request.method === 'POST') {
      return redirect(`https://${HANDLA}/sso-login?code=abc&state=web__1`)
    }

    if (url.hostname === HANDLA && url.pathname === '/sso-login') {
      return redirect(`/stores/${STORE_ID}/`, [
        `ecom-session=logged-in; Path=/; Domain=${HANDLA}`
      ])
    }

    if (url.hostname === HANDLA && url.pathname === `/stores/${STORE_ID}/`) {
      const token = csrfTokens[Math.min(csrfCalls, csrfTokens.length - 1)] ?? ''
      csrfCalls += 1
      return html(`<html><script>window.__STATE__={"csrf":{"token":"${token}"}}</script></html>`)
    }

    if (url.hostname === HANDLA && url.pathname === `/stores/${STORE_ID}/api/cart/v1/carts/active`) {
      return jsonResponse(options.cartPayload ?? {
        items: [{ productId: 'p1', quantity: 1, itemType: 'BASKET_ITEM' }]
      })
    }

    if (url.hostname === HANDLA && url.pathname === `/stores/${STORE_ID}/api/cart/v1/carts/active/apply-quantity`) {
      if (options.applyHandler) return options.applyHandler(request)
      return jsonResponse({ basketUpdateResult: { items: [{ productId: 'p1', quantity: 3 }] } })
    }

    return jsonResponse({}, 404)
  })
}

describe('normalizeIcaPersonalNumber', () => {
  const now = new Date('2026-12-22T12:00:00Z')

  it('tar bort bindestreck och gör tio siffror till tolv', () => {
    expect(normalizeIcaPersonalNumber('900101-1234', now)).toBe('199001011234')
    expect(normalizeIcaPersonalNumber(' 19900101-1234 ', now)).toBe('199001011234')
    expect(normalizeIcaPersonalNumber('199001011234', now)).toBe('199001011234')
  })

  it('hanterar personnummer från 2000-talet utifrån dagens datum', () => {
    expect(normalizeIcaPersonalNumber('1001011234', now)).toBe('201001011234')
    expect(normalizeIcaPersonalNumber('1201011234', now)).toBe('191201011234')
  })

  it('avvisar ogiltigt format', () => {
    expect(() => normalizeIcaPersonalNumber('abc', now)).toThrow(IcaApiError)
    expect(() => normalizeIcaPersonalNumber('900101123', now)).toThrow(IcaApiError)
  })
})

describe('extractIcaCartQuantities', () => {
  it('läser items och summerar samma produkt', () => {
    const map = extractIcaCartQuantities({
      items: [
        { productId: 'a', quantity: 2 },
        { productId: 'a', quantity: 1 },
        { productId: 'b', quantity: 4 }
      ]
    })
    expect(map?.get('a')).toBe(3)
    expect(map?.get('b')).toBe(4)
  })

  it('klarar tom varukorg', () => {
    expect(extractIcaCartQuantities({ items: [] })?.size).toBe(0)
  })

  it('läser itemGroups med objekt och quantityInBasket', () => {
    const map = extractIcaCartQuantities({
      itemGroups: [{ groupName: 'Mejeri', items: [{ productId: 'a', quantity: { quantityInBasket: 2 } }] }]
    })
    expect(map?.get('a')).toBe(2)
  })

  it('ger null för en okänd struktur', () => {
    expect(extractIcaCartQuantities({ foo: 'bar' })).toBeNull()
    expect(extractIcaCartQuantities({ itemGroups: [{ items: ['a'] }] })).toBeNull()
  })
})

describe('IcaClient', () => {
  it('loggar in via IMS IcaCustomers, behåller cookies och uppdaterar varukorgen med CSRF', async () => {
    const { fetchImpl, calls } = createIcaFakeFetch()

    const client = new IcaClient({ fetchImpl, storeId: STORE_ID })
    await client.login('900101-1234', '123456')

    const postLogin = calls.find(call => call.method === 'POST' && call.path === '/authn/authenticate/IcaCustomers')
    expect(postLogin?.body).toBe('userName=199001011234&password=123456')
    expect(postLogin?.headers.get('content-type')).toContain('application/x-www-form-urlencoded')
    expect(postLogin?.headers.get('cookie')).toContain('sessionid=ims-session')
    expect(postLogin?.headers.get('cookie')).toContain('ims-path=only-authn')

    const storePage = calls.find(call => call.path === `/stores/${STORE_ID}/` && call.method === 'GET')
    expect(storePage?.headers.get('cookie')).toContain('global_sid=handla-session')
    expect(storePage?.headers.get('cookie')).toContain('ecom-session=logged-in')
    expect(storePage?.headers.get('cookie')).not.toContain('basePath')

    const cart = await client.getCart()
    expect(extractIcaCartQuantities(cart)?.get('p1')).toBe(1)

    await client.applyQuantities([{ productId: 'p1', quantity: 2 }])

    const apply = calls.find(call => call.path === `/stores/${STORE_ID}/api/cart/v1/carts/active/apply-quantity`)
    expect(apply?.method).toBe('POST')
    expect(apply?.headers.get('x-csrf-token')).toBe('csrf-token-1')
    expect(apply?.headers.get('origin')).toBe(`https://${HANDLA}`)
    expect(apply?.headers.get('referer')).toBe(`https://${HANDLA}/stores/${STORE_ID}/`)
    expect(apply?.headers.get('cookie')).toContain('ecom-session=logged-in')
    expect(JSON.parse(apply?.body ?? '[]')).toEqual([{ productId: 'p1', quantity: 2 }])
  })

  it('ger tydligt fel när ICA avvisar inloggningen', async () => {
    const { fetchImpl, calls } = createIcaFakeFetch({
      loginPost: () => html(
        '<div class="alert alert-danger" aria-live="polite">Fel personnummer och/eller lösenord<br/></div>',
        400
      )
    })
    const client = new IcaClient({ fetchImpl, storeId: STORE_ID })

    await expect(client.login('900101-1234', 'fel-lösen')).rejects.toMatchObject({
      name: 'IcaApiError',
      message: 'Fel personnummer och/eller lösenord',
      status: 401
    })
    expect(calls.some(call => call.path === '/sso-login')).toBe(false)
  })

  it('hanterar IMS sida med hidden state och token efter lösenordsinloggning', async () => {
    let loginPostCalls = 0
    const { fetchImpl, calls } = createIcaFakeFetch({
      loginPost: () => {
        loginPostCalls += 1
        if (loginPostCalls === 1) {
          return html(
            '<form method="post" action="/oauth/v2/authorize"><input type="hidden" name="state" value="state-1"><input type="hidden" name="token" value="token-1"></form>'
          )
        }
        return redirect(`https://${HANDLA}/sso-login?code=abc`)
      }
    })
    const client = new IcaClient({ fetchImpl, storeId: STORE_ID })

    await client.login('900101-1234', '123456')

    const authorizePost = calls.find(call =>
      call.method === 'POST' && call.path === '/oauth/v2/authorize'
    )
    expect(authorizePost?.body).toBe('token=token-1&state=state-1')
    expect(new URL(authorizePost?.url ?? 'https://x').searchParams.get('client_id')).toBe('OcadoB2C')
    expect(calls.some(call => call.path === '/sso-login')).toBe(true)
  })

  it('förnyar CSRF-token och försöker igen vid 403', async () => {
    let applyCalls = 0
    const { fetchImpl, calls } = createIcaFakeFetch({
      csrfTokens: ['csrf-old', 'csrf-new'],
      applyHandler: () => {
        applyCalls += 1
        if (applyCalls === 1) return jsonResponse({}, 403)
        return jsonResponse({ basketUpdateResult: { items: [] } })
      }
    })
    const client = new IcaClient({ fetchImpl, storeId: STORE_ID })
    await client.login('900101-1234', '123456')

    await client.applyQuantities([{ productId: 'p1', quantity: 1 }])

    const applies = calls.filter(call =>
      call.path === `/stores/${STORE_ID}/api/cart/v1/carts/active/apply-quantity`
    )
    expect(applies).toHaveLength(2)
    expect(applies[0]?.headers.get('x-csrf-token')).toBe('csrf-old')
    expect(applies[1]?.headers.get('x-csrf-token')).toBe('csrf-new')
  })

  it('vägrar följa omdirigeringar till oväntade domäner', async () => {
    const { fetchImpl, calls } = createFakeFetch(() => {
      return redirect('https://evil.example/collect')
    })
    const client = new IcaClient({ fetchImpl, storeId: STORE_ID })

    await expect(client.login('900101-1234', '123456')).rejects.toBeInstanceOf(IcaApiError)
    expect(calls.some(call => call.url.startsWith('https://evil.example'))).toBe(false)
  })
})
