<script setup lang="ts">
import type { ProductMapping, IngredientType, Store } from '~/types'
import { getErrorMessage } from '~/utils/errors'

const search = ref('')
const showMapper = ref(false)
const selectedIngredient = ref<IngredientType | null>(null)
const showIngredientPicker = ref(false)
const ingredientSearch = ref('')
const actionMessage = ref('')
const actionError = ref('')
const isExporting = ref(false)
const isImporting = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)

// Fetch all data
const { data: mappings, refresh: refreshMappings } = await useFetch<ProductMapping[]>('/api/mappings')
const { data: ingredients } = await useFetch<IngredientType[]>('/api/ingredient-types')
const { data: stores } = await useFetch<Store[]>('/api/stores')

// Get mapped ingredient IDs
const mappedIngredientIds = computed(() => {
  return new Set((mappings.value || []).map(m => m.ingredientTypeId))
})

// Get unmapped ingredients
const unmappedIngredients = computed(() => {
  return (ingredients.value || []).filter(
    ing => !mappedIngredientIds.value.has(ing.id)
  )
})

// Filter mapped ingredients for search
const filteredMappings = computed(() => {
  if (!search.value) return mappings.value || []
  const query = search.value.toLowerCase()
  return (mappings.value || []).filter(m =>
    m.ingredientTypeName?.toLowerCase().includes(query)
    || m.storeProductName?.toLowerCase().includes(query)
    || m.storeName?.toLowerCase().includes(query)
  )
})

// Group by ingredient
const mappingsByIngredient = computed(() => {
  const groups: Record<string, ProductMapping[]> = {}
  for (const mapping of filteredMappings.value) {
    const key = mapping.ingredientTypeId
    if (!groups[key]) {
      groups[key] = []
    }
    groups[key].push(mapping)
  }
  return groups
})

const filteredIngredients = computed(() => {
  const query = ingredientSearch.value.trim().toLowerCase()
  const list = ingredients.value || []
  if (!query) return list
  return list.filter(ing =>
    ing.name.toLowerCase().includes(query)
    || ing.category.toLowerCase().includes(query)
  )
})

function openMapper(ingredient?: IngredientType) {
  if (!ingredient) {
    ingredientSearch.value = ''
    showIngredientPicker.value = true
    return
  }
  selectedIngredient.value = ingredient
  showMapper.value = true
}

function pickIngredient(ingredient: IngredientType) {
  showIngredientPicker.value = false
  openMapper(ingredient)
}

function closeMapper() {
  showMapper.value = false
  selectedIngredient.value = null
}

function findIngredientById(ingredientId: string): IngredientType | undefined {
  return ingredients.value?.find((ingredient: IngredientType) => ingredient.id === ingredientId)
}

async function handleMappingSaved(_mapping: ProductMapping) {
  await refreshMappings()
  closeMapper()
}

async function deleteMapping(id: string) {
  if (!confirm('Ta bort denna mappning?')) return

  try {
    await $fetch(`/api/mappings/${id}`, { method: 'DELETE' })
    await refreshMappings()
  } catch (error) {
    console.error('Failed to delete mapping:', error)
  }
}

async function setDefaultMapping(id: string) {
  actionError.value = ''
  try {
    await $fetch(`/api/mappings/${id}`, {
      method: 'PUT',
      body: { isDefault: true }
    })
    await refreshMappings()
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte uppdatera mappningen')
  }
}

async function exportMappings() {
  isExporting.value = true
  actionError.value = ''

  try {
    const response = await fetch('/api/mappings/export?format=csv')
    if (!response.ok) throw new Error('Export misslyckades')
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'foodflow-mappningar.csv'
    link.click()
    URL.revokeObjectURL(url)
    actionMessage.value = 'Mappningar exporterade'
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte exportera mappningar')
  } finally {
    isExporting.value = false
  }
}

function openImportFile() {
  importFileInput.value?.click()
}

