<script setup lang="ts">
import type { Store } from '~/types'
import { getErrorMessage } from '~/utils/errors'

const tabs = [
  { label: 'Allmänt', to: '/settings', icon: 'i-lucide-settings' },
  { label: 'Butiker', to: '/settings/stores', icon: 'i-lucide-store' },
  { label: 'Anslutningar', to: '/settings/connections', icon: 'i-lucide-plug' },
  { label: 'Mappningar', to: '/settings/mappings', icon: 'i-lucide-link' },
  { label: 'Ingredienser', to: '/settings/ingredients', icon: 'i-lucide-carrot' }
]

// API Key settings
const showApiKey = ref(false)
const apiKeyInput = ref('')
const isSaving = ref(false)
const saveMessage = ref('')

// Load current settings and stores
const { data: settings, refresh: refreshSettings } = await useFetch<Record<string, { value: string, masked: boolean }>>('/api/settings')
const { data: stores } = await useFetch<Store[]>('/api/stores')

// Standardbutik
const defaultStoreId = ref(settings.value?.default_store_id?.value || '')
const isSavingDefaultStore = ref(false)
const defaultStoreMessage = ref('')
const defaultStoreError = ref('')
const storeOptions = computed(() => (stores.value || []).map(store => ({
  label: store.name,
  value: store.id
})))

async function saveDefaultStore() {
  if (!defaultStoreId.value) return

  isSavingDefaultStore.value = true
  defaultStoreMessage.value = ''
  defaultStoreError.value = ''

  try {
    await $fetch('/api/settings', {
      method: 'PUT',
      body: {
        key: 'default_store_id',
        value: defaultStoreId.value,
        description: 'Standardbutik för mappningar och inköpslistor'
      }
    })
    defaultStoreMessage.value = 'Standardbutik sparad!'
    await refreshSettings()
  } catch (caughtError: unknown) {
    defaultStoreError.value = getErrorMessage(caughtError, 'Kunde inte spara standardbutiken')
  } finally {
    isSavingDefaultStore.value = false
  }
}

// Check if OpenAI key is configured
const hasApiKey = computed(() => {
  return settings.value?.openai_api_key?.value !== undefined
})

const maskedApiKey = computed(() => {
  return settings.value?.openai_api_key?.value || ''
})

async function saveApiKey() {
  if (!apiKeyInput.value.trim()) return

  isSaving.value = true
  saveMessage.value = ''

  try {
    await $fetch('/api/settings', {
      method: 'PUT',
      body: {
        key: 'openai_api_key',
        value: apiKeyInput.value.trim(),
        description: 'OpenAI API-nyckel för AI-receptimport'
      }
    })

    saveMessage.value = 'Nyckeln sparad!'
    apiKeyInput.value = ''
    showApiKey.value = false
    await refreshSettings()
  } catch (caughtError: unknown) {
    saveMessage.value = `Fel: ${getErrorMessage(caughtError, 'Kunde inte spara nyckeln')}`
  } finally {
    isSaving.value = false
  }
}

