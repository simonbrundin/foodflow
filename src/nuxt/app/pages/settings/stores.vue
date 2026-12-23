<script setup lang="ts">
import type { Store, StoreProduct } from '~/types'
import { STORE_CHAINS } from '#shared/utils/store-chains'
import { getErrorMessage } from '~/utils/errors'
import PriceHistorySparkline from '~/components/store/PriceHistorySparkline.vue'

const { data: stores, refresh: refreshStores } = await useFetch<Store[]>('/api/stores')

const selectedStore = ref<Store | null>(null)
const searchQuery = ref('')
const isSearching = ref(false)
const products = ref<StoreProduct[]>([])
const showAddStore = ref(false)
const newStore = ref({ name: '', chainId: 'willys', address: '' })
const addError = ref<string | null>(null)
const isAddingStore = ref(false)
const storeActionError = ref<string | null>(null)
const isSyncing = ref(false)
const syncMessage = ref('')
const historyProductId = ref<string | null>(null)

interface UnlinkedProduct {
  id: string
  externalId: string | null
  priceLookupId: string | null
  name: string
  unit: string
  price: number
  chainId: string
}

interface BackfillCandidate {
  externalId: string | null
  priceLookupId: string | null
  name: string
  brand: string | null
  unit: string
  price: number
  pricePerKg: number
  inStock: boolean
  confidence: number
}

interface BackfillItem {
  product: UnlinkedProduct
  candidates: BackfillCandidate[]
  error?: string
}

const isSuggesting = ref(false)
const backfillItems = ref<BackfillItem[]>([])
const backfillMessage = ref('')
const isLinkingProduct = ref<string | null>(null)

// Chain colors
const chainColors: Record<string, string> = {
  willys: '#FFD600',
  ica: '#0069BA',
  coop: '#046A38',
  hemkop: '#E31E24',
  citygross: '#FF6600',
  netto: '#006BBE',
  lidl: '#003399'
}

const chainLogos: Record<string, string> = {
  willys: 'W',
  ica: 'I',
  coop: 'C',
  hemkop: 'H',
  citygross: 'CG',
  netto: 'N',
  lidl: 'L'
}

function selectStore(store: Store) {
  selectedStore.value = store
  searchQuery.value = ''
  products.value = []
  historyProductId.value = null
  backfillItems.value = []
  backfillMessage.value = ''
}

function toggleHistory(productId: string) {
  historyProductId.value = historyProductId.value === productId ? null : productId
}

async function suggestProductCodes() {
  if (!selectedStore.value) return
  isSuggesting.value = true
  backfillMessage.value = ''
  storeActionError.value = null
  try {
    const result = await $fetch<{ totalUnlinked: number, products: BackfillItem[] }>(
      `/api/stores/${selectedStore.value.id}/products/unlinked/suggestions`,
      { method: 'POST', body: {} }
    )
    backfillItems.value = result.products
    backfillMessage.value = result.totalUnlinked === 0
      ? 'Alla mappade produkter har redan produktkoder.'
      : `${result.products.length} produkter saknar produktkod.`
  } catch (caughtError: unknown) {
    storeActionError.value = getErrorMessage(caughtError, 'Kunde inte hämta produktkodsförslag')
  } finally {
    isSuggesting.value = false
  }
}

async function linkProduct(item: BackfillItem, candidate: BackfillCandidate) {
  isLinkingProduct.value = item.product.id
  storeActionError.value = null
  try {
    const body: Record<string, string> = {}
    if (candidate.externalId) body.externalId = candidate.externalId
    if (candidate.priceLookupId) body.priceLookupId = candidate.priceLookupId
    await $fetch(`/api/store-products/${item.product.id}/lookup`, {
      method: 'PUT',
      body
    })
    backfillItems.value = backfillItems.value.filter(entry => entry.product.id !== item.product.id)
    backfillMessage.value = `Kopplade ${item.product.name} till ${candidate.name}`
    if (searchQuery.value.trim()) await searchProducts()
  } catch (caughtError: unknown) {
    storeActionError.value = getErrorMessage(caughtError, 'Kunde inte spara produktkoden')
    isLinkingProduct.value = null
    return
  }
  isLinkingProduct.value = null
}

