<script setup lang="ts">
import type { IngredientType, IngredientConversion, Unit } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { INGREDIENT_CATEGORIES } from '#shared/utils/ingredient-categories'
import { ingredientImageUrl, resolveIngredientImageSlug } from '#shared/utils/ingredient-images'

const { data: me } = await useFetch<{ isAdmin: boolean }>('/api/auth/me')
const isAdmin = computed(() => me.value?.isAdmin === true)
if (!isAdmin.value) {
  await navigateTo('/settings')
}

const { data: ingredients, refresh: refreshIngredients } = await useFetch<IngredientType[]>('/api/ingredient-types')
const { data: units } = await useFetch<Unit[]>('/api/units', { default: () => [] })
const { data: conversions, refresh: refreshConversions } = await useFetch<IngredientConversion[]>('/api/ingredient-conversions', { default: () => [] })

const categoryOptions = INGREDIENT_CATEGORIES.map(category => ({ label: category, value: category }))
const unitOptions = computed(() => (units.value || []).map(unit => ({
  label: `${unit.name} (${unit.shortName})`,
  value: unit.id
})))

const search = ref('')
const showRenameModal = ref(false)
const editingIngredient = ref<IngredientType | null>(null)
const editName = ref('')
const editUnitId = ref('g')
const isSaving = ref(false)
const modalError = ref('')
const actionMessage = ref('')
const actionError = ref('')

const showCreateModal = ref(false)
const newIngredient = ref({ name: '', category: 'övrigt', defaultUnitId: 'g' })
const createError = ref('')
const isCreating = ref(false)
const deletingId = ref<string | null>(null)

const showConversionsModal = ref(false)
const conversionIngredient = ref<IngredientType | null>(null)
const newConversion = ref({ unitFrom: 'dl', unitTo: 'g', conversionFactor: 65, notes: '' })
const conversionError = ref('')
const conversionMessage = ref('')
const isAddingConversion = ref(false)
const deletingConversionId = ref<string | null>(null)

const conversionsByIngredientId = computed(() => {
  const map = new Map<string, IngredientConversion[]>()
  for (const conversion of conversions.value || []) {
    const list = map.get(conversion.ingredientTypeId) ?? []
    list.push(conversion)
    map.set(conversion.ingredientTypeId, list)
  }
  return map
})

function getConversionsFor(ingredientId: string): IngredientConversion[] {
  return conversionsByIngredientId.value.get(ingredientId) ?? []
}

const conversionsForModal = computed(() =>
  conversionIngredient.value ? getConversionsFor(conversionIngredient.value.id) : []
)

const filteredIngredients = computed(() => {
  const query = search.value.trim().toLowerCase()
  const list = [...(ingredients.value || [])].sort((a, b) => a.name.localeCompare(b.name, 'sv'))
  if (!query) return list
  return list.filter(ing =>
    ing.name.toLowerCase().includes(query)
    || ing.category.toLowerCase().includes(query)
  )
})

function openCreate() {
  actionMessage.value = ''
  actionError.value = ''
  createError.value = ''
  newIngredient.value = { name: '', category: 'övrigt', defaultUnitId: 'g' }
  showCreateModal.value = true
}

function closeCreate() {
  showCreateModal.value = false
  createError.value = ''
}

async function createIngredient() {
  const name = newIngredient.value.name.trim()
  if (!name) {
    createError.value = 'Ange ett namn'
    return
  }
  if (!newIngredient.value.category) {
    createError.value = 'Välj en kategori'
    return
  }

  isCreating.value = true
  createError.value = ''
  actionMessage.value = ''
  actionError.value = ''
  try {
    const created = await $fetch<IngredientType>('/api/ingredient-types', {
      method: 'POST',
      body: {
        name,
        category: newIngredient.value.category,
        defaultUnitId: newIngredient.value.defaultUnitId || undefined
      }
    })
    await refreshIngredients()
    closeCreate()
    actionMessage.value = `Ingrediensen ${created.name} tillagd`
  } catch (caughtError: unknown) {
    createError.value = getErrorMessage(caughtError, 'Kunde inte lägga till ingrediensen')
  } finally {
    isCreating.value = false
  }
}

