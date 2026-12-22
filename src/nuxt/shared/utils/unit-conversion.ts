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

interface UnitEdge {
  to: string
  factor: number
}

function addEdge(
  graph: Map<string, UnitEdge[]>,
  from: string,
  to: string,
  factor: number,
  replace = false
): void {
  if (!from || !to || from === to) return
  if (!Number.isFinite(factor) || factor <= 0) return
  const edges = graph.get(from) ?? []
  const existing = edges.find(edge => edge.to === to)
  if (existing) {
    if (replace) existing.factor = factor
    return
  }
  edges.push({ to, factor })
  graph.set(from, edges)
}

/**
 * Bygger en konverteringsgraf för en ingrediens: ingrediensspecifika regler
 * (både fram- och bakåt) plus generiska kopplingar mellan viktenheter
 * respektive volymenheter. Därför kan en enda regel som dl→g även användas
 * för msk→g eller g→l via de generiska volym-/viktenheterna.
 */
function buildUnitGraph(
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[],
  ingredientTypeId: string
): Map<string, UnitEdge[]> {
  const graph = new Map<string, UnitEdge[]>()

  // Ingrediensspecifika regler först så att de har företräde framför generiska.
  for (const conversion of conversions) {
    if (conversion.ingredientTypeId !== ingredientTypeId) continue
    const factor = Number(conversion.conversionFactor)
    if (!Number.isFinite(factor) || factor <= 0) continue
    addEdge(graph, conversion.unitFrom, conversion.unitTo, factor)
    addEdge(graph, conversion.unitTo, conversion.unitFrom, 1 / factor)
  }

  const weightUnits = units.filter(
    unit => unit.type === 'weight' && unit.toGramFactor && unit.toGramFactor > 0
  )
  for (const from of weightUnits) {
    for (const to of weightUnits) {
      if (from.id === to.id) continue
      addEdge(graph, from.id, to.id, Number(from.toGramFactor) / Number(to.toGramFactor))
    }
  }

  const volumeUnits = units.filter(
    unit => unit.type === 'volume' && unit.toMlFactor && unit.toMlFactor > 0
  )
  for (const from of volumeUnits) {
    for (const to of volumeUnits) {
      if (from.id === to.id) continue
      addEdge(graph, from.id, to.id, Number(from.toMlFactor) / Number(to.toMlFactor))
    }
  }

  return graph
}

/**
 * Konverterar en mängd mellan två enheter i ingrediensens konverteringsgraf.
 * Returnerar null när enheterna inte har någon gemensam väg (t.ex. st -> g).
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

  const graph = buildUnitGraph(units, conversions, ingredientTypeId)
  const visited = new Set<string>([fromUnitId])
  const queue: Array<{ unit: string, factor: number }> = [{ unit: fromUnitId, factor: 1 }]

  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]
    if (!current) continue
    if (current.unit === toUnitId) return amount * current.factor

    for (const edge of graph.get(current.unit) ?? []) {
      if (visited.has(edge.to)) continue
      visited.add(edge.to)
      queue.push({ unit: edge.to, factor: current.factor * edge.factor })
    }
  }

  return null
}

/**
 * Returnerar alla enheter som är sammankopplade med startenheten för en
 * ingrediens (via generiska enhetsomvandlingar och ingrediensens egna regler).
 * Används för att växla visningsenhet i receptvisningen - t.ex. ger dl→g för
 * vetemjöl hela volym- och viktklustret (dl, msk, tsk, ml, l, g, kg), medan
 * st förblir isolerat om det inte finns en st-regel.
 */
export function getConvertibleUnitIds(
  ingredientTypeId: string,
  startUnitId: string | null | undefined,
  units: UnitConversionUnit[],
  conversions: UnitConversionRule[]
): string[] {
  if (!startUnitId || !units.some(unit => unit.id === startUnitId)) return []

  const graph = buildUnitGraph(units, conversions, ingredientTypeId)
  const visited = new Set<string>([startUnitId])
  const queue: string[] = [startUnitId]

  for (let index = 0; index < queue.length; index++) {
    const unitId = queue[index]
    if (!unitId) continue
    for (const edge of graph.get(unitId) ?? []) {
      if (visited.has(edge.to)) continue
      visited.add(edge.to)
      queue.push(edge.to)
    }
  }

  return [...visited]
}