async function searchProducts() {
  if (!selectedStore.value || !searchQuery.value) return

  isSearching.value = true
  try {
    const response = await $fetch<StoreProduct[]>('/api/stores/search', {
      method: 'POST',
      body: {
        storeId: selectedStore.value.id,
        searchQuery: searchQuery.value
      }
    })
    products.value = response
  } catch (error) {
    console.error('Search failed:', error)
    products.value = []
  } finally {
    isSearching.value = false
  }
}

function formatPrice(price: number): string {
  return price.toFixed(2) + ' kr'
}
async function addStore() {
  addError.value = null
  const name = newStore.value.name.trim()
  if (!name) {
    addError.value = 'Ange ett butiksnamn'
    return
  }
  isAddingStore.value = true
  try {
    await $fetch('/api/stores', {
      method: 'POST',
      body: {
        name,
        chainId: newStore.value.chainId,
        address: newStore.value.address.trim() || undefined
      }
    })
    showAddStore.value = false
    newStore.value = { name: '', chainId: 'willys', address: '' }
    await refreshStores()
  } catch (caughtError: unknown) {
    addError.value = getErrorMessage(caughtError, 'Kunde inte lägga till butik')
  } finally {
    isAddingStore.value = false
  }
}

async function removeStore(store: Store) {
  if (typeof window !== 'undefined' && !window.confirm(`Ta bort butiken ${store.name}?`)) return
  storeActionError.value = null
  try {
    await $fetch(`/api/stores/${store.id}`, { method: 'DELETE' })
    if (selectedStore.value?.id === store.id) {
      selectedStore.value = null
      products.value = []
    }
    await refreshStores()
  } catch (caughtError: unknown) {
    storeActionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort butik')
  }
}

async function syncProducts() {
  if (!selectedStore.value) return
  isSyncing.value = true
  syncMessage.value = ''
  storeActionError.value = null
  try {
    const result = await $fetch<{ syncedProducts: number, errors: string[] }>(
      `/api/stores/${selectedStore.value.id}/products/sync`,
      {
        method: 'POST',
        body: { queries: ['mjölk', 'pasta', 'ägg'], limit: 20 }
      }
    )
    let message = `Synkade ${result.syncedProducts} produkter`
    if (result.errors.length > 0) message += ` (${result.errors.length} anrop misslyckades)`
    syncMessage.value = message
    await refreshStores()
    if (searchQuery.value.trim()) await searchProducts()
  } catch (caughtError: unknown) {
    storeActionError.value = getErrorMessage(caughtError, 'Kunde inte synkronisera produkter')
  } finally {
    isSyncing.value = false
  }
}

