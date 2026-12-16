export interface CartExportItem {
  name: string
  brand?: string
  quantity: number
  unit: string
  totalPrice: number
  isChecked?: boolean
}

export interface CartExportData {
  storeName?: string
  totalPrice: number
  items: CartExportItem[]
}

export type CartExportFormat = 'text' | 'keep' | 'markdown'

function formatQuantity(quantity: number): string {
  const rounded = Math.round(quantity * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',')
}

function formatPrice(price: number): string {
  return price.toFixed(2).replace('.', ',')
}

export function formatCartExport(
  data: CartExportData,
  format: CartExportFormat = 'text'
): string {
  const title = `Inköpslista${data.storeName ? ` – ${data.storeName}` : ''}`
  const header = format === 'markdown' ? `# ${title}` : title
  const lines = data.items.map((item) => {
    const checkbox = item.isChecked ? 'x' : ' '
    const brand = item.brand ? ` (${item.brand})` : ''
    return `- [${checkbox}] ${item.name}${brand}: ${formatQuantity(item.quantity)} ${item.unit} – ${formatPrice(item.totalPrice)} kr`
  })

  return [header, '', ...lines, '', `Totalt: ${formatPrice(data.totalPrice)} kr`].join('\n')
}
