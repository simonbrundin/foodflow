<script setup lang="ts">
import { getErrorMessage } from '~/utils/errors'

interface StoreAccountSummary {
  chainId: string
  username: string
  createdAt: string
  updatedAt: string
  lastVerifiedAt: string | null
}

const { data: accounts, refresh: refreshAccounts } = await useFetch<StoreAccountSummary[]>('/api/store-accounts')

const willysAccount = computed(() =>
  accounts.value?.find(account => account.chainId === 'willys') ?? null
)

const showForm = ref(false)
const username = ref('')
const password = ref('')
const isSaving = ref(false)
const isTesting = ref(false)
const isRemoving = ref(false)
const actionMessage = ref('')
const actionError = ref('')

const formVisible = computed(() => showForm.value || !willysAccount.value)

function formatDate(value: string | null): string {
  if (!value) return ''
  return new Date(value).toLocaleString('sv-SE')
}

function openForm() {
  username.value = willysAccount.value?.username ?? ''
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
    actionError.value = 'Ange både användarnamn och lösenord'
    return
  }

  isSaving.value = true
  try {
    await $fetch('/api/store-accounts/willys', {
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
    await $fetch('/api/store-accounts/willys/test', { method: 'POST' })
    actionMessage.value = 'Willys-kontot är sparat och inloggningen fungerar!'
  } catch (caughtError: unknown) {
    actionError.value = `Kontot sparades, men inloggningen misslyckades: ${getErrorMessage(caughtError, 'Okänt fel')}`
  } finally {
    await refreshAccounts()
    isSaving.value = false
  }
}

async function testConnection() {
  actionMessage.value = ''
  actionError.value = ''
  isTesting.value = true
  try {
    await $fetch('/api/store-accounts/willys/test', { method: 'POST' })
    actionMessage.value = 'Inloggningen fungerar!'
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte verifiera anslutningen')
  } finally {
    await refreshAccounts()
    isTesting.value = false
  }
}

async function removeConnection() {
  if (typeof window !== 'undefined' && !window.confirm('Ta bort kopplingen till Willys?')) return
  actionMessage.value = ''
  actionError.value = ''
  isRemoving.value = true
  try {
    await $fetch('/api/store-accounts/willys', { method: 'DELETE' })
    showForm.value = false
    password.value = ''
    actionMessage.value = 'Willys-kopplingen är borttagen'
  } catch (caughtError: unknown) {
    actionError.value = getErrorMessage(caughtError, 'Kunde inte ta bort kopplingen')
  } finally {
    await refreshAccounts()
    isRemoving.value = false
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
        Anslutningar
      </h1>
      <p class="mt-1 text-sm text-gray-500">
        Koppla ditt eget butikskonto så att varukorgen fylls i din butik
      </p>
    </div>

    <UCard class="surface-card border-0">
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 items-center justify-center rounded-lg font-bold text-gray-900"
              style="background-color: #FFD600"
            >
              W
            </div>
            <div>
              <h3 class="font-medium text-gray-900">
                Willys-konto
              </h3>
              <p class="text-sm text-gray-500">
                Används när du lägger inköpslistan i din Willys-varukorg
              </p>
            </div>
          </div>

          <UBadge
            :color="willysAccount ? 'emerald' : 'amber'"
            variant="soft"
          >
            {{ willysAccount ? 'Ansluten' : 'Ej ansluten' }}
          </UBadge>
        </div>

        <!-- Anslutet konto -->
        <div
          v-if="willysAccount && !showForm"
          class="space-y-3"
        >
          <div class="rounded-lg bg-gray-50 px-4 py-3">
            <p class="text-sm text-gray-700">
              Inloggad som <span class="font-medium text-gray-900">{{ willysAccount.username }}</span>
            </p>
            <p class="mt-1 text-xs text-gray-500">
              <template v-if="willysAccount.lastVerifiedAt">
                Senast verifierad: {{ formatDate(willysAccount.lastVerifiedAt) }}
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
            <label class="block text-sm font-medium text-gray-700">Användarnamn</label>
            <UInput
              v-model="username"
              placeholder="E-postadress eller telefonnummer"
              autocomplete="username"
              class="w-full"
            />
          </div>
          <div class="space-y-1.5">
            <label class="block text-sm font-medium text-gray-700">Lösenord</label>
            <UInput
              v-model="password"
              type="password"
              placeholder="Ditt Willys-lösenord"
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
              v-if="willysAccount"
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
          Uppgifterna lagras krypterat och används bara för att logga in på willys.se åt dig när du fyller din varukorg.
        </p>
      </div>
    </UCard>
  </div>
</template>
