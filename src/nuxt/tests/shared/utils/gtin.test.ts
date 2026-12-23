import { describe, it, expect } from 'vitest'
import {
  calculateGtinCheckDigit,
  isValidGtin,
  normalizeGtin,
  extractGtinFromText
} from '../../../shared/utils/gtin'

describe('GTIN/EAN', () => {
  it('beräknar kontrollsiffra för EAN-13, EAN-8, UPC-A och GTIN-14', () => {
    expect(calculateGtinCheckDigit('734008344388')).toBe(6)
    expect(calculateGtinCheckDigit('730015658100')).toBe(6)
    expect(calculateGtinCheckDigit('1234567')).toBe(0)
    expect(calculateGtinCheckDigit('03600029145')).toBe(2)
    expect(calculateGtinCheckDigit('0734008344388')).toBe(6)
  })

  it('validerar giltiga och ogiltiga streckkoder', () => {
    expect(isValidGtin('7340083443886')).toBe(true)
    expect(isValidGtin('12345670')).toBe(true)
    expect(isValidGtin('036000291452')).toBe(true)
    expect(isValidGtin('07340083443886')).toBe(true)

    expect(isValidGtin('7340083443887')).toBe(false) // fel kontrollsiffra
    expect(isValidGtin('734008344388')).toBe(false) // EAN-12 finns inte
    expect(isValidGtin('7340083443886x')).toBe(false)
    expect(isValidGtin('')).toBe(false)
  })

  it('normaliserar alla format till 14-siffrig GTIN', () => {
    expect(normalizeGtin('7340083443886')).toBe('07340083443886')
    expect(normalizeGtin('07340083443886')).toBe('07340083443886')
    expect(normalizeGtin('036000291452')).toBe('00036000291452')
    expect(normalizeGtin('12345670')).toBe('00000012345670')
    expect(normalizeGtin(' 7340083443886 ')).toBe('07340083443886')
    expect(normalizeGtin('inte en streckkod')).toBeNull()
  })

  it('plockar ut GTIN ur Axfoods bild-URL', () => {
    expect(extractGtinFromText(
      'https://assets.axfood.se/image/upload/f_auto,t_200/07340083443886_C1L1_s05'
    )).toBe('07340083443886')
    expect(extractGtinFromText('https://img.example/1.jpg')).toBeNull()
    expect(extractGtinFromText('https://example.com/12345678/invalid')).toBeNull()
  })
})
