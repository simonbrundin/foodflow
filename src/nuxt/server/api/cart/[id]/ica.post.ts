import { createError, defineEventHandler, getRouterParam } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { getUserStoreAccountCredentials, markUserStoreAccountVerified } from '~/server/utils/store-accounts'
import { loadCartPushContext } from '~/server/utils/cart-push'
import {
  DEFAULT_ICA_STORE_ID,
  IcaApiError,
  IcaClient,
  extractIcaCartQuantities
} from '~/server/utils/ica-client'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Cart ID is required' })
  }

  const user = await requireSessionUser(event)
  const { cart, plan } = await loadCartPushContext(id, user.id, 'ica', 'ICA')
  const { desired, plannedNames, skippedChecked } = plan

  const userAccount = await getUserStoreAccountCredentials(user.id, 'ica')
  if (!userAccount) {
    throw createError({
      statusCode: 400,
      message: 'Inget ICA-konto är kopplat till din användare. Anslut ditt ICA-konto under Inställningar → Anslutningar.'
    })
  }

  const client = new IcaClient()
  try {
    await client.login(userAccount.username, userAccount.password)
    const currentCart = await client.getCart()
    const currentQuantities = extractIcaCartQuantities(currentCart)
    if (!currentQuantities) {
      throw createError({
        statusCode: 502,
        message: 'ICA svarade med en varukorg som inte kunde tolkas – inget ändrades'
      })
    }

    // Handlas apply-quantity tar ett delta (positivt lägger till, negativt drar
    // ifrån). Bara produkter i Foodflow-listan skickas; övriga varor i
    // ICA-varukorgen lämnas orörda.
    const changes: Array<{ productId: string, quantity: number }> = []
    for (const [productId, packages] of desired) {
      const current = currentQuantities.get(productId) ?? 0
      const delta = packages - current
      if (delta !== 0) changes.push({ productId, quantity: delta })
    }

    if (changes.length > 0) await client.applyQuantities(changes)
    await markUserStoreAccountVerified(user.id, 'ica')

    return {
      success: true,
      store: cart.store_name,
      items: Array.from(desired.entries()).map(([productId, packages]) => ({
        productId,
        name: plannedNames.get(productId) ?? productId,
        packages
      })),
      skippedChecked,
      changed: changes.length,
      cartUrl: `https://handlaprivatkund.ica.se/stores/${DEFAULT_ICA_STORE_ID}/basket`
    }
  } catch (error) {
    if (error instanceof IcaApiError) {
      throw createError({ statusCode: 502, message: `ICA: ${error.message}` })
    }
    throw error
  }
})
