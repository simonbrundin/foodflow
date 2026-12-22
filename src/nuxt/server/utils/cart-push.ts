import { createError } from 'h3'
import { query, queryOne } from '~/server/utils/db'
import { planWillysCart, type WillysCartPlan } from '#shared/utils/willys-cart'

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

export interface CartPushContext {
  cart: PushCartRow
  plan: WillysCartPlan
}

/**
 * Gemensam förberedelse för att fylla en butiksvarukorg (Willys/ICA): läser
 * varukorgen, hoppar över köpta varor och räknar fram önskade förpackningar.
 * All validering sker innan något skrivs mot butiken.
 */
export async function loadCartPushContext(
  cartId: string,
  userId: string,
  expectedChainId: string,
  chainLabel: string
): Promise<CartPushContext> {
  const cart = await queryOne<PushCartRow>(
    `SELECT sc.id, s.chain_id, s.name AS store_name
     FROM shopping_carts sc
     JOIN stores s ON s.id = sc.store_id
     WHERE sc.id = $1 AND sc.user_id = $2`,
    [cartId, userId]
  )
  if (!cart) {
    throw createError({ statusCode: 404, message: 'Cart not found' })
  }
  if (cart.chain_id !== expectedChainId) {
    throw createError({
      statusCode: 400,
      message: `Butikskedjan ${cart.chain_id} stöds inte här – varukorgen måste tillhöra ${chainLabel}`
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
    [cartId]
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
  })), chainLabel)

  if (plan.issues.length > 0) {
    throw createError({
      statusCode: 400,
      message: `Kunde inte fylla ${chainLabel}-varukorgen: ${plan.issues.map(issue => issue.message).join('; ')}`
    })
  }

  return { cart, plan }
}
