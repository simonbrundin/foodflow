<script setup lang="ts">
import type { IngredientType, RecipeDifficulty, Unit, UserIngredientUnitPreference } from '~/types'
import { getErrorMessage } from '~/utils/errors'
import { ingredientImageUrl, resolveIngredientImageSlug } from '#shared/utils/ingredient-images'

definePageMeta({
  layout: 'default'
})

useSeoMeta({
  title: 'Nytt recept — Foodflow',
  description: 'Skapa ett nytt recept'
})

const { data: ingredientTypes } = await useFetch<IngredientType[]>('/api/ingredient-types', {
  default: () => []
})
const { data: units } = await useFetch<Unit[]>('/api/units', {
  default: () => []
})
const { data: unitPreferences } = await useFetch<UserIngredientUnitPreference[]>(
  '/api/user-ingredient-units',
  { default: () => [] }
)
const preferredUnitByIngredient = computed(() => new Map(
  (unitPreferences.value || []).map(pref => [pref.ingredientTypeId, pref.unitId])
))

interface IngredientDraft {
  ingredientTypeId: string
  amount: number
  unitId: string
  notes: string
}

const form = reactive({
  title: '',
  description: '',
  prepTime: 10,
  cookTime: 20,
  servings: 4,
  difficulty: 'medium' as RecipeDifficulty,
  ingredients: [
    { ingredientTypeId: '', amount: 1, unitId: defaultUnitForIngredient(''), notes: '' }
  ] as IngredientDraft[],
  instructions: [''] as string[],
  tagsInput: ''
})

const isSaving = ref(false)
const error = ref('')

const ingredientOptions = computed(() => (ingredientTypes.value || []).map(ingredient => ({
  label: ingredient.name,
  value: ingredient.id
})))

const unitOptions = computed(() => (units.value || []).map(unit => ({
  label: unit.shortName,
  value: unit.id
})))

const difficultyOptions = [
  { label: 'Lätt', value: 'easy' },
  { label: 'Medel', value: 'medium' },
  { label: 'Svår', value: 'hard' }
]

function getIngredientImageUrl(ingredientTypeId: string): string | undefined {
  const ingredientType = ingredientTypes.value?.find(type => type.id === ingredientTypeId)
  return ingredientImageUrl(resolveIngredientImageSlug(ingredientType?.name))
}

function getIngredientInitial(ingredientTypeId: string): string {
  const ingredientType = ingredientTypes.value?.find(type => type.id === ingredientTypeId)
  return (ingredientType?.name || '?').charAt(0).toUpperCase()
}

function defaultUnitForIngredient(ingredientTypeId: string): string {
  const preferred = preferredUnitByIngredient.value.get(ingredientTypeId)
  if (preferred && units.value?.some(unit => unit.id === preferred)) return preferred

  const defaultUnitId = ingredientTypes.value?.find(type => type.id === ingredientTypeId)?.defaultUnitId
  if (defaultUnitId && units.value?.some(unit => unit.id === defaultUnitId)) {
    return defaultUnitId
  }
  return units.value?.some(unit => unit.id === 'g') ? 'g' : units.value?.[0]?.id || 'st'
}

function onIngredientTypeChange(ing: IngredientDraft, ingredientTypeId: unknown) {
  if (typeof ingredientTypeId !== 'string') return
  ing.ingredientTypeId = ingredientTypeId
  ing.unitId = defaultUnitForIngredient(ingredientTypeId)
}

function addIngredient() {
  form.ingredients.push({
    ingredientTypeId: '',
    amount: 1,
    unitId: defaultUnitForIngredient(''),
    notes: ''
  })
}

function removeIngredient(index: number) {
  if (form.ingredients.length > 1) {
    form.ingredients.splice(index, 1)
  }
}

function addInstruction() {
  form.instructions.push('')
}

function removeInstruction(index: number) {
  if (form.instructions.length > 1) {
    form.instructions.splice(index, 1)
  }
}