</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">
          Butiker
        </h1>
        <p class="mt-1 text-sm text-gray-500">
          Hantera dina matbutiker och sök produkter
        </p>
      </div>
      <UButton
        color="primary"
        icon="i-lucide-plus"
        @click="showAddStore = true"
      >
        Lägg till butik
      </UButton>
    </div>
    <p v-if="storeActionError" class="text-sm text-red-600">
      {{ storeActionError }}
    </p>

    <!-- Store Cards -->
    <div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      <UCard
        v-for="store in stores"
        :key="store.id"
        class="cursor-pointer transition-all hover:border-emerald-500 hover:shadow-md"
        :class="selectedStore?.id === store.id ? 'ring-2 ring-emerald-500' : ''"
        @click="selectStore(store)"
      >
        <div class="flex items-center gap-4">
          <div
            class="flex h-14 w-14 items-center justify-center rounded-xl font-bold text-white"
            :style="{ backgroundColor: chainColors[store.chainId] || '#666' }"
          >
            {{ chainLogos[store.chainId] || store.name.charAt(0) }}
          </div>
          <div class="flex-1">
            <h3 class="font-semibold text-gray-900">
              {{ store.name }}
            </h3>
            <p class="text-sm text-gray-500 capitalize">
              {{ store.chainId }}
            </p>
          </div>
          <UButton
            size="xs"
            variant="ghost"
            color="error"
            icon="i-lucide-trash-2"
            aria-label="Ta bort butik"
            @click.stop="removeStore(store)"
          />
          <UIcon
            v-if="selectedStore?.id === store.id"
            name="i-lucide-check-circle"
            class="h-6 w-6 text-emerald-500"
          />
        </div>
      </UCard>
    </div>

    <!-- Store Details & Product Search -->
    <div
      v-if="selectedStore"
      class="grid gap-6 lg:grid-cols-2"
    >
      <!-- Search -->
      <UCard>
        <template #header>
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-lg font-bold text-white"
              :style="{ backgroundColor: chainColors[selectedStore.chainId] || '#666' }"
            >
              {{ chainLogos[selectedStore.chainId] || selectedStore.name.charAt(0) }}
            </div>
            <div>
              <h2 class="font-semibold text-gray-900">
                Sök produkter
              </h2>
              <p class="text-sm text-gray-500">
                i {{ selectedStore.name }}
              </p>
            </div>
          </div>
        </template>

        <div class="space-y-4">
          <div class="flex gap-2">
            <UInput
              v-model="searchQuery"
              placeholder="t.ex. mjölk, pasta, ägg..."
              class="flex-1"
              @keyup.enter="searchProducts"
            />
            <UButton
              color="primary"
              :loading="isSearching"
              @click="searchProducts"
            >
              Sök
            </UButton>
          </div>

          <!-- Quick search buttons -->
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="term in ['mjölk', 'pasta', 'ägg', 'ris', 'olivolja', 'kyckling']"
              :key="term"
              size="xs"
              variant="outline"
              @click="searchQuery = term; searchProducts()"
            >
              {{ term }}
            </UButton>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              variant="outline"
              size="sm"
              :loading="isSyncing"
              icon="i-lucide-refresh-cw"
              @click="syncProducts"
            >
              Synkronisera produkter
            </UButton>
            <span v-if="selectedStore.lastScraped" class="text-xs text-gray-500">
              Senast synkad: {{ new Date(selectedStore.lastScraped).toLocaleString('sv-SE') }}
            </span>
          </div>
          <p v-if="syncMessage" class="text-sm text-gray-600">
            {{ syncMessage }}
          </p>
        </div>
      </UCard>

      <!-- Results -->
      <UCard>
        <template #header>
          <h2 class="font-semibold text-gray-900">
            {{ products.length > 0 ? `Resultat (${products.length})` : 'Sökresultat' }}
          </h2>
        </template>

        <div
          v-if="products.length === 0"
          class="py-8 text-center"
        >
          <UIcon
            name="i-lucide-search"
            class="mx-auto h-12 w-12 text-gray-300"
          />
          <p class="mt-2 text-gray-500">
            Sök efter produkter för att se resultat
          </p>
          <p class="mt-1 text-sm text-gray-400">
            Produkter sorteras efter jämförelsepris (kr/kg)
          </p>
        </div>

        <div
          v-else
          class="space-y-2"
        >
          <div
            v-for="product in products"
            :key="product.id"
            class="rounded-lg border p-3"
          >
            <div class="flex items-center gap-3">
              <div class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100">
                <UIcon
                  v-if="!product.imageUrl"
                  name="i-lucide-package"
                  class="h-6 w-6 text-gray-400"
                />
                <img
                  v-else
                  :src="product.imageUrl"
                  class="h-12 w-12 rounded-lg object-cover"
                >
              </div>

              <div class="min-w-0 flex-1">
                <p class="truncate font-medium text-gray-900">
                  {{ product.name }}
                </p>
                <p class="text-sm text-gray-500">
                  {{ product.brand || 'Ingen märke' }}
                  <span
                    v-if="product.category"
                    class="text-gray-400"
                  >• {{ product.category }}</span>
                </p>
              </div>

              <div class="text-right">
                <p class="font-medium text-gray-900">
                  {{ formatPrice(product.price) }}
                </p>
                <p class="text-xs text-gray-500">
                  {{ product.unit }}
                </p>
                <p class="text-sm font-medium text-emerald-600">
                  {{ formatPrice(product.pricePerKg) }}/kg
                </p>
              </div>

              <UButton
                size="xs"
                variant="ghost"
                icon="i-lucide-chart-line"
                aria-label="Visa prishistorik"
                @click="toggleHistory(product.id)"
              />
            </div>
            <PriceHistorySparkline
              v-if="historyProductId === product.id"
              :product-id="product.id"
              class="mt-3"
            />
          </div>
        </div>
      </UCard>
    </div>

    <!-- Saknade produktkoder -->
    <UCard v-if="selectedStore">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-semibold text-gray-900">
              Saknade produktkoder
            </h2>
            <p class="mt-1 text-sm text-gray-500">
              Koppla mappade produkter som saknar kod så kan deras priser spåras dagligen.
            </p>
          </div>
          <UButton
            size="sm"
            variant="outline"
            icon="i-lucide-wand-2"
            :loading="isSuggesting"
            @click="suggestProductCodes"
          >
            Föreslå produktkoder
          </UButton>
        </div>
      </template>
      <div class="space-y-3">
        <p v-if="backfillMessage" class="text-sm text-gray-600">
          {{ backfillMessage }}
        </p>
        <p v-if="backfillItems.length === 0 && !backfillMessage" class="text-sm text-gray-500">
          Tryck på knappen för att söka upp saknade produktkoder hos butiken.
        </p>
        <div
          v-for="item in backfillItems"
          :key="item.product.id"
          class="rounded-lg border p-3"
        >
          <p class="font-medium text-gray-900">
            {{ item.product.name }}
            <span class="text-sm font-normal text-gray-500">({{ item.product.unit }})</span>
          </p>
          <p class="text-xs text-gray-500">
            Nuvarande kod: {{ item.product.externalId || item.product.priceLookupId || 'saknas' }} · {{ formatPrice(item.product.price) }}
          </p>
          <p v-if="item.error" class="mt-2 text-xs text-amber-600">
            {{ item.error }}
          </p>
          <div v-else-if="item.candidates.length > 0" class="mt-2 flex flex-wrap gap-2">
            <UButton
              v-for="candidate in item.candidates"
              :key="`${candidate.externalId ?? ''}-${candidate.priceLookupId ?? ''}-${candidate.name}`"
              size="xs"
              variant="outline"
              :loading="isLinkingProduct === item.product.id"
              @click="linkProduct(item, candidate)"
            >
              {{ candidate.name }} · {{ candidate.unit }} · {{ formatPrice(candidate.price) }} · {{ Math.round(candidate.confidence * 100) }}%
            </UButton>
          </div>
          <p v-else class="mt-2 text-xs text-gray-500">
            Inga matchande förslag hittades.
          </p>
        </div>
      </div>
    </UCard>

    <!-- Empty state for stores -->
    <UCard v-if="!stores || stores.length === 0">
      <div class="py-8 text-center">
        <UIcon
          name="i-lucide-store"
          class="mx-auto h-16 w-16 text-gray-300"
        />
        <h3 class="mt-4 text-lg font-medium text-gray-900">
          Inga butiker
        </h3>
        <p class="mt-2 text-sm text-gray-500">
          Lägg till butiker för att kunna söka produkter
        </p>
      </div>
    </UCard>

    <!-- Info -->
    <UCard class="border-gray-200">
      <div class="flex gap-4">
        <UIcon
          name="i-lucide-info"
          class="h-6 w-6 flex-shrink-0 text-gray-400"
        />
        <div>
          <h4 class="font-medium text-gray-900">
            Om butikssökning
          </h4>
          <p class="mt-1 text-sm text-gray-600">
            Produkterna är förifyllda med exempeldata. För att få aktuella priser
            behöver du koppla upp mot butikernas API:er eller scrapa deras hemsidor.
            Priser och tillgänglighet kan variera.
          </p>
        </div>
      </div>
    </UCard>

    <!-- Add Store Modal -->
    <UModal v-model:open="showAddStore" title="Lägg till butik" size="md">
      <template #body>
        <div class="space-y-4">
        <div>
          <label class="mb-1 block text-sm font-medium text-gray-700">Butiksnamn</label>
          <UInput v-model="newStore.name" placeholder="t.ex. ICA Nära" class="w-full" />
        </div>
        <div>
          <label class="mb-1 block text-sm font-medium text-gray-700">Kedja</label>
          <select
            v-model="newStore.chainId"
            class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option v-for="chain in STORE_CHAINS" :key="chain.id" :value="chain.id">
              {{ chain.name }}
            </option>
          </select>
        </div>
        <div>
          <label class="mb-1 block text-sm font-medium text-gray-700">Adress (valfritt)</label>
          <UInput v-model="newStore.address" placeholder="t.ex. Storgatan 1" class="w-full" />
        </div>
        <p v-if="addError" class="text-sm text-red-600">{{ addError }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton variant="ghost" @click="showAddStore = false">Avbryt</UButton>
          <UButton color="primary" :loading="isAddingStore" @click="addStore">Lägg till</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
