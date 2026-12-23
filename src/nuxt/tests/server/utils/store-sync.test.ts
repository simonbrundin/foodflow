import { describe, it, expect } from 'vitest'
import {
  parsePrice,
  parseWillysProducts,
  parseCoopProducts,
  parseIcaProducts
} from '../../../server/utils/store-sync'

describe('parsePrice', () => {
  it('parses Swedish price strings and numbers', () => {
    expect(parsePrice('17,50 kr')).toBe(17.5)
    expect(parsePrice(14)).toBe(14)
    expect(parsePrice('n/a')).toBeUndefined()
  })
})

describe('parseWillysProducts', () => {
  it('maps Willys search results', () => {
    const payload = {
      categoryName: 'Mjölk',
      results: [
        {
          name: 'Mjölk 3%',
          manufacturer: 'Arla',
          priceValue: 17.5,
          comparePrice: '11,67 kr',
          comparePriceUnit: 'l',
          displayVolume: '1,5l',
          code: '123',
          online: true,
          outOfStock: false,
          image: { url: 'https://img.example/1.jpg' }
        },
        { name: 'Slut', price: '25,00 kr', code: 'x', online: false }
      ]
    }
    const products = parseWillysProducts(payload, 1)
    expect(products).toHaveLength(1)
    expect(products[0]?.gtin).toBeUndefined()
    expect(products[0]).toMatchObject({
      externalId: '123',
      name: 'Mjölk 3%',
      brand: 'Arla',
      category: 'Mjölk',
      price: 17.5,
      unit: '1,5l',
      pricePerKg: 11.67,
      pricePerLiter: 11.67,
      inStock: true
    })
    expect(parseWillysProducts(payload)[1]?.inStock).toBe(false)
  })
})

describe('parseCoopProducts', () => {
  it('maps Coop search results', () => {
    const payload = {
      results: {
        items: [
          {
            name: 'Standardmjölk Längre Hållbarhet',
            manufacturerName: 'Coop',
            salesPriceData: { b2cPrice: 15.95 },
            comparativePriceData: { b2cPrice: 10.63 },
            comparativePriceUnit: { unit: 'liter', text: 'kr/lit' },
            packageSize: 1500,
            packageSizeUnit: 'Milliliter',
            imageUrl: 'https://img.example/2.jpg',
            ean: '7300156581006',
            availableOnline: true,
            navCategories: [{ code: '1', name: 'Standardmjölk' }]
          }
        ]
      }
    }
    const products = parseCoopProducts(payload)
    expect(products[0]).toMatchObject({
      externalId: '7300156581006',
      gtin: '07300156581006',
      name: 'Standardmjölk Längre Hållbarhet',
      brand: 'Coop',
      category: 'Standardmjölk',
      price: 15.95,
      unit: '1.5 l',
      pricePerKg: 10.63,
      pricePerLiter: 10.63,
      inStock: true
    })
    expect(products[0]?.productUrl).toContain('produkt-7300156581006')
  })
})

describe('parseIcaProducts', () => {
  it('maps ICA product groups', () => {
    const payload = {
      productGroups: [
        { decoratedProducts: [] },
        {
          decoratedProducts: [
            {
              name: 'ICA Mjölk',
              brand: 'ICA',
              price: 21.9,
              unitPrice: { value: 14.6 },
              packSizeDescription: '1,5 l',
              productId: 'prod-uuid-1',
              retailerProductId: '2052770',
              image: { url: 'https://img.example/3.jpg' },
              inStock: true
            }
          ]
        }
      ]
    }
    const products = parseIcaProducts(payload)
    expect(products[0]).toMatchObject({
      externalId: 'prod-uuid-1',
      name: 'ICA Mjölk',
      brand: 'ICA',
      price: 21.9,
      unit: '1,5 l',
      pricePerKg: 14.6,
      inStock: true
    })
  })
})

describe('GTIN från butikssvar', () => {
  it('plockar GTIN ur Axfoods bild-URL när ean-fält saknas', () => {
    const payload = {
      results: [
        {
          name: 'Mjölk 3%',
          priceValue: 17.5,
          displayVolume: '1,5l',
          code: '123',
          image: { url: 'https://assets.axfood.se/image/upload/f_auto,t_200/07340083443886_C1L1_s05' }
        }
      ]
    }
    const products = parseWillysProducts(payload, 1)
    expect(products[0]?.gtin).toBe('07340083443886')
  })

  it('använder raw.gtin eller raw.ean för ICA', () => {
    const payload = {
      productGroups: [
        {
          decoratedProducts: [
            {
              name: 'ICA Mjölk',
              price: 21.9,
              packSizeDescription: '1,5 l',
              productId: 'prod-uuid-1',
              ean: '7300156581006'
            },
            {
              name: 'ICA Pasta',
              price: 22.9,
              packSizeDescription: '400 g',
              productId: 'prod-uuid-2',
              gtin: '07340083443886'
            }
          ]
        }
      ]
    }
    const products = parseIcaProducts(payload)
    expect(products[0]?.gtin).toBe('07300156581006')
    expect(products[1]?.gtin).toBe('07340083443886')
  })
})