async function handleImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  isImporting.value = true
  actionError.value = ''
  actionMessage.value = ''

  try {
    const parsed = JSON.parse(await file.text())
    const mappingsInput = Array.isArray(parsed) ? parsed : parsed?.mappings
    const result = await $fetch<{ inserted: number, errors: string[] }>('/api/mappings/bulk', {
      method: 'POST',
      body: { mappings: mappingsInput }
    })
    await refreshMappings()
    actionMessage.value = `${result.inserted} mappningar importerade`
    if (result.errors.length > 0) {
      actionError.value = result.errors.slice(0, 5).join('; ')
    }
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte importera mappningar')
  } finally {
    isImporting.value = false
    input.value = ''
  }
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-gray-900">
        Produktmappningar
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Koppla ingredienser till produkter i butikerna
      </p>
    </div>

    <!-- Info Card -->
    <UCard class="border-blue-200 bg-blue-50">
      <div class="flex gap-4">
        <UIcon
          name="i-lucide-lightbulb"
          class="h-6 w-6 flex-shrink-0 text-blue-600"
        />
        <div>
          <h4 class="font-medium text-blue-900">
            Så fungerar mappningar
          </h4>
          <p class="mt-1 text-sm text-blue-700">
            När du skapar en inköpslista matchas ingredienser automatiskt mot produkter
            i den valda butiken. Mappa ingredienser till produkter för att slippa välja
            manuellt varje gång.
          </p>
        </div>
      </div>
    </UCard>

    <!-- Stats -->
    <div class="grid gap-4 md:grid-cols-3">
      <UCard>
        <div class="flex items-center gap-4">
          <div class="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
            <UIcon
              name="i-lucide-check"
              class="h-6 w-6 text-emerald-600"
            />
          </div>
          <div>
            <p class="text-2xl font-bold text-gray-900">
              {{ mappings?.length || 0 }}
            </p>
            <p class="text-sm text-gray-500">
              Mappningar
            </p>
          </div>
        </div>
      </UCard>

      <UCard>
        <div class="flex items-center gap-4">
          <div class="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100">
            <UIcon
              name="i-lucide-alert-circle"
              class="h-6 w-6 text-amber-600"
            />
          </div>
          <div>
            <p class="text-2xl font-bold text-gray-900">
              {{ unmappedIngredients.length }}
            </p>
            <p class="text-sm text-gray-500">
              Omappade
            </p>
          </div>
        </div>
      </UCard>

      <UCard>
        <div class="flex items-center gap-4">
          <div class="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100">
            <UIcon
              name="i-lucide-store"
              class="h-6 w-6 text-blue-600"
            />
          </div>
          <div>
            <p class="text-2xl font-bold text-gray-900">
              {{ stores?.length || 0 }}
            </p>
            <p class="text-sm text-gray-500">
              Butiker
            </p>
          </div>
        </div>
      </UCard>
    </div>

    <!-- Messages -->
    <UAlert
      v-if="actionError"
      color="error"
      variant="soft"
    >
      {{ actionError }}
    </UAlert>
    <UAlert
      v-if="actionMessage"
      color="success"
      variant="soft"
    >
      {{ actionMessage }}
    </UAlert>

    <!-- Search & Add -->
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <UInput
        v-model="search"
        placeholder="Sök ingrediens eller produkt..."
        icon="i-lucide-search"
        class="w-full sm:w-80"
      />

      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="importFileInput"
          type="file"
          accept="application/json,.json"
          class="hidden"
          @change="handleImportFile"
        >
        <UButton
          variant="outline"
          :loading="isImporting"
          @click="openImportFile"
        >
          <UIcon
            name="i-lucide-upload"
            class="mr-2 h-4 w-4"
          />
          Importera
        </UButton>
        <UButton
          variant="outline"
          :loading="isExporting"
          @click="exportMappings"
        >
          <UIcon
            name="i-lucide-download"
            class="mr-2 h-4 w-4"
          />
          Exportera
        </UButton>
        <UButton
          color="primary"
          @click="openMapper()"
        >
          <UIcon
            name="i-lucide-plus"
            class="mr-2 h-4 w-4"
          />
          Ny mappning
        </UButton>
      </div>
    </div>

    <!-- Unmapped ingredients warning -->
    <UCard
      v-if="unmappedIngredients.length > 0"
      class="border-amber-200 bg-amber-50"
    >
      <div class="flex items-start gap-4">
        <UIcon
          name="i-lucide-alert-triangle"
          class="h-6 w-6 flex-shrink-0 text-amber-600"
        />
        <div class="flex-1">
          <h4 class="font-medium text-amber-900">
            Ingredienser utan mappning ({{ unmappedIngredients.length }})
          </h4>
          <div class="mt-2 flex flex-wrap gap-2">
            <UButton
              v-for="ing in unmappedIngredients.slice(0, 10)"
              :key="ing.id"
              size="xs"
              variant="outline"
              color="amber"
              @click="openMapper(ing)"
            >
              {{ ing.name }}
            </UButton>
            <UBadge
              v-if="unmappedIngredients.length > 10"
              color="amber"
            >
              +{{ unmappedIngredients.length - 10 }} till
            </UBadge>
          </div>
        </div>
      </div>
    </UCard>

    <!-- Mappings list -->
    <UCard>
      <template #header>
        <h2 class="text-lg font-semibold">
          Alla mappningar
        </h2>
      </template>

      <div
        v-if="filteredMappings.length === 0"
        class="py-8 text-center"
      >
        <UIcon
          name="i-lucide-link"
          class="mx-auto h-12 w-12 text-gray-300"
        />
        <p class="mt-2 text-gray-500">
          Inga mappningar ännu
        </p>
        <UButton
          variant="outline"
          class="mt-4"
          @click="openMapper()"
        >
          Skapa första mappningen
        </UButton>
      </div>

      <div
        v-else
        class="space-y-6"
      >
        <div
          v-for="(ingredientMappings, ingredientId) in mappingsByIngredient"
          :key="ingredientId"
          class="rounded-lg border bg-gray-50 p-4"
        >
          <div class="mb-3 flex items-center justify-between">
            <h3 class="font-medium text-gray-900">
              {{ ingredientMappings[0]?.ingredientTypeName }}
            </h3>
            <UButton
              size="xs"
              variant="ghost"
              @click="openMapper(findIngredientById(ingredientId))"
            >
              <UIcon
                name="i-lucide-plus"
                class="mr-1 h-3 w-3"
              />
              Lägg till
            </UButton>
          </div>

          <div class="space-y-2">
            <div
              v-for="mapping in ingredientMappings"
              :key="mapping.id"
              class="flex items-center justify-between rounded-lg bg-white p-3"
            >
              <div class="flex items-center gap-3">
                <div
                  class="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white"
                  :class="{
                    'bg-yellow-400': mapping.storeName === 'Willys',
                    'bg-blue-600': mapping.storeName === 'ICA',
                    'bg-green-600': mapping.storeName === 'Coop'
                  }"
                >
                  {{ mapping.storeName?.charAt(0) }}
                </div>
                <div>
                  <p class="font-medium text-gray-900">
                    {{ mapping.storeProductName }}
                  </p>
                  <p class="text-sm text-gray-500">
                    {{ mapping.productBrand || 'Ingen märke' }} •
                    {{ mapping.productPrice?.toFixed(2) }} kr •
                    {{ mapping.pricePerKg?.toFixed(2) }} kr/kg
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-2">
                <UBadge
                  v-if="mapping.isDefault"
                  variant="subtle"
                  color="emerald"
                  size="sm"
                >
                  Standard
                </UBadge>
                <UButton
                  v-else
                  variant="ghost"
                  size="xs"
                  @click="setDefaultMapping(mapping.id)"
                >
                  Gör standard
                </UButton>
                <UButton
                  variant="ghost"
                  size="xs"
                  color="error"
                  @click="deleteMapping(mapping.id)"
                >
                  <UIcon
                    name="i-lucide-trash-2"
                    class="h-4 w-4"
                  />
                </UButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </UCard>

    <!-- Ingredient Picker Modal -->
    <UModal
      v-model:open="showIngredientPicker"
      title="Välj ingrediens"
      size="lg"
    >
      <template #body>
        <div class="space-y-3">
        <UInput
          v-model="ingredientSearch"
          placeholder="Sök ingrediens..."
          icon="i-lucide-search"
          class="w-full"
        />
        <div class="max-h-80 space-y-1 overflow-y-auto">
          <p
            v-if="filteredIngredients.length === 0"
            class="py-4 text-center text-sm text-gray-500"
          >
            Inga ingredienser hittades.
          </p>
          <button
            v-for="ing in filteredIngredients"
            :key="ing.id"
            type="button"
            class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-colors hover:bg-emerald-50"
            @click="pickIngredient(ing)"
          >
            <span class="font-medium text-gray-900">{{ ing.name }}</span>
            <span class="text-xs text-gray-500">{{ ing.category }}</span>
          </button>
        </div>
        </div>
      </template>
    </UModal>

    <!-- Product Mapper Modal -->
    <Teleport to="body">
      <div
        v-if="showMapper && selectedIngredient && stores && stores.length > 0"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      >
        <div class="w-full max-w-lg">
          <StoreProductMapper
            :ingredient-type="selectedIngredient"
            :stores="stores"
            :mappings="mappings || []"
            @saved="handleMappingSaved"
            @close="closeMapper"
          />
        </div>
      </div>
    </Teleport>
  </div>
</template>
