import { defineEventHandler } from 'h3'
import { getOptionalSessionUser } from '~/server/utils/authz'
import { listMappingsForUser } from '~/server/utils/product-mappings'

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  return listMappingsForUser(user?.id ?? null)
})
