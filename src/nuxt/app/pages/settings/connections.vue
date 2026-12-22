<script setup lang="ts">
interface StoreAccountSummary {
  chainId: string
  username: string
  createdAt: string
  updatedAt: string
  lastVerifiedAt: string | null
}

const { data: accounts, refresh: refreshAccounts } = await useFetch<StoreAccountSummary[]>('/api/store-accounts')

const accountByChain = computed(() => {
  const map = new Map<string, StoreAccountSummary>()
  for (const account of accounts.value ?? []) map.set(account.chainId, account)
  return map
})

const connections = [
  {
    chainId: 'ica',
    name: 'ICA',
    description: 'Används när du lägger inköpslistan i din ICA-varukorg',
    logo: 'I',
    color: '#0069BA',
    logoTextColor: '#ffffff',
    usernameLabel: 'Personnummer',
    usernamePlaceholder: 'ååååmmddnnnn eller ååmmdd-nnnn',
    passwordPlaceholder: 'Ditt ICA-lösenord',
    storageNote: 'Uppgifterna lagras krypterat och används bara för att logga in på handla.ica.se åt dig när du fyller din varukorg.'
  },
  {
    chainId: 'willys',
    name: 'Willys',
    description: 'Används när du lägger inköpslistan i din Willys-varukorg',
    logo: 'W',
    color: '#FFD600',
    logoTextColor: '#111827',
    usernameLabel: 'Användarnamn',
    usernamePlaceholder: 'E-postadress eller telefonnummer',
    passwordPlaceholder: 'Ditt Willys-lösenord',
    storageNote: 'Uppgifterna lagras krypterat och används bara för att logga in på willys.se åt dig när du fyller din varukorg.'
  }
]
</script>

<template>
  <div class="space-y-7">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">
        Anslutningar
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Koppla ditt eget butikskonto så att varukorgen fylls i din butik
      </p>
    </div>

    <div class="space-y-5">
      <StoreConnectionCard
        v-for="connection in connections"
        :key="connection.chainId"
        :chain-id="connection.chainId"
        :name="connection.name"
        :description="connection.description"
        :logo="connection.logo"
        :color="connection.color"
        :logo-text-color="connection.logoTextColor"
        :username-label="connection.usernameLabel"
        :username-placeholder="connection.usernamePlaceholder"
        :password-placeholder="connection.passwordPlaceholder"
        :storage-note="connection.storageNote"
        :account="accountByChain.get(connection.chainId) ?? null"
        @refresh="refreshAccounts"
      />
    </div>
  </div>
</template>
