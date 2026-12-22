import { describe, it, expect } from 'vitest'
import {
  aggregateIngredients,
  type RecipeWithScale
} from '../../../shared/utils/ingredient-aggregate'
import { convertUnits, getConvertibleUnitIds, type UnitConversionRule, type UnitConversionUnit } from '../../../shared/utils/unit-conversion'

const UNITS: UnitConversionUnit[] = [
  { id: 'g', type: 'weight', toGramFactor: 1 },
  { id: 'kg', type: 'weight', toGramFactor: 1000 },
  { id: 'ml', type: 'volume', toMlFactor: 1 },
  { id: 'dl', type: 'volume', toMlFactor: 100 },
  { id: 'l', type: 'volume', toMlFactor: 1000 },
  { id: 'st', type: 'count' }
]

const CONVERSIONS: UnitConversionRule[] = [
  // 1 dl vetemjöl väger 65 g
  { ingredientTypeId: 'ing-mjol', unitFrom: 'dl', unitTo: 'g', conversionFactor: 65 }
]

const DETAILED_UNITS: UnitConversionUnit[] = [
  ...UNITS,
  { id: 'msk', type: 'volume', toMlFactor: 15 },
  { id: 'tsk', type: 'volume', toMlFactor: 5 },
  { id: 'krm', type: 'volume', toMlFactor: 1 }
]

describe('convertUnits', () => {
  it('returnerar samma mängd när enheterna är lika', () => {
    expect(convertUnits(2.5, 'dl', 'dl', 'ing-mjol', UNITS, CONVERSIONS)).toBe(2.5)
  })

  it('använder ingrediensspecifik konvertering framåt', () => {
    expect(convertUnits(2, 'dl', 'g', 'ing-mjol', UNITS, CONVERSIONS)).toBeCloseTo(130)
  })

  it('använder ingrediensspecifik konvertering bakåt', () => {
    expect(convertUnits(130, 'g', 'dl', 'ing-mjol', UNITS, CONVERSIONS)).toBeCloseTo(2)
  })

  it('konverterar viktenheter generiskt med toGramFactor', () => {
    expect(convertUnits(1, 'kg', 'g', 'ing-okand', UNITS, CONVERSIONS)).toBeCloseTo(1000)
    expect(convertUnits(500, 'g', 'kg', 'ing-okand', UNITS, CONVERSIONS)).toBeCloseTo(0.5)
  })

  it('konverterar volymenheter generiskt med toMlFactor', () => {
    expect(convertUnits(1, 'dl', 'ml', 'ing-okand', UNITS, CONVERSIONS)).toBeCloseTo(100)
    expect(convertUnits(1, 'l', 'dl', 'ing-okand', UNITS, CONVERSIONS)).toBeCloseTo(10)
  })

  it('returnerar null när enheterna inte kan konverteras', () => {
    expect(convertUnits(2, 'st', 'g', 'ing-okand', UNITS, CONVERSIONS)).toBeNull()
    expect(convertUnits(2, 'dl', 'g', 'ing-okand', UNITS, CONVERSIONS)).toBeNull()
  })

  it('ignorerar konverteringar som gäller en annan ingrediens', () => {
    expect(convertUnits(2, 'dl', 'g', 'ing-annan', UNITS, CONVERSIONS)).toBeNull()
  })

  it('undviker division med noll för bakåtriktad konvertering', () => {
    const broken: UnitConversionRule[] = [
      { ingredientTypeId: 'ing-x', unitFrom: 'dl', unitTo: 'g', conversionFactor: 0 }
    ]
    expect(convertUnits(10, 'g', 'dl', 'ing-x', UNITS, broken)).toBeNull()
  })
})

describe('convertUnits via konverteringsgraf', () => {
  it('härleder msk och tsk till gram via dl→g-regeln', () => {
    expect(convertUnits(1, 'msk', 'g', 'ing-mjol', DETAILED_UNITS, CONVERSIONS)).toBeCloseTo(9.75, 2)
    expect(convertUnits(1, 'tsk', 'g', 'ing-mjol', DETAILED_UNITS, CONVERSIONS)).toBeCloseTo(3.25, 2)
    expect(convertUnits(65, 'g', 'msk', 'ing-mjol', DETAILED_UNITS, CONVERSIONS)).toBeCloseTo(6.6667, 3)
  })
})

