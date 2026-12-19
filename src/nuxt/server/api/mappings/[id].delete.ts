import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute } from '~/server/utils/db'
import { resolveMappingForMutation } from '~/server/utils/product-mappings'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({
      statusCode: 400,
      message: 'Mapping ID is required'
    })
  }

  const target = await resolveMappingForMutation(event, id)
  const result = target.scope === 'shared'
    ? await execute('DELETE FROM product_mappings WHERE id = $1', [id])
    : await execute('DELETE FROM user_product_mappings WHERE id = $1', [id])

  if (!result.rowCount) {
    throw createError({
      statusCode: 404,
      message: 'Mapping not found'
    })
  }

  return { success: true, id, scope: target.scope }
})
