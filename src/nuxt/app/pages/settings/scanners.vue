<script setup lang="ts">
import type { Store, ScannerDevice, PendingBarcodeScan, IngredientType, StoreProduct } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { resolveDefaultStoreId } from '#shared/utils/default-store'

const { data: devices, refresh: refreshDevices } = await useFetch<ScannerDevice[]>('/api/scanner-devices', { default: () => [] })
const { data: pendingScans, refresh: refreshPending } = await useFetch<PendingBarcodeScan[]>('/api/barcode-scans', { default: () => [] })
const { data: stores } = await useFetch<Store[]>('/api/stores', { default: () => [] })
const { data: ingredients } = await useFetch<IngredientType[]>('/api/ingredient-types', { default: () => [] })
const { data: settings } = await useFetch<Record<string, { value: string, masked: boolean }>>('/api/settings')
const { data: me } = await useFetch<{ user: { id: string, email: string } | null, isAdmin: boolean }>('/api/auth/me')
const isAdmin = computed(() => me.value?.isAdmin === true)

const storeOptions = computed(() => (stores.value || []).map(store => ({
  label: store.name,
  value: store.id
})))

// --- Skapa läsare ---
const newDeviceName = ref('')
const newDeviceStoreId = ref(resolveDefaultStoreId(stores.value || [], settings.value?.default_store_id?.value))
const newDeviceUserId = ref('')
const isCreatingDevice = ref(false)
const deviceError = ref('')
const deviceMessage = ref('')
const newToken = ref<string | null>(null)
const newTokenDeviceName = ref('')
const tokenCopied = ref(false)

async function createDevice() {
  if (!newDeviceStoreId.value) return
  deviceError.value = ''
  deviceMessage.value = ''
  tokenCopied.value = false
  isCreatingDevice.value = true
  try {
    const result = await $fetch<{ device: ScannerDevice, token: string }>('/api/scanner-devices', {
      method: 'POST',
      body: {
        name: newDeviceName.value.trim() || undefined,
        storeId: newDeviceStoreId.value,
        ...(isAdmin.value && newDeviceUserId.value.trim()
          ? { userId: newDeviceUserId.value.trim() }
          : {})
      }
    })
    newToken.value = result.token
    newTokenDeviceName.value = result.device.name
    deviceMessage.value = `Skannern "${result.device.name}" skapad`
    newDeviceName.value = ''
    newDeviceUserId.value = ''
    await refreshDevices()
  } catch (caughtError: unknown) {
    deviceError.value = getErrorMessage(caughtError, 'Kunde inte skapa skannern')
  } finally {
    isCreatingDevice.value = false
  }
}

async function rotateDevice(device: ScannerDevice) {
  if (typeof window !== 'undefined' && !window.confirm(`Rotera token för "${device.name}"? Den gamla token slutar fungera direkt.`)) return
  deviceError.value = ''
  deviceMessage.value = ''
  tokenCopied.value = false
  try {
    const result = await $fetch<{ device: ScannerDevice, token: string }>(`/api/scanner-devices/${device.id}/rotate`, {
      method: 'POST'
    })
    newToken.value = result.token
    newTokenDeviceName.value = result.device.name
    deviceMessage.value = `Token för "${result.device.name}" roterad`
    await refreshDevices()
  } catch (caughtError: unknown) {
    deviceError.value = getErrorMessage(caughtError, 'Kunde inte rotera token')
  }
}

async function revokeDevice(device: ScannerDevice) {
  if (typeof window !== 'undefined' && !window.confirm(`Ta bort skannern "${device.name}"? Den slutar fungera direkt.`)) return
  deviceError.value = ''
  deviceMessage.value = ''
  try {
    await $fetch(`/api/scanner-devices/${device.id}`, { method: 'DELETE' })
    deviceMessage.value = `Skannern "${device.name}" borttagen`
    await refreshDevices()
  } catch (caughtError: unknown) {
    deviceError.value = getErrorMessage(caughtError, 'Kunde inte ta bort skannern')
  }
}

async function copyToken() {
  if (!newToken.value) return
  try {
    await navigator.clipboard.writeText(newToken.value)
    tokenCopied.value = true
  } catch {
    tokenCopied.value = false
  }
}

// --- Okända streckkoder (mappningskö) ---
const showMapModal = ref(false)
const mappingScan = ref<PendingBarcodeScan | null>(null)
const ingredientSearch = ref('')
const selectedIngredient = ref<IngredientType | null>(null)
const productSearch = ref('')
const productResults = ref<StoreProduct[]>([])
const productSearchLoading = ref(false)
const productSearchError = ref('')
const selectedProduct = ref<StoreProduct | null>(null)
const mappingError = ref('')
const mappingSaving = ref(false)
const mappingMessage = ref('')
const ignoringId = ref<string | null>(null)
const scanActionError = ref('')

