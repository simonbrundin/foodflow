import type { StoreProduct } from '#shared/types'
import { calculateCartItemPricing, roundPrice } from './pricing'

export interface UnmappedIngredientRef {
  ingredientTypeId: string
  amount: number
  unit: string
}

export interface ProductSelectionRef {
  selectedProduct: StoreProduct | null
}

type ProductSelections = Record<string, ProductSelectionRef | undefined>

export function allUnmappedIngredientsSelected(
  unmapped: UnmappedIngredientRef[],
  selections: ProductSelections
): boolean {
  return unmapped.every(ing => Boolean(selections[ing.ingredientTypeId]?.selectedProduct))
}

export function estimateSelectedProductsPrice(
  unmapped: UnmappedIngredientRef[],
  selections: ProductSelections,
  storeId: string
): number {
  const total = unmapped.reduce((sum, ing) => {
    const product = selections[ing.ingredientTypeId]?.selectedProduct
    if (!product) return sum

    const { totalPrice } = calculateCartItemPricing(ing.amount, ing.unit, {
      id: product.id,
      storeId,
      externalId: product.externalId,
      name: product.name,
      brand: product.brand,
      unit: product.unit,
      price: product.price,
      pricePerKg: product.pricePerKg,
      inStock: true
    })
    return sum + totalPrice
  }, 0)

  return roundPrice(total)
}
