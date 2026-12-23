<script setup lang="ts">
interface PriceHistoryPoint {
  date: string
  price: number
  originalPrice: number | null
  pricePerKg: number | null
  pricePerLiter: number | null
  inStock: boolean
}

interface PriceHistoryResponse {
  days: number
  points: PriceHistoryPoint[]
}

const props = withDefaults(defineProps<{
  productId: string
  days?: number
}>(), {
  days: 30
})

const { data, pending, error } = useFetch<PriceHistoryResponse>(
  () => `/api/store-products/${props.productId}/price-history`,
  {
    query: { days: props.days },
    server: false
  }
)

const CHART_WIDTH = 180
const CHART_HEIGHT = 48
const CHART_PADDING = 6

const points = computed(() => data.value?.points ?? [])
const latestPoint = computed(() => points.value.at(-1))
const firstPoint = computed(() => points.value[0])
const change = computed(() => {
  if (!latestPoint.value || !firstPoint.value) return 0
  return Math.round((latestPoint.value.price - firstPoint.value.price) * 100) / 100
})
const changePercent = computed(() => {
  if (!firstPoint.value || firstPoint.value.price === 0) return 0
  return Math.round((change.value / firstPoint.value.price) * 1000) / 10
})

const geometry = computed(() => {
  const list = points.value
  if (list.length === 0) return { polyline: '', min: 0, max: 0 }
  const prices = list.map(point => point.price)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const span = max - min || 1
  const innerWidth = CHART_WIDTH - CHART_PADDING * 2
  const innerHeight = CHART_HEIGHT - CHART_PADDING * 2
  const polyline = list.map((point, index) => {
    const x = list.length > 1
      ? CHART_PADDING + (index / (list.length - 1)) * innerWidth
      : CHART_PADDING + innerWidth / 2
    const y = CHART_HEIGHT - CHART_PADDING - ((point.price - min) / span) * innerHeight
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  return { polyline, min, max }
})

function formatPrice(price: number): string {
  return `${price.toFixed(2).replace('.', ',')} kr`
}

function formatDate(date: string): string {
  const [year, month, day] = date.split('-')
  return day && month ? `${day}/${month}` : date
}
</script>

<template>
  <div class="rounded-lg bg-gray-50 p-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
        Prishistorik ({{ days }} dagar)
      </p>
      <div v-if="latestPoint" class="text-sm">
        <span class="font-semibold text-gray-900">{{ formatPrice(latestPoint.price) }}</span>
        <span
          v-if="points.length > 1"
          class="ml-2 text-xs font-medium"
          :class="change > 0 ? 'text-red-600' : change < 0 ? 'text-emerald-600' : 'text-gray-500'"
        >
          {{ change > 0 ? '+' : '' }}{{ change.toFixed(2).replace('.', ',') }} kr ({{ changePercent > 0 ? '+' : '' }}{{ changePercent }}%)
        </span>
      </div>
    </div>

    <div v-if="pending" class="py-4 text-xs text-gray-500">
      Hämtar prishistorik...
    </div>
    <div v-else-if="error" class="py-2 text-xs text-red-600">
      Kunde inte hämta prishistorik
    </div>
    <div v-else-if="points.length < 2" class="py-2 text-xs text-gray-500">
      Inte tillräckligt med historik än – priser sparas en gång per dag.
    </div>
    <div v-else class="mt-2">
      <svg
        :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
        class="h-14 w-full"
        role="img"
        aria-label="Prisutveckling"
      >
        <polyline
          :points="geometry.polyline"
          fill="none"
          stroke="#059669"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <div class="flex justify-between text-[10px] text-gray-400">
        <span>{{ formatDate(firstPoint?.date ?? '') }}</span>
        <span>Lägst {{ formatPrice(geometry.min) }} · Högst {{ formatPrice(geometry.max) }}</span>
        <span>{{ formatDate(latestPoint?.date ?? '') }}</span>
      </div>
    </div>
  </div>
</template>
