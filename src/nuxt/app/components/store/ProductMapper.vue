<script setup lang="ts">
import type { ProductMapping, IngredientType, Store, StoreProduct } from '~/types'
import { computed, ref, watch } from 'vue'
import { $fetch } from '#imports'
import { getErrorMessage } from '~/utils/errors'
import { resolveDefaultStoreId } from '#shared/utils/default-store'

interface Props {
  ingredientType: IngredientType
  stores: Store[]
  mappings: ProductMapping[]
  defaultStoreId?: string
  isAdmin?: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  saved: [mapping: ProductMapping]
  close: []
  skip: [storeId: string]
}>()

const selectedStoreId = ref(resolveDefaultStoreId(props.stores, props.defaultStoreId))
const searchQuery = ref(props.ingredientType.name)
const isSearching = ref(false)
const hasSearched = ref(false)
const searchError = ref('')
const searchResults = ref<StoreProduct[]>([])
const selectedProduct = ref<StoreProduct | null>(null)
const existingMappings = ref<ProductMapping[]>([])
const isSaving = ref(false)
const saveError = ref('')
const scope = ref<'shared' | 'personal'>(props.isAdmin ? 'shared' : 'personal')
const makeDefault = ref(true)
const autoSelectCheapest = ref(false)
const scopeOptions = [
  { label: 'Delad standardmappning (alla användare)', value: 'shared' },
  { label: 'Min personliga mappning (bara jag)', value: 'personal' }
]
const storeOptions = computed(() => props.stores.map(store => ({
  label: store.name,
  value: store.id
})))

const storeScopeMappings = computed(() =>
  existingMappings.value.filter(mapping =>
    mapping.storeId === selectedStoreId.value && mapping.scope === scope.value
  )
)
const hasExistingInScope = computed(() => storeScopeMappings.value.length > 0)

watch([selectedStoreId, scope, existingMappings], () => {
  const list = storeScopeMappings.value
  autoSelectCheapest.value = list.some(mapping => mapping.autoSelectCheapest)
  makeDefault.value = list.length === 0
}, { immediate: true })

let searchRequestId = 0
let mappingsRequestId = 0

async function loadExistingMappings() {
  const requestId = ++mappingsRequestId
  try {
    const result = await $fetch<ProductMapping[]>(`/api/mappings/${props.ingredientType.id}`)
    if (requestId !== mappingsRequestId) return
    existingMappings.value = result
  } catch (error) {
    console.error('Failed to load existing mappings:', error)
    if (requestId === mappingsRequestId) existingMappings.value = []
  }
}

async function searchProducts() {
  const query = searchQuery.value.trim()
  const requestId = ++searchRequestId

  if (!selectedStoreId.value || !query) {
    searchResults.value = []
    hasSearched.value = false
    searchError.value = ''
    isSearching.value = false
    return
  }

  isSearching.value = true
  hasSearched.value = false
  searchError.value = ''
  try {
    const response = await $fetch<StoreProduct[]>('/api/stores/search', {
      method: 'POST',
      body: {
        storeId: selectedStoreId.value,
        searchQuery: query
      }
    })
    if (requestId !== searchRequestId) return
    searchResults.value = response
    hasSearched.value = true
  } catch (error) {
    if (requestId !== searchRequestId) return
    console.error('Search failed:', error)
    searchResults.value = []
    searchError.value = getErrorMessage(error, 'Kunde inte söka produkter')
    hasSearched.value = true
  } finally {
    if (requestId === searchRequestId) isSearching.value = false
  }
}

async function saveMapping() {
  if (!selectedProduct.value || !selectedStoreId.value || isSaving.value) return

  isSaving.value = true
  saveError.value = ''
  try {
    const mapping = await $fetch<ProductMapping>('/api/mappings', {
      method: 'POST',
      body: {
        ingredientTypeId: props.ingredientType.id,
        storeId: selectedStoreId.value,
        storeProductId: selectedProduct.value.id,
        isDefault: makeDefault.value,
        autoSelectCheapest: autoSelectCheapest.value,
        scope: scope.value
      }
    })
    emit('saved', mapping)
    selectedProduct.value = null
  } catch (error) {
    saveError.value = getErrorMessage(error, 'Kunde inte spara mappningen')
  } finally {
    isSaving.value = false
  }
}

function selectProduct(product: StoreProduct) {
  selectedProduct.value = product
}

