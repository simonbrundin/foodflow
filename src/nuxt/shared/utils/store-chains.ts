export type StoreChainId = 'ica' | 'willys' | 'coop' | 'hemkop' | 'citygross' | 'netto' | 'lidl'

export interface StoreChainDefinition {
  id: StoreChainId
  name: string
  logo: string
  baseUrl: string
  searchUrlTemplate: string
  color: string
}
export const STORE_CHAINS: StoreChainDefinition[] = [
  { id: 'ica', name: 'ICA', logo: 'I', baseUrl: 'https://www.ica.se', searchUrlTemplate: 'https://www.ica.se/sok?q={query}', color: '#0069BA' },
  { id: 'willys', name: 'Willys', logo: 'W', baseUrl: 'https://www.willys.se', searchUrlTemplate: 'https://www.willys.se/sok?q={query}', color: '#FFD600' },
  { id: 'coop', name: 'Coop', logo: 'C', baseUrl: 'https://www.coop.se', searchUrlTemplate: 'https://www.coop.se/handla/sok?q={query}', color: '#046A38' },
  { id: 'hemkop', name: 'Hemköp', logo: 'H', baseUrl: 'https://www.hemkop.se', searchUrlTemplate: 'https://www.hemkop.se/sok?q={query}', color: '#E31E24' },
  { id: 'citygross', name: 'City Gross', logo: 'CG', baseUrl: 'https://www.citygross.se', searchUrlTemplate: 'https://www.citygross.se/sok?q={query}', color: '#FF6600' },
  { id: 'netto', name: 'Netto', logo: 'N', baseUrl: 'https://www.netto.se', searchUrlTemplate: 'https://www.netto.se/sok?q={query}', color: '#006BBE' },
  { id: 'lidl', name: 'Lidl', logo: 'L', baseUrl: 'https://www.lidl.se', searchUrlTemplate: 'https://www.lidl.se/sv/sok?q={query}', color: '#003399' }
]

export function findStoreChain(chainId: string): StoreChainDefinition | undefined {
  return STORE_CHAINS.find(chain => chain.id === chainId)
}

export function isValidStoreChain(chainId: string): chainId is StoreChainId {
  return STORE_CHAINS.some(chain => chain.id === chainId)
}

/** Butikskedjor som stöder per-användar kontokoppling (inloggning mot butiken). */
export const ACCOUNT_CONNECTABLE_CHAIN_IDS: StoreChainId[] = ['ica', 'willys']

export function isAccountConnectableChain(chainId: string): chainId is StoreChainId {
  return ACCOUNT_CONNECTABLE_CHAIN_IDS.includes(chainId as StoreChainId)
}