async function removeIngredient(ingredient: IngredientType) {
  if (typeof window !== 'undefined' && !window.confirm(`Ta bort ingrediensen ${ingredient.name}?`)) return

  deletingId.value = ingredient.id
  actionMessage.value = ''
  actionError.value = ''
  try {
    await $fetch(`/api/ingredient-types/${ingredient.id}`, { method: 'DELETE' })
    await refreshIngredients()
    actionMessage.value = `Ingrediensen ${ingredient.name} borttagen`
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort ingrediensen')
  } finally {
    deletingId.value = null
  }
}

function getUnitShortName(unitId: string): string {
  return units.value?.find(unit => unit.id === unitId)?.shortName || unitId
}

function getIngredientImageUrl(name: string): string | undefined {
  return ingredientImageUrl(resolveIngredientImageSlug(name))
}

function openRename(ingredient: IngredientType) {
  actionMessage.value = ''
  actionError.value = ''
  editingIngredient.value = ingredient
  editName.value = ingredient.name
  editUnitId.value = ingredient.defaultUnitId || 'g'
  modalError.value = ''
  showRenameModal.value = true
}

function closeRename() {
  showRenameModal.value = false
  editingIngredient.value = null
  editName.value = ''
  editUnitId.value = 'g'
  modalError.value = ''
}

async function saveRename() {
  const ingredient = editingIngredient.value
  if (!ingredient) return

  const name = editName.value.trim()
  if (!name) {
    modalError.value = 'Ange ett namn'
    return
  }
  if (name === ingredient.name && editUnitId.value === ingredient.defaultUnitId) {
    closeRename()
    return
  }

  isSaving.value = true
  modalError.value = ''
  try {
    const updated = await $fetch<IngredientType>(`/api/ingredient-types/${ingredient.id}`, {
      method: 'PUT',
      body: { name, defaultUnitId: editUnitId.value }
    })
    await refreshIngredients()
    closeRename()
    actionMessage.value = `Ingrediensen ${updated.name} uppdaterad`
  } catch (caughtError: unknown) {
    modalError.value = getErrorMessage(caughtError, 'Kunde inte uppdatera ingrediensen')
  } finally {
    isSaving.value = false
  }
}

function formatConversionFactor(value: number): string {
  return String(Math.round(Number(value) * 1000) / 1000).replace('.', ',')
}

function openConversions(ingredient: IngredientType) {
  actionMessage.value = ''
  actionError.value = ''
  conversionIngredient.value = ingredient
  newConversion.value = { unitFrom: 'dl', unitTo: 'g', conversionFactor: 65, notes: '' }
  conversionError.value = ''
  conversionMessage.value = ''
  showConversionsModal.value = true
}

function closeConversions() {
  showConversionsModal.value = false
  conversionIngredient.value = null
  conversionError.value = ''
  conversionMessage.value = ''
}

async function addConversion() {
  const ingredient = conversionIngredient.value
  if (!ingredient) return

  const factor = Number(newConversion.value.conversionFactor)
  if (!Number.isFinite(factor) || factor <= 0) {
    conversionError.value = 'Ange en positiv faktor'
    return
  }
  if (newConversion.value.unitFrom === newConversion.value.unitTo) {
    conversionError.value = 'Välj två olika enheter'
    return
  }

  isAddingConversion.value = true
  conversionError.value = ''
  conversionMessage.value = ''
  try {
    await $fetch('/api/ingredient-conversions', {
      method: 'POST',
      body: {
        ingredientTypeId: ingredient.id,
        unitFrom: newConversion.value.unitFrom,
        unitTo: newConversion.value.unitTo,
        conversionFactor: factor,
        notes: newConversion.value.notes.trim() || undefined
      }
    })
    await refreshConversions()
    conversionMessage.value = `Konvertering tillagd för ${ingredient.name}`
  } catch (caughtError: unknown) {
    conversionError.value = getErrorMessage(caughtError, 'Kunde inte lägga till konverteringen')
  } finally {
    isAddingConversion.value = false
  }
}

