import { describe, it, expect } from 'vitest'
import {
  parseWillysProductPrice,
  fetchAxfoodProductPrice,
  parseCoopProductPrice,
  fetchCoopProductPrice,
  parseIcaProductPrice,
  fetchIcaProductPrice,
  lookupProductPrice,
  normalizeProductText,
  normalizeProductUnit,
  scoreProductCandidate,
  rankProductCandidates
} from '../../../server/utils/price-sync'
import { parseIcaProducts } from '../../../server/utils/store-sync'

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

describe('Willys/Hemköp prissäkring', () => {
  it('tolkar priceValue, jämförpris och lagerstatus', () => {
    const snapshot = parseWillysProductPrice({
      name: 'Nachos Chips Salted',
      priceValue: 19.9,
      comparePrice: '39,80 kr',
      comparePriceUnit: 'kg',
      displayVolume: '500g',
      online: true,
      outOfStock: false
    })
    expect(snapshot).toEqual({
      price: 19.9,
      originalPrice: undefined,
      pricePerKg: 39.8,
      pricePerLiter: undefined,
      inStock: true
    })
  })

  it('markerar slut i lager och sätter literpris när jämförelseenheten är liter', () => {
    const snapshot = parseWillysProductPrice({
      priceValue: 14.5,
      comparePrice: '14,50 kr',
      comparePriceUnit: 'l',
      online: true,
      outOfStock: true
    })
    expect(snapshot?.inStock).toBe(false)
    expect(snapshot?.pricePerLiter).toBe(14.5)
  })

  it('returnerar null utan pris', () => {
    expect(parseWillysProductPrice({ name: 'Ingen pris' })).toBeNull()
    expect(parseWillysProductPrice(null)).toBeNull()
  })

  it('hämtar exakt produkt från rätt kedjehost och kodar produktkoden', async () => {
    let requestedUrl = ''
    const fetchImpl = (async (input: RequestInfo | URL) => {
      requestedUrl = String(input)
      return jsonResponse({ priceValue: 27.9, comparePrice: '13,95 kr', comparePriceUnit: 'kg', online: true })
    }) as typeof fetch

    const snapshot = await fetchAxfoodProductPrice('https://www.willys.se', '101250645_ST', fetchImpl)
    expect(requestedUrl).toBe('https://www.willys.se/axfood/rest/p/101250645_ST')
    expect(snapshot.price).toBe(27.9)
    expect(snapshot.pricePerKg).toBe(13.95)

    await fetchAxfoodProductPrice('https://www.hemkop.se/', '101250645_ST', fetchImpl)
    expect(requestedUrl).toBe('https://www.hemkop.se/axfood/rest/p/101250645_ST')
  })

  it('ger tydligt fel vid 400 och andra felstatusar', async () => {
    const fetchImpl400 = (async () => new Response('No product found', { status: 400 })) as typeof fetch
    await expect(fetchAxfoodProductPrice('https://www.willys.se', 'saknas', fetchImpl400))
      .rejects.toThrow('Produkten hittades inte hos Axfood')
    const fetchImpl503 = (async () => new Response('', { status: 503 })) as typeof fetch
    await expect(fetchAxfoodProductPrice('https://www.willys.se', '101250645_ST', fetchImpl503))
      .rejects.toThrow('Axfood svarade 503')
  })
})

