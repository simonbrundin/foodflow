import { describe, it, expect } from 'vitest'
import { resolveDefaultStoreId } from '../../../shared/utils/default-store'

describe('resolveDefaultStoreId', () => {
  const stores = [{ id: 'coop' }, { id: 'willys' }, { id: 'ica' }]

  it('väljer den konfigurerade standardbutiken om den finns', () => {
    expect(resolveDefaultStoreId(stores, 'willys')).toBe('willys')
  })

  it('faller tillbaka på första butiken om standardbutiken saknas', () => {
    expect(resolveDefaultStoreId(stores, 'saknas')).toBe('coop')
  })

  it('hanterar tom konfiguration och mellanslag', () => {
    expect(resolveDefaultStoreId(stores, '  willys ')).toBe('willys')
    expect(resolveDefaultStoreId(stores, undefined)).toBe('coop')
    expect(resolveDefaultStoreId(stores, '')).toBe('coop')
  })

  it('returnerar tom sträng när det inte finns några butiker', () => {
    expect(resolveDefaultStoreId([], 'willys')).toBe('')
  })
})
