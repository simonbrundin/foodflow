import { packagesNeeded } from './package-count'

export interface WillysCartItemInput {
  id?: string
  quantity: number
  unit: string
  /** Uttryckligt antal förpackningar (skannade varor). Annars räknas det om från quantity/unit. */
  packages?: number
  isChecked: boolean
  ingredientTypeName?: string | null
  storeProductName?: string | null
  productUnit?: string | null
  externalId?: string | null
}

export interface WillysCartIssue {
  itemId?: string
  message: string
}

export interface WillysCartPlan {
  /** produktkod -> antal förpackningar */
  desired: Map<string, number>
  /** produktkod -> visningsnamn */
  plannedNames: Map<string, string>
  skippedChecked: number
  activeCount: number
  issues: WillysCartIssue[]
}

/**
 * Räknar ut vad som ska skickas till butikens varukorg och vilka varor som ännu
 * inte kan läggas i den (saknad produktkod eller omöjlig
 * förpackningsomvandling). Delas av API:t och varukorgsvyn så att knappen kan
 * inaktiveras innan användaren klickar. Används för både Willys och ICA.
 */
export function planWillysCart(items: WillysCartItemInput[], chainLabel = 'Willys'): WillysCartPlan {
  const desired = new Map<string, number>()
  const plannedNames = new Map<string, string>()
  const issues: WillysCartIssue[] = []
  let activeCount = 0

  for (const item of items) {
    if (item.isChecked) continue
    activeCount++

    const label = item.storeProductName || item.ingredientTypeName || 'okänd vara'
    if (!item.externalId) {
      issues.push({
        itemId: item.id,
        message: `${label} saknar ${chainLabel}-produktkod (mappa produkten igen)`
      })
      continue
    }

    const productUnit = item.productUnit ?? ''
    let packages: number | null
    if (item.packages !== undefined) {
      packages = Number.isFinite(item.packages) && item.packages > 0
        ? Math.ceil(item.packages)
        : null
      if (!packages) {
        issues.push({
          itemId: item.id,
          message: `${label}: ogiltigt antal förpackningar (${item.packages})`
        })
        continue
      }
    } else {
      packages = packagesNeeded(Number(item.quantity), item.unit, productUnit)
      if (!packages) {
        issues.push({
          itemId: item.id,
          message: `${label}: kan inte räkna om ${item.quantity} ${item.unit} till förpackningar av "${productUnit}"`
        })
        continue
      }
    }

    desired.set(item.externalId, (desired.get(item.externalId) ?? 0) + packages)
    plannedNames.set(item.externalId, label)
  }

  return {
    desired,
    plannedNames,
    skippedChecked: items.length - activeCount,
    activeCount,
    issues
  }
}
