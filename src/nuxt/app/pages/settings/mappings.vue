<script setup lang="ts">
import type { ProductMapping, IngredientType, Store } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { resolveDefaultStoreId } from '#shared/utils/default-store'
import { computeSharedMappingCoverage } from '#shared/utils/mapping-coverage'

const search = ref('')
const plannedOnly = ref(false)
const showMapper = ref(false)
const selectedIngredient = ref<IngredientType | null>(null)
const lastUsedStoreId = ref<string | null>(null)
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
const { data: settings } = await useFetch<Record<string, { value: string, masked: boolean }>>('/api/settings')
const { data: plannedIngredients } = await useFetch<{ ingredientTypeIds: string[] }>('/api/week-plan/planned-ingredients')
const { data: me } = await useFetch<{ user: { id: string, email: string } | null, isAdmin: boolean }>('/api/auth/me')
const isAdmin = computed(() => me.value?.isAdmin === true)

// Ingredienser som finns i recept planerade under /week-plan
const plannedIngredientIds = computed(() =>
  new Set(plannedIngredients.value?.ingredientTypeIds ?? [])
)

function isPlannedIngredient(ingredientTypeId: string | undefined): boolean {
  if (!plannedOnly.value) return true
  if (!ingredientTypeId) return false
  return plannedIngredientIds.value.has(ingredientTypeId)
}

// Standardbutik från inställningarna (annars första butiken)
const defaultStoreId = computed(() =>
  resolveDefaultStoreId(stores.value || [], settings.value?.default_store_id?.value)
)
const defaultStoreName = computed(() =>
  (stores.value || []).find(store => store.id === defaultStoreId.value)?.name
)
const mapperStoreId = computed(() => lastUsedStoreId.value || defaultStoreId.value)

// Täckning: hur många ingredienser som har en delad standardmappning per butik
const sharedCoverage = computed(() =>
  computeSharedMappingCoverage(stores.value || [], ingredients.value || [], mappings.value || [])
)

function canEditMapping(mapping: ProductMapping): boolean {
  return mapping.scope === 'personal' || isAdmin.value
}

// Ingredienser som saknar mappning i standardbutiken
const mappedIngredientIds = computed(() => {
  const storeId = defaultStoreId.value
  return new Set(
    (mappings.value || [])
      .filter(m => !storeId || m.storeId === storeId)
      .map(m => m.ingredientTypeId)
  )
})

// Get unmapped ingredients
const unmappedIngredients = computed(() => {
  return (ingredients.value || [])
    .filter(ing => !mappedIngredientIds.value.has(ing.id))
    .filter(ing => isPlannedIngredient(ing.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'sv'))
})

