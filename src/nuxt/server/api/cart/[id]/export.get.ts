import { createError, defineEventHandler, getQuery, getRouterParam, setResponseHeader } from 'h3'
import { getCartById } from '~/server/utils/cart-helpers'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { listScannedItems } from '~/server/utils/scanned-items'
import { formatCartExport, type CartExportFormat } from '#shared/utils/cart-export'

const FORMATS: CartExportFormat[] = ['text', 'keep', 'markdown']

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Cart ID is required'
    })
  }

  const user = await getOptionalSessionUser(event)
  const cart = user ? await getCartById(id, user.id) : null
  if (!cart) {
    throw createError({
      statusCode: 404,
      message: 'Cart not found'
    })
  }

  const query = getQuery(event)
  const requested = typeof query.format === 'string' ? query.format : 'text'
  const format: CartExportFormat = FORMATS.includes(requested as CartExportFormat)
    ? requested as CartExportFormat
    : 'text'

  const scannedItems = user ? await listScannedItems(user.id, cart.storeId) : []
  const items = [
    ...cart.items.map(item => ({
      name: item.storeProductName,
      brand: item.brand,
      quantity: item.quantity,
      unit: item.unit,
      totalPrice: item.totalPrice,
      isChecked: item.isChecked
    })),
    ...scannedItems.map(item => ({
      name: item.storeProductName,
      brand: item.brand,
      quantity: item.packages,
      unit: 'förp.',
      totalPrice: item.totalPrice,
      isChecked: item.isChecked
    }))
  ]
  const totalPrice = Math.round(
    (cart.totalPrice + scannedItems.reduce((sum, item) => sum + item.totalPrice, 0)) * 100
  ) / 100

  const content = formatCartExport({
    storeName: cart.storeName,
    totalPrice,
    items
  }, format)

  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="inkopslista-${id}.txt"`)
  return content
})
