<script setup lang="ts">
import { $fetch, computed, ref } from '#imports'
import { getErrorMessage } from '~/utils/errors'

interface StoreAccountSummary {
  chainId: string
  username: string
  createdAt: string
  updatedAt: string
  lastVerifiedAt: string | null
}

interface Props {
  chainId: string
  name: string
  description: string
  logo: string
  color: string
  logoTextColor?: string
  usernameLabel: string
  usernamePlaceholder: string
  passwordPlaceholder: string
  storageNote: string
  account: StoreAccountSummary | null
}

const props = withDefaults(defineProps<Props>(), {
  logoTextColor: '#111827'
})

const emit = defineEmits<{
  refresh: []
}>()

const showForm = ref(false)
const username = ref('')
const password = ref('')
const isSaving = ref(false)
const isTesting = ref(false)
const isRemoving = ref(false)
const actionMessage = ref('')
const actionError = ref('')

const formVisible = computed(() => showForm.value || !props.account)

function formatDate(value: string | null): string {
  if (!value) return ''
  return new Date(value).toLocaleString('sv-SE')
}

function openForm() {
  username.value = props.account?.username ?? ''
  password.value = ''
  showForm.value = true
  actionMessage.value = ''
  actionError.value = ''
}

function closeForm() {
  showForm.value = false
  password.value = ''
}

async function saveConnection() {
  actionMessage.value = ''
  actionError.value = ''
  if (!username.value.trim() || !password.value) {
    actionError.value = `Ange både ${props.usernameLabel.toLowerCase()} och lösenord`
    return
  }

  isSaving.value = true
  try {
    await $fetch(`/api/store-accounts/${props.chainId}`, {
      method: 'PUT',
      body: { username: username.value.trim(), password: password.value }
    })
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte spara kopplingen')
    isSaving.value = false
    return
  }

  password.value = ''
  showForm.value = false
  try {
    await $fetch(`/api/store-accounts/${props.chainId}/test`, { method: 'POST' })
    actionMessage.value = `${props.name}-kontot är sparat och inloggningen fungerar!`
  } catch (caughtError: unknown) {
    actionError.value = `Kontot sparades, men inloggningen misslyckades: ${getErrorMessage(caughtError, 'Okänt fel')}`
  } finally {
    emit('refresh')
    isSaving.value = false
  }
}

async function testConnection() {
  actionMessage.value = ''
  actionError.value = ''
  isTesting.value = true
  try {
    await $fetch(`/api/store-accounts/${props.chainId}/test`, { method: 'POST' })
    actionMessage.value = 'Inloggningen fungerar!'
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte verifiera anslutningen')
  } finally {
    emit('refresh')
    isTesting.value = false
  }
}

async function removeConnection() {
  if (typeof window !== 'undefined' && !window.confirm(`Ta bort kopplingen till ${props.name}?`)) return
  actionMessage.value = ''
  actionError.value = ''
  isRemoving.value = true
  try {
    await $fetch(`/api/store-accounts/${props.chainId}`, { method: 'DELETE' })
    showForm.value = false
    password.value = ''
    actionMessage.value = `${props.name}-kopplingen är borttagen`
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort kopplingen')
  } finally {
    emit('refresh')
    isRemoving.value = false
  }
}
</script>

<template>
  <UCard class="surface-card border-0">
    <div class="space-y-4">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div
            class="flex h-10 w-10 items-center justify-center rounded-lg font-bold"
            :style="{ backgroundColor: color, color: logoTextColor }"
          >
            {{ logo }}
          </div>
          <div>
            <h3 class="font-medium text-gray-900">
              {{ name }}-konto
            </h3>
            <p class="text-sm text-gray-500">
              {{ description }}
            </p>
          </div>
        </div>

        <UBadge
          :color="account ? 'emerald' : 'amber'"
          variant="soft"
        >
          {{ account ? 'Ansluten' : 'Ej ansluten' }}
        </UBadge>
      </div>

      <!-- Anslutet konto -->
      <div
        v-if="account && !showForm"
        class="space-y-3"
      >
        <div class="rounded-lg bg-gray-50 px-4 py-3">
          <p class="text-sm text-gray-700">
            Inloggad som <span class="font-medium text-gray-900">{{ account.username }}</span>
          </p>
          <p class="mt-1 text-xs text-gray-500">
            <template v-if="account.lastVerifiedAt">
              Senast verifierad: {{ formatDate(account.lastVerifiedAt) }}
            </template>
            <template v-else>
              Inte verifierad än – testa anslutningen
            </template>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            variant="outline"
            size="sm"
            :loading="isTesting"
            @click="testConnection"
          >
            Testa anslutning
          </UButton>
          <UButton
            variant="outline"
            size="sm"
            @click="openForm"
          >
            Ändra konto
          </UButton>
          <UButton
            variant="ghost"
            color="error"
            size="sm"
            :loading="isRemoving"
            @click="removeConnection"
          >
            Ta bort koppling
          </UButton>
        </div>
      </div>

      <!-- Formulär -->
      <div
        v-if="formVisible"
        class="space-y-3"
      >
        <div class="space-y-1.5">
          <label class="block text-sm font-medium text-gray-700">{{ usernameLabel }}</label>
          <UInput
            v-model="username"
            :placeholder="usernamePlaceholder"
            autocomplete="username"
            class="w-full"
          />
        </div>
        <div class="space-y-1.5">
          <label class="block text-sm font-medium text-gray-700">Lösenord</label>
          <UInput
            v-model="password"
            type="password"
            :placeholder="passwordPlaceholder"
            autocomplete="current-password"
            class="w-full"
          />
        </div>
        <div class="flex items-center gap-2">
          <UButton
            color="primary"
            :loading="isSaving"
            :disabled="!username.trim() || !password"
            @click="saveConnection"
          >
            Spara koppling
          </UButton>
          <UButton
            v-if="account"
            variant="ghost"
            @click="closeForm"
          >
            Avbryt
          </UButton>
        </div>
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

      <p class="text-xs text-gray-400">
        {{ storageNote }}
      </p>
    </div>
  </UCard>
</template>
