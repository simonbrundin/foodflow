<script setup lang="ts">
import type { ShoppingCart, ShoppingCartItem, StoreProduct, ScannedItem } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { planWillysCart } from '#shared/utils/willys-cart'

const { data: cart, pending, refresh } = await useFetch<ShoppingCart>('/api/cart')
const { data: scannedItems, refresh: refreshScanned } = await useFetch<ScannedItem[]>('/api/scanned-items', { default: () => [] })

const error = ref<string | null>(null)
const copyStatus = ref('')
let copyStatusTimer: ReturnType<typeof setTimeout> | undefined

const storeUrls: Record<string, string> = {
  willys: 'https://www.willys.se',
  ica: 'https://www.ica.se',
  coop: 'https://www.coop.se'
}

const storeUrl = computed(() => {
  const name = cart.value?.storeName?.toLowerCase()
  if (!name) return ''
  for (const [chain, url] of Object.entries(storeUrls)) {
    if (name.includes(chain)) return url
  }
  return ''
})

const activeChain = computed<'willys' | 'ica' | null>(() => {
  const name = cart.value?.storeName?.toLowerCase()
  if (!name) return null
  if (name.includes('willys')) return 'willys'
  if (name.includes('ica')) return 'ica'
  return null
})

const activeChainLabel = computed(() => {
  if (activeChain.value === 'willys') return 'Willys'
  if (activeChain.value === 'ica') return 'ICA'
  return ''
})

const pushToStoreLoading = ref(false)

// Skannade varor visas för den butik varukorgen gäller (eller alla om ingen
// varukorg finns ännu). De ligger kvar även när veckans varukorg genereras om.
const visibleScannedItems = computed(() => {
  const items = scannedItems.value ?? []
  if (!cart.value) return items
  return items.filter(item => item.storeId === cart.value!.storeId)
})

const hasCartItems = computed(() => (cart.value?.items?.length ?? 0) > 0)
const hasScannedItems = computed(() => visibleScannedItems.value.length > 0)
const hasAnything = computed(() => hasCartItems.value || hasScannedItems.value)
const totalItemCount = computed(() =>
  (cart.value?.items?.length ?? 0) + visibleScannedItems.value.length
)
const combinedTotalPrice = computed(() => {
  const cartTotal = Number(cart.value?.totalPrice ?? 0)
  const scannedTotal = visibleScannedItems.value.reduce((sum, item) => sum + item.totalPrice, 0)
  return Math.round((cartTotal + scannedTotal) * 100) / 100
})

const planInputs = computed(() => [
  ...(cart.value?.items ?? []).map(item => ({
    id: item.id,
    quantity: item.quantity,
    unit: item.unit,
    packages: undefined as number | undefined,
    isChecked: item.isChecked,
    ingredientTypeName: item.ingredientTypeName,
    storeProductName: item.storeProductName,
    productUnit: item.productUnit,
    externalId: item.externalId
  })),
  ...visibleScannedItems.value.map(item => ({
    id: item.id,
    quantity: item.packages,
    unit: 'st',
    packages: item.packages,
    isChecked: item.isChecked,
    ingredientTypeName: item.ingredientTypeName,
    storeProductName: item.storeProductName,
    productUnit: item.productUnit,
    externalId: item.externalId
  }))
])

const storePlan = computed(() => planWillysCart(planInputs.value, activeChainLabel.value || 'butik'))
const storeBlockers = computed<string[]>(() => {
  if (!activeChain.value) return []
  if (planInputs.value.length === 0) return ['Varukorgen är tom']
  if (storePlan.value.issues.length > 0)
    return storePlan.value.issues.map(issue => issue.message)
  if (storePlan.value.activeCount === 0)
    return ['Alla varor är redan markerade som köpta']
  return []
})
const storeItemIssues = computed(() => {
  const map = new Map<string, string>()
  for (const issue of storePlan.value.issues) {
    if (issue.itemId) map.set(issue.itemId, issue.message)
  }
  return map
})

