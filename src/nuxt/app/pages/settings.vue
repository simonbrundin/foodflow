<script setup lang="ts">
const route = useRoute()
const { data: me } = await useFetch<{ isAdmin: boolean }>('/api/auth/me')

const tabs = computed(() => {
  const items = [
    { label: 'Allmänt', to: '/settings', icon: 'i-lucide-settings' },
    { label: 'Butiker', to: '/settings/stores', icon: 'i-lucide-store' },
    { label: 'Anslutningar', to: '/settings/connections', icon: 'i-lucide-plug' },
    { label: 'Mappningar', to: '/settings/mappings', icon: 'i-lucide-link' },
    { label: 'Skannrar', to: '/settings/scanners', icon: 'i-lucide-scan-barcode' }
  ]
  if (me.value?.isAdmin) {
    items.push({ label: 'Ingredienser', to: '/settings/ingredients', icon: 'i-lucide-carrot' })
  }
  return items
})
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

    <!-- Flikarna ligger här så att de finns kvar på alla inställningssidor -->
    <div class="flex gap-1 overflow-x-auto border-b border-gray-200">
      <NuxtLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="flex shrink-0 items-center gap-2 whitespace-nowrap px-4 py-3 text-sm font-medium transition-colors"
        :class="[
          route.path === tab.to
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

    <NuxtPage />
  </div>
</template>
