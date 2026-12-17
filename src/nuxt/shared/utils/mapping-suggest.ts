export interface ProductSuggestionScore {
  confidence: number
  reason: string
}

/**
 * Poängsätter hur väl en butiksprodukt matchar en ingrediens utifrån namn.
 */
export function scoreProductSuggestion(
  ingredientName: string,
  productName: string
): ProductSuggestionScore | null {
  const ingredient = ingredientName.trim().toLowerCase()
  const product = productName.trim().toLowerCase()

  if (!ingredient || !product) return null

  if (ingredient === product) {
    return { confidence: 1, reason: 'Namn-match' }
  }

  if (product.includes(ingredient) || ingredient.includes(product)) {
    return { confidence: 0.8, reason: 'Namn-match' }
  }

  return null
}