async function pushToStore() {
  if (!cart.value || !activeChain.value) return
  error.value = null
  if (storeBlockers.value.length > 0) {
    error.value = `Kunde inte fylla ${activeChainLabel.value}-varukorgen: ${storeBlockers.value.join('; ')}`
    return
  }
  pushToStoreLoading.value = true
  try {
    const result = await $fetch<{ cartUrl: string }>(`/api/cart/${cart.value.id}/${activeChain.value}`, {
      method: 'POST'
    })
    window.location.assign(result.cartUrl)
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, `Kunde inte lägga i ${activeChainLabel.value} varukorg`)
  } finally {
    pushToStoreLoading.value = false
  }
}

onBeforeUnmount(() => {
  if (copyStatusTimer) clearTimeout(copyStatusTimer)
})

function formatQuantity(quantity: number): string {
  return Number.isInteger(quantity) ? String(quantity) : quantity.toFixed(1).replace('.', ',')
}

function exportData() {
  if (!cart.value) return null
  return {
    storeName: cart.value.storeName,
    totalPrice: cart.value.totalPrice,
    items: cart.value.items.map(item => ({
      name: item.storeProductName,
      brand: item.brand,
      quantity: item.quantity,
      unit: item.unit,
      totalPrice: item.totalPrice,
      isChecked: item.isChecked
    }))
  }
}

function openStore() {
  if (storeUrl.value) {
    window.open(storeUrl.value, '_blank', 'noopener,noreferrer')
  }
}

async function copyList() {
  if (!hasAnything.value) return

  const lines = [
    `Inköpslista${cart.value?.storeName ? ` – ${cart.value.storeName}` : ''}`,
    '',
    ...(cart.value?.items ?? []).map(item => {
      const brand = item.brand ? ` (${item.brand})` : ''
      return `- ${item.storeProductName}${brand}: ${formatQuantity(item.quantity)} ${item.unit} – ${item.totalPrice.toFixed(2)} kr`
    }),
    ...visibleScannedItems.value.map(item => {
      const brand = item.brand ? ` (${item.brand})` : ''
      return `- ${item.storeProductName}${brand}: ${item.packages} förp. – ${item.totalPrice.toFixed(2)} kr`
    }),
    '',
    `Totalt: ${combinedTotalPrice.value.toFixed(2)} kr`
  ]

  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    copyStatus.value = 'Kopierad till urklipp'
  } catch {
    copyStatus.value = 'Kunde inte kopiera listan'
  }

  if (copyStatusTimer) clearTimeout(copyStatusTimer)
  copyStatusTimer = setTimeout(() => {
    copyStatus.value = ''
  }, 2500)
}

const groupedItems = computed(() => {
  if (!cart.value?.items) return {}

  // Group by ingredient category
  return cart.value.items.reduce((acc, item) => {
    const key = item.ingredientTypeName?.charAt(0).toUpperCase() || 'Ö'
    if (!acc[key]) acc[key] = []
    acc[key].push(item)
    return acc
  }, {} as Record<string, typeof cart.value.items>)
})

async function updateQuantity(itemId: string, delta: number) {
  error.value = null
  try {
    const currentItem = cart.value?.items?.find(i => i.id === itemId)
    if (!currentItem) return

    const newQuantity = (currentItem.quantity ?? 0) + delta

    if (newQuantity <= 0) {
      await removeItem(itemId)
      return
    }

    await $fetch(`/api/cart/items/${itemId}`, {
      method: 'PUT',
      body: { quantity: newQuantity }
    })
    await refresh()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte uppdatera kvantitet')
  }
}