describe('Coop prissäkring', () => {
  const payload = {
    results: {
      items: [
        { ean: '111', name: 'Fel produkt', salesPriceData: { b2cPrice: 99 } },
        {
          ean: '8718403470208',
          name: 'Avokado Mogen',
          salesPriceData: { b2cPrice: 13.9 },
          comparativePriceData: { b2cPrice: 81.76 },
          comparativePriceUnit: { unit: 'kilogram' },
          availableOnline: true
        }
      ]
    }
  }

  it('matchar exakt EAN och läser pris + jämförpris', () => {
    const snapshot = parseCoopProductPrice(payload, '8718403470208')
    expect(snapshot).toEqual({
      price: 13.9,
      originalPrice: undefined,
      pricePerKg: 81.76,
      pricePerLiter: undefined,
      inStock: true
    })
  })

  it('struntar i andra träffar och tolkar literpris samt slut i lager', () => {
    const snapshot = parseCoopProductPrice({
      results: {
        items: [
          {
            ean: '123',
            salesPriceData: { b2cPrice: 12 },
            comparativePriceData: { b2cPrice: 8 },
            comparativePriceUnit: { unit: 'liter' },
            availableOnline: false
          }
        ]
      }
    }, '123')
    expect(snapshot?.pricePerLiter).toBe(8)
    expect(snapshot?.inStock).toBe(false)
    expect(parseCoopProductPrice(payload, 'saknas')).toBeNull()
  })

  it('söker med EAN i POST-body och API-nyckel', async () => {
    let seenUrl = ''
    let seenInit: RequestInit | undefined
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenInit = init
      return jsonResponse(payload)
    }) as typeof fetch

    const snapshot = await fetchCoopProductPrice('8718403470208', fetchImpl)
    expect(snapshot.price).toBe(13.9)
    expect(seenUrl).toContain('external.api.coop.se/personalization/search/global')
    expect(seenInit?.method).toBe('POST')
    expect(seenInit?.headers instanceof Headers && seenInit.headers.get('Ocp-Apim-Subscription-Key')).toBeTruthy()
    const body = JSON.parse(String(seenInit?.body)) as { query: string }
    expect(body.query).toBe('8718403470208')
  })
})

describe('ICA prissäkring', () => {
  const bopPayload = {
    product: {
      productId: '792830b1-f02f-4275-a1bc-c44e8cd133f0',
      retailerProductId: '2063068',
      name: 'Mjölkdryck längre hållbarhet 1,3% 1,5l Klöver®',
      price: { amount: '18.30', currency: 'SEK' },
      unitPrice: {
        price: { amount: '12.20', currency: 'SEK' },
        unitName: 'PER_LITRE'
      },
      available: true,
      isInCurrentCatalog: true
    }
  }

  it('tolkar bop-svaret', () => {
    expect(parseIcaProductPrice(bopPayload)).toEqual({
      price: 18.3,
      pricePerKg: 12.2,
      pricePerLiter: 12.2,
      inStock: true
    })
  })

  it('returnerar null utan produkt/pris', () => {
    expect(parseIcaProductPrice({ product: { name: 'x' } })).toBeNull()
    expect(parseIcaProductPrice({})).toBeNull()
  })

  it('kräver session-cookie och använder retailerProductId + cookie', async () => {
    await expect(fetchIcaProductPrice('2063068', { fetchImpl: (async () => jsonResponse(bopPayload)) as typeof fetch }))
      .rejects.toThrow('session-cookie')

    let seenUrl = ''
    let seenCookie = ''
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      const headers = new Headers(init?.headers)
      seenCookie = headers.get('Cookie') ?? ''
      return jsonResponse(bopPayload)
    }) as typeof fetch

    const snapshot = await fetchIcaProductPrice('2063068', {
      icaCookie: 'aws-waf-token=abc; global_sid=def',
      fetchImpl
    })
    expect(snapshot.price).toBe(18.3)
    expect(seenUrl).toContain('/stores/1004599/api/webproductpagews/v5/products/bop?retailerProductId=2063068')
    expect(seenCookie).toContain('aws-waf-token=abc')
  })

  it('förklarar WAF-challenge vid 202', async () => {
    const fetchImpl = (async () => new Response('', { status: 202 })) as typeof fetch
    await expect(fetchIcaProductPrice('2063068', { icaCookie: 'aws-waf-token=abc', fetchImpl }))
      .rejects.toThrow('WAF-challenge')
  })

  it('klassar 405 med WAF-HTML som challenge men inte vanlig 403', async () => {
    const challengeFetch = (async () => new Response(
      '<script>window.gokuProps = { key: "x" }</script>',
      { status: 405, headers: { 'Content-Type': 'text/html' } }
    )) as typeof fetch
    await expect(fetchIcaProductPrice('2063068', { icaCookie: 'aws-waf-token=abc', fetchImpl: challengeFetch }))
      .rejects.toThrow('WAF-challenge')

    const forbiddenFetch = (async () => new Response('forbidden', { status: 403 })) as typeof fetch
    await expect(fetchIcaProductPrice('2063068', { icaCookie: 'aws-waf-token=abc', fetchImpl: forbiddenFetch }))
      .rejects.toThrow('ICA svarade 403')
  })

  it('parseIcaProducts sparar productId som externalId och retailerProductId som priceLookupId', () => {
    const products = parseIcaProducts({
      productGroups: [{
        decoratedProducts: [{
          name: 'ICA Mjölk',
          price: { value: 21.9 },
          unitPrice: { value: 14.6 },
          packSizeDescription: '1,5 l',
          productId: 'prod-uuid-1',
          retailerProductId: '2052770'
        }]
      }]
    })
    expect(products[0]?.externalId).toBe('prod-uuid-1')
    expect(products[0]?.priceLookupId).toBe('2052770')
  })
})

