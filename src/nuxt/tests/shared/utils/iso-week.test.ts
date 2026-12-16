import { describe, it, expect } from 'vitest'
import { getIsoWeek, getMonday, getSunday, isSameLocalDate } from '../../../shared/utils/iso-week'

describe('getIsoWeek', () => {
  it('computes ISO week for a normal mid-year date', () => {
    expect(getIsoWeek(new Date(2026, 11, 16))).toEqual({ week: 51, year: 2026 })
  })

  it('matches ISO week on 2026-01-31 (week 5)', () => {
    expect(getIsoWeek(new Date(2026, 0, 31))).toEqual({ week: 5, year: 2026 })
  })

  it('puts 2027-01-01 in ISO week 53 of 2026', () => {
    expect(getIsoWeek(new Date(2027, 0, 1))).toEqual({ week: 53, year: 2026 })
  })

  it('starts ISO week 1 of 2027 on Monday 2027-01-04', () => {
    expect(getIsoWeek(new Date(2027, 0, 4))).toEqual({ week: 1, year: 2027 })
  })
})

describe('getMonday and getSunday', () => {
  it('returns local midnight Monday and Sunday for a Wednesday', () => {
    const wednesday = new Date(2026, 11, 16, 15, 42)
    const monday = getMonday(wednesday)
    const sunday = getSunday(wednesday)

    expect([monday.getFullYear(), monday.getMonth(), monday.getDate(), monday.getHours()]).toEqual([2026, 11, 14, 0])
    expect([sunday.getFullYear(), sunday.getMonth(), sunday.getDate(), sunday.getHours()]).toEqual([2026, 11, 20, 0])
  })

  it('keeps Sunday in the same ISO week starting Monday', () => {
    const sunday = new Date(2026, 11, 20, 18)
    expect(getMonday(sunday).getDate()).toBe(14)
    expect(getSunday(sunday).getDate()).toBe(20)
  })
})

describe('isSameLocalDate', () => {
  it('compares local calendar dates regardless of time', () => {
    expect(isSameLocalDate(new Date(2026, 11, 16, 0, 1), new Date(2026, 11, 16, 23, 59))).toBe(true)
    expect(isSameLocalDate(new Date(2026, 11, 16), new Date(2026, 11, 17))).toBe(false)
  })
})
