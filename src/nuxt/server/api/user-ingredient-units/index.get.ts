import { defineEventHandler } from 'h3'
import { query } from '~/server/utils/db'
import { getOptionalSessionUser } from '~/server/utils/authz'

interface PreferenceRow {
  ingredient_type_id: string
  unit_id: string
}

export default defineEventHandler(async (event) => {
  const user = await getOptionalSessionUser(event)
  if (!user) return []

  const rows = await query<PreferenceRow>(
    `SELECT ingredient_type_id, unit_id
     FROM user_ingredient_units
     WHERE user_id = $1`,
    [user.id]
  )

  return rows.map(row => ({
    ingredientTypeId: row.ingredient_type_id,
    unitId: row.unit_id
  }))
})