// Filter mapped ingredients for search (och bara planerade recept när filtret är på)
const filteredMappings = computed(() => {
  const list = (mappings.value || []).filter(m => isPlannedIngredient(m.ingredientTypeId))
  if (!search.value) return list
  const query = search.value.toLowerCase()
  return list.filter(m =>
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

const sortedIngredients = computed(() => {
  return [...(ingredients.value || [])].sort((a, b) => {
    const aMapped = mappedIngredientIds.value.has(a.id) ? 1 : 0
    const bMapped = mappedIngredientIds.value.has(b.id) ? 1 : 0
    return aMapped - bMapped || a.name.localeCompare(b.name, 'sv')
  })
})

const filteredIngredients = computed(() => {
  const query = ingredientSearch.value.trim().toLowerCase()
  const list = sortedIngredients.value.filter(ing => isPlannedIngredient(ing.id))
  if (!query) return list
  return list.filter(ing =>
    ing.name.toLowerCase().includes(query)
    || ing.category.toLowerCase().includes(query)
  )
})

function openMapper(ingredient?: IngredientType, storeId?: string | null) {
  if (!ingredient) {
    ingredientSearch.value = ''
    showIngredientPicker.value = true
    return
  }
  if (storeId !== undefined) lastUsedStoreId.value = storeId
  selectedIngredient.value = ingredient
  showMapper.value = true
}

function pickIngredient(ingredient: IngredientType) {
  showIngredientPicker.value = false
  openMapper(ingredient, null)
}

function closeMapper() {
  showMapper.value = false
  selectedIngredient.value = null
  lastUsedStoreId.value = null
}

function findIngredientById(ingredientId: string): IngredientType | undefined {
  return ingredients.value?.find((ingredient: IngredientType) => ingredient.id === ingredientId)
}

function findNextUnmappedIngredient(currentId: string, storeId: string): IngredientType | undefined {
  const mapped = new Set(
    (mappings.value || [])
      .filter(m => m.storeId === storeId)
      .map(m => m.ingredientTypeId)
  )
  const current = ingredients.value?.find(ingredient => ingredient.id === currentId)
  const candidates = [...(ingredients.value || [])]
    .filter(ingredient =>
      !mapped.has(ingredient.id)
      && ingredient.id !== currentId
      && isPlannedIngredient(ingredient.id)
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'sv'))

  if (candidates.length === 0) return undefined
  if (!current) return candidates[0]
  return candidates.find(candidate => candidate.name.localeCompare(current.name, 'sv') > 0)
    ?? candidates[0]
}

function advanceToNextUnmapped(ingredientId: string, storeId: string) {
  const next = findNextUnmappedIngredient(ingredientId, storeId)
  if (next) {
    openMapper(next, storeId)
    return
  }
  closeMapper()
  const storeName = (stores.value || []).find(store => store.id === storeId)?.name
  const plannedSuffix = plannedOnly.value ? ' (planerade recept)' : ''
  actionMessage.value = storeName
    ? `Inga fler omappade ingredienser i ${storeName}${plannedSuffix}.`
    : `Inga fler omappade ingredienser${plannedSuffix}.`
}

async function handleMappingSaved(mapping: ProductMapping) {
  actionError.value = ''
  const suffix = mapping.scope === 'personal' ? ' (personlig)' : ''
  actionMessage.value = `Mappade ${mapping.ingredientTypeName || 'ingrediensen'} → ${mapping.storeProductName || 'produkten'}${suffix}`
  lastUsedStoreId.value = mapping.storeId
  await refreshMappings()
  advanceToNextUnmapped(mapping.ingredientTypeId, mapping.storeId)
}

function handleSkip(storeId?: string) {
  if (!selectedIngredient.value) return
  const activeStoreId = storeId || lastUsedStoreId.value || defaultStoreId.value
  lastUsedStoreId.value = activeStoreId
  advanceToNextUnmapped(selectedIngredient.value.id, activeStoreId)
}

async function deleteMapping(id: string) {
  if (!confirm('Ta bort denna mappning?')) return

  actionError.value = ''
  actionMessage.value = ''
  try {
    await $fetch(`/api/mappings/${id}`, { method: 'DELETE' })
    await refreshMappings()
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort mappningen')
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

async function toggleAutoCheapest(mapping: ProductMapping) {
  actionError.value = ''
  actionMessage.value = ''
  try {
    const autoSelectCheapest = !mapping.autoSelectCheapest
    await $fetch(`/api/mappings/${mapping.id}`, {
      method: 'PUT',
      body: { autoSelectCheapest }
    })
    actionMessage.value = autoSelectCheapest
      ? `Väljer billigast automatiskt för ${mapping.ingredientTypeName} i ${mapping.storeName}`
      : `Auto-pris avstängt för ${mapping.ingredientTypeName} i ${mapping.storeName}`
    await refreshMappings()
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte uppdatera auto-valet')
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
            i den valda butiken. Delade mappningar är gemensamma för alla användare och
            ändras bara av admin. Du kan lägga till personliga mappningar som bara gäller dig.
            Lägg till flera mappningar för samma ingrediens och butik (standard + alternativ)
            och slå på <strong>Välj billigast automatiskt</strong> så köps det billigaste alternativet
            varje gång varukorgen skapas.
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
              Omappade{{ defaultStoreName ? ` i ${defaultStoreName}` : '' }}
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

    <!-- Shared coverage -->
    <UCard
      v-if="sharedCoverage.length > 0"
      class="border-emerald-200 bg-emerald-50"
    >
      <div class="flex gap-4">
        <UIcon
          name="i-lucide-list-checks"
          class="h-6 w-6 flex-shrink-0 text-emerald-600"
        />
        <div class="flex-1">
          <h4 class="font-medium text-emerald-900">
            Täckning: delade standardmappningar
          </h4>
          <p class="mt-1 text-sm text-emerald-700">
            Varje ingrediens ska ha en delad standardmappning i varje butik.
            {{ isAdmin ? 'Du är admin och kan ändra delade mappningar.' : 'Delade mappningar hanteras av admin – du kan lägga till personliga mappningar som bara gäller dig.' }}
          </p>
          <div class="mt-3 grid gap-3 sm:grid-cols-3">
            <div
              v-for="coverage in sharedCoverage"
              :key="coverage.storeId"
              class="rounded-lg bg-white/80 p-3"
            >
              <div class="flex items-center justify-between text-sm">
                <span class="font-medium text-gray-900">{{ coverage.storeName }}</span>
                <span class="text-gray-600">{{ coverage.mappedCount }}/{{ coverage.totalIngredients }}</span>
              </div>
              <div class="mt-1 h-1.5 w-full overflow-hidden rounded bg-gray-200">
                <div
                  class="h-full bg-emerald-500"
                  :style="{ width: `${coverage.totalIngredients ? Math.round((coverage.mappedCount / coverage.totalIngredients) * 100) : 0}%` }"
                />
              </div>
              <p
                v-if="coverage.missingCount === 0"
                class="mt-1 text-xs text-emerald-700"
              >
                Alla ingredienser mappade
              </p>
              <div v-else class="mt-1">
                <p class="text-xs text-amber-700">
                  {{ coverage.missingCount }} saknar mappning
                </p>
                <div
                  v-if="isAdmin"
                  class="mt-2 flex flex-wrap gap-1"
                >
                  <UButton
                    v-for="missingId in coverage.missingIngredientIds.slice(0, 3)"
                    :key="missingId"
                    size="xs"
                    variant="outline"
                    @click="openMapper(findIngredientById(missingId), coverage.storeId)"
                  >
                    {{ findIngredientById(missingId)?.name }}
                  </UButton>
                  <UBadge
                    v-if="coverage.missingCount > 3"
                    color="amber"
                    size="sm"
                  >
                    +{{ coverage.missingCount - 3 }}
                  </UBadge>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </UCard>

    <!-- Messages -->
    <UAlert
      v-if="actionError"
      color="error"
      variant="soft"
      :description="actionError"
    />
    <UAlert
      v-if="actionMessage"
      color="success"
      variant="soft"
      :description="actionMessage"
    />

    <!-- Search & Add -->
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <UInput
          v-model="search"
          placeholder="Sök ingrediens eller produkt..."
          icon="i-lucide-search"
          class="w-full sm:w-80"
        />
        <div class="flex items-center gap-2">
          <USwitch
            v-model="plannedOnly"
            label="Bara ingredienser i planerade recept"
          />
          <UBadge
            v-if="plannedOnly"
            variant="subtle"
            color="emerald"
            size="sm"
          >
            {{ plannedIngredientIds.size }}
          </UBadge>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <input
          ref="importFileInput"
          type="file"
          accept="application/json,.json"
          class="hidden"
          @change="handleImportFile"
        >
        <UButton
          v-if="isAdmin"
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
            Ingredienser utan mappning{{ defaultStoreName ? ` i ${defaultStoreName}` : '' }} ({{ unmappedIngredients.length }})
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
          {{ plannedOnly && (mappings?.length || 0) > 0
            ? 'Inga mappningar för ingredienser i planerade recept'
            : 'Inga mappningar ännu' }}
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
                    {{ mapping.productBrand || 'Inget märke' }}
                    <template v-if="mapping.productPrice !== undefined">
                      • {{ mapping.productPrice.toFixed(2) }} kr
                    </template>
                    <template v-if="mapping.pricePerKg !== undefined">
                      • {{ mapping.pricePerKg.toFixed(2) }} kr/kg
                    </template>
                  </p>
                </div>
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
                  variant="subtle"
                  color="emerald"
                  size="sm"
                >
                  Standard
                </UBadge>
                <UBadge
                  v-else
                  variant="subtle"
                  color="gray"
                  size="sm"
                >
                  Alternativ
                </UBadge>
                <UBadge
                  v-if="mapping.isDefault && mapping.autoSelectCheapest"
                  variant="subtle"
                  color="emerald"
                  size="sm"
                >
                  Billigast automatiskt
                </UBadge>
                <template v-if="canEditMapping(mapping)">
                  <UButton
                    v-if="!mapping.isDefault"
                    variant="ghost"
                    size="xs"
                    @click="setDefaultMapping(mapping.id)"
                  >
                    Gör standard
                  </UButton>
                  <UButton
                    v-if="mapping.isDefault"
                    variant="ghost"
                    size="xs"
                    @click="toggleAutoCheapest(mapping)"
                  >
                    {{ mapping.autoSelectCheapest ? 'Stäng av auto-pris' : 'Välj billigast automatiskt' }}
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
                </template>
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
            {{ plannedOnly
              ? 'Inga ingredienser i planerade recept hittades.'
              : 'Inga ingredienser hittades.' }}
          </p>
          <button
            v-for="ing in filteredIngredients"
            :key="ing.id"
            type="button"
            class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-colors hover:bg-emerald-50"
            @click="pickIngredient(ing)"
          >
            <span class="font-medium text-gray-900">{{ ing.name }}</span>
            <span class="text-xs text-gray-500">
              {{ ing.category }}
              <span
                v-if="!mappedIngredientIds.has(ing.id)"
                class="ml-2 text-amber-600"
              >· omappad</span>
            </span>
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
            :default-store-id="mapperStoreId"
            :is-admin="isAdmin"
            @saved="handleMappingSaved"
            @close="closeMapper"
            @skip="handleSkip"
          />
        </div>
      </div>
    </Teleport>
  </div>
</template>