async function testApiKey() {
  isSaving.value = true
  saveMessage.value = 'Testar...'

  try {
    await $fetch('/api/recipes/parse-ai', {
      method: 'POST',
      body: { text: 'Test' }
    })
    saveMessage.value = 'Nyckeln fungerar!'
  } catch (caughtError: unknown) {
    saveMessage.value = `Test misslyckades: ${getErrorMessage(caughtError, 'Okänt fel')}`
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
        Inställningar
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Hantera dina butiker, produktmappningar och inställningar
      </p>
    </div>

    <!-- Tabs -->
    <div class="flex gap-1 border-b border-gray-200">
      <NuxtLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors"
        :class="[
          $route.path === tab.to
            ? 'border-b-2 border-emerald-500 text-emerald-600'
            : 'text-gray-500 hover:text-gray-700'
        ]"
      >
        <UIcon
          :name="tab.icon"
          class="h-4 w-4"
        />
        {{ tab.label }}
      </NuxtLink>
    </div>

    <!-- Standardbutik -->
    <UCard class="surface-card border-0">
      <div class="space-y-4">
        <div class="flex items-center gap-3">
          <div class="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100">
            <UIcon
              name="i-lucide-store"
              class="h-5 w-5 text-emerald-600"
            />
          </div>
          <div>
            <h3 class="font-medium text-gray-900">
              Standardbutik
            </h3>
            <p class="text-sm text-gray-500">
              Förvald butik när du mappar produkter och skapar inköpslistor
            </p>
          </div>
        </div>

        <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div class="flex-1 space-y-1.5">
            <label class="block text-sm font-medium text-gray-700">Butik</label>
            <USelect
              v-model="defaultStoreId"
              :items="storeOptions"
              placeholder="Välj butik"
              class="w-full"
              :disabled="!storeOptions.length"
            />
          </div>
          <UButton
            color="primary"
            :loading="isSavingDefaultStore"
            :disabled="!defaultStoreId || defaultStoreId === (settings?.default_store_id?.value || '')"
            @click="saveDefaultStore"
          >
            Spara standardbutik
          </UButton>
        </div>

        <UAlert
          v-if="defaultStoreError"
          color="error"
          variant="soft"
          :description="defaultStoreError"
        />
        <UAlert
          v-if="defaultStoreMessage"
          color="success"
          variant="soft"
          :description="defaultStoreMessage"
        />

        <p class="text-xs text-gray-400">
          Används som förvald butik i produktmappningen och när du skapar en inköpslista från veckoplanen.
        </p>
      </div>
    </UCard>

    <!-- API Key Card -->
    <UCard class="surface-card border-0">
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-100">
              <UIcon
                name="i-lucide-key"
                class="h-5 w-5 text-purple-600"
              />
            </div>
            <div>
              <h3 class="font-medium text-gray-900">
                OpenAI API-nyckel
              </h3>
              <p class="text-sm text-gray-500">
                För AI-parsning av importerade recept
              </p>
            </div>
          </div>

          <UBadge
            :color="hasApiKey ? 'emerald' : 'amber'"
            variant="soft"
          >
            {{ hasApiKey ? 'Konfigurerad' : 'Ej konfigurerad' }}
          </UBadge>
        </div>

        <!-- Masked key display -->
        <div
          v-if="hasApiKey && !showApiKey"
          class="flex items-center gap-2"
        >
          <code class="flex-1 rounded-lg bg-gray-100 px-3 py-2 font-mono text-sm text-gray-600">
            {{ maskedApiKey }}
          </code>
          <UButton
            variant="outline"
            size="sm"
            @click="showApiKey = true"
          >
            Ändra
          </UButton>
        </div>

        <!-- Save new key form -->
        <div
          v-if="showApiKey || !hasApiKey"
          class="space-y-3"
        >
          <UInput
            v-model="apiKeyInput"
            type="password"
            placeholder="sk-..."
            class="w-full font-mono"
          />
          <div class="flex items-center gap-2">
            <UButton
              color="primary"
              :loading="isSaving"
              :disabled="!apiKeyInput.trim()"
              @click="saveApiKey"
            >
              Spara nyckel
            </UButton>
            <UButton
              v-if="hasApiKey"
              variant="ghost"
              @click="showApiKey = false"
            >
              Avbryt
            </UButton>
            <UButton
              v-if="hasApiKey"
              variant="outline"
              size="sm"
              @click="testApiKey"
            >
              Testa
            </UButton>
          </div>
        </div>

        <!-- Status message -->
        <UAlert
          v-if="saveMessage"
          color="info"
          variant="soft"
          :description="saveMessage"
        />

        <!-- Help text -->
        <p class="text-xs text-gray-400">
          Få en API-nyckel på
          <a
            href="https://platform.openai.com/api-keys"
            target="_blank"
            class="underline"
          >
            platform.openai.com
          </a>
        </p>
      </div>
    </UCard>

    <!-- Quick links -->
    <UCard>
      <div class="py-4 text-center">
        <h3 class="text-lg font-medium text-gray-900">
          Snabblänkar
        </h3>
        <div class="mt-4 flex justify-center gap-3">
          <NuxtLink to="/settings/stores">
            <UButton variant="outline">
              <UIcon
                name="i-lucide-store"
                class="mr-2 h-4 w-4"
              />
              Hantera butiker
            </UButton>
          </NuxtLink>
          <NuxtLink to="/settings/mappings">
            <UButton variant="outline">
              <UIcon
                name="i-lucide-link"
                class="mr-2 h-4 w-4"
              />
              Produktmappningar
            </UButton>
          </NuxtLink>
          <NuxtLink to="/settings/ingredients">
            <UButton variant="outline">
              <UIcon
                name="i-lucide-carrot"
                class="mr-2 h-4 w-4"
              />
              Ingredienser
            </UButton>
          </NuxtLink>
        </div>
      </div>
    </UCard>

    <!-- Info Card -->
    <UCard class="border-blue-200 bg-blue-50">
      <div class="flex gap-4">
        <UIcon
          name="i-lucide-info"
          class="h-6 w-6 flex-shrink-0 text-blue-600"
        />
        <div>
          <h4 class="font-medium text-blue-900">
            Om Foodflow
          </h4>
          <p class="mt-1 text-sm text-blue-700">
            Foodflow är en meal kit-applikation för att planera veckans middagar
            och skapa inköpslistor. Välj recept, koppla ingredienser till produkter
            i din favoritbutik, och handla smart!
          </p>
        </div>
      </div>
    </UCard>
  </div>
</template>
