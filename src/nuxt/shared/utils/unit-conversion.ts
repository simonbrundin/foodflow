export interface UnitConversionUnit {
  id: string
  type: string
  toGramFactor?: number | null
  toMlFactor?: number | null
}

export interface UnitConversionRule {
  ingredientTypeId: string
  unitFrom: string
  unitTo: string
  conversionFactor: number
}

/**
 * Konverterar en mängd mellan två enheter. Ingrediensspecifika regler har
 * företräde framför generiska vikt-/volymkonverteringar. Returnerar null när
 * mängden inte kan konverteras säkert (t.ex. st -> g).
 */
export function convertUnits(
  amount: number,
  fromUnitId: string,
  toUnitId: string,
  ingredientTypeId: string,
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[]
): number | null {
  if (fromUnitId === toUnitId) return amount

  const directConversion = conversions.find(
    conversion => conversion.ingredientTypeId === ingredientTypeId
      && conversion.unitFrom === fromUnitId
      && conversion.unitTo === toUnitId
  )
  if (directConversion) {
    return amount * directConversion.conversionFactor
  }

  const reverseConversion = conversions.find(
    conversion => conversion.ingredientTypeId === ingredientTypeId
      && conversion.unitFrom === toUnitId
      && conversion.unitTo === fromUnitId
  )
  if (reverseConversion && reverseConversion.conversionFactor !== 0) {
    return amount / reverseConversion.conversionFactor
  }

  const fromUnit = units.find(unit => unit.id === fromUnitId)
  const toUnit = units.find(unit => unit.id === toUnitId)

  if (
    fromUnit?.type === 'weight'
    && toUnit?.type === 'weight'
    && fromUnit.toGramFactor
    && toUnit.toGramFactor
  ) {
    return amount * fromUnit.toGramFactor / toUnit.toGramFactor
  }

  if (
    fromUnit?.type === 'volume'
    && toUnit?.type === 'volume'
    && fromUnit.toMlFactor
    && toUnit.toMlFactor
  ) {
    return amount * fromUnit.toMlFactor / toUnit.toMlFactor
  }

  return null
}
