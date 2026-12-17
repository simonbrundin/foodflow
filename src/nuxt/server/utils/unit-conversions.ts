import { query } from './db'
import type { UnitConversionRule, UnitConversionUnit } from '#shared/utils/unit-conversion'

export interface UnitConversionData {
  units: UnitConversionUnit[]
  conversions: UnitConversionRule[]
}

/**
 * Laddar enheter och ingrediensspecifika konverteringsregler för
 * server-side konvertering (t.ex. vid varukorgsaggregering).
 */
export async function loadUnitConversionData(): Promise<UnitConversionData> {
  const [unitRows, conversionRows] = await Promise.all([
    query<Record<string, unknown>>(
      'SELECT id, type, to_gram_factor, to_ml_factor FROM units'
    ),
    query<Record<string, unknown>>(
      'SELECT ingredient_type_id, unit_from, unit_to, conversion_factor FROM ingredient_conversions'
    )
  ])

  return {
    units: unitRows.map(row => ({
      id: String(row.id),
      type: String(row.type),
      toGramFactor: toNullableNumber(row.to_gram_factor),
      toMlFactor: toNullableNumber(row.to_ml_factor)
    })),
    conversions: conversionRows.map(row => ({
      ingredientTypeId: String(row.ingredient_type_id),
      unitFrom: String(row.unit_from),
      unitTo: String(row.unit_to),
      conversionFactor: Number(row.conversion_factor)
    }))
  }
}

function toNullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value)
}
