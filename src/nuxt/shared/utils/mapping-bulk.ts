export interface NormalizedBulkMapping {
  ingredientTypeId: string
  storeId: string
  storeProductId: string
  isDefault: boolean
  priority: number
  notes?: string
}

export interface BulkMappingParseResult {
  mappings: NormalizedBulkMapping[]
  errors: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readRequiredString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

/**
 * Validerar och normaliserar bulk-importerade mappningar. Ogiltiga rader
 * samlas som felmeddelanden så att giltiga rader ändå kan importeras.
 */
export function parseBulkMappings(input: unknown): BulkMappingParseResult {
  if (!Array.isArray(input)) {
    return { mappings: [], errors: ['Expected a list of mappings'] }
  }

  const mappings: NormalizedBulkMapping[] = []
  const errors: string[] = []

  input.forEach((raw, index) => {
    const rowNumber = index + 1
    if (!isRecord(raw)) {
      errors.push(`Row ${rowNumber}: must be an object`)
      return
    }

    const ingredientTypeId = readRequiredString(raw.ingredientTypeId)
    const storeId = readRequiredString(raw.storeId)
    const storeProductId = readRequiredString(raw.storeProductId)

    if (!ingredientTypeId || !storeId || !storeProductId) {
      errors.push(`Row ${rowNumber}: ingredientTypeId, storeId and storeProductId are required`)
      return
    }

    const priority = typeof raw.priority === 'number' && Number.isFinite(raw.priority)
      ? raw.priority
      : typeof raw.priority === 'string' && raw.priority.trim() && Number.isFinite(Number(raw.priority))
        ? Number(raw.priority)
        : 0

    const notes = typeof raw.notes === 'string' && raw.notes.trim()
      ? raw.notes.trim()
      : undefined

    mappings.push({
      ingredientTypeId,
      storeId,
      storeProductId,
      isDefault: raw.isDefault === true,
      priority,
      notes
    })
  })

  return { mappings, errors }
}