async function removeItem(itemId: string) {
  error.value = null
  try {
    await $fetch(`/api/cart/items/${itemId}`, { method: 'DELETE' })
    await refresh()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte ta bort vara')
  }
}
const showSwapModal = ref(false)
const swapItem = ref<ShoppingCartItem | null>(null)
const swapQuery = ref('')
const swapResults = ref<StoreProduct[]>([])
const swapLoading = ref(false)
const swapError = ref<string | null>(null)
async function downloadList() {
  const data = exportData()
  if (!data) return
  try {
    const response = await fetch(`/api/cart/${cart.value?.id}/export?format=text`)
    if (!response.ok) throw new Error('Export failed')
    const text = await response.text()
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'inkopslista.txt'
    link.click()
    URL.revokeObjectURL(url)
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte exportera listan')
  }
}

async function toggleChecked(item: ShoppingCartItem) {
  error.value = null
  try {
    await $fetch(`/api/cart/items/${item.id}`, {
      method: 'PUT',
      body: { isChecked: !item.isChecked }
    })
    await refresh()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte uppdatera varan')
  }
}

async function toggleScannedChecked(item: ScannedItem) {
  error.value = null
  try {
    await $fetch(`/api/scanned-items/${item.id}`, {
      method: 'PUT',
      body: { isChecked: !item.isChecked }
    })
    await refreshScanned()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte uppdatera den skannade varan')
  }
}

async function updateScannedPackages(itemId: string, delta: number) {
  error.value = null
  try {
    const item = visibleScannedItems.value.find(i => i.id === itemId)
    if (!item) return
    const newPackages = item.packages + delta
    if (newPackages < 1) return
    await $fetch(`/api/scanned-items/${itemId}`, {
      method: 'PUT',
      body: { packages: newPackages }
    })
    await refreshScanned()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte uppdatera antalet förpackningar')
  }
}

async function removeScannedItem(itemId: string) {
  error.value = null
  try {
    await $fetch(`/api/scanned-items/${itemId}`, { method: 'DELETE' })
    await refreshScanned()
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte ta bort den skannade varan')
  }
}

function openSwapModal(item: ShoppingCartItem) {
  swapItem.value = item
  swapQuery.value = item.ingredientTypeName || ''
  swapResults.value = []
  swapError.value = null
  showSwapModal.value = true
}

async function searchSwapProducts() {
  if (!cart.value) return
  const query = swapQuery.value.trim()
  if (!query) return
  swapLoading.value = true
  swapError.value = null
  try {
    swapResults.value = await $fetch<StoreProduct[]>('/api/stores/search', {
      method: 'POST',
      body: { storeId: cart.value.storeId, searchQuery: query }
    })
  } catch (caughtError: unknown) {
    swapError.value = getErrorMessage(caughtError, 'Kunde inte söka produkter')
  } finally {
    swapLoading.value = false
  }
}

async function selectSwapProduct(product: StoreProduct) {
  if (!swapItem.value) return
  error.value = null
  try {
    await $fetch(`/api/cart/items/${swapItem.value.id}`, {
      method: 'PUT',
      body: { storeProductId: product.id }
    })
    showSwapModal.value = false
    swapItem.value = null
    await refresh()
  } catch (caughtError: unknown) {
    swapError.value = getErrorMessage(caughtError, 'Kunde inte byta produkt')
  }
}

</script>

