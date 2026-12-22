import { describe, it, expect } from 'vitest'
import {
  ACCOUNT_CONNECTABLE_CHAIN_IDS,
  isAccountConnectableChain
} from '../../../shared/utils/store-chains'

describe('store-chains', () => {
  it('stöder kontokoppling för ICA och Willys', () => {
    expect(ACCOUNT_CONNECTABLE_CHAIN_IDS).toContain('ica')
    expect(ACCOUNT_CONNECTABLE_CHAIN_IDS).toContain('willys')
    expect(isAccountConnectableChain('ica')).toBe(true)
    expect(isAccountConnectableChain('willys')).toBe(true)
    expect(isAccountConnectableChain('coop')).toBe(false)
  })
})
