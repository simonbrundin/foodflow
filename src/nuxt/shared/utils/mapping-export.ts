export interface MappingExportRow {
  ingredientTypeId: string
  ingredientTypeName?: string
  storeId: string
  storeName?: string
  storeProductId: string
  storeProductName?: string
  isDefault: boolean
  priority: number
  notes?: string
}

const HEADER = 'ingredientTypeId,ingredientTypeName,storeId,storeName,storeProductId,storeProductName,isDefault,priority,notes'

function escapeCsvField(value: string | undefined): string {
  const text = value ?? ''
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function mappingsToCsv(rows: MappingExportRow[]): string {
  const lines = [HEADER]

  for (const row of rows) {
    lines.push([
      row.ingredientTypeId,
      row.ingredientTypeName,
      row.storeId,
      row.storeName,
      row.storeProductId,
      row.storeProductName,
      String(row.isDefault),
      String(row.priority),
      row.notes
    ].map(escapeCsvField).join(','))
  }

  return lines.join('\n')
}