<template>
  <div class="page-shell space-y-7">
    <!-- Header -->
    <div class="flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
          Din inköpslista
        </p>
        <h1 class="mt-1 text-3xl font-extrabold tracking-tight text-gray-950">
          Varukorg
        </h1>
        <p
          v-if="cart?.storeName"
          class="text-sm text-gray-500"
        >
          Från {{ cart.storeName }}
        </p>
      </div>
    </div>

    <!-- Loading -->
    <div
      v-if="pending"
      class="space-y-4"
    >
      <USkeleton
        v-for="i in 5"
        :key="i"
        class="h-20 rounded-lg"
      />
    </div>

    <!-- Empty State -->
    <UCard v-else-if="!hasAnything">
      <div class="py-12 text-center">
        <UIcon
          name="i-lucide-shopping-cart"
          class="mx-auto h-16 w-16 text-gray-300"
        />
        <h3 class="mt-4 text-lg font-medium text-gray-900">
          Din varukorg är tom
        </h3>
        <p class="mt-2 text-sm text-gray-500">
          Välj recept för veckan och skapa en inköpslista – eller skanna en förpackning i köket.
        </p>
        <UButton
          to="/week-plan"
          color="primary"
          class="mt-4"
        >
          Gå till veckoplanering
        </UButton>
      </div>
    </UCard>

    <!-- Cart Content -->
    <div
      v-else
      class="grid gap-6 lg:grid-cols-3"
    >
      <!-- Items List -->
      <div class="lg:col-span-2 space-y-4">
        <UCard
          v-for="(items, letter) in groupedItems"
          :key="letter"
          class="surface-card border-0"
        >
          <template #header>
            <h2 class="text-lg font-semibold">
              {{ letter }}
            </h2>
          </template>

          <div class="divide-y divide-gray-100">
            <div
              v-for="item in items"
              :key="item.id"
              class="flex items-center gap-4 py-4 first:pt-0 last:pb-0"
            >
              <input
                type="checkbox"
                class="h-5 w-5 shrink-0 rounded border-gray-300 text-emerald-600"
                :checked="item.isChecked"
                aria-label="Markera som köpt"
                @change="toggleChecked(item)"
              >

              <!-- Product Image -->
              <div class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                <img
                  v-if="item.imageUrl"
                  :src="item.imageUrl"
                  :alt="item.storeProductName"
                  class="h-full w-full object-contain"
                  loading="lazy"
                >
                <UIcon
                  v-else
                  name="i-lucide-package"
                  class="h-8 w-8 text-gray-400"
                />
              </div>

              <!-- Product Info -->
              <div class="flex-1 min-w-0">
                <p
                  class="truncate text-sm font-medium"
                  :class="item.isChecked ? 'text-gray-400 line-through' : 'text-gray-900'"
                >
                  {{ item.storeProductName }}
                </p>
                <p
                  v-if="item.brand"
                  class="text-xs text-gray-500"
                >
                  {{ item.brand }}
                </p>
                <p class="text-sm text-gray-500">
                  {{ item.pricePerUnit.toFixed(2) }} kr/{{ item.unit === 'g' || item.unit === 'ml' ? item.unit : 'st' }}
                </p>
                <button
                  type="button"
                  class="mt-1 text-xs font-medium text-emerald-600 hover:text-emerald-700"
                  @click="openSwapModal(item)"
                >
                  Byt produkt
                </button>
                <p
                  v-if="activeChain && !item.isChecked && storeItemIssues.get(item.id)"
                  class="mt-1 text-xs text-red-600"
                >
                  {{ storeItemIssues.get(item.id) }}
                </p>
              </div>

              <!-- Quantity Controls -->
              <div class="flex items-center gap-2">
                <UButton
                  variant="outline"
                  size="xs"
                  :disabled="item.quantity <= 0.5"
                  @click="updateQuantity(item.id, -0.5)"
                >
                  -
                </UButton>
                <span class="w-16 text-center text-sm font-medium">
                  {{ item.quantity.toFixed(item.quantity < 1 ? 1 : 0) }} {{ item.unit }}
                </span>
                <UButton
                  variant="outline"
                  size="xs"
                  @click="updateQuantity(item.id, 0.5)"
                >
                  +
                </UButton>
              </div>

              <!-- Price -->
              <div class="w-20 text-right">
                <p class="font-medium text-gray-900">
                  {{ item.totalPrice.toFixed(2) }} kr
                </p>
              </div>

              <!-- Remove -->
              <UButton
                variant="ghost"
                size="xs"
                color="error"
                @click="removeItem(item.id)"
              >
                <UIcon
                  name="i-lucide-trash-2"
                  class="h-4 w-4"
                />
              </UButton>
            </div>
          </div>
        </UCard>

        <!-- Beständig lista från streckkodsskannern -->
        <UCard
          v-if="visibleScannedItems.length > 0"
          class="surface-card border-0"
        >
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UIcon
                  name="i-lucide-scan-barcode"
                  class="h-5 w-5 text-emerald-600"
                />
                <h2 class="text-lg font-semibold">
                  Scannade varor
                </h2>
              </div>
              <UBadge
                color="emerald"
                variant="subtle"
                size="sm"
              >
                {{ visibleScannedItems.length }}
              </UBadge>
            </div>
          </template>

          <div class="divide-y divide-gray-100">
            <div
              v-for="item in visibleScannedItems"
              :key="item.id"
              class="flex items-center gap-4 py-4 first:pt-0 last:pb-0"
            >
              <input
                type="checkbox"
                class="h-5 w-5 shrink-0 rounded border-gray-300 text-emerald-600"
                :checked="item.isChecked"
                aria-label="Markera som köpt"
                @change="toggleScannedChecked(item)"
              >

              <div class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                <img
                  v-if="item.imageUrl"
                  :src="item.imageUrl"
                  :alt="item.storeProductName"
                  class="h-full w-full object-contain"
                  loading="lazy"
                >
                <UIcon
                  v-else
                  name="i-lucide-package"
                  class="h-8 w-8 text-gray-400"
                />
              </div>

              <div class="flex-1 min-w-0">
                <p
                  class="truncate text-sm font-medium"
                  :class="item.isChecked ? 'text-gray-400 line-through' : 'text-gray-900'"
                >
                  {{ item.storeProductName }}
                </p>
                <p
                  v-if="item.brand"
                  class="text-xs text-gray-500"
                >
                  {{ item.brand }}
                </p>
                <p
                  v-if="item.storeName && !cart"
                  class="text-xs text-gray-400"
                >
                  {{ item.storeName }}
                </p>
                <p class="text-sm text-gray-500">
                  {{ (item.totalPrice / item.packages).toFixed(2) }} kr/förp.
                </p>
                <p
                  v-if="activeChain && !item.isChecked && storeItemIssues.get(item.id)"
                  class="mt-1 text-xs text-red-600"
                >
                  {{ storeItemIssues.get(item.id) }}
                </p>
              </div>

              <div class="flex items-center gap-2">
                <UButton
                  variant="outline"
                  size="xs"
                  :disabled="item.packages <= 1"
                  @click="updateScannedPackages(item.id, -1)"
                >
                  -
                </UButton>
                <span class="w-16 text-center text-sm font-medium">
                  {{ item.packages }} förp.
                </span>
                <UButton
                  variant="outline"
                  size="xs"
                  @click="updateScannedPackages(item.id, 1)"
                >
                  +
                </UButton>
              </div>

              <div class="w-20 text-right">
                <p class="font-medium text-gray-900">
                  {{ item.totalPrice.toFixed(2) }} kr
                </p>
              </div>

              <UButton
                variant="ghost"
                size="xs"
                color="error"
                @click="removeScannedItem(item.id)"
              >
                <UIcon
                  name="i-lucide-trash-2"
                  class="h-4 w-4"
                />
              </UButton>
            </div>
          </div>
        </UCard>
      </div>

      <!-- Summary -->
      <div class="lg:col-span-1">
        <UCard class="surface-card sticky top-4 border-0">
          <template #header>
            <h2 class="text-lg font-semibold">
              Sammanfattning
            </h2>
          </template>

          <div class="space-y-4">
            <div class="flex justify-between text-sm">
              <span class="text-gray-500">Antal varor</span>
              <span class="font-medium">{{ totalItemCount }}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-500">Artiklar</span>
              <span class="font-medium">{{ Object.keys(groupedItems).length + (visibleScannedItems.length > 0 ? 1 : 0) }}</span>
            </div>
            <UDivider />
            <div class="flex justify-between">
              <span class="text-lg font-semibold">Totalt</span>
              <span class="text-lg font-bold text-emerald-600">
                {{ combinedTotalPrice.toFixed(2) }} kr
              </span>
            </div>
            <UAlert
              v-if="error"
              color="error"
              variant="soft"
              :description="error"
            />
            <UAlert
              v-if="activeChain && storeBlockers.length > 0"
              color="warning"
              variant="soft"
              :title="`${activeChainLabel}-varukorgen är inte redo än`"
              :description="`Åtgärda först: ${storeBlockers.join('; ')}`"
            />
          </div>

          <template #footer>
            <div class="space-y-2">
              <UButton
                v-if="activeChain && cart"
                color="primary"
                class="w-full"
                block
                :disabled="storeBlockers.length > 0"
                :loading="pushToStoreLoading"
                @click="pushToStore"
              >
                <UIcon
                  name="i-lucide-shopping-cart"
                  class="mr-2 h-4 w-4"
                />
                Lägg i {{ activeChainLabel }} varukorgen
              </UButton>
              <UButton
                color="primary"
                class="w-full"
                block
                :disabled="!storeUrl || !cart"
                @click="openStore"
              >
                <UIcon
                  name="i-lucide-external-link"
                  class="mr-2 h-4 w-4"
                />
                Öppna i butiken
              </UButton>
              <UButton
                variant="outline"
                class="w-full"
                block
                :disabled="!hasAnything"
                @click="copyList"
              >
                <UIcon
                  name="i-lucide-copy"
                  class="mr-2 h-4 w-4"
                />
                Kopiera lista
              </UButton>
              <UButton
                variant="outline"
                class="w-full"
                block
                :disabled="!cart"
                @click="downloadList"
              >
                <UIcon
                  name="i-lucide-download"
                  class="mr-2 h-4 w-4"
                />
                Ladda ner lista
              </UButton>
              <p
                v-if="copyStatus"
                class="text-center text-xs text-gray-500"
              >
                {{ copyStatus }}
              </p>
            </div>
          </template>
        </UCard>
      </div>
    </div>

    <!-- Product Swap Modal -->
    <UModal v-model:open="showSwapModal" title="Byt produkt" size="lg">
      <template #body>
        <div class="space-y-4">
        <p v-if="swapItem" class="text-sm text-gray-600">
          Byt produkt för {{ swapItem.ingredientTypeName }}
        </p>
        <div class="flex gap-2">
          <UInput
            v-model="swapQuery"
            placeholder="Sök produkt..."
            icon="i-lucide-search"
            class="flex-1"
            @keyup.enter="searchSwapProducts"
          />
          <UButton :loading="swapLoading" @click="searchSwapProducts">
            Sök
          </UButton>
        </div>
        <p v-if="swapError" class="text-sm text-red-600">
          {{ swapError }}
        </p>
        <p v-if="swapResults.length === 0" class="text-sm text-gray-500">
          Sök efter en produkt att byta till.
        </p>
        <div v-else class="max-h-80 divide-y divide-gray-100 overflow-y-auto">
          <button
            v-for="product in swapResults"
            :key="product.id"
            type="button"
            class="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-emerald-50"
            @click="selectSwapProduct(product)"
          >
            <span class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-gray-100">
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
                loading="lazy"
              >
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium text-gray-900">{{ product.name }}</span>
              <span v-if="product.brand" class="block text-xs text-gray-500">{{ product.brand }}</span>
            </span>
            <span class="whitespace-nowrap text-right">
              <span class="block text-sm text-gray-600">{{ product.price.toFixed(2) }} kr</span>
              <span class="block text-xs text-emerald-600">{{ product.pricePerKg.toFixed(2) }} kr/kg</span>
            </span>
          </button>
        </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
