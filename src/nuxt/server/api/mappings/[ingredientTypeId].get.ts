import { createError, defineEventHandler, getRouterParam } from 'h3'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { listMappingsForUser } from '~/server/utils/product-mappings'

export default defineEventHandler(async (event) => {
  const ingredientTypeId = getRouterParam(event, 'ingredientTypeId') ?? getRouterParam(event, 'id')

  if (!ingredientTypeId) {
    throw createError({
      statusCode: 400,
      message: 'ingredientTypeId is required'
    })
  }

  const user = await getOptionalSessionUser(event)
  return listMappingsForUser(user?.id ?? null, { ingredientTypeId })
})
