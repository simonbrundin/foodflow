import { describe, it, expect } from 'vitest'
import { mapWeekPlanRecipe } from '../../../server/utils/mappers'

describe('mapWeekPlanRecipe', () => {
  const row: Record<string, unknown> = {
    id: 'wpr-1',
    week_plan_id: 'wp-1',
    recipe_id: 'r-1',
    recipe_name: 'Pasta',
    recipe_image_url: null,
    servings: 4,
    day_of_week: 0,
    meal_type: 'dinner',
    person: 'Alla',
    notes: null,
    position: 2,
    leftover_portions: 3,
    leftover_source_id: null
  }

  it('maps Monday (dayOfWeek 0) instead of dropping it as falsy', () => {
    expect(mapWeekPlanRecipe(row).dayOfWeek).toBe(0)
  })

  it('maps position including zero', () => {
    expect(mapWeekPlanRecipe(row).position).toBe(2)
    expect(mapWeekPlanRecipe({ ...row, position: 0 }).position).toBe(0)
  })

  it('maps leftover fields with safe defaults', () => {
    expect(mapWeekPlanRecipe(row).leftoverPortions).toBe(3)
    expect(mapWeekPlanRecipe(row).leftoverSourceId).toBeUndefined()
    expect(mapWeekPlanRecipe({ ...row, leftover_portions: null }).leftoverPortions).toBe(0)
    expect(mapWeekPlanRecipe({ ...row, leftover_source_id: 'src-1' }).leftoverSourceId).toBe('src-1')
  })
})
