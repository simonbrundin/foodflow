import { createError, defineEventHandler, getRouterParam } from 'h3'
import { execute, queryOne } from '~/server/utils/db'
import { requireAdmin } from '~/server/utils/authz'
import { isUuid } from '#shared/utils/ingredient-names'

async function countRows(sql: string, id: string): Promise<number> {
  const row = await queryOne<{ count: number }>(sql, [id])
  return Number(row?.count ?? 0)
}

export default defineEventHandler(async (event) => {
  await requireAdmin(event, 'Endast admin kan ändra ingredienser')
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Ingredient ID is required' })
  }
  if (!isUuid(id)) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const existing = await queryOne<{ id: string, name: string }>(
    'SELECT id, name FROM ingredient_types WHERE id = $1',
    [id]
  )
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Ingrediensen hittades inte' })
  }

  const recipeCount = await countRows(
    `SELECT COUNT(*)::int AS count
     FROM recipes r
     WHERE EXISTS (
       SELECT 1
       FROM jsonb_array_elements(r.ingredients) AS ingredient
       WHERE ingredient->>'ingredientTypeId' = $1
     )`,
    id
  )
  const mappingCount = await countRows(
    'SELECT COUNT(*)::int AS count FROM product_mappings WHERE ingredient_type_id = $1',
    id
  )
  const personalMappingCount = await countRows(
    'SELECT COUNT(*)::int AS count FROM user_product_mappings WHERE ingredient_type_id = $1',
    id
  )
  const cartItemCount = await countRows(
    'SELECT COUNT(*)::int AS count FROM shopping_cart_items WHERE ingredient_type_id = $1',
    id
  )

  const usage: string[] = []
  if (recipeCount > 0) {
    usage.push(`${recipeCount} recept`)
  }
  if (mappingCount + personalMappingCount > 0) {
    usage.push(`${mappingCount + personalMappingCount} produktmappningar`)
  }
  if (cartItemCount > 0) {
    usage.push(`${cartItemCount} varukorgsrader`)
  }

  if (usage.length > 0) {
    throw createError({
      statusCode: 409,
      message: `Kan inte ta bort "${existing.name}": används i ${usage.join(', ')}.`
    })
  }

  await execute('DELETE FROM ingredient_types WHERE id = $1', [id])

  return { success: true, id }
})
