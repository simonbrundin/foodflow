import { createError, defineEventHandler, getRouterParam } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { getUserStoreAccountCredentials, markUserStoreAccountVerified } from '~/server/utils/store-accounts'
import { resolveWillysCredentials } from '~/server/utils/store-credentials'
import { WillysApiError, WillysClient } from '~/server/utils/willys-client'
import { planWillysCart } from '#shared/utils/willys-cart'

const WILLYS_CART_URL = 'https://www.willys.se/varukorg'

interface PushCartRow {
  id: string
  chain_id: string
  store_name: string
}

interface PushItemRow {
  id: string
  quantity: number
  unit: string
  is_checked: boolean
  ingredient_type_name: string | null
  store_product_name: string
  product_unit: string
  external_id: string | null
}

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Cart ID is required' })
  }

  const cart = await queryOne<PushCartRow>(
    `SELECT sc.id, s.chain_id, s.name AS store_name
     FROM shopping_carts sc
     JOIN stores s ON s.id = sc.store_id
     WHERE sc.id = $1`,
    [id]
  )
  if (!cart) {
    throw createError({ statusCode: 404, message: 'Cart not found' })
  }
  if (cart.chain_id !== 'willys') {
    throw createError({
      statusCode: 400,
      message: `Butikskedjan ${cart.chain_id} stöds inte ännu – bara Willys kan fyllas i butikens varukorg`
    })
  }

  const items = await query<PushItemRow>(
    `SELECT sci.id, sci.quantity, sci.unit, sci.is_checked,
            it.name AS ingredient_type_name,
            sp.name AS store_product_name,
            sp.unit AS product_unit,
            sp.external_id
     FROM shopping_cart_items sci
     JOIN store_products sp ON sp.id = sci.store_product_id
     LEFT JOIN ingredient_types it ON it.id = sci.ingredient_type_id
     WHERE sci.cart_id = $1
     ORDER BY sci.id`,
    [id]
  )

  // Köpta varor (is_checked) har redan inhandlats och ska inte läggas i
  // butikens varukorg igen.
  const active = items.filter(item => !item.is_checked)
  const skippedChecked = items.length - active.length
  if (active.length === 0) {
    throw createError({
      statusCode: 400,
      message: skippedChecked > 0 ? 'Alla varor är redan markerade som köpta' : 'Varukorgen är tom'
    })
  }

  const plan = planWillysCart(active.map(item => ({
    id: item.id,
    quantity: Number(item.quantity),
    unit: item.unit,
    isChecked: item.is_checked,
    ingredientTypeName: item.ingredient_type_name,
    storeProductName: item.store_product_name,
    productUnit: item.product_unit,
    externalId: item.external_id
  })))
  const { desired, plannedNames } = plan

  // Validera allt innan någonting skrivs till Willys – inga halvfyllda varukorgar.
  if (plan.issues.length > 0) {
    throw createError({
      statusCode: 400,
      message: `Kunde inte fylla Willys-varukorgen: ${plan.issues.map(issue => issue.message).join('; ')}`
    })
  }

  const user = await requireSessionUser(event)
  const userAccount = await getUserStoreAccountCredentials(user.id, 'willys')
  const resolved = resolveWillysCredentials(userAccount, process.env, process.env.NODE_ENV === 'development')
  if (!resolved) {
    throw createError({
      statusCode: 400,
      message: 'Inget Willys-konto är kopplat till din användare. Anslut ditt Willys-konto under Inställningar → Anslutningar.'
    })
  }
  const { credentials, source } = resolved

  const client = new WillysClient()
  try {
    await client.login(credentials.username, credentials.password)
    if (source === 'user') {
      await markUserStoreAccountVerified(user.id, 'willys')
    }
    const current = await client.getCart()

    const currentQuantities = new Map<string, number>()
    for (const product of current.products ?? []) {
      if (!product.code) continue
      const quantity = Number(product.quantity ?? 0)
      if (quantity > 0) currentQuantities.set(product.code, quantity)
    }

    // Bara Foodflow-listans produkter rörs. Andra varor som redan ligger i
    // Willys-varukorgen lämnas orörda – inga qty 0 skickas för dem.
    const changes: Array<{ code: string, qty: number }> = []
    for (const [code, qty] of desired) {
      if ((currentQuantities.get(code) ?? 0) !== qty) changes.push({ code, qty })
    }

    const updated = changes.length > 0 ? await client.addToCart(changes) : current
    await client.logout()

    return {
      success: true,
      store: cart.store_name,
      items: Array.from(desired.entries()).map(([code, packages]) => ({
        code,
        name: plannedNames.get(code) ?? code,
        packages
      })),
      skippedChecked,
      changed: changes.length,
      totalPrice: updated.totalPrice ?? null,
      cartUrl: WILLYS_CART_URL
    }
  } catch (error) {
    if (error instanceof WillysApiError) {
      throw createError({ statusCode: 502, message: `Willys: ${error.message}` })
    }
    throw error
  }
})
