import { describe, it, expect } from 'vitest'
import { parsePackageSize, packagesNeeded } from '../../../shared/utils/package-count'

describe('parsePackageSize', () => {
  it('parses weight, volume and count formats', () => {
    expect(parsePackageSize('500g')).toEqual({ kind: 'weight', amount: 500 })
    expect(parsePackageSize('1kg')).toEqual({ kind: 'weight', amount: 1000 })
    expect(parsePackageSize('1l')).toEqual({ kind: 'volume', amount: 1000 })
    expect(parsePackageSize('1,5l')).toEqual({ kind: 'volume', amount: 1500 })
    expect(parsePackageSize('500ml')).toEqual({ kind: 'volume', amount: 500 })
    expect(parsePackageSize('10p')).toEqual({ kind: 'count', amount: 10 })
    expect(parsePackageSize('st')).toEqual({ kind: 'count', amount: 1 })
  })

  it('returns null for unknown formats', () => {
    expect(parsePackageSize('')).toBeNull()
    expect(parsePackageSize('något')).toBeNull()
  })
})

describe('packagesNeeded', () => {
  it('rounds weight and volume up to whole packages', () => {
    expect(packagesNeeded(600, 'g', '500g')).toBe(2)
    expect(packagesNeeded(1000, 'g', '500g')).toBe(2)
    expect(packagesNeeded(300, 'g', '100g')).toBe(3)
    expect(packagesNeeded(2.5, 'dl', '1l')).toBe(1)
    expect(packagesNeeded(3, 'l', '1,5l')).toBe(2)
    expect(packagesNeeded(2.5, 'kg', '1kg')).toBe(3)
    expect(packagesNeeded(900, 'g', '1kg')).toBe(1)
  })

  it('counts packages for pieces (st) products', () => {
    expect(packagesNeeded(4, 'st', '10p')).toBe(1)
    expect(packagesNeeded(11, 'st', '10p')).toBe(2)
    expect(packagesNeeded(2, 'st', 'st')).toBe(2)
    expect(packagesNeeded(6, 'st', '6p')).toBe(1)
  })

  it('returns null when the units cannot be converted safely', () => {
    expect(packagesNeeded(3, 'dl', '10p')).toBeNull()
    expect(packagesNeeded(0, 'g', '500g')).toBeNull()
    expect(packagesNeeded(-1, 'g', '500g')).toBeNull()
    expect(packagesNeeded(100, 'g', 'okänd')).toBeNull()
    expect(packagesNeeded(100, 'kaka', '500g')).toBeNull()
  })
})
