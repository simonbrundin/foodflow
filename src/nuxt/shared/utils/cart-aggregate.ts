export interface CartAggregateItem {
  id: string
  storeProductId: string
  ingredientTypeId: string
  quantity: number
  unit: string
}

export interface CartAggregateGroup {
  keepId: string
  deleteIds: string[]
  quantity: number
  storeProductId: string
  unit: string
  ingredientTypeId: string
}

/**
 * Grupperar varukorgsrader med samma butiksprodukt och enhet. Första raden
 * behålls och kvantiteterna slås ihop, övriga rader ska raderas.
 */
export function planCartAggregate(items: CartAggregateItem[]): CartAggregateGroup[] {
  const groups = new Map<string, CartAggregateGroup>()

  for (const item of items) {
    const key = `${item.storeProductId}|${item.unit}`
    const existing = groups.get(key)
    if (existing) {
      existing.deleteIds.push(item.id)
      existing.quantity += item.quantity
    } else {
      groups.set(key, {
        keepId: item.id,
        deleteIds: [],
        quantity: item.quantity,
        storeProductId: item.storeProductId,
        unit: item.unit,
        ingredientTypeId: item.ingredientTypeId
      })
    }
  }

  return [...groups.values()]
}