watch(selectedStoreId, () => {
  selectedProduct.value = null
  searchProducts()
})

watch(() => props.ingredientType.id, () => {
  clearSearchError()
  const previousStoreId = selectedStoreId.value
  selectedStoreId.value = resolveDefaultStoreId(props.stores, props.defaultStoreId)
  searchQuery.value = props.ingredientType.name
  selectedProduct.value = null
  saveError.value = ''
  scope.value = props.isAdmin ? 'shared' : 'personal'
  searchResults.value = []
  hasSearched.value = false
  existingMappings.value = []
  loadExistingMappings()
  if (selectedStoreId.value === previousStoreId) searchProducts()
}, { immediate: true })

function clearSearchError() {
  searchError.value = ''
}
</script>

<template>
  <div class="rounded-lg border bg-white shadow-xl">
    <!-- Header -->
    <div class="flex items-center justify-between border-b px-6 py-4">
      <div>
        <h3 class="text-lg font-semibold text-gray-900">
          Mappa: {{ ingredientType.name }}
        </h3>
        <p class="text-sm text-gray-500">
          Kategori: {{ ingredientType.category }}
        </p>
      </div>
      <button
        class="rounded-lg p-2 hover:bg-gray-100"
        @click="emit('close')"
      >
        <UIcon
          name="i-lucide-x"
          class="h-5 w-5 text-gray-500"
        />
      </button>
    </div>

    <div class="p-6">
      <!-- Store selector -->
      <div class="mb-4">
        <label class="mb-2 block text-sm font-medium text-gray-700">
          Välj butik
        </label>
        <USelect
          v-model="selectedStoreId"
          :items="storeOptions"
          class="w-full"
        />
      </div>

      <!-- Mapping scope -->
      <div v-if="isAdmin" class="mb-4">
        <label class="mb-2 block text-sm font-medium text-gray-700">
          Typ av mappning
        </label>
        <USelect
          v-model="scope"
          :items="scopeOptions"
          class="w-full"
        />
      </div>
      <p v-else class="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
        Din mappning sparas som personlig och gäller bara dig. Delade mappningar hanteras av admin.
      </p>

      <!-- Existing mappings -->
      <div
        v-if="existingMappings && existingMappings.length > 0"
        class="mb-4"
      >
        <h4 class="mb-2 text-sm font-medium text-gray-700">
          Befintliga mappningar
        </h4>
        <div class="space-y-2">
          <div
            v-for="mapping in existingMappings"
            :key="mapping.id"
            class="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2"
          >
            <div>
              <div>
                <span class="font-medium">{{ mapping.storeName }}</span>
                <span class="mx-2 text-gray-400">→</span>
                <span>{{ mapping.storeProductName }}</span>
              </div>
              <p
                v-if="mapping.productPrice !== undefined || mapping.pricePerKg !== undefined"
                class="text-xs text-gray-500"
              >
                <template v-if="mapping.productPrice !== undefined">
                  {{ mapping.productPrice.toFixed(2) }} kr
                </template>
                <template v-if="mapping.productPrice !== undefined && mapping.pricePerKg !== undefined">
                  •
                </template>
                <template v-if="mapping.pricePerKg !== undefined">
                  {{ mapping.pricePerKg.toFixed(2) }} kr/kg
                </template>
              </p>
            </div>
            <div class="flex items-center gap-2">
              <UBadge
                :color="mapping.scope === 'personal' ? 'amber' : 'blue'"
                variant="subtle"
                size="sm"
              >
                {{ mapping.scope === 'personal' ? 'Min mappning' : 'Delad' }}
              </UBadge>
              <UBadge
                v-if="mapping.isDefault"
                color="emerald"
                size="sm"
              >
                Standard
              </UBadge>
              <UBadge
                v-else
                color="gray"
                variant="subtle"
                size="sm"
              >
                Alternativ
              </UBadge>
              <UBadge
                v-if="mapping.isDefault && mapping.autoSelectCheapest"
                color="emerald"
                variant="subtle"
                size="sm"
              >
                Billigast automatiskt
              </UBadge>
            </div>
          </div>
        </div>
      </div>

      <!-- Standard / auto-val -->
      <div class="mb-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-medium text-gray-700">
              Standardmappning
            </p>
            <p class="text-xs text-gray-500">
              Standard används som fallback om auto-valet är av eller inget alternativ är billigare.
            </p>
          </div>
          <USwitch
            v-model="makeDefault"
            :disabled="!hasExistingInScope"
          />
        </div>
        <div class="flex items-center justify-between gap-3">
          <div>
            <p class="text-sm font-medium text-gray-700">
              Välj billigast automatiskt
            </p>
            <p class="text-xs text-gray-500">
              Jämför alla mappade alternativ för ingrediensen i butiken och köp den som ger lägst pris för behövda mängden.
            </p>
          </div>
          <USwitch v-model="autoSelectCheapest" />
        </div>
      </div>

      <!-- Search -->
      <div class="mb-4">
        <label class="mb-2 block text-sm font-medium text-gray-700">
          Sök produkt
        </label>
        <div class="flex gap-2">
          <UInput
            v-model="searchQuery"
            placeholder="Sök produkt..."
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
      </div>

      <UAlert
        v-if="searchError"
        color="error"
        variant="soft"
        class="mb-4"
        :description="searchError"
      />

      <!-- Search results -->
      <div
        v-if="searchResults.length > 0"
        class="mb-4 space-y-2"
      >
        <h4 class="text-sm font-medium text-gray-700">
          Resultat ({{ searchResults.length }}) – sorterade på jämförelsepris
        </h4>
        <div class="max-h-60 overflow-y-auto rounded-lg border">
          <button
            v-for="product in searchResults"
            :key="product.id"
            class="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-gray-50"
            :class="{ 'bg-emerald-50': selectedProduct?.id === product.id }"
            @click="selectProduct(product)"
          >
            <div class="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded bg-gray-100">
              <UIcon
                v-if="!product.imageUrl"
                name="i-lucide-package"
                class="h-5 w-5 text-gray-400"
              />
              <img
                v-else
                :src="product.imageUrl"
                :alt="product.name"
                class="h-10 w-10 object-cover"
              >
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">
                {{ product.name }}
              </p>
              <p
                v-if="product.brand"
                class="text-xs text-gray-500"
              >
                {{ product.brand }}
              </p>
            </div>
            <div class="text-right">
              <p class="text-sm font-medium">
                {{ product.price.toFixed(2) }} kr
              </p>
              <p class="text-xs text-emerald-600">
                {{ product.pricePerKg.toFixed(2) }} kr/kg
              </p>
            </div>
          </button>
        </div>
      </div>

      <p
        v-else-if="hasSearched && !isSearching && !searchError"
        class="mb-4 rounded-lg bg-gray-50 p-4 text-center text-sm text-gray-500"
      >
        Inga produkter hittades. Prova en annan sökterm.
      </p>

      <!-- Selected product -->
      <div
        v-if="selectedProduct"
        class="rounded-lg bg-emerald-50 p-4"
      >
        <h4 class="mb-2 text-sm font-medium text-emerald-800">
          Vald produkt
        </h4>
        <div class="flex items-center justify-between">
          <div>
            <p class="font-medium text-emerald-900">
              {{ selectedProduct.name }}
            </p>
            <p class="text-sm text-emerald-700">
              {{ selectedProduct.brand || 'Inget märke' }} •
              {{ selectedProduct.price.toFixed(2) }} kr/{{ selectedProduct.unit }} •
              {{ selectedProduct.pricePerKg.toFixed(2) }} kr/kg
            </p>
          </div>
        </div>
      </div>

      <UAlert
        v-if="saveError"
        color="error"
        variant="soft"
        class="mt-4"
        :description="saveError"
      />
    </div>

    <!-- Footer -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-t px-6 py-4">
      <UButton
        variant="ghost"
        :disabled="isSaving"
        @click="emit('skip', selectedStoreId)"
      >
        Hoppa över
      </UButton>
      <span class="hidden text-xs text-gray-400 sm:inline">Efter sparning öppnas nästa omappade ingrediens</span>
      <div class="flex gap-2">
        <UButton
          variant="ghost"
          :disabled="isSaving"
          @click="emit('close')"
        >
          Avbryt
        </UButton>
        <UButton
          color="primary"
          :loading="isSaving"
          :disabled="!selectedProduct || isSaving"
          @click="saveMapping"
        >
          {{ scope === 'personal' ? 'Spara min mappning' : 'Spara delad mappning' }}
        </UButton>
      </div>
    </div>
  </div>
</template>
