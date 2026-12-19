import { createError, defineEventHandler, getRouterParam } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { WillysApiError, WillysClient } from '~/server/utils/willys-client'
import { packagesNeeded } from '#shared/utils/package-count'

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

  const desired = new Map<string, number>()
  const plannedNames = new Map<string, string>()
  const problems: string[] = []

  for (const item of active) {
    const label = item.store_product_name || item.ingredient_type_name || 'okänd vara'
    if (!item.external_id) {
      problems.push(`${label} saknar Willys-produktkod (mappa produkten igen)`)
      continue
    }
    const packages = packagesNeeded(Number(item.quantity), item.unit, item.product_unit)
    if (!packages) {
      problems.push(`${label}: kan inte räkna om ${item.quantity} ${item.unit} till förpackningar av "${item.product_unit}"`)
      continue
    }
    desired.set(item.external_id, (desired.get(item.external_id) ?? 0) + packages)
    plannedNames.set(item.external_id, label)
  }

  // Validera allt innan någonting skrivs till Willys – inga halvfyllda varukorgar.
  if (problems.length > 0) {
    throw createError({
      statusCode: 400,
      message: `Kunde inte fylla Willys-varukorgen: ${problems.join('; ')}`
    })
  }

  const username = process.env.WILLYS_USERNAME
  const password = process.env.WILLYS_PASSWORD
  if (!username || !password) {
    throw createError({
      statusCode: 500,
      message: 'Willys-inloggning är inte konfigurerad (WILLYS_USERNAME/WILLYS_PASSWORD saknas)'
    })
  }

  const client = new WillysClient()
  try {
    await client.login(username, password)
    const current = await client.getCart()

    const currentQuantities = new Map<string, number>()
    const currentNames = new Map<string, string>()
    for (const product of current.products ?? []) {
      if (!product.code) continue
      const quantity = Number(product.quantity ?? 0)
      if (quantity > 0) {
        currentQuantities.set(product.code, quantity)
        currentNames.set(product.code, product.name ?? product.code)
      }
    }

    const changes: Array<{ code: string, qty: number }> = []
    for (const [code, qty] of desired) {
      if ((currentQuantities.get(code) ?? 0) !== qty) changes.push({ code, qty })
    }

    const removed: Array<{ code: string, name: string }> = []
    for (const [code, quantity] of currentQuantities) {
      if (!desired.has(code) && quantity > 0) {
        changes.push({ code, qty: 0 })
        removed.push({ code, name: currentNames.get(code) ?? code })
      }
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
      removedFromStoreCart: removed,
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
