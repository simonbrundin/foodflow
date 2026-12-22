import { defineEventHandler } from 'h3'
import { requireSessionUser } from '~/server/utils/authz'
import { listUserStoreAccounts } from '~/server/utils/store-accounts'

export default defineEventHandler(async (event) => {
  const user = await requireSessionUser(event)
  return await listUserStoreAccounts(user.id)
})
