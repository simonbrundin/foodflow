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

/**
 * Listar de enhets-id:n som är relevanta att växla mellan för en ingrediens:
 * standardenheten, alla enheter som ingår i ingrediensens konverteringsregler
 * (både from och to) samt eventuella extra enheter (t.ex. personlig
 * visningsenhet eller receptets nuvarande enhet). Saknas konverteringar helt
 * läggs alla enheter av samma dimension som standardenheten till, så att t.ex.
 * g↔kg och dl↔msk går att växla mellan.
 */
export function collectIngredientUnitIds(
  ingredientTypeId: string,
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[],
  options: {
    defaultUnitId?: string | null
    extraUnitIds?: Array<string | null | undefined>
  } = {}
): string[] {
  const ids = new Set<string>()
  const addUnit = (id: string | null | undefined): void => {
    if (id && units.some(unit => unit.id === id)) ids.add(id)
  }

  addUnit(options.defaultUnitId)
  for (const conversion of conversions) {
    if (conversion.ingredientTypeId !== ingredientTypeId) continue
    addUnit(conversion.unitFrom)
    addUnit(conversion.unitTo)
  }
  for (const extraUnitId of options.extraUnitIds ?? []) {
    addUnit(extraUnitId)
  }

  if (ids.size <= 1 && options.defaultUnitId) {
    const defaultUnit = units.find(unit => unit.id === options.defaultUnitId)
    if (defaultUnit) {
      for (const unit of units) {
        if (unit.type === defaultUnit.type) addUnit(unit.id)
      }
    }
  }

  return [...ids]
}

