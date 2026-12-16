import { describe, it, expect } from 'vitest'
import { formatCartExport } from '../../../shared/utils/cart-export'

const data = {
  storeName: 'ICA',
  totalPrice: 56.4,
  items: [
    { name: 'Coop Mjölk', brand: 'Coop', quantity: 1, unit: 'L', totalPrice: 14.5, isChecked: false },
    { name: 'Ägg', quantity: 10, unit: 'st', totalPrice: 41.9, isChecked: true }
  ]
}

describe('formatCartExport', () => {
  it('formats plain text with checkboxes and Swedish decimals', () => {
    const text = formatCartExport(data)
    expect(text).toContain('Inköpslista – ICA')
    expect(text).toContain('Coop Mjölk (Coop): 1 L – 14,50 kr')
    expect(text).toContain('[x] Ägg: 10 st – 41,90 kr')
    expect(text).toContain('Totalt: 56,40 kr')
  })

  it('uses a markdown heading for markdown format', () => {
    const text = formatCartExport(data, 'markdown')
    expect(text.startsWith('# Inköpslista – ICA')).toBe(true)
  })

  it('formats fractional quantities with comma', () => {
    const text = formatCartExport({
      totalPrice: 10,
      items: [{ name: 'Pasta', quantity: 1.5, unit: 'kg', totalPrice: 10 }]
    })
    expect(text).toContain('Pasta: 1,5 kg – 10,00 kr')
  })
})