const filteredIngredients = computed(() => {
  const query = ingredientSearch.value.trim().toLowerCase()
  const list = [...(ingredients.value || [])].sort((a, b) => a.name.localeCompare(b.name, 'sv'))
  if (!query) return list.slice(0, 60)
  return list
    .filter(ingredient =>
      ingredient.name.toLowerCase().includes(query)
      || ingredient.category.toLowerCase().includes(query)
    )
    .slice(0, 100)
})

function openMapModal(scan: PendingBarcodeScan) {
  mappingScan.value = scan
  ingredientSearch.value = ''
  selectedIngredient.value = null
  productSearch.value = ''
  productResults.value = []
  productSearchError.value = ''
  selectedProduct.value = null
  mappingError.value = ''
  showMapModal.value = true
}

function closeMapModal() {
  showMapModal.value = false
  mappingScan.value = null
  mappingError.value = ''
  mappingSaving.value = false
}

async function searchProductsForMapping() {
  if (!mappingScan.value) return
  const query = productSearch.value.trim()
  if (!query) return
  productSearchLoading.value = true
  productSearchError.value = ''
  selectedProduct.value = null
  try {
    productResults.value = await $fetch<StoreProduct[]>('/api/stores/search', {
      method: 'POST',
      body: {
        storeId: mappingScan.value.storeId,
        searchQuery: query
      }
    })
  } catch (caughtError: unknown) {
    productResults.value = []
    productSearchError.value = getErrorMessage(caughtError, 'Kunde inte söka produkter')
  } finally {
    productSearchLoading.value = false
  }
}

async function saveMapping() {
  if (!mappingScan.value || !selectedIngredient.value || !selectedProduct.value) return
  if (mappingSaving.value) return
  mappingSaving.value = true
  mappingError.value = ''
  try {
    const result = await $fetch<{ storeProductName: string, ingredientTypeName: string }>(`/api/barcode-scans/${mappingScan.value.id}/map`, {
      method: 'POST',
      body: {
        ingredientTypeId: selectedIngredient.value.id,
        storeProductId: selectedProduct.value.id
      }
    })
    mappingMessage.value = `Mappade streckkoden till ${result.ingredientTypeName} / ${result.storeProductName} och lade till varan i inköpslistan`
    closeMapModal()
    await refreshPending()
  } catch (caughtError: unknown) {
    mappingError.value = getErrorMessage(caughtError, 'Kunde inte spara mappningen')
  } finally {
    mappingSaving.value = false
  }
}

async function ignoreScan(scan: PendingBarcodeScan) {
  ignoringId.value = scan.id
  scanActionError.value = ''
  mappingMessage.value = ''
  try {
    await $fetch(`/api/barcode-scans/${scan.id}/ignore`, { method: 'POST' })
    mappingMessage.value = 'Streckkoden ignoreras framöver'
    await refreshPending()
  } catch (caughtError: unknown) {
    scanActionError.value = getErrorMessage(caughtError, 'Kunde inte ignorera streckkoden')
  } finally {
    ignoringId.value = null
  }
}

function formatDate(value: string | Date | undefined): string {
  if (!value) return 'Aldrig'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Aldrig'
  return date.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
}
</script>

