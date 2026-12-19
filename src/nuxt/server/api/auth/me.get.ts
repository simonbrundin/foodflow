import { defineEventHandler } from 'h3'
import { getOptionalSessionUser, isAdminUser } from '~/server/utils/authz'

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  return {
    user: user ? { id: user.id, email: user.email ?? '' } : null,
    isAdmin: isAdminUser(event, user)
  }
})
