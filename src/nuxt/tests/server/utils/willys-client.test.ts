import { describe, it, expect } from 'vitest'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import {
  encryptWillysCredential,
  WillysApiError,
  WillysClient
} from '../../../server/utils/willys-client'

function decryptCredential(str: string, key: string): string {
  const [ivHex, saltHex, cipherB64] = Buffer.from(str, 'base64').toString('utf8').split('::')
  const derived = pbkdf2Sync(key, Buffer.from(saltHex ?? '', 'hex'), 1000, 16, 'sha1')
  const decipher = createDecipheriv('aes-128-cbc', derived, Buffer.from(ivHex ?? '', 'hex'))
  return Buffer.concat([
    decipher.update(Buffer.from(cipherB64 ?? '', 'base64')),
    decipher.final()
  ]).toString('utf8')
}

function jsonResponse(
  body: unknown,
  options: { status?: number, cookies?: string[] } = {}
): Response {
  const response = new Response(JSON.stringify(body), {
    status: options.status ?? 200,
    headers: { 'content-type': 'application/json' }
  })
  for (const cookie of options.cookies ?? []) {
    response.headers.append('set-cookie', cookie)
  }
  return response
}

interface RecordedRequest {
  url: string
  path: string
  method: string
  headers: Headers
  body?: string
}

function createFakeFetch(handler: (request: RecordedRequest) => Response) {
  const calls: RecordedRequest[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const request: RecordedRequest = {
      url,
      path: new URL(url).pathname,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined
    }
    calls.push(request)
    return handler(request)
  }) as typeof fetch
  return { fetchImpl, calls }
}

describe('encryptWillysCredential', () => {
  it('produces a decryptable payload with a 16-digit key', () => {
    const encrypted = encryptWillysCredential('hemligt-värde')
    expect(encrypted.key).toMatch(/^\d{16}$/)

    const combined = Buffer.from(encrypted.str, 'base64').toString('utf8')
    expect(combined).toMatch(/^[0-9a-f]{32}::[0-9a-f]{32}::[A-Za-z0-9+/=]+$/)
    expect(decryptCredential(encrypted.str, encrypted.key)).toBe('hemligt-värde')
  })
})

describe('WillysClient', () => {
  it('logs in, reads the cart and sets absolute quantities', async () => {
    let csrfCalls = 0
    const { fetchImpl, calls } = createFakeFetch((request) => {
      if (request.path === '/api/config') {
        return jsonResponse({}, { cookies: ['__Host-csrf-token=csrf-cookie; Path=/'] })
      }
      if (request.path === '/axfood/rest/csrf-token') {
        csrfCalls += 1
        if (csrfCalls === 1) {
          return jsonResponse('csrf-anon', { cookies: ['JSESSIONID=anon; Path=/'] })
        }
        return jsonResponse(`csrf-${csrfCalls}`, { cookies: ['JSESSIONID=auth; Path=/'] })
      }
      if (request.path === '/login') {
        return jsonResponse({ login_successful: 'true' }, {
          cookies: ['axfoodRememberMe=remember; Path=/']
        })
      }
      if (request.path === '/axfood/rest/cart/addProducts') {
        return jsonResponse({})
      }
      if (request.path === '/axfood/rest/cart') {
        return jsonResponse({
          products: [{ code: '101', name: 'Mjölk', quantity: 2 }],
          totalPrice: '33,80 kr',
          totalUnitCount: 2
        })
      }
      return jsonResponse({}, { status: 404 })
    })

    const client = new WillysClient({ fetchImpl, baseUrl: 'https://willys.test' })
    await client.login('199105154372', 'super-hemligt')

    const login = calls.find(call => call.path === '/login')
    expect(login?.method).toBe('POST')
    const loginHeaders = login?.headers
    expect(loginHeaders?.get('x-csrf-token')).toBeNull()
    expect(loginHeaders?.get('cookie')).toContain('JSESSIONID=anon')
    expect(loginHeaders?.get('cookie')).toContain('__Host-csrf-token=csrf-cookie')

    const loginBody = JSON.parse(login?.body ?? '{}') as Record<string, string | boolean>
    expect(loginBody.j_remember_me).toBe(true)
    expect(decryptCredential(String(loginBody.j_username), String(loginBody.j_username_key)))
      .toBe('199105154372')
    expect(decryptCredential(String(loginBody.j_password), String(loginBody.j_password_key)))
      .toBe('super-hemligt')

    const cart = await client.addToCart([
      { code: '101', qty: 2 },
      { code: '202', qty: 0 }
    ])

    expect(cart.totalPrice).toBe('33,80 kr')

    const add = calls.find(call => call.path === '/axfood/rest/cart/addProducts')
    expect(add?.method).toBe('POST')
    expect(add?.headers.get('x-csrf-token')).toBe('csrf-3')
    expect(add?.headers.get('cookie')).toContain('JSESSIONID=auth')
    expect(add?.headers.get('cookie')).toContain('axfoodRememberMe=remember')
    expect(JSON.parse(add?.body ?? '{}')).toEqual({
      products: [
        {
          productCodePost: '101',
          qty: 2,
          pickUnit: 'pieces',
          hideDiscountToolTip: false,
          noReplacementFlag: false
        },
        {
          productCodePost: '202',
          qty: 0,
          pickUnit: 'pieces',
          hideDiscountToolTip: false,
          noReplacementFlag: false
        }
      ]
    })
  })

  it('throws when Willys rejects the login', async () => {
    const { fetchImpl } = createFakeFetch((request) => {
      if (request.path === '/api/config') return jsonResponse({})
      if (request.path === '/axfood/rest/csrf-token') {
        return jsonResponse('csrf-anon', { cookies: ['JSESSIONID=anon; Path=/'] })
      }
      if (request.path === '/login') {
        return jsonResponse({
          login_successful: 'false',
          message: 'login.b2c.ssn.loginErrorMessage.badcredentials'
        })
      }
      return jsonResponse({}, { status: 404 })
    })

    const client = new WillysClient({ fetchImpl, baseUrl: 'https://willys.test' })
    await expect(client.login('user', 'fel')).rejects.toBeInstanceOf(WillysApiError)
  })
})