<template>
  <div class="space-y-7">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">
        Streckkodsskannrar
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Koppla en streckkodsläsare till din användare och mappa okända streckkoder som skannats i köket
      </p>
    </div>

    <UCard class="border-blue-200 bg-blue-50">
      <div class="flex gap-4">
        <UIcon
          name="i-lucide-scan-barcode"
          class="h-6 w-6 flex-shrink-0 text-blue-600"
        />
        <div>
          <h4 class="font-medium text-blue-900">
            Så fungerar skannern
          </h4>
          <p class="mt-1 text-sm text-blue-700">
            Varje läsare får en egen bearer-token och är kopplad till en användare och en butik.
            Skannern skickar streckkoden till <code>POST /api/scan</code>. Kända streckkoder läggs
            direkt till i den beständiga listan <strong>Scannade varor</strong> på varukorgssidan.
            Okända streckkoder hamnar nedan så att du kan mappa dem en gång – därefter går samma
            streckkod automatiskt.
          </p>
        </div>
      </div>
    </UCard>

    <!-- Ny läsare -->
    <UCard class="surface-card border-0">
      <template #header>
        <h2 class="text-lg font-semibold">
          Lägg till läsare
        </h2>
      </template>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5">
            <label class="block text-sm font-medium text-gray-700">Namn</label>
            <UInput
              v-model="newDeviceName"
              placeholder="t.ex. Köksskannern"
              class="w-full"
            />
          </div>
          <div class="space-y-1.5">
            <label class="block text-sm font-medium text-gray-700">Butik</label>
            <USelect
              v-model="newDeviceStoreId"
              :items="storeOptions"
              placeholder="Välj butik"
              class="w-full"
              :disabled="!storeOptions.length"
            />
          </div>
        </div>
        <div v-if="isAdmin" class="space-y-1.5">
          <label class="block text-sm font-medium text-gray-700">
            Koppla till annan användare (valfritt)
          </label>
          <UInput
            v-model="newDeviceUserId"
            placeholder="Zitadel-sub för användaren – lämna tomt för dig själv"
            class="w-full font-mono text-xs"
          />
        </div>
        <UButton
          color="primary"
          :loading="isCreatingDevice"
          :disabled="!newDeviceStoreId"
          @click="createDevice"
        >
          Skapa läsare
        </UButton>
        <UAlert
          v-if="deviceError"
          color="error"
          variant="soft"
          :description="deviceError"
        />
        <UAlert
          v-if="deviceMessage"
          color="success"
          variant="soft"
          :description="deviceMessage"
        />
      </div>
    </UCard>

    <!-- Token visas en gång -->
    <UCard
      v-if="newToken"
      class="border-emerald-200 bg-emerald-50"
    >
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="font-medium text-emerald-900">
              Token för {{ newTokenDeviceName }}
            </h3>
            <p class="text-sm text-emerald-700">
              Kopiera token nu – den visas bara en gång och lagras hashad på servern.
            </p>
          </div>
          <UButton
            variant="ghost"
            size="xs"
            @click="newToken = null"
          >
            Stäng
          </UButton>
        </div>
        <code class="block break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-gray-800">{{ newToken }}</code>
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            variant="outline"
            size="sm"
            @click="copyToken"
          >
            <UIcon
              name="i-lucide-copy"
              class="mr-1.5 h-4 w-4"
            />
            Kopiera token
          </UButton>
          <span
            v-if="tokenCopied"
            class="text-xs text-emerald-700"
          >Kopierad</span>
        </div>
        <p class="text-xs text-emerald-700">
          Skannern anropar <code>POST /api/scan</code> med
          <code>Authorization: Bearer &lt;token&gt;</code> och JSON
          <code>{ "barcode": "…", "scanId": "…" }</code>.
        </p>
      </div>
    </UCard>

    <!-- Läsarlista -->
    <UCard class="surface-card border-0">
      <template #header>
        <h2 class="text-lg font-semibold">
          Dina läsare
        </h2>
      </template>
      <div
        v-if="!devices || devices.length === 0"
        class="py-6 text-center text-sm text-gray-500"
      >
        Inga läsare kopplade ännu.
      </div>
      <div
        v-else
        class="divide-y divide-gray-100"
      >
        <div
          v-for="device in devices"
          :key="device.id"
          class="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100">
              <UIcon
                name="i-lucide-scan-barcode"
                class="h-5 w-5 text-emerald-600"
              />
            </div>
            <div>
              <p class="font-medium text-gray-900">
                {{ device.name }}
              </p>
              <p class="text-xs text-gray-500">
                {{ device.storeName || 'Okänd butik' }}
                • Senast sedd: {{ formatDate(device.lastSeenAt) }}
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              variant="outline"
              size="xs"
              @click="rotateDevice(device)"
            >
              Rotera token
            </UButton>
            <UButton
              variant="ghost"
              size="xs"
              color="error"
              @click="revokeDevice(device)"
            >
              Ta bort
            </UButton>
          </div>
        </div>
      </div>
    </UCard>

    <!-- Okända streckkoder -->
    <UCard class="surface-card border-0">
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-semibold">
              Okända streckkoder
            </h2>
            <p class="text-sm text-gray-500">
              Streckkoder som skannats men saknar mappning till ingrediens och produkt
            </p>
          </div>
          <UBadge
            v-if="pendingScans && pendingScans.length > 0"
            color="amber"
            variant="soft"
          >
            {{ pendingScans.length }} väntar
          </UBadge>
        </div>
      </template>
      <div class="space-y-3">
        <UAlert
          v-if="mappingMessage"
          color="success"
          variant="soft"
          :description="mappingMessage"
        />
        <UAlert
          v-if="scanActionError"
          color="error"
          variant="soft"
          :description="scanActionError"
        />
        <div
          v-if="!pendingScans || pendingScans.length === 0"
          class="py-6 text-center text-sm text-gray-500"
        >
          Inga okända streckkoder just nu.
        </div>
        <div
          v-else
          class="divide-y divide-gray-100"
        >
          <div
            v-for="scan in pendingScans"
            :key="scan.id"
            class="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="font-mono text-sm font-medium text-gray-900">
                {{ scan.gtin }}
              </p>
              <p class="text-xs text-gray-500">
                {{ scan.storeName || 'Okänd butik' }}
                <template v-if="scan.deviceName"> • {{ scan.deviceName }}</template>
                • {{ formatDate(scan.updatedAt) }}
              </p>
            </div>
            <div class="flex items-center gap-2">
              <UButton
                color="primary"
                size="xs"
                @click="openMapModal(scan)"
              >
                Mappa
              </UButton>
              <UButton
                variant="ghost"
                size="xs"
                :loading="ignoringId === scan.id"
                @click="ignoreScan(scan)"
              >
                Ignorera
              </UButton>
            </div>
          </div>
        </div>
      </div>
    </UCard>

    <!-- Mappningsmodal -->
    <UModal
      v-model:open="showMapModal"
      title="Mappa streckkod"
      size="lg"
    >
      <template #body>
        <div
          v-if="mappingScan"
          class="space-y-5"
        >
          <div class="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">
            Streckkod <span class="font-mono font-medium text-gray-900">{{ mappingScan.gtin }}</span>
            • Butik: <span class="font-medium text-gray-900">{{ mappingScan.storeName || 'okänd' }}</span>
          </div>

          <!-- Ingrediens -->
          <div class="space-y-2">
            <label class="block text-sm font-medium text-gray-700">1. Välj ingrediens</label>
            <UInput
              v-model="ingredientSearch"
              placeholder="Sök ingrediens..."
              icon="i-lucide-search"
              class="w-full"
            />
            <p
              v-if="selectedIngredient"
              class="text-xs text-emerald-700"
            >
              Vald: <strong>{{ selectedIngredient.name }}</strong> ({{ selectedIngredient.category }})
            </p>
            <div class="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-gray-100 p-1">
              <button
                v-for="ingredient in filteredIngredients"
                :key="ingredient.id"
                type="button"
                class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-emerald-50"
                :class="selectedIngredient?.id === ingredient.id ? 'bg-emerald-50' : ''"
                @click="selectedIngredient = ingredient"
              >
                <span class="font-medium text-gray-900">{{ ingredient.name }}</span>
                <span class="text-xs text-gray-500">{{ ingredient.category }}</span>
              </button>
            </div>
          </div>

          <!-- Produkt -->
          <div class="space-y-2">
            <label class="block text-sm font-medium text-gray-700">2. Välj produkt i {{ mappingScan.storeName || 'butiken' }}</label>
            <div class="flex gap-2">
              <UInput
                v-model="productSearch"
                placeholder="Sök produkt, t.ex. Garant Mjölk..."
                icon="i-lucide-search"
                class="flex-1"
                @keyup.enter="searchProductsForMapping"
              />
              <UButton
                :loading="productSearchLoading"
                :disabled="!productSearch.trim()"
                @click="searchProductsForMapping"
              >
                Sök
              </UButton>
            </div>
            <p
              v-if="productSearchError"
              class="text-xs text-red-600"
            >
              {{ productSearchError }}
            </p>
            <p
              v-if="selectedProduct"
              class="text-xs text-emerald-700"
            >
              Vald: <strong>{{ selectedProduct.name }}</strong>
              <template v-if="selectedProduct.brand"> ({{ selectedProduct.brand }})</template>
              • {{ selectedProduct.price.toFixed(2) }} kr
            </p>
            <p
              v-else-if="productResults.length === 0"
              class="text-xs text-gray-500"
            >
              Sök och välj produkten som streckkoden motsvarar.
            </p>
            <div
              v-if="productResults.length > 0"
              class="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100"
            >
              <button
                v-for="product in productResults"
                :key="product.id"
                type="button"
                class="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-emerald-50"
                :class="selectedProduct?.id === product.id ? 'bg-emerald-50' : ''"
                @click="selectedProduct = product"
              >
                <span class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-gray-100">
                  <UIcon
                    v-if="!product.imageUrl"
                    name="i-lucide-package"
                    class="h-4 w-4 text-gray-400"
                  />
                  <img
                    v-else
                    :src="product.imageUrl"
                    :alt="product.name"
                    class="h-9 w-9 object-cover"
                    loading="lazy"
                  >
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium text-gray-900">{{ product.name }}</span>
                  <span class="block text-xs text-gray-500">
                    {{ product.brand || 'Inget märke' }} • {{ product.unit }}
                  </span>
                </span>
                <span class="whitespace-nowrap text-right text-sm text-gray-700">
                  {{ product.price.toFixed(2) }} kr
                </span>
              </button>
            </div>
          </div>

          <UAlert
            v-if="mappingError"
            color="error"
            variant="soft"
            :description="mappingError"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            variant="ghost"
            @click="closeMapModal"
          >
            Avbryt
          </UButton>
          <UButton
            color="primary"
            :loading="mappingSaving"
            :disabled="!selectedIngredient || !selectedProduct"
            @click="saveMapping"
          >
            Spara mappning och lägg till
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
