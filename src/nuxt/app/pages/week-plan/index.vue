<script setup lang="ts">
import type { Recipe, Store, StoreProduct, WeekPlan, WeekPlanRecipe } from '~/types'
import draggable from 'vuedraggable'
import { allUnmappedIngredientsSelected, estimateSelectedProductsPrice } from '#shared/utils/cart-selection'
import { getIsoWeek, isSameLocalDate, shiftIsoWeek, startOfLocalDay } from '#shared/utils/iso-week'
import { resolveDefaultStoreId } from '#shared/utils/default-store'
import {
  filterRecipesForOrderWindow,
  getDefaultOrderStartDay
} from '#shared/utils/order-window'
import { roundPrice } from '#shared/utils/pricing'
import { getBucketRecipes, moveWeekPlanRecipe } from '#shared/utils/week-plan-order'
import {
  getAvailableLeftoverPools,
  getDefaultLeftoverTarget,
  getRemainingLeftoverPortions,
  getReservedLeftoverPortions,
  isLeftoverRecipe
} from '#shared/utils/week-plan-leftovers'

interface RollingWeekPlan extends WeekPlan {
  planStartDate: string
  planEndDate: string
  today: string
}

interface CartIngredientBase {
  ingredientTypeId: string
  ingredientTypeName: string
  amount: number
  unit: string
  notes?: string
  sources: Array<{ recipeId: string, amount: number }>
}

interface MappedCartIngredient extends CartIngredientBase {
  storeProductId: string
  storeProductName: string
  brand?: string
  price: number
  totalPrice: number
}

interface UnmappedCartIngredient extends CartIngredientBase {
  category: string
}

interface CartSummary {
  storeId: string
  storeName: string
  totalMapped: number
  totalUnmapped: number
  estimatedPrice: number
  weekPlanId: string
  weekPlanName: string
}

interface GeneratedCartResult {
  success: boolean
  mappedIngredients: MappedCartIngredient[]
  unmappedIngredients: UnmappedCartIngredient[]
  summary: CartSummary
}

interface ProductSelection {
  ingredient: UnmappedCartIngredient
  products: StoreProduct[]
  selectedProduct: StoreProduct | null
}

interface RecipeDragChange {
  added?: { element: WeekPlanRecipe, newIndex: number }
  moved?: { element?: WeekPlanRecipe, oldIndex: number, newIndex: number }
}

const initialIsoWeek = getIsoWeek(new Date())
const selectedIsoWeek = ref({ ...initialIsoWeek })
const { data: weekPlan, refresh: refreshWeekPlan, pending: weekPlanPending } = await useFetch<RollingWeekPlan>(
  () => `/api/week-plan/week/${selectedIsoWeek.value.year}/${selectedIsoWeek.value.week}`
)
const { data: allRecipes } = await useFetch<Recipe[]>('/api/recipes')
const { data: stores } = await useFetch<Store[]>('/api/stores')
const { data: settings } = await useFetch<Record<string, { value: string, masked: boolean }>>('/api/settings')

const showCartGenerator = ref(false)
const selectedDay = ref<number>(0)
const selectedStoreId = ref('')
const isGeneratingCart = ref(false)
const cartResult = ref<GeneratedCartResult | null>(null)

// Cart generation state
const mappedIngredients = ref<MappedCartIngredient[]>([])
const unmappedIngredients = ref<UnmappedCartIngredient[]>([])
const summary = ref<CartSummary | null>(null)
const selectedProducts = ref<Record<string, ProductSelection>>({})
const isSavingCart = ref(false)

// Modal state for adding recipe
const showAddModal = ref(false)
const selectedRecipeForAdd = ref<Recipe | null>(null)
const recipeSearch = ref('')
const addForm = ref({
  recipe: null as Recipe | null,
  mealType: 'dinner' as 'lunch' | 'dinner',
  eaten: 4,
  leftoverPortions: 0,
  planLeftovers: true,
  leftoverDay: 0,
  leftoverMeal: 'lunch' as 'lunch' | 'dinner',
  person: ''
})

interface RememberedAddDefaults {
  eaten: number
  leftoverPortions: number
}

const ADD_DEFAULTS_KEY = 'foodflow:week-plan:add-defaults'

function loadRememberedAddDefaults(): RememberedAddDefaults | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(ADD_DEFAULTS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RememberedAddDefaults>
    const eaten = Math.max(0, Math.floor(Number(parsed.eaten) || 0))
    const leftoverPortions = Math.max(0, Math.floor(Number(parsed.leftoverPortions) || 0))
    if (eaten + leftoverPortions < 1) return null
    return { eaten, leftoverPortions }
  } catch {
    return null
  }
}

function rememberAddDefaults(defaults: RememberedAddDefaults) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ADD_DEFAULTS_KEY, JSON.stringify(defaults))
  } catch {
    // ignorera t.ex. blockerad lagring
  }
}

const totalAddServings = computed(() => {
  const eaten = Math.max(0, Math.floor(Number(addForm.value.eaten) || 0))
  const leftover = Math.max(0, Math.floor(Number(addForm.value.leftoverPortions) || 0))
  return eaten + leftover
})

const canConfirmAdd = computed(() => {
  if (selectedLeftoverForAdd.value) return Number(addLeftoverPortions.value) > 0
  if (selectedRecipeForAdd.value) return totalAddServings.value > 0
  return false
})
const selectedLeftoverForAdd = ref<{ source: WeekPlanRecipe, remaining: number } | null>(null)
const addLeftoverPortions = ref(1)
const pageError = ref('')

// Leftover planning modal
const showLeftoverModal = ref(false)
const leftoverSource = ref<WeekPlanRecipe | null>(null)
const leftoverError = ref('')
const leftoverForm = ref({
  servings: 4,
  eaten: 4,
  planDay: 0,
  planMeal: 'lunch' as 'lunch' | 'dinner',
  planPortions: 0
})

const filteredRecipesForAdd = computed(() => {
  const query = recipeSearch.value.trim().toLowerCase()
  const recipes = allRecipes.value ?? []
  if (!query) return recipes

  return recipes.filter(recipe =>
    recipe.title.toLowerCase().includes(query)
    || recipe.tags?.some(tag => tag.toLowerCase().includes(query))
  )
})

// Veckoplanen är mån–sön och knuten till ISO-veckan (7 dagar, inte rullande 9)
const days = computed(() => {
  if (!weekPlan.value?.planStartDate) return []
  const start = new Date(weekPlan.value.planStartDate)
  const today = new Date(weekPlan.value.today)
  const todayStart = startOfLocalDay(today)
  const tomorrow = new Date(todayStart)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start)
    date.setDate(date.getDate() + i)
    const dayStart = startOfLocalDay(date)
    return {
      index: i,
      date,
      dayName: date.toLocaleDateString('sv-SE', { weekday: 'short' }),
      dayNum: date.getDate(),
      month: date.toLocaleDateString('sv-SE', { month: 'short' }),
      isToday: isSameLocalDate(date, today),
      isTomorrow: isSameLocalDate(date, tomorrow),
      isPast: dayStart.getTime() < todayStart.getTime()
    }
  })
})