describe('lookupProductPrice', () => {
  it('väljer rätt uppslag per kedja', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('coop.se')) {
        return jsonResponse({
          results: { items: [{ ean: '123', salesPriceData: { b2cPrice: 10 } }] }
        })
      }
      if (url.includes('handlaprivatkund')) {
        return jsonResponse({ product: { price: { amount: '11.50' }, unitPrice: { price: { amount: '11.50' }, unitName: 'PER_LITRE' } } })
      }
      return jsonResponse({ priceValue: 9.9 })
    }) as typeof fetch

    expect((await lookupProductPrice({ chainId: 'willys', externalId: '1_ST' }, { fetchImpl })).price).toBe(9.9)
    expect((await lookupProductPrice({ chainId: 'coop', externalId: '123' }, { fetchImpl })).price).toBe(10)
    expect((await lookupProductPrice({
      chainId: 'ica',
      externalId: 'uuid',
      priceLookupId: '2052770'
    }, { icaCookie: 'cookie', fetchImpl })).price).toBe(11.5)
    await expect(lookupProductPrice({ chainId: 'hemkop', externalId: '1_ST' }, { fetchImpl })).resolves.toBeTruthy()
  })

  it('ger fel för saknad produktkod och okänd kedja', async () => {
    await expect(lookupProductPrice({ chainId: 'willys' }))
      .rejects.toThrow('Willys-produkten saknar produktkod')
    await expect(lookupProductPrice({ chainId: 'citygross' as never, externalId: 'x' }))
      .rejects.toThrow('Prisspårning stöds inte för kedjan citygross')
  })
})

describe('produktmatchning för backfill', () => {
  it('normaliserar namn och enheter', () => {
    expect(normalizeProductText('  ICA Mjölk 3% ® ')).toBe('ica mjölk 3')
    expect(normalizeProductUnit('1,5 L')).toBe('1.5l')
  })

  it('rankar exakt matchning före delvis och tar hänsyn till enhet', () => {
    const exact = scoreProductCandidate(
      { name: 'Mjölk 3% 1l ICA', unit: '1L' },
      { name: 'mjölk 3 % 1l ica', unit: '1l' }
    )
    const partial = scoreProductCandidate(
      { name: 'Mjölk 3% 1l ICA', unit: '1L' },
      { name: 'Standardmjölk 3% 1,5l ICA', unit: '1.5L' }
    )
    expect(exact).toBeGreaterThan(partial)
    expect(exact).toBe(1)

    const ranked = rankProductCandidates(
      { name: 'Mjölk 3% 1l ICA', unit: '1L' },
      [
        { name: 'Standardmjölk 3% 1,5l ICA', unit: '1.5L', price: 22.7 },
        { name: 'Mjölk 3% 1l ICA', unit: '1L', price: 12.3 }
      ],
      5
    )
    expect(ranked[0]?.candidate.name).toBe('Mjölk 3% 1l ICA')
    expect(ranked[0]?.confidence).toBeGreaterThan(ranked[1]?.confidence ?? 0)
  })
})
