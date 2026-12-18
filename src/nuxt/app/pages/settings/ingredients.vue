<script setup lang="ts">
import type { IngredientType } from '~/types'
import { getErrorMessage } from '~/utils/errors'

const { data: ingredients, refresh: refreshIngredients } = await useFetch<IngredientType[]>('/api/ingredient-types')

const search = ref('')
const showRenameModal = ref(false)
const editingIngredient = ref<IngredientType | null>(null)
const editName = ref('')
const isSaving = ref(false)
const modalError = ref('')
const actionMessage = ref('')

const filteredIngredients = computed(() => {
  const query = search.value.trim().toLowerCase()
  const list = [...(ingredients.value || [])].sort((a, b) => a.name.localeCompare(b.name, 'sv'))
  if (!query) return list
  return list.filter(ing =>
    ing.name.toLowerCase().includes(query)
    || ing.category.toLowerCase().includes(query)
  )
})

function openRename(ingredient: IngredientType) {
  actionMessage.value = ''
  editingIngredient.value = ingredient
  editName.value = ingredient.name
  modalError.value = ''
  showRenameModal.value = true
}

function closeRename() {
  showRenameModal.value = false
  editingIngredient.value = null
  editName.value = ''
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
  if (name === ingredient.name) {
    closeRename()
    return
  }

  isSaving.value = true
  modalError.value = ''
  try {
    const updated = await $fetch<IngredientType>(`/api/ingredient-types/${ingredient.id}`, {
      method: 'PUT',
      body: { name }
    })
    await refreshIngredients()
    closeRename()
    actionMessage.value = `Ingrediensen heter nu ${updated.name}`
  } catch (caughtError: unknown) {
    modalError.value = getErrorMessage(caughtError, 'Kunde inte byta namn på ingrediensen')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="page-shell space-y-7">
    <div>
      <p class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
        Anpassa Foodflow
      </p>
      <h1 class="mt-1 text-3xl font-extrabold tracking-tight text-gray-950">
        Ingredienser
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Byt namn på ingredienser. Ändringen slår igenom på recept, mappningar och inköpslistor.
      </p>
    </div>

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
              {{ ingredient.category }}
            </p>
          </div>
          <UButton
            size="xs"
            variant="outline"
            icon="i-lucide-pencil"
            @click="openRename(ingredient)"
          >
            Byt namn
          </UButton>
        </div>
      </div>
    </UCard>

    <UModal
      v-model:open="showRenameModal"
      title="Byt namn på ingrediens"
      size="md"
    >
      <template #body>
        <div class="space-y-3">
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Nytt namn</label>
            <UInput
              v-model="editName"
              :placeholder="editingIngredient?.name"
              class="w-full"
              autofocus
              @keydown.enter="saveRename"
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
            Spara namn
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
