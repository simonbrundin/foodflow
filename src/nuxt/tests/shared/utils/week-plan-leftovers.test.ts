import { describe, it, expect } from 'vitest'
import {
  getAvailableLeftoverPools,
  getDefaultLeftoverTarget,
  getLeftoverPools,
  getRemainingLeftoverPortions,
  getReservedLeftoverPortions,
  isLeftoverRecipe
} from '../../../shared/utils/week-plan-leftovers'

interface Entry {
  id: string
  dayOfWeek?: number
  mealType?: string
  servings: number
  leftoverPortions?: number
  leftoverSourceId?: string
}

const tacos: Entry = {
  id: 'mon-tacos',
  dayOfWeek: 0,
  mealType: 'dinner',
  servings: 6,
  leftoverPortions: 3
}

describe('getDefaultLeftoverTarget', () => {
  it('plans dinner leftovers for lunch the next day', () => {
    expect(getDefaultLeftoverTarget(0, 'dinner')).toEqual({ dayOfWeek: 1, mealType: 'lunch' })
  })

  it('plans lunch leftovers for dinner the next day', () => {
    expect(getDefaultLeftoverTarget(2, 'lunch')).toEqual({ dayOfWeek: 3, mealType: 'dinner' })
  })

  it('never plans past sunday', () => {
    expect(getDefaultLeftoverTarget(6, 'dinner')).toEqual({ dayOfWeek: 6, mealType: 'lunch' })
  })

  it('falls back to monday when the source day is missing', () => {
    expect(getDefaultLeftoverTarget(undefined, undefined)).toEqual({ dayOfWeek: 1, mealType: 'dinner' })
  })
})

describe('leftover helpers', () => {
  it('treats a recipe as leftover only when it has a leftoverSourceId', () => {
    expect(isLeftoverRecipe(tacos)).toBe(false)
    expect(isLeftoverRecipe({
      id: 'wed-leftover',
      dayOfWeek: 2,
      mealType: 'lunch',
      servings: 3,
      leftoverSourceId: 'mon-tacos'
    })).toBe(true)
  })

  it('sums portions reserved by planned leftover entries', () => {
    const recipes: Entry[] = [
      tacos,
      { id: 'wed-lunch', dayOfWeek: 2, mealType: 'lunch', servings: 2, leftoverSourceId: 'mon-tacos' },
      { id: 'thu-dinner', dayOfWeek: 3, mealType: 'dinner', servings: 1, leftoverSourceId: 'mon-tacos' }
    ]
    expect(getReservedLeftoverPortions(recipes, 'mon-tacos')).toBe(3)
    expect(getReservedLeftoverPortions(recipes, 'mon-tacos', 'wed-lunch')).toBe(1)
  })

  it('reports remaining leftover portions that are not planned yet', () => {
    const recipes: Entry[] = [
      tacos,
      { id: 'wed-lunch', dayOfWeek: 2, mealType: 'lunch', servings: 1, leftoverSourceId: 'mon-tacos' }
    ]
    expect(getRemainingLeftoverPortions(recipes, 'mon-tacos')).toBe(2)
  })

  it('returns zero remaining for unknown sources and never goes negative', () => {
    const recipes: Entry[] = [
      tacos,
      { id: 'wed-lunch', dayOfWeek: 2, mealType: 'lunch', servings: 5, leftoverSourceId: 'mon-tacos' }
    ]
    expect(getRemainingLeftoverPortions(recipes, 'nope')).toBe(0)
    expect(getRemainingLeftoverPortions(recipes, 'mon-tacos')).toBe(0)
  })

  it('lists pools and only available (remaining > 0) pools', () => {
    const recipes: Entry[] = [
      tacos,
      { id: 'pasta', dayOfWeek: 2, mealType: 'dinner', servings: 4, leftoverPortions: 1 },
      { id: 'used-up', dayOfWeek: 3, mealType: 'dinner', servings: 4, leftoverPortions: 2 },
      { id: 'thu-lunch', dayOfWeek: 3, mealType: 'lunch', servings: 2, leftoverSourceId: 'used-up' },
      { id: 'wed-leftover', dayOfWeek: 2, mealType: 'lunch', servings: 1, leftoverSourceId: 'mon-tacos' }
    ]

    expect(getLeftoverPools(recipes)).toEqual([
      { source: tacos, portions: 3, reserved: 1, remaining: 2 },
      { source: recipes[1], portions: 1, reserved: 0, remaining: 1 },
      { source: recipes[2], portions: 2, reserved: 2, remaining: 0 }
    ])

    expect(getAvailableLeftoverPools(recipes).map(pool => pool.source.id))
      .toEqual(['mon-tacos', 'pasta'])
  })

  it('sorts available pools by day and meal so the earliest leftovers come first', () => {
    const recipes: Entry[] = [
      { id: 'thu', dayOfWeek: 3, mealType: 'dinner', servings: 4, leftoverPortions: 2 },
      { id: 'mon-dinner', dayOfWeek: 0, mealType: 'dinner', servings: 4, leftoverPortions: 2 },
      { id: 'mon-lunch', dayOfWeek: 0, mealType: 'lunch', servings: 4, leftoverPortions: 2 }
    ]
    expect(getAvailableLeftoverPools(recipes).map(pool => pool.source.id))
      .toEqual(['mon-lunch', 'mon-dinner', 'thu'])
  })
})