async function removeConversion(conversion: IngredientConversion) {
  deletingConversionId.value = conversion.id
  conversionError.value = ''
  conversionMessage.value = ''
  try {
    await $fetch(`/api/ingredient-conversions/${conversion.id}`, { method: 'DELETE' })
    await refreshConversions()
    conversionMessage.value = 'Konvertering borttagen'
  } catch (caughtError: unknown) {
    conversionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort konverteringen')
  } finally {
    deletingConversionId.value = null
  }
}
</script>

<template>
  <div v-if="isAdmin" class="space-y-7">
    <div v-if="isAdmin" class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">
          Ingredienser
        </h1>
        <p class="mt-1 text-sm text-gray-500">
          Lägg till, redigera standardenhet och vikt-/volymkonverteringar eller ta bort ingredienser. Ändringar slår igenom på recept, mappningar och inköpslistor.
        </p>
      </div>
      <UButton
        color="primary"
        icon="i-lucide-plus"
        @click="openCreate"
      >
        Lägg till ingrediens
      </UButton>
    </div>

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

    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <UInput
        v-model="search"
        placeholder="Sök ingrediens eller kategori..."
        icon="i-lucide-search"
        class="w-full sm:w-80"
      />
      <p class="text-sm text-gray-500">
        {{ filteredIngredients.length }} av {{ ingredients?.length || 0 }} ingredienser
      </p>
    </div>

    <UCard>
      <template #header>
        <h2 class="text-lg font-semibold">
          Alla ingredienser
        </h2>
      </template>

      <div
        v-if="filteredIngredients.length === 0"
        class="py-8 text-center"
      >
        <UIcon
          name="i-lucide-carrot"
          class="mx-auto h-12 w-12 text-gray-300"
        />
        <p class="mt-2 text-gray-500">
          Inga ingredienser hittades
        </p>
      </div>

      <div
        v-else
        class="divide-y divide-gray-200"
      >
        <div
          v-for="ingredient in filteredIngredients"
          :key="ingredient.id"
          class="flex items-center justify-between gap-4 py-3"
        >
          <div class="flex min-w-0 items-center gap-3">
            <div class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
              <img
                v-if="getIngredientImageUrl(ingredient.name)"
                :src="getIngredientImageUrl(ingredient.name)"
                :alt="ingredient.name"
                class="h-11 w-11 object-cover"
                width="44"
                height="44"
                loading="lazy"
              >
              <span v-else class="text-sm font-semibold text-gray-400">
                {{ ingredient.name.charAt(0).toUpperCase() }}
              </span>
            </div>
            <div class="min-w-0">
              <p class="truncate font-medium text-gray-900">
                {{ ingredient.name }}
              </p>
              <p class="text-xs text-gray-500">
                {{ ingredient.category }} · standardenhet: {{ getUnitShortName(ingredient.defaultUnitId) }}
              </p>
              <div v-if="getConversionsFor(ingredient.id).length > 0" class="mt-1 flex flex-wrap gap-1">
                <span
                  v-for="conversion in getConversionsFor(ingredient.id)"
                  :key="conversion.id"
                  class="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700"
                >
                  1 {{ getUnitShortName(conversion.unitFrom) }} = {{ formatConversionFactor(conversion.conversionFactor) }} {{ getUnitShortName(conversion.unitTo) }}{{ conversion.notes ? ` (${conversion.notes})` : '' }}
                </span>
              </div>
              <p v-else class="mt-1 text-[11px] text-gray-400">
                Inga egna konverteringar
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              size="xs"
              variant="outline"
              @click="openConversions(ingredient)"
            >
              Konverteringar
            </UButton>
            <UButton
              size="xs"
              variant="outline"
              @click="openRename(ingredient)"
            >
              Redigera
            </UButton>
            <UButton
              size="xs"
              variant="ghost"
              color="error"
              :loading="deletingId === ingredient.id"
              :disabled="deletingId !== null && deletingId !== ingredient.id"
              @click="removeIngredient(ingredient)"
            >
              Ta bort
            </UButton>
          </div>
        </div>
      </div>
    </UCard>

    <UModal
      v-model:open="showRenameModal"
      title="Redigera ingrediens"
      size="md"
    >
      <template #body>
        <div class="space-y-3">
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Namn</label>
            <UInput
              v-model="editName"
              :placeholder="editingIngredient?.name"
              class="w-full"
              autofocus
              @keydown.enter="saveRename"
            />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Standardenhet</label>
            <USelect
              v-model="editUnitId"
              :items="unitOptions"
              placeholder="Välj enhet"
              class="w-full"
            />
          </div>
          <p
            v-if="modalError"
            class="text-sm text-red-600"
          >
            {{ modalError }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            variant="ghost"
            :disabled="isSaving"
            @click="closeRename"
          >
            Avbryt
          </UButton>
          <UButton
            color="primary"
            :loading="isSaving"
            :disabled="!editName.trim()"
            @click="saveRename"
          >
            Spara
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showCreateModal"
      title="Lägg till ingrediens"
      size="md"
    >
      <template #body>
        <div class="space-y-4">
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Namn</label>
            <UInput
              v-model="newIngredient.name"
              placeholder="t.ex. Körsbärstomat"
              class="w-full"
              autofocus
            />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Kategori</label>
            <USelect
              v-model="newIngredient.category"
              :items="categoryOptions"
              placeholder="Välj kategori"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Standardenhet</label>
            <USelect
              v-model="newIngredient.defaultUnitId"
              :items="unitOptions"
              placeholder="Välj enhet"
              class="w-full"
            />
          </div>
          <p
            v-if="createError"
            class="text-sm text-red-600"
          >
            {{ createError }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            variant="ghost"
            :disabled="isCreating"
            @click="closeCreate"
          >
            Avbryt
          </UButton>
          <UButton
            color="primary"
            :loading="isCreating"
            :disabled="!newIngredient.name.trim()"
            @click="createIngredient"
          >
            Skapa
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showConversionsModal"
      :title="conversionIngredient ? `Konverteringar för ${conversionIngredient.name}` : 'Konverteringar'"
      size="md"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-gray-500">
            Används när recept räknar om mellan vikt och volym, t.ex. att 1 dl vetemjöl väger 60 g.
          </p>
          <div v-if="conversionsForModal.length === 0" class="text-sm text-gray-500">
            Inga konverteringar är satta för den här ingrediensen.
          </div>
          <div v-else class="divide-y divide-gray-200 rounded-lg border">
            <div
              v-for="conversion in conversionsForModal"
              :key="conversion.id"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span class="text-sm text-gray-900">
                1 {{ getUnitShortName(conversion.unitFrom) }} = {{ formatConversionFactor(conversion.conversionFactor) }} {{ getUnitShortName(conversion.unitTo) }}
                <span v-if="conversion.notes" class="text-xs text-gray-500">({{ conversion.notes }})</span>
              </span>
              <UButton
                size="xs"
                variant="ghost"
                color="error"
                :loading="deletingConversionId === conversion.id"
                @click="removeConversion(conversion)"
              >
                Ta bort
              </UButton>
            </div>
          </div>

          <div class="space-y-3 rounded-lg border border-gray-200 p-3">
            <p class="text-sm font-medium text-gray-900">
              Lägg till konvertering
            </p>
            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label class="mb-1 block text-xs font-medium text-gray-700">Från</label>
                <USelect v-model="newConversion.unitFrom" :items="unitOptions" class="w-full" />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-gray-700">Till</label>
                <USelect v-model="newConversion.unitTo" :items="unitOptions" class="w-full" />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-gray-700">Faktor</label>
                <UInput v-model.number="newConversion.conversionFactor" type="number" min="0" step="0.1" class="w-full" />
              </div>
            </div>
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-700">Anteckning (valfritt)</label>
              <UInput v-model="newConversion.notes" placeholder="t.ex. struken" class="w-full" />
            </div>
            <p class="text-xs text-gray-500">
              Exempel: 1 dl vetemjöl = 60 g betyder Från dl, Till g, Faktor 60.
            </p>
            <UAlert
              v-if="conversionError"
              color="error"
              variant="soft"
              :description="conversionError"
            />
            <UAlert
              v-if="conversionMessage"
              color="success"
              variant="soft"
              :description="conversionMessage"
            />
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton variant="ghost" @click="closeConversions">
            Stäng
          </UButton>
          <UButton
            color="primary"
            :loading="isAddingConversion"
            @click="addConversion"
          >
            Lägg till konvertering
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