describe('getConvertibleUnitIds', () => {
  it('kopplar ihop hela volym- och viktklustret för en ingrediens med dl→g', () => {
    const ids = getConvertibleUnitIds('ing-mjol', 'dl', UNITS, CONVERSIONS)
    expect(ids).toEqual(expect.arrayContaining(['dl', 'g', 'kg', 'ml', 'l']))
    expect(ids).not.toContain('st')
  })

  it('kopplar ihop viktenheter generiskt men lämnar st isolerat', () => {
    expect(getConvertibleUnitIds('ing-okand', 'g', UNITS, CONVERSIONS).sort()).toEqual(['g', 'kg'])
    expect(getConvertibleUnitIds('ing-okand', 'st', UNITS, CONVERSIONS)).toEqual(['st'])
  })
})

describe('aggregateIngredients', () => {
  const recipe = (
    recipeId: string,
    ingredients: RecipeWithScale['ingredients'],
    servings = 4,
    recipeServings = 4
  ): RecipeWithScale => ({ recipeId, servings, recipeServings, ingredients })

  it('slår ihop samma ingrediens och enhet', () => {
    const result = aggregateIngredients(
      [
        recipe('r1', [{ ingredientTypeId: 'ing-mjol', amount: 2, unitId: 'dl' }]),
        recipe('r2', [{ ingredientTypeId: 'ing-mjol', amount: 3, unitId: 'dl' }])
      ],
      UNITS,
      CONVERSIONS
    )

    expect(result.size).toBe(1)
    const entry = [...result.values()][0]!
    expect(entry.amount).toBe(5)
    expect(entry.unit).toBe('dl')
    expect(entry.sources).toHaveLength(2)
  })

  it('skalar mängder med portioner', () => {
    const result = aggregateIngredients(
      [recipe('r1', [{ ingredientTypeId: 'ing-mjol', amount: 2, unitId: 'dl' }], 8, 4)],
      UNITS,
      CONVERSIONS
    )

    const entry = [...result.values()][0]!
    expect(entry.amount).toBe(4)
  })

  it('konverterar mellan olika enheter vid aggregering (dl + g)', () => {
    const result = aggregateIngredients(
      [
        recipe('r1', [{ ingredientTypeId: 'ing-mjol', amount: 2, unitId: 'dl' }]),
        recipe('r2', [{ ingredientTypeId: 'ing-mjol', amount: 130, unitId: 'g' }])
      ],
      UNITS,
      CONVERSIONS
    )

    expect(result.size).toBe(1)
    const entry = [...result.values()][0]!
    expect(entry.unit).toBe('dl')
    expect(entry.amount).toBeCloseTo(4)
  })

  it('konverterar generiska vikt- och volymenheter', () => {
    const result = aggregateIngredients(
      [
        recipe('r1', [{ ingredientTypeId: 'ing-kott', amount: 500, unitId: 'g' }]),
        recipe('r2', [{ ingredientTypeId: 'ing-kott', amount: 1, unitId: 'kg' }])
      ],
      UNITS,
      CONVERSIONS
    )

    const entry = [...result.values()][0]!
    expect(entry.unit).toBe('g')
    expect(entry.amount).toBeCloseTo(1500)
  })

  it('lägger inte ihop enheter som inte kan konverteras', () => {
    const result = aggregateIngredients(
      [
        recipe('r1', [{ ingredientTypeId: 'ing-agg', amount: 4, unitId: 'st' }]),
        recipe('r2', [{ ingredientTypeId: 'ing-agg', amount: 100, unitId: 'g' }])
      ],
      UNITS,
      CONVERSIONS
    )

    const entries = [...result.values()]
    expect(entries).toHaveLength(2)
    expect(entries.find(e => e.unit === 'st')?.amount).toBe(4)
    expect(entries.find(e => e.unit === 'g')?.amount).toBe(100)
  })

  it('använder unit-fältet som fallback när unitId saknas', () => {
    const result = aggregateIngredients(
      [recipe('r1', [{ ingredientTypeId: 'ing-mjol', amount: 100, unit: 'g' }])],
      UNITS,
      CONVERSIONS
    )

    const entry = [...result.values()][0]!
    expect(entry.unit).toBe('g')
    expect(entry.amount).toBe(100)
  })
})