const weekRangeLabel = computed(() => {
  if (!weekPlan.value?.planStartDate || !weekPlan.value?.planEndDate) return ''
  const format = (value: string) => new Date(value).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })
  return `${format(weekPlan.value.planStartDate)} – ${format(weekPlan.value.planEndDate)}`
})

// Inköpslistans fönster: från valfri dag till veckans slut så att man kan
// beställa vilken veckodag som helst utan att handla för redan lagade dagar.
const orderStartDay = ref(0)

const defaultOrderStartDay = computed(() => {
  if (!weekPlan.value?.planStartDate) return 0
  return getDefaultOrderStartDay({
    planStartDate: weekPlan.value.planStartDate,
    today: weekPlan.value.today
  })
})

const nonLeftoverRecipes = computed(() =>
  (weekPlan.value?.recipes ?? []).filter(recipe => !isLeftoverRecipe(recipe))
)

const defaultWindowRecipes = computed(() =>
  filterRecipesForOrderWindow(nonLeftoverRecipes.value, defaultOrderStartDay.value)
)

const orderWindowRecipes = computed(() =>
  filterRecipesForOrderWindow(nonLeftoverRecipes.value, orderStartDay.value)
)

const orderWindowPortions = computed(() =>
  orderWindowRecipes.value.reduce((sum, recipe) => sum + Number(recipe.servings || 0), 0)
)

function describeOrderStart(dayIndex: number): string {
  const day = days.value.find(entry => entry.index === dayIndex)
  if (!day) return ''
  if (day.isToday) return 'från idag'
  if (day.isTomorrow) return 'från imorgon'
  if (dayIndex === 0 || day.isPast) return 'hela veckan'
  return `från ${formatDayName(day.dayName).toLowerCase()}`
}

const heroWindowLabel = computed(() => describeOrderStart(defaultOrderStartDay.value))
const orderWindowLabel = computed(() => describeOrderStart(orderStartDay.value))

const orderStartOptions = computed(() =>
  days.value.map(day => ({
    value: day.index,
    label: day.index === 0
      ? `Hela veckan – från ${formatDayName(day.dayName).toLowerCase()} ${day.dayNum}`
      : `Från ${formatDayName(day.dayName).toLowerCase()} ${day.dayNum} ${day.month}`
  }))
)


function getRecipesForDayAndMeal(dayIndex: number, mealType: string): WeekPlanRecipe[] {
  if (!weekPlan.value?.recipes) return []
  return getBucketRecipes(weekPlan.value.recipes, dayIndex, mealType)
}

function getErrorMessage(error: unknown, fallback: string): string {
  const err = error as { data?: { message?: string }, message?: string }
  return err?.data?.message || err?.message || fallback
}

