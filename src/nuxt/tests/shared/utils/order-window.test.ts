import { describe, it, expect } from 'vitest'
import {
  filterRecipesForOrderWindow,
  getDayOffsetFromStart,
  getDefaultOrderStartDay,
  isDayInOrderWindow,
  isValidOrderStartDay
} from '../../../shared/utils/order-window'

describe('getDayOffsetFromStart', () => {
  it('räknar dagar från planens måndag till idag', () => {
    expect(getDayOffsetFromStart('2026-12-14T00:00:00', '2026-12-16T12:00:00')).toBe(2)
  })

  it('ger negativt tal för framtida veckor och >6 för passerade', () => {
    expect(getDayOffsetFromStart('2026-12-14T00:00:00', '2026-12-13T12:00:00')).toBe(-1)
    expect(getDayOffsetFromStart('2026-12-14T00:00:00', '2026-12-21T12:00:00')).toBe(7)
  })
})

describe('getDefaultOrderStartDay', () => {
  it('börjar på dagens dag när man är mitt i veckan', () => {
    expect(getDefaultOrderStartDay({
      planStartDate: '2026-12-14T00:00:00',
      today: '2026-12-16T12:00:00'
    })).toBe(2)
  })

  it('börjar på måndag på veckans första dag', () => {
    expect(getDefaultOrderStartDay({
      planStartDate: '2026-12-14T00:00:00',
      today: '2026-12-14T00:01:00'
    })).toBe(0)
  })

  it('börjar på söndag när bara söndagen är kvar', () => {
    expect(getDefaultOrderStartDay({
      planStartDate: '2026-12-14T00:00:00',
      today: '2026-12-20T23:00:00'
    })).toBe(6)
  })

  it('ger hela veckan för en framtida vecka', () => {
    expect(getDefaultOrderStartDay({
      planStartDate: '2026-12-21T00:00:00',
      today: '2026-12-18T12:00:00'
    })).toBe(0)
  })

  it('ger hela veckan för en passerad vecka', () => {
    expect(getDefaultOrderStartDay({
      planStartDate: '2026-12-07T00:00:00',
      today: '2026-12-18T12:00:00'
    })).toBe(0)
  })
})

describe('order window filtering', () => {
  const recipes = [
    { id: 'mån', dayOfWeek: 0 },
    { id: 'ons', dayOfWeek: 2 },
    { id: 'sön', dayOfWeek: 6 },
    { id: 'oplanerad', dayOfWeek: null },
    { id: 'saknar-dag' }
  ]

  it('tar med dagar från startdagen och framåt samt oplanerade recept', () => {
    expect(filterRecipesForOrderWindow(recipes, 2).map(r => r.id)).toEqual([
      'ons',
      'sön',
      'oplanerad',
      'saknar-dag'
    ])
  })

  it('tar med allt när startdagen är måndag', () => {
    expect(filterRecipesForOrderWindow(recipes, 0)).toHaveLength(recipes.length)
  })

  it('tar bara söndagen när startdagen är söndag', () => {
    expect(filterRecipesForOrderWindow(recipes, 6).map(r => r.id)).toEqual([
      'sön',
      'oplanerad',
      'saknar-dag'
    ])
  })

  it('tar med allt när ingen startdag anges', () => {
    expect(filterRecipesForOrderWindow(recipes, null)).toHaveLength(recipes.length)
  })

  it('isDayInOrderWindow hanterar heltal och null', () => {
    expect(isDayInOrderWindow(1, 2)).toBe(false)
    expect(isDayInOrderWindow(2, 2)).toBe(true)
    expect(isDayInOrderWindow(undefined, 5)).toBe(true)
    expect(isDayInOrderWindow(0, null)).toBe(true)
  })

  it('validerar startdagen', () => {
    expect(isValidOrderStartDay(0)).toBe(true)
    expect(isValidOrderStartDay(6)).toBe(true)
    expect(isValidOrderStartDay(-1)).toBe(false)
    expect(isValidOrderStartDay(7)).toBe(false)
    expect(isValidOrderStartDay(1.5)).toBe(false)
    expect(isValidOrderStartDay('2')).toBe(false)
    expect(isValidOrderStartDay(null)).toBe(false)
  })
})