async function createRecipe() {
  error.value = ''

  if (!form.title.trim()) {
    error.value = 'Ange en titel'
    return
  }

  const ingredients = form.ingredients
    .filter(ingredient => ingredient.ingredientTypeId && ingredient.amount > 0)
    .map(ingredient => ({
      ingredientTypeId: ingredient.ingredientTypeId,
      amount: ingredient.amount,
      unitId: ingredient.unitId,
      notes: ingredient.notes.trim() || undefined
    }))

  if (ingredients.length === 0) {
    error.value = 'Lägg till minst en ingrediens'
    return
  }

  const instructions = form.instructions
    .map(step => step.trim())
    .filter(Boolean)

  if (instructions.length === 0) {
    error.value = 'Lägg till minst ett instruktionssteg'
    return
  }

  isSaving.value = true

  try {
    const tags = form.tagsInput
      .split(',')
      .map(tag => tag.trim())
      .filter(Boolean)

    const result = await $fetch<{ id: string }>('/api/recipes', {
      method: 'POST',
      body: {
        title: form.title.trim(),
        description: form.description.trim(),
        prepTime: form.prepTime,
        cookTime: form.cookTime,
        servings: form.servings,
        difficulty: form.difficulty,
        ingredients,
        instructions,
        tags
      }
    })

    await navigateTo(`/recipes/${result.id}`)
  } catch (caughtError: unknown) {
    error.value = getErrorMessage(caughtError, 'Kunde inte skapa receptet')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="page-shell space-y-6">
    <div class="flex items-center justify-between gap-4">
      <div>
        <p class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
          Din samling
        </p>
        <h1 class="mt-1 text-3xl font-extrabold tracking-tight text-gray-950">
          Nytt recept
        </h1>
      </div>
      <UButton
        to="/recipes"
        variant="ghost"
      >
        <UIcon
          name="i-lucide-arrow-left"
          class="mr-1 h-4 w-4"
        />
        Tillbaka
      </UButton>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      :description="error"
    />

    <UCard class="surface-card border-0">
      <div class="space-y-4">
        <div>
          <label class="mb-1.5 block text-sm font-medium text-gray-700">Titel</label>
          <UInput
            v-model="form.title"
            placeholder="T.ex. Pasta Carbonara"
            class="w-full"
          />
        </div>

        <div>
          <label class="mb-1.5 block text-sm font-medium text-gray-700">Beskrivning</label>
          <UTextarea
            v-model="form.description"
            :rows="3"
            placeholder="Kort beskrivning av receptet"
            class="w-full"
          />
        </div>

        <div class="grid gap-4 sm:grid-cols-4">
          <div>
            <label class="mb-1.5 block text-sm font-medium text-gray-700">Förberedelse (min)</label>
            <UInput
              v-model.number="form.prepTime"
              type="number"
              min="0"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-sm font-medium text-gray-700">Tillagning (min)</label>
            <UInput
              v-model.number="form.cookTime"
              type="number"
              min="0"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-sm font-medium text-gray-700">Portioner</label>
            <UInput
              v-model.number="form.servings"
              type="number"
              min="1"
              class="w-full"
            />
          </div>
          <div>
            <label class="mb-1.5 block text-sm font-medium text-gray-700">Svårighetsgrad</label>
            <USelect
              v-model="form.difficulty"
              :items="difficultyOptions"
              class="w-full"
            />
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-sm font-medium text-gray-700">
            Taggar <span class="text-xs text-gray-400">(kommaseparerade, valfritt)</span>
          </label>
          <UInput
            v-model="form.tagsInput"
            placeholder="t.ex. pasta, snabb, vegetarisk"
            class="w-full"
          />
        </div>
      </div>
    </UCard>

    <!-- Ingredients -->
    <UCard class="surface-card border-0">
      <template #header>
        <h2 class="text-lg font-semibold">Ingredienser</h2>
      </template>

      <div class="space-y-3">
        <div
          v-for="(ing, index) in form.ingredients"
          :key="index"
          class="grid grid-cols-[5rem_6rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 rounded-xl border border-gray-200 p-3"
        >
          <div>
            <label class="mb-1 block text-xs font-medium text-gray-500">Mängd</label>
            <UInput
              v-model.number="ing.amount"
              type="number"
              min="0"
              step="0.1"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-gray-500">Enhet</label>
            <USelect
              v-model="ing.unitId"
              :items="unitOptions"
            />
          </div>
          <div class="min-w-0">
            <label class="mb-1 block text-xs font-medium text-gray-500">Ingrediens</label>
            <div class="flex items-center gap-2">
              <div class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                <img
                  v-if="getIngredientImageUrl(ing.ingredientTypeId)"
                  :src="getIngredientImageUrl(ing.ingredientTypeId)"
                  :alt="getIngredientInitial(ing.ingredientTypeId)"
                  class="h-8 w-8 object-cover"
                  width="32"
                  height="32"
                  loading="lazy"
                >
                <span v-else class="text-xs font-semibold text-gray-400">
                  {{ getIngredientInitial(ing.ingredientTypeId) }}
                </span>
              </div>
              <USelectMenu
                :model-value="ing.ingredientTypeId"
                :items="ingredientOptions"
                value-key="value"
                :search-input="{ placeholder: 'Sök ingrediens...' }"
                placeholder="Välj ingrediens"
                class="min-w-0 flex-1"
                @update:model-value="onIngredientTypeChange(ing, $event)"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="mb-1 block text-xs font-medium text-gray-500">Anteckning</label>
            <UInput
              v-model="ing.notes"
              placeholder="t.ex. finhackad"
            />
          </div>
          <UButton
            variant="soft"
            color="error"
            size="sm"
            :disabled="form.ingredients.length <= 1"
            class="mb-0.5"
            @click="removeIngredient(index)"
          >
            <UIcon
              name="i-lucide-trash-2"
              class="h-4 w-4"
            />
          </UButton>
        </div>

        <UButton
          variant="soft"
          size="sm"
          @click="addIngredient"
        >
          <UIcon
            name="i-lucide-plus"
            class="mr-1 h-4 w-4"
          />
          Lägg till ingrediens
        </UButton>
      </div>
    </UCard>

    <!-- Instructions -->
    <UCard class="surface-card border-0">
      <template #header>
        <h2 class="text-lg font-semibold">Instruktioner</h2>
      </template>

      <div class="space-y-3">
        <div
          v-for="(_, index) in form.instructions"
          :key="index"
          class="flex gap-3 rounded-xl border border-gray-200 p-3"
        >
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-700">
            {{ index + 1 }}
          </span>
          <UTextarea
            v-model="form.instructions[index]"
            :rows="2"
            placeholder="Beskriv steget"
            class="flex-1"
          />
          <UButton
            variant="soft"
            color="error"
            size="sm"
            :disabled="form.instructions.length <= 1"
            @click="removeInstruction(index)"
          >
            <UIcon
              name="i-lucide-trash-2"
              class="h-4 w-4"
            />
          </UButton>
        </div>

        <UButton
          variant="soft"
          size="sm"
          @click="addInstruction"
        >
          <UIcon
            name="i-lucide-plus"
            class="mr-1 h-4 w-4"
          />
          Lägg till steg
        </UButton>
      </div>
    </UCard>

    <div class="flex justify-end gap-3">
      <UButton
        to="/recipes"
        variant="outline"
      >
        Avbryt
      </UButton>
      <UButton
        color="primary"
        :loading="isSaving"
        @click="createRecipe"
      >
        <UIcon
          name="i-lucide-save"
          class="mr-2 h-4 w-4"
        />
        Spara recept
      </UButton>
    </div>
  </div>
</template>