function formatDayName(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function getMealLabel(mealType?: string): string {
  if (mealType === 'lunch') return 'lunch'
  if (mealType === 'dinner') return 'middag'
  return ''
}

function getDayLabel(dayOfWeek?: number): string {
  if (dayOfWeek === undefined) return 'oplanerad dag'
  return days.value.find(day => day.index === dayOfWeek)?.dayName ?? `dag ${dayOfWeek + 1}`
}

function getLeftoverSource(recipe: WeekPlanRecipe): WeekPlanRecipe | undefined {
  if (!recipe.leftoverSourceId) return undefined
  return weekPlan.value?.recipes.find(entry => entry.id === recipe.leftoverSourceId)
}

function getLeftoverSourceLabel(recipe: WeekPlanRecipe): string {
  const source = getLeftoverSource(recipe)
  if (!source) return 'rester'
  const day = getDayLabel(source.dayOfWeek)
  const meal = getMealLabel(source.mealType)
  return `från ${day}${meal ? ' ' + meal : ''}`.trim()
}

function getMealSourceLabel(recipe: WeekPlanRecipe): string {
  const day = formatDayName(getDayLabel(recipe.dayOfWeek))
  const meal = getMealLabel(recipe.mealType)
  return meal ? `${day} ${meal}` : day
}

function getRemainingForRecipe(recipe: WeekPlanRecipe): number {
  return getRemainingLeftoverPortions(weekPlan.value?.recipes ?? [], recipe.id)
}

function getLeftoverAvailableForEntry(recipe: WeekPlanRecipe): number {
  const recipes = weekPlan.value?.recipes ?? []
  const source = getLeftoverSource(recipe)
  if (!source) return 100
  const setAside = Number(source.leftoverPortions ?? 0)
  const reservedByOthers = getReservedLeftoverPortions(recipes, source.id, recipe.id)
  return Math.max(0, setAside - reservedByOthers)
}

const leftoverPools = computed(() => getAvailableLeftoverPools(weekPlan.value?.recipes ?? []))
const leftoverPoolsForDay = computed(() =>
  leftoverPools.value.filter(pool =>
    pool.source.dayOfWeek === undefined || pool.source.dayOfWeek <= selectedDay.value
  )
)
const plannedLeftoverMeals = computed(() =>
  (weekPlan.value?.recipes ?? []).filter(isLeftoverRecipe).length
)
const totalLeftoverPortions = computed(() =>
  (weekPlan.value?.recipes ?? [])
    .filter(recipe => !isLeftoverRecipe(recipe))
    .reduce((sum, recipe) => sum + Number(recipe.leftoverPortions ?? 0), 0)
)

const leftoverExistingReserved = computed(() => {
  if (!leftoverSource.value) return 0
  return getReservedLeftoverPortions(weekPlan.value?.recipes ?? [], leftoverSource.value.id)
})
const leftoverComputedRester = computed(() =>
  Math.max(0, leftoverForm.value.servings - leftoverForm.value.eaten)
)
const leftoverMaxEaten = computed(() =>
  Math.max(0, leftoverForm.value.servings - leftoverExistingReserved.value)
)
const leftoverNewRemaining = computed(() =>
  Math.max(0, leftoverComputedRester.value - leftoverExistingReserved.value)
)

watch(leftoverNewRemaining, (next, previous) => {
  const current = leftoverForm.value.planPortions
  if (next <= 0) {
    leftoverForm.value.planPortions = 0
  } else if (current <= 0 || current > next || current === previous) {
    leftoverForm.value.planPortions = next
  }
})

function openLeftoverModal(recipe: WeekPlanRecipe) {
  const recipes = weekPlan.value?.recipes ?? []
  const reserved = getReservedLeftoverPortions(recipes, recipe.id)
  const servings = Number(recipe.servings)
  const setAside = Math.max(0, Number(recipe.leftoverPortions ?? 0))
  leftoverSource.value = recipe
  leftoverError.value = ''
  const target = getDefaultLeftoverTarget(recipe.dayOfWeek, recipe.mealType)
  leftoverForm.value = {
    servings,
    eaten: Math.max(0, servings - setAside),
    planDay: target.dayOfWeek,
    planMeal: target.mealType,
    planPortions: Math.max(0, setAside - reserved)
  }
  showLeftoverModal.value = true
}

async function saveLeftovers(includePlanning: boolean) {
  const source = leftoverSource.value
  if (!source || !weekPlan.value) return
  const reserved = leftoverExistingReserved.value
  const rester = leftoverComputedRester.value
  if (rester < reserved) {
    leftoverError.value = `Det finns redan ${reserved} portioner planerade rester - ät färre portioner eller ta bort rester först`
    return
  }

  leftoverError.value = ''
  try {
    await $fetch(`/api/week-plan/recipes/${source.id}`, {
      method: 'PUT',
      body: {
        servings: Number(leftoverForm.value.servings),
        leftoverPortions: rester
      }
    })

    const planPortions = Math.min(Number(leftoverForm.value.planPortions), leftoverNewRemaining.value)
    if (includePlanning && planPortions > 0) {
      await $fetch('/api/week-plan/recipes', {
        method: 'POST',
        body: {
          weekPlanId: weekPlan.value.id,
          leftoverSourceId: source.id,
          dayOfWeek: Number(leftoverForm.value.planDay),
          mealType: leftoverForm.value.planMeal,
          servings: planPortions
        }
      })
    }

    await refreshWeekPlan()
    showLeftoverModal.value = false
  } catch (error) {
    leftoverError.value = getErrorMessage(error, 'Kunde inte spara rester')
  }
}

function openAddForm(dayIndex: number, mealType: 'lunch' | 'dinner') {
  selectedDay.value = dayIndex
  selectedRecipeForAdd.value = null
  selectedLeftoverForAdd.value = null
  recipeSearch.value = ''
  pageError.value = ''
  const remembered = loadRememberedAddDefaults()
  const target = getDefaultLeftoverTarget(dayIndex, mealType)
  addForm.value = {
    recipe: null,
    mealType,
    eaten: remembered?.eaten ?? 4,
    leftoverPortions: remembered?.leftoverPortions ?? 0,
    planLeftovers: true,
    leftoverDay: target.dayOfWeek,
    leftoverMeal: target.mealType,
    person: ''
  }
  showAddModal.value = true
}

async function addRecipeToWeek(recipe: Recipe) {
  if (!weekPlan.value) return

  const eaten = Math.max(0, Math.floor(Number(addForm.value.eaten) || 0))
  const leftoverPortions = Math.max(0, Math.floor(Number(addForm.value.leftoverPortions) || 0))
  const servings = eaten + leftoverPortions
  if (servings < 1) {
    pageError.value = 'Ange minst en portion'
    return
  }

  try {
    const created = await $fetch<{ id: string }>('/api/week-plan/recipes', {
      method: 'POST',
      body: {
        weekPlanId: weekPlan.value.id,
        recipeId: recipe.id,
        servings,
        leftoverPortions,
        dayOfWeek: selectedDay.value,
        mealType: addForm.value.mealType,
        person: addForm.value.person || null
      }
    })

    if (leftoverPortions > 0 && addForm.value.planLeftovers) {
      await $fetch('/api/week-plan/recipes', {
        method: 'POST',
        body: {
          weekPlanId: weekPlan.value.id,
          leftoverSourceId: created.id,
          dayOfWeek: Number(addForm.value.leftoverDay),
          mealType: addForm.value.leftoverMeal,
          person: addForm.value.person || null,
          servings: leftoverPortions
        }
      })
    }

    rememberAddDefaults({ eaten, leftoverPortions })
    await refreshWeekPlan()
    showAddModal.value = false
  } catch (error) {
    pageError.value = getErrorMessage(error, 'Kunde inte lägga till recept')
  }
}

async function addLeftoverToWeek() {
  if (!weekPlan.value || !selectedLeftoverForAdd.value) return

  try {
    await $fetch('/api/week-plan/recipes', {
      method: 'POST',
      body: {
        weekPlanId: weekPlan.value.id,
        leftoverSourceId: selectedLeftoverForAdd.value.source.id,
        dayOfWeek: selectedDay.value,
        mealType: addForm.value.mealType,
        person: addForm.value.person || null,
        servings: addLeftoverPortions.value
      }
    })
    await refreshWeekPlan()
    showAddModal.value = false
  } catch (error) {
    pageError.value = getErrorMessage(error, 'Kunde inte lägga till rester')
  }
}

function selectLeftoverForAdd(pool: { source: WeekPlanRecipe, remaining: number }) {
  selectedRecipeForAdd.value = null
  selectedLeftoverForAdd.value = pool
  addLeftoverPortions.value = pool.remaining
}

function confirmAdd() {
  if (selectedLeftoverForAdd.value) {
    return addLeftoverToWeek()
  }
  if (selectedRecipeForAdd.value) {
    return addRecipeToWeek(selectedRecipeForAdd.value)
  }
}

function openRecipeFromCard(recipe: WeekPlanRecipe, event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, .drag-handle')) return
  navigateTo(`/recipes/${recipe.recipeId}`)
}

async function removeRecipe(weekPlanRecipeId: string) {
  try {
    await $fetch(`/api/week-plan/recipes/${weekPlanRecipeId}`, {
      method: 'DELETE'
    })
    await refreshWeekPlan()
  } catch (error) {
    pageError.value = getErrorMessage(error, 'Kunde inte ta bort receptet')
  }
}

async function updateServings(recipe: WeekPlanRecipe, delta: number) {
  const nextServings = Math.min(100, Math.max(1, recipe.servings + delta))
  if (nextServings === recipe.servings) return

  try {
    await $fetch(`/api/week-plan/recipes/${recipe.id}`, {
      method: 'PUT',
      body: { servings: nextServings }
    })
    pageError.value = ''
    await refreshWeekPlan()
  } catch (error) {
    pageError.value = getErrorMessage(error, 'Kunde inte ändra portioner')
  }
}

async function onRecipeDragChange(change: RecipeDragChange, dayIndex: number, mealType: string) {
  if (!weekPlan.value) return

  let recipeId: string | undefined
  let position: number | undefined

  if (change.added) {
    recipeId = change.added.element.id
    position = change.added.newIndex
  } else if (change.moved) {
    recipeId = change.moved.element?.id
      ?? getRecipesForDayAndMeal(dayIndex, mealType)[change.moved.oldIndex]?.id
    position = change.moved.newIndex
  }

  if (!recipeId || position === undefined) return

  const updatedRecipes = moveWeekPlanRecipe(weekPlan.value.recipes, recipeId, {
    dayOfWeek: dayIndex,
    mealType,
    position
  })
  weekPlan.value = { ...weekPlan.value, recipes: updatedRecipes }

  try {
    await $fetch(`/api/week-plan/recipes/${recipeId}`, {
      method: 'PUT',
      body: { dayOfWeek: dayIndex, mealType, position }
    })
    await refreshWeekPlan()
  } catch (error) {
    console.error('Failed to move recipe:', error)
    await refreshWeekPlan()
  }
}

const isCurrentWeek = computed(() =>
  selectedIsoWeek.value.week === initialIsoWeek.week
  && selectedIsoWeek.value.year === initialIsoWeek.year
)

function goToWeek(offset: number) {
  selectedIsoWeek.value = shiftIsoWeek(selectedIsoWeek.value.year, selectedIsoWeek.value.week, offset)
}

function goToCurrentWeek() {
  selectedIsoWeek.value = getIsoWeek(new Date())
}

const isCopyingWeek = ref(false)

async function copyWeek() {
  if (!weekPlan.value || isCopyingWeek.value) return
  const target = shiftIsoWeek(weekPlan.value.year, weekPlan.value.weekNumber, 1)
  const confirmed = typeof window === 'undefined' || window.confirm(
    `Kopiera veckans recept till vecka ${target.week}, ${target.year}?`
  )
  if (!confirmed) return

  isCopyingWeek.value = true
  try {
    await $fetch(`/api/week-plan/${weekPlan.value.id}/copy`, {
      method: 'POST',
      body: { targetYear: target.year, targetWeek: target.week }
    })
    selectedIsoWeek.value = target
  } catch (error) {
    console.error('Failed to copy week:', error)
  } finally {
    isCopyingWeek.value = false
  }
}

async function deleteWeek() {
  if (!weekPlan.value) return
  const confirmed = typeof window === 'undefined' || window.confirm(
    `Radera vecka ${weekPlan.value.weekNumber}, ${weekPlan.value.year} och alla dess recept?`
  )
  if (!confirmed) return

  try {
    await $fetch(`/api/week-plan/${weekPlan.value.id}`, {
      method: 'DELETE'
    })
    await refreshWeekPlan()
  } catch (error) {
    console.error('Failed to delete week:', error)
  }
}

function resetCartPreview() {
  cartResult.value = null
  mappedIngredients.value = []
  unmappedIngredients.value = []
  summary.value = null
  selectedProducts.value = {}
}

async function openCartGenerator() {
  if (!stores?.value?.length) return
  selectedStoreId.value = resolveDefaultStoreId(
    stores.value || [],
    settings.value?.default_store_id?.value
  )
  orderStartDay.value = defaultOrderStartDay.value
  resetCartPreview()
  showCartGenerator.value = true
}

async function generateCart() {
  if (!weekPlan.value || !selectedStoreId.value) return

  isGeneratingCart.value = true
  try {
    const result = await $fetch<GeneratedCartResult>('/api/cart/generate', {
      method: 'POST',
      body: {
        weekPlanId: weekPlan.value.id,
        storeId: selectedStoreId.value,
        fromDayOfWeek: orderStartDay.value
      }
    })

    cartResult.value = result
    mappedIngredients.value = result.mappedIngredients || []
    unmappedIngredients.value = result.unmappedIngredients || []
    summary.value = result.summary
  } catch (error) {
    console.error('Failed to generate cart:', error)
  } finally {
    isGeneratingCart.value = false
  }
}

async function searchProductForIngredient(ingredient: UnmappedCartIngredient): Promise<StoreProduct[]> {
  if (!selectedStoreId.value) return []

  try {
    const results = await $fetch<StoreProduct[]>('/api/stores/search', {
      method: 'POST',
      body: {
        storeId: selectedStoreId.value,
        searchQuery: ingredient.ingredientTypeName
      }
    })
    return results
  } catch (error) {
    console.error('Search failed:', error)
    return []
  }
}

async function addMappedProduct(ingredient: UnmappedCartIngredient) {
  const products = await searchProductForIngredient(ingredient)
  selectedProducts.value[ingredient.ingredientTypeId] = {
    ingredient,
    products,
    selectedProduct: null
  }
}

function selectProductForIngredient(ingredient: UnmappedCartIngredient, product: StoreProduct) {
  const selection = selectedProducts.value[ingredient.ingredientTypeId]
  if (!selection) return
  selection.selectedProduct = product
}

async function saveCart() {
  if (!weekPlan.value || !selectedStoreId.value) return

  isSavingCart.value = true
  try {
    const cart = await $fetch<{ id: string }>('/api/cart', {
      method: 'POST',
      body: {
        weekPlanId: weekPlan.value.id,
        storeId: selectedStoreId.value
      }
    })

    for (const ing of mappedIngredients.value) {
      await $fetch('/api/cart/add-item', {
        method: 'POST',
        body: {
          cartId: cart.id,
          ingredientTypeId: ing.ingredientTypeId,
          storeId: selectedStoreId.value,
          storeProductId: ing.storeProductId,
          quantity: ing.amount,
          unit: ing.unit
        }
      })
    }

    for (const [ingredientTypeId, state] of Object.entries(selectedProducts.value)) {
      if (state.selectedProduct) {
        const ingredient = unmappedIngredients.value.find(i => i.ingredientTypeId === ingredientTypeId)
        if (ingredient) {
          await $fetch('/api/cart/add-item', {
            method: 'POST',
            body: {
              cartId: cart.id,
              ingredientTypeId,
              storeId: selectedStoreId.value,
              storeProductId: state.selectedProduct.id,
              quantity: ingredient.amount,
              unit: ingredient.unit
            }
          })
        }
      }
    }

    await $fetch(`/api/cart/${cart.id}/aggregate`, {
      method: 'POST'
    })

    showCartGenerator.value = false
    navigateTo('/cart')
  } catch (error) {
    console.error('Failed to save cart:', error)
  } finally {
    isSavingCart.value = false
  }
}

const totalRecipes = computed(() => weekPlan.value?.recipes?.length || 0)
const allIngredientsMapped = computed(() =>
  allUnmappedIngredientsSelected(unmappedIngredients.value, selectedProducts.value)
)
const totalEstimatedPrice = computed(() =>
  roundPrice((summary.value?.estimatedPrice ?? 0)
    + estimateSelectedProductsPrice(unmappedIngredients.value, selectedProducts.value, selectedStoreId.value))
)

function formatPrice(price: number): string {
  return (price || 0).toFixed(2) + ' kr'
}

const mealTypes = [
  { value: 'lunch', label: 'Lunch', icon: 'i-lucide-sun', color: 'amber' },
  { value: 'dinner', label: 'Middag', icon: 'i-lucide-moon', color: 'indigo' }
]

const daySelectOptions = computed(() =>
  days.value.map(day => ({
    label: `${formatDayName(day.dayName)} ${day.dayNum} ${day.month}`,
    value: day.index
  }))
)

const mealSelectOptions = computed(() =>
  mealTypes.map(meal => ({ label: meal.label, value: meal.value }))
)

function selectRecipeForAdd(recipe: Recipe) {
  selectedLeftoverForAdd.value = null
  selectedRecipeForAdd.value = recipe
  addForm.value.recipe = recipe
  if (!loadRememberedAddDefaults()) {
    addForm.value.eaten = recipe.servings
  }
}
</script>

<template>
  <div class="page-shell space-y-7">
    <!-- Header -->
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p class="text-xs font-bold uppercase tracking-[0.18em] text-emerald-500">
          Planera måltider
        </p>
        <div class="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h1 class="text-3xl font-extrabold tracking-tight text-gray-950">
            {{ weekPlan?.weekNumber ? `Vecka ${weekPlan.weekNumber}` : 'Veckoplanering' }}
          </h1>
          <span
            v-if="weekPlan?.year"
            class="text-base font-semibold text-slate-400"
          >{{ weekPlan.year }}</span>
          <span
            v-if="weekRangeLabel"
            class="text-sm text-slate-500"
          >· {{ weekRangeLabel }}</span>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="week-nav">
          <button
            type="button"
            class="week-nav-button"
            aria-label="Föregående vecka"
            @click="goToWeek(-1)"
          >
            <UIcon
              name="i-lucide-chevron-left"
              class="h-4 w-4"
            />
          </button>
          <button
            v-if="!isCurrentWeek"
            type="button"
            class="week-nav-today"
            @click="goToCurrentWeek"
          >
            Denna vecka
          </button>
          <button
            type="button"
            class="week-nav-button"
            aria-label="Nästa vecka"
            @click="goToWeek(1)"
          >
            <UIcon
              name="i-lucide-chevron-right"
              class="h-4 w-4"
            />
          </button>
        </div>
        <UButton
          variant="outline"
          size="sm"
          icon="i-lucide-copy"
          :disabled="totalRecipes === 0 || isCopyingWeek"
          :loading="isCopyingWeek"
          @click="copyWeek"
        >
          Kopiera
        </UButton>
        <UButton
          variant="ghost"
          size="sm"
          color="error"
          icon="i-lucide-trash-2"
          @click="deleteWeek"
        >
          Radera
        </UButton>
      </div>
    </div>

    <div
      v-if="pageError"
      class="flex items-center justify-between gap-3 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200"
    >
      <span class="flex items-center gap-2">
        <UIcon
          name="i-lucide-alert-circle"
          class="h-4 w-4 shrink-0"
        />
        {{ pageError }}
      </span>
      <button
        type="button"
        class="shrink-0 text-red-300 hover:text-red-100"
        aria-label="Stäng felmeddelande"
        @click="pageError = ''"
      >
        <UIcon
          name="i-lucide-x"
          class="h-4 w-4"
        />
      </button>
    </div>

    <!-- Sammanfattning -->
    <div class="week-hero">
      <div class="week-hero-stats">
        <div class="week-stat">
          <span class="week-stat-icon week-stat-icon-emerald">
            <UIcon
              name="i-lucide-utensils"
              class="h-4 w-4"
            />
          </span>
          <div>
            <p class="week-stat-value">
              {{ totalRecipes }}
            </p>
            <p class="week-stat-label">
              Måltider planerade
            </p>
          </div>
        </div>
        <div class="week-stat">
          <span class="week-stat-icon week-stat-icon-amber">
            <UIcon
              name="i-lucide-recycle"
              class="h-4 w-4"
            />
          </span>
          <div>
            <p class="week-stat-value week-stat-value-amber">
              {{ plannedLeftoverMeals }}
            </p>
            <p class="week-stat-label">
              Rester planerade
              <span v-if="totalLeftoverPortions > 0">· {{ totalLeftoverPortions }} port.</span>
            </p>
          </div>
        </div>
        <div class="week-stat">
          <span class="week-stat-icon week-stat-icon-indigo">
            <UIcon
              name="i-lucide-shopping-basket"
              class="h-4 w-4"
            />
          </span>
          <div>
            <p class="week-stat-value">
              {{ defaultWindowRecipes.length }}
            </p>
            <p class="week-stat-label">
              Att handla för
              <span class="text-slate-500">· {{ heroWindowLabel }}</span>
            </p>
          </div>
        </div>
      </div>
      <div class="week-hero-action">
        <UButton
          color="primary"
          size="lg"
          class="rounded-xl"
          :disabled="totalRecipes === 0"
          @click="openCartGenerator"
        >
          <UIcon
            name="i-lucide-shopping-cart"
            class="mr-2 h-4 w-4"
          />
          Skapa inköpslista
        </UButton>
        <p class="mt-2 text-center text-xs text-slate-500">
          {{ defaultWindowRecipes.length }} måltider · {{ heroWindowLabel }}
        </p>
      </div>
    </div>

    <!-- Veckoschema -->
    <div
      class="week-board grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7"
      :class="weekPlanPending ? 'opacity-60' : ''"
    >
      <div
        v-for="day in days"
        :key="day.index"
        class="week-day"
        :class="{ 'week-day-today': day.isToday, 'week-day-past': day.isPast }"
      >
        <!-- Day Header -->
        <div class="week-day-header">
          <div class="flex items-center gap-2">
            <span
              class="week-day-number"
              :class="{ 'week-day-number-today': day.isToday }"
            >
              {{ day.dayNum }}
            </span>
            <div class="leading-tight">
              <p
                class="text-sm font-bold tracking-tight"
                :class="day.isToday ? 'text-emerald-200' : day.isPast ? 'text-slate-400' : 'text-slate-100'"
              >
                {{ formatDayName(day.dayName) }}
              </p>
              <p class="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                {{ day.month }}
              </p>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <span
              v-if="day.isToday"
              class="today-pill"
            >Idag</span>
            <span
              v-else-if="day.isTomorrow"
              class="tomorrow-pill"
            >Imorgon</span>
            <span
              v-else-if="day.isPast"
              class="past-pill"
            >Passerad</span>
          </div>
        </div>

        <!-- Meal Types -->
        <div class="week-day-body">
          <div
            v-for="meal in mealTypes"
            :key="meal.value"
            class="week-meal-section"
          >
            <!-- Meal Header -->
            <div class="mb-2 flex items-center justify-between">
              <div class="flex items-center gap-1.5">
                <UIcon
                  :name="meal.icon"
                  class="h-3.5 w-3.5"
                  :class="meal.color === 'amber' ? 'text-amber-300/75' : 'text-indigo-300/75'"
                />
                <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{{ meal.label }}</span>
              </div>
              <span
                v-if="getRecipesForDayAndMeal(day.index, meal.value).length > 0"
                class="meal-count"
                :class="meal.color === 'amber' ? 'meal-count-lunch' : 'meal-count-dinner'"
              >
                {{ getRecipesForDayAndMeal(day.index, meal.value).length }}
              </span>
            </div>

            <!-- Recipes -->
            <div class="space-y-2">
              <draggable
                :model-value="getRecipesForDayAndMeal(day.index, meal.value)"
                item-key="id"
                group="week-plan-recipes"
                handle=".drag-handle"
                ghost-class="opacity-50"
                animation="150"
                class="space-y-2"
                @change="onRecipeDragChange($event, day.index, meal.value)"
              >
                <template #item="{ element: recipe }">
                  <div
                    class="week-recipe-card group cursor-pointer"
                    :class="{ 'week-leftover-card': isLeftoverRecipe(recipe) }"
                    @click="openRecipeFromCard(recipe, $event)"
                  >
                    <div class="flex gap-1.5">
                      <div class="drag-handle flex cursor-grab items-center text-slate-600 hover:text-slate-300">
                        <UIcon
                          name="i-lucide-grip-vertical"
                          class="h-3.5 w-3.5"
                        />
                      </div>
                      <NuxtLink
                        v-if="recipe.recipeImageUrl"
                        :to="`/recipes/${recipe.recipeId}`"
                        class="shrink-0"
                        tabindex="-1"
                        :aria-label="`Öppna ${recipe.recipeName}`"
                      >
                        <img
                          :src="recipe.recipeImageUrl"
                          class="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                        >
                      </NuxtLink>
                      <div class="min-w-0 flex-1">
                        <div class="flex items-start justify-between gap-1">
                          <NuxtLink
                            :to="`/recipes/${recipe.recipeId}`"
                            class="min-w-0 truncate text-[13px] font-semibold leading-snug text-slate-100 transition-colors hover:text-emerald-300 hover:underline"
                            :title="`Öppna ${recipe.recipeName}`"
                          >
                            {{ recipe.recipeName }}
                          </NuxtLink>
                          <button
                            class="shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
                            aria-label="Ta bort måltid"
                            @click="removeRecipe(recipe.id)"
                          >
                            <UIcon
                              name="i-lucide-x"
                              class="h-3.5 w-3.5 text-slate-500 hover:text-red-400"
                            />
                          </button>
                        </div>

                        <div
                          v-if="isLeftoverRecipe(recipe)"
                          class="mt-1 flex flex-wrap items-center gap-1"
                        >
                          <span class="leftover-badge">
                            <UIcon
                              name="i-lucide-recycle"
                              class="h-2.5 w-2.5"
                            />
                            Rester
                          </span>
                          <span class="truncate text-[10px] text-amber-200/70">{{ getLeftoverSourceLabel(recipe) }}</span>
                        </div>

                        <div class="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                          <button
                            type="button"
                            class="servings-button"
                            :disabled="recipe.servings <= 1"
                            aria-label="Minska portioner"
                            @click="updateServings(recipe, -1)"
                          >
                            <UIcon
                              name="i-lucide-minus"
                              class="h-2.5 w-2.5"
                            />
                          </button>
                          <span class="whitespace-nowrap font-semibold text-slate-200">{{ recipe.servings }} port.</span>
                          <button
                            type="button"
                            class="servings-button"
                            :disabled="isLeftoverRecipe(recipe) && recipe.servings >= getLeftoverAvailableForEntry(recipe)"
                            aria-label="Öka portioner"
                            @click="updateServings(recipe, 1)"
                          >
                            <UIcon
                              name="i-lucide-plus"
                              class="h-2.5 w-2.5"
                            />
                          </button>
                          <span
                            v-if="recipe.person"
                            class="truncate text-emerald-300"
                          >• {{ recipe.person }}</span>
                        </div>

                        <div
                          v-if="!isLeftoverRecipe(recipe)"
                          class="mt-1.5"
                        >
                          <button
                            v-if="recipe.leftoverPortions > 0"
                            type="button"
                            class="leftover-pill"
                            @click="openLeftoverModal(recipe)"
                          >
                            <UIcon
                              name="i-lucide-recycle"
                              class="h-2.5 w-2.5"
                            />
                            {{ recipe.leftoverPortions }} rester
                            <span class="text-amber-200/60">
                              {{ getRemainingForRecipe(recipe) > 0 ? `· ${getRemainingForRecipe(recipe)} kvar` : '· planerade' }}
                            </span>
                          </button>
                          <button
                            v-else
                            type="button"
                            class="leftover-add-link"
                            @click="openLeftoverModal(recipe)"
                          >
                            <UIcon
                              name="i-lucide-recycle"
                              class="h-2.5 w-2.5"
                            />
                            Planera rester
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
              </draggable>

              <!-- Add Button -->
              <button
                class="week-add-button"
                @click="openAddForm(day.index, meal.value as 'lunch' | 'dinner')"
              >
                <UIcon
                  name="i-lucide-plus"
                  class="h-3 w-3"
                />
                Lägg till {{ meal.label.toLowerCase() }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Add Recipe Modal -->
    <UModal
      v-model:open="showAddModal"
      title="Lägg till recept"
      size="lg"
    >
      <template #body>
        <div class="space-y-4">
          <!-- Step 1: Select Recipe -->
        <div v-if="!selectedRecipeForAdd && !selectedLeftoverForAdd">
          <div v-if="leftoverPoolsForDay.length > 0" class="mb-4">
            <h3 class="mb-2 flex items-center gap-2 text-sm font-medium text-amber-200">
              <UIcon
                name="i-lucide-recycle"
                class="h-4 w-4"
              />
              Ät rester från veckan
            </h3>
            <div class="grid gap-2">
              <button
                v-for="pool in leftoverPoolsForDay"
                :key="pool.source.id"
                class="flex items-center gap-3 rounded-lg border border-amber-400/25 bg-amber-400/10 p-3 text-left transition-colors hover:border-amber-300/60 hover:bg-amber-400/15"
                @click="selectLeftoverForAdd(pool)"
              >
                <img
                  v-if="pool.source.recipeImageUrl"
                  :src="pool.source.recipeImageUrl"
                  class="h-10 w-10 rounded-md object-cover"
                >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-amber-50">
                    {{ pool.source.recipeName }}
                  </p>
                  <p class="text-xs text-amber-200/70">
                    Från {{ getMealSourceLabel(pool.source) }} · {{ pool.remaining }} portioner kvar
                  </p>
                </div>
              </button>
            </div>
          </div>

          <h3 class="mb-3 text-sm font-medium text-gray-700">
            Välj recept
          </h3>
          <UInput
            v-model="recipeSearch"
            placeholder="Sök recept..."
            icon="i-lucide-search"
            class="mb-3 w-full"
          />
          <div class="grid max-h-[300px] gap-2 overflow-y-auto">
            <p
              v-if="filteredRecipesForAdd.length === 0"
              class="py-4 text-center text-sm text-gray-500"
            >
              Inga recept matchar sökningen.
            </p>
            <button
              v-for="recipe in filteredRecipesForAdd"
              :key="recipe.id"
              class="flex items-center gap-3 rounded-lg bg-gray-50 p-3 text-left transition-colors hover:bg-emerald-50"
              @click="selectRecipeForAdd(recipe)"
            >
              <img
                v-if="recipe.imageUrl"
                :src="recipe.imageUrl"
                class="h-10 w-10 rounded-md object-cover"
              >
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-gray-900">
                  {{ recipe.title }}
                </p>
                <p class="text-xs text-gray-500">
                  {{ recipe.prepTime + recipe.cookTime }} min
                </p>
              </div>
            </button>
          </div>
        </div>

        <!-- Step 2: Configure -->
        <div
          v-else-if="selectedRecipeForAdd"
          class="space-y-4"
        >
          <div class="flex items-center gap-3 rounded-lg bg-gray-50 p-3">
            <img
              v-if="selectedRecipeForAdd.imageUrl"
              :src="selectedRecipeForAdd.imageUrl"
              class="h-12 w-12 rounded-md object-cover"
            >
            <div class="flex-1">
              <p class="font-medium text-gray-900">
                {{ selectedRecipeForAdd.title }}
              </p>
              <p class="text-sm text-gray-500">
                {{ selectedRecipeForAdd.prepTime + selectedRecipeForAdd.cookTime }} min
              </p>
            </div>
            <UButton
              size="xs"
              variant="ghost"
              @click="selectedRecipeForAdd = null"
            >
              Ändra
            </UButton>
          </div>

          <!-- Servings: eaten now + leftovers -->
          <div class="space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Äts nu</label>
                <UInputNumber
                  v-model="addForm.eaten"
                  :min="0"
                  :max="100"
                  class="w-full"
                />
              </div>
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Blir rester</label>
                <UInputNumber
                  v-model="addForm.leftoverPortions"
                  :min="0"
                  :max="100"
                  class="w-full"
                />
              </div>
            </div>
            <p class="text-xs text-gray-500">
              {{ totalAddServings }} portioner totalt
            </p>
          </div>

          <!-- Plan leftovers in the same step -->
          <div
            v-if="addForm.leftoverPortions > 0"
            class="space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3"
          >
            <USwitch
              v-model="addForm.planLeftovers"
              label="Planera in resterna i veckan"
            />
            <div
              v-if="addForm.planLeftovers"
              class="grid grid-cols-2 gap-3"
            >
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Dag</label>
                <USelect
                  v-model="addForm.leftoverDay"
                  :items="daySelectOptions"
                  class="w-full"
                />
              </div>
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Måltid</label>
                <USelect
                  v-model="addForm.leftoverMeal"
                  :items="mealSelectOptions"
                  class="w-full"
                />
              </div>
            </div>
            <p
              v-if="addForm.planLeftovers"
              class="text-xs text-amber-200/70"
            >
              {{ addForm.leftoverPortions }} portioner rester planeras in direkt.
            </p>
          </div>

          <!-- Person (optional) -->
          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">
              Person <span class="text-xs text-gray-400">(valfritt)</span>
            </label>
            <UInput
              v-model="addForm.person"
              placeholder="t.ex. Alla, Mamma, Pappa, Barn"
              class="w-full"
            />
            <p class="mt-1 text-xs text-gray-400">
              Lämna tomt om måltiden gäller alla
            </p>
          </div>
        </div>

        <!-- Step 2b: Configure leftover meal -->
        <div
          v-else-if="selectedLeftoverForAdd"
          class="space-y-4"
        >
          <div class="flex items-center gap-3 rounded-lg border border-amber-400/25 bg-amber-400/10 p-3">
            <img
              v-if="selectedLeftoverForAdd.source.recipeImageUrl"
              :src="selectedLeftoverForAdd.source.recipeImageUrl"
              class="h-12 w-12 rounded-md object-cover"
            >
            <div class="flex-1">
              <p class="font-medium text-amber-50">
                {{ selectedLeftoverForAdd.source.recipeName }}
              </p>
              <p class="text-sm text-amber-200/70">
                Rester från {{ getMealSourceLabel(selectedLeftoverForAdd.source) }} · {{ selectedLeftoverForAdd.remaining }} portioner kvar
              </p>
            </div>
            <UButton
              size="xs"
              variant="ghost"
              @click="selectedLeftoverForAdd = null"
            >
              Ändra
            </UButton>
          </div>

          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">Antal portioner rester</label>
            <UInputNumber
              v-model="addLeftoverPortions"
              :min="1"
              :max="selectedLeftoverForAdd.remaining"
              class="w-32"
            />
          </div>

          <div>
            <label class="mb-1 block text-sm font-medium text-gray-700">
              Person <span class="text-xs text-gray-400">(valfritt)</span>
            </label>
            <UInput
              v-model="addForm.person"
              placeholder="t.ex. Alla, Mamma, Pappa, Barn"
              class="w-full"
            />
          </div>
        </div>
        </div>
      </template>

      <template
        v-if="selectedRecipeForAdd || selectedLeftoverForAdd"
        #footer
      >
        <div class="flex justify-end gap-2">
          <UButton
            variant="ghost"
            @click="showAddModal = false"
          >
            Avbryt
          </UButton>
          <UButton
            color="primary"
            :disabled="!canConfirmAdd"
            @click="confirmAdd"
          >
            {{ selectedLeftoverForAdd ? 'Lägg till rester' : 'Lägg till' }}
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Leftover Planning Modal -->
    <UModal
      v-model:open="showLeftoverModal"
      title="Planera rester"
      size="md"
    >
      <template #body>
        <div
          v-if="leftoverSource"
          class="space-y-5"
        >
          <div class="flex items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/10 p-3">
            <img
              v-if="leftoverSource.recipeImageUrl"
              :src="leftoverSource.recipeImageUrl"
              class="h-12 w-12 rounded-md object-cover"
            >
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium text-amber-50">
                {{ leftoverSource.recipeName }}
              </p>
              <p class="text-xs text-amber-200/70">
                {{ getMealSourceLabel(leftoverSource) }}
              </p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="mb-1 block text-sm font-medium text-gray-700">Lagade portioner</label>
              <UInputNumber
                v-model="leftoverForm.servings"
                :min="Math.max(1, leftoverExistingReserved)"
                :max="100"
                class="w-full"
              />
            </div>
            <div>
              <label class="mb-1 block text-sm font-medium text-gray-700">Åt nu</label>
              <UInputNumber
                v-model="leftoverForm.eaten"
                :min="0"
                :max="leftoverMaxEaten"
                class="w-full"
              />
            </div>
          </div>

          <div class="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 font-medium text-amber-200">
                <UIcon
                  name="i-lucide-recycle"
                  class="h-4 w-4"
                />
                {{ leftoverComputedRester }} portioner blir rester
              </span>
              <span
                v-if="leftoverExistingReserved > 0"
                class="whitespace-nowrap text-xs text-slate-400"
              >
                {{ leftoverExistingReserved }} redan planerade
              </span>
            </div>
            <p
              v-if="leftoverNewRemaining > 0"
              class="mt-1 text-xs text-slate-400"
            >
              {{ leftoverNewRemaining }} portioner kvar att planera in
            </p>
            <p
              v-else-if="leftoverComputedRester > 0"
              class="mt-1 text-xs text-slate-400"
            >
              Alla rester är redan planerade
            </p>
          </div>

          <div
            v-if="leftoverNewRemaining > 0"
            class="space-y-3"
          >
            <p class="text-sm font-medium text-gray-700">
              Ät resterna
            </p>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Dag</label>
                <USelect
                  v-model="leftoverForm.planDay"
                  :items="daySelectOptions"
                  class="w-full"
                />
              </div>
              <div>
                <label class="mb-1 block text-sm font-medium text-gray-700">Måltid</label>
                <USelect
                  v-model="leftoverForm.planMeal"
                  :items="mealSelectOptions"
                  class="w-full"
                />
              </div>
            </div>
            <div>
              <label class="mb-1 block text-sm font-medium text-gray-700">Antal portioner</label>
              <UInputNumber
                v-model="leftoverForm.planPortions"
                :min="1"
                :max="leftoverNewRemaining"
                class="w-32"
              />
            </div>
          </div>

          <p
            v-if="leftoverError"
            class="text-sm text-red-400"
          >
            {{ leftoverError }}
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            variant="ghost"
            @click="showLeftoverModal = false"
          >
            Avbryt
          </UButton>
          <UButton
            variant="outline"
            @click="saveLeftovers(false)"
          >
            Spara rester
          </UButton>
          <UButton
            color="primary"
            :disabled="leftoverNewRemaining <= 0"
            @click="saveLeftovers(true)"
          >
            Spara och planera in
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Cart Generator Modal -->
    <UModal
      v-model:open="showCartGenerator"
      title="Skapa inköpslista"
      size="xl"
    >
      <template #body>
        <div class="space-y-6">
          <!-- Store Selection -->
        <div v-if="!cartResult">
          <h3 class="mb-3 text-sm font-medium text-gray-700">
            Välj butik
          </h3>
          <div class="grid grid-cols-3 gap-3">
            <button
              v-for="store in stores"
              :key="store.id"
              class="rounded-lg border-2 p-4 text-center transition-all"
              :class="selectedStoreId === store.id
                ? 'border-emerald-500 bg-emerald-50'
                : 'border-gray-200 hover:border-gray-300'"
              @click="selectedStoreId = store.id"
            >
              <p class="font-medium">
                {{ store.name }}
              </p>
            </button>
          </div>

          <div class="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-semibold text-slate-100">
                  Vilka dagar ska handlas?
                </p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Välj startdag – dagar före den hoppas över, så du kan beställa vilken veckodag som helst.
                </p>
              </div>
              <USelect
                v-model="orderStartDay"
                :items="orderStartOptions"
                class="w-56"
              />
            </div>
            <p class="mt-3 text-xs text-slate-400">
              {{ orderWindowLabel }} · {{ orderWindowRecipes.length }} måltider · {{ orderWindowPortions }} portioner
            </p>
          </div>

          <div class="mt-4 flex justify-end">
            <UButton
              color="primary"
              :loading="isGeneratingCart"
              :disabled="!selectedStoreId || orderWindowRecipes.length === 0"
              @click="generateCart"
            >
              Generera inköpslista
            </UButton>
          </div>
        </div>

        <!-- Cart Preview -->
        <div
          v-else
          class="space-y-6"
        >
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Inköpslista · {{ orderWindowLabel }} · {{ orderWindowRecipes.length }} måltider
          </p>

          <!-- Summary -->
          <div class="rounded-lg bg-emerald-50 p-4">
            <div class="flex items-center justify-between">
              <div>
                <p class="font-medium text-emerald-900">
                  {{ summary?.storeName }}
                </p>
                <p class="text-sm text-emerald-700">
                  {{ summary?.totalMapped }} mappade •
                  {{ summary?.totalUnmapped }} omappade
                </p>
              </div>
              <div class="text-right">
                <p class="text-2xl font-bold text-emerald-900">
                  {{ formatPrice(totalEstimatedPrice) }}
                </p>
                <p class="text-sm text-emerald-700">
                  Beräknad kostnad
                </p>
              </div>
            </div>
          </div>

          <!-- Unmapped Ingredients -->
          <div v-if="unmappedIngredients.length > 0">
            <h3 class="mb-3 flex items-center gap-2 text-sm font-medium text-amber-600">
              <UIcon
                name="i-lucide-alert-triangle"
                class="h-4 w-4"
              />
              Välj produkter för omappade ingredienser ({{ unmappedIngredients.length }})
            </h3>
            <div class="space-y-4">
              <div
                v-for="ingredient in unmappedIngredients"
                :key="ingredient.ingredientTypeId"
                class="rounded-lg border border-amber-200 bg-amber-50 p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <div>
                    <p class="font-medium text-gray-900">
                      {{ ingredient.ingredientTypeName }}
                    </p>
                    <p class="text-sm text-gray-600">
                      {{ ingredient.amount }} {{ ingredient.unit }}
                    </p>
                  </div>
                  <UButton
                    size="xs"
                    variant="outline"
                    @click="addMappedProduct(ingredient)"
                  >
                    Välj produkt
                  </UButton>
                </div>

                <!-- Product Search/Selection -->
                <div
                  v-if="selectedProducts[ingredient.ingredientTypeId]"
                  class="mt-3"
                >
                  <div v-if="!selectedProducts[ingredient.ingredientTypeId].selectedProduct">
                    <div
                      v-if="selectedProducts[ingredient.ingredientTypeId].products.length > 0"
                      class="space-y-2"
                    >
                      <button
                        v-for="product in selectedProducts[ingredient.ingredientTypeId].products"
                        :key="product.id"
                        class="flex w-full items-center justify-between rounded-lg bg-white p-3 text-left transition-colors hover:bg-gray-50"
                        @click="selectProductForIngredient(ingredient, product)"
                      >
                        <div>
                          <p class="font-medium">
                            {{ product.name }}
                          </p>
                          <p class="text-sm text-gray-500">
                            {{ product.brand || 'Ingen märke' }}
                          </p>
                        </div>
                        <div class="text-right">
                          <p class="font-medium">
                            {{ formatPrice(product.price) }}
                          </p>
                          <p class="text-xs text-emerald-600">
                            {{ formatPrice(product.pricePerKg) }}/kg
                          </p>
                        </div>
                      </button>
                    </div>
                    <p
                      v-else
                      class="text-sm text-gray-500"
                    >
                      Inga produkter hittades
                    </p>
                  </div>
                  <div
                    v-else
                    class="flex items-center justify-between rounded-lg bg-white p-3"
                  >
                    <div>
                      <p class="font-medium">
                        {{ selectedProducts[ingredient.ingredientTypeId].selectedProduct.name }}
                      </p>
                      <p class="text-sm text-emerald-600">
                        {{ formatPrice(selectedProducts[ingredient.ingredientTypeId].selectedProduct.pricePerKg) }}/kg
                      </p>
                    </div>
                    <UButton
                      size="xs"
                      variant="ghost"
                      @click="selectedProducts[ingredient.ingredientTypeId].selectedProduct = null"
                    >
                      Ändra
                    </UButton>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Mapped Ingredients -->
          <div v-if="mappedIngredients.length > 0">
            <h3 class="mb-3 text-sm font-medium text-emerald-600">
              <UIcon
                name="i-lucide-check-circle"
                class="mr-1 inline h-4 w-4"
              />
              Mappade ingredienser ({{ mappedIngredients.length }})
            </h3>
            <div class="max-h-60 overflow-y-auto rounded-lg border">
              <div
                v-for="ingredient in mappedIngredients"
                :key="ingredient.ingredientTypeId"
                class="flex items-center justify-between border-b px-4 py-2 last:border-b-0"
              >
                <div>
                  <p class="text-sm font-medium">
                    {{ ingredient.ingredientTypeName }}
                  </p>
                  <p class="text-xs text-gray-500">
                    {{ ingredient.storeProductName }}
                  </p>
                </div>
                <div class="text-right">
                  <p class="text-sm font-medium">
                    {{ formatPrice(ingredient.totalPrice) }}
                  </p>
                  <p class="text-xs text-gray-500">
                    {{ ingredient.amount }} {{ ingredient.unit }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
        </div>
      </template>

      <template
        v-if="cartResult"
        #footer
      >
        <div class="flex justify-between">
          <UButton
            variant="ghost"
            @click="resetCartPreview"
          >
            Byt butik
          </UButton>
          <div class="flex gap-2">
            <UButton
              variant="outline"
              @click="showCartGenerator = false"
            >
              Avbryt
            </UButton>
            <UButton
              color="primary"
              :loading="isSavingCart"
              :disabled="!allIngredientsMapped"
              @click="saveCart"
            >
              Spara inköpslista ({{ formatPrice(totalEstimatedPrice) }})
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
