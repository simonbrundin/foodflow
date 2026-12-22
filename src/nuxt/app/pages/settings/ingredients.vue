<script setup lang="ts">
import type { IngredientType, Unit } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { INGREDIENT_CATEGORIES } from '#shared/utils/ingredient-categories'

const { data: ingredients, refresh: refreshIngredients } = await useFetch<IngredientType[]>('/api/ingredient-types')
const { data: units } = await useFetch<Unit[]>('/api/units', { default: () => [] })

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
</script>

<template>
  <div class="page-shell space-y-7">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
          Anpassa Foodflow
        </p>
        <h1 class="mt-1 text-3xl font-extrabold tracking-tight text-gray-950">
          Ingredienser
        </h1>
        <p class="mt-1 text-sm text-gray-500">
          Lägg till, redigera standardenhet eller ta bort ingredienser. Ändringar slår igenom på recept, mappningar och inköpslistor.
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
          <div class="min-w-0">
            <p class="truncate font-medium text-gray-900">
              {{ ingredient.name }}
            </p>
            <p class="text-xs text-gray-500">
              {{ ingredient.category }} · standardenhet: {{ getUnitShortName(ingredient.defaultUnitId) }}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              size="xs"
              variant="outline"
              icon="i-lucide-pencil"
              @click="openRename(ingredient)"
            >
              Redigera
            </UButton>
            <UButton
              size="xs"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              :loading="deletingId === ingredient.id"
              :disabled="deletingId !== null && deletingId !== ingredient.id"
              :aria-label="`Ta bort ${ingredient.name}`"
              @click="removeIngredient(ingredient)"
            />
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
  </div>
</template>
