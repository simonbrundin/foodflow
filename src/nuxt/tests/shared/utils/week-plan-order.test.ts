import { describe, it, expect } from 'vitest'
import {
  compareWeekPlanPosition,
  getBucketRecipes,
  moveWeekPlanRecipe
} from '../../../shared/utils/week-plan-order'

interface Entry {
  id: string
  dayOfWeek?: number
  mealType?: string
  position?: number
  label?: string
}

function entry(
  id: string,
  dayOfWeek: number | undefined,
  mealType: string | undefined,
  position: number,
  label?: string
): Entry {
  return { id, dayOfWeek, mealType, position, label }
}

describe('compareWeekPlanPosition and getBucketRecipes', () => {
  const recipes = [
    entry('mon-dinner-2', 0, 'dinner', 1),
    entry('mon-dinner-1', 0, 'dinner', 0),
    entry('mon-lunch-1', 0, 'lunch', 0),
    entry('tue-dinner-1', 1, 'dinner', 0),
    entry('tie-b', 0, 'dinner', 2),
    entry('tie-a', 0, 'dinner', 2)
  ]

  it('filters by day and meal and sorts by position', () => {
    const bucket = getBucketRecipes(recipes, 0, 'dinner')
    expect(bucket.map(r => r.id)).toEqual([
      'mon-dinner-1',
      'mon-dinner-2',
      'tie-a',
      'tie-b'
    ])
  })

  it('breaks position ties by id so the order is deterministic', () => {
    expect(compareWeekPlanPosition(
      entry('b', 0, 'dinner', 1),
      entry('a', 0, 'dinner', 1)
    )).toBeGreaterThan(0)
  })

  it('returns an empty list when nothing matches', () => {
    expect(getBucketRecipes(recipes, 6, 'dinner')).toEqual([])
  })
})

describe('moveWeekPlanRecipe', () => {
  it('reorders within the same bucket and renumbers positions', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0),
      entry('b', 0, 'dinner', 1),
      entry('c', 0, 'dinner', 2),
      entry('other', 1, 'dinner', 0, 'stays')
    ]

    const moved = moveWeekPlanRecipe(recipes, 'b', { dayOfWeek: 0, mealType: 'dinner', position: 0 })
    const bucket = getBucketRecipes(moved, 0, 'dinner')

    expect(bucket.map(r => r.id)).toEqual(['b', 'a', 'c'])
    expect(bucket.map(r => r.position)).toEqual([0, 1, 2])
    expect(getBucketRecipes(moved, 1, 'dinner').map(r => r.id)).toEqual(['other'])
  })

  it('moves to the end when no position is given for another bucket', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0),
      entry('b', 0, 'dinner', 1),
      entry('x', 1, 'dinner', 0),
      entry('y', 1, 'dinner', 1)
    ]

    const moved = moveWeekPlanRecipe(recipes, 'a', { dayOfWeek: 1, mealType: 'dinner' })

    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.id)).toEqual(['b'])
    expect(getBucketRecipes(moved, 0, 'dinner')[0]?.position).toBe(0)
    const target = getBucketRecipes(moved, 1, 'dinner')
    expect(target.map(r => r.id)).toEqual(['x', 'y', 'a'])
    expect(target.map(r => r.position)).toEqual([0, 1, 2])
  })

  it('inserts at a requested position across buckets and normalizes the source bucket', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0),
      entry('b', 0, 'dinner', 1),
      entry('c', 0, 'dinner', 2),
      entry('x', 1, 'dinner', 0),
      entry('y', 1, 'dinner', 1)
    ]

    const moved = moveWeekPlanRecipe(recipes, 'a', { dayOfWeek: 1, mealType: 'dinner', position: 0 })

    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.id)).toEqual(['b', 'c'])
    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.position)).toEqual([0, 1])
    const target = getBucketRecipes(moved, 1, 'dinner')
    expect(target.map(r => r.id)).toEqual(['a', 'x', 'y'])
    expect(target.map(r => r.position)).toEqual([0, 1, 2])
  })

  it('moves between meals on the same day', () => {
    const recipes = [
      entry('a', 0, 'lunch', 0),
      entry('b', 0, 'lunch', 1),
      entry('d', 0, 'dinner', 0)
    ]

    const moved = moveWeekPlanRecipe(recipes, 'b', { mealType: 'dinner' })

    expect(getBucketRecipes(moved, 0, 'lunch').map(r => r.id)).toEqual(['a'])
    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.id)).toEqual(['d', 'b'])
  })

  it('clamps out-of-range positions to the bucket bounds', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0),
      entry('b', 0, 'dinner', 1),
      entry('c', 1, 'lunch', 0)
    ]

    const tooHigh = moveWeekPlanRecipe(recipes, 'a', { dayOfWeek: 1, mealType: 'lunch', position: 99 })
    expect(getBucketRecipes(tooHigh, 1, 'lunch').map(r => r.id)).toEqual(['c', 'a'])

    const tooLow = moveWeekPlanRecipe(recipes, 'b', { dayOfWeek: 1, mealType: 'lunch', position: -3 })
    expect(getBucketRecipes(tooLow, 1, 'lunch').map(r => r.id)).toEqual(['b', 'c'])
  })

  it('keeps the existing position within the same bucket when position is omitted', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0),
      entry('b', 0, 'dinner', 1),
      entry('c', 0, 'dinner', 2)
    ]

    const moved = moveWeekPlanRecipe(recipes, 'b', { mealType: 'dinner' })
    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(getBucketRecipes(moved, 0, 'dinner').map(r => r.position)).toEqual([0, 1, 2])
  })

  it('preserves extra fields on the moved recipe', () => {
    const recipes = [
      entry('a', 0, 'dinner', 0, 'keep-me'),
      entry('b', 1, 'dinner', 0)
    ]
    const moved = moveWeekPlanRecipe(recipes, 'a', { dayOfWeek: 1, mealType: 'dinner', position: 0 })
    const target = getBucketRecipes(moved, 1, 'dinner')
    expect(target[0]?.label).toBe('keep-me')
  })

  it('leaves the recipes untouched for an unknown entry id', () => {
    const recipes = [entry('a', 0, 'dinner', 0)]
    expect(moveWeekPlanRecipe(recipes, 'missing', { position: 0 })).toBe(recipes)
  })
})
