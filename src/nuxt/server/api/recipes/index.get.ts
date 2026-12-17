import { query } from '~/server/utils/db'
import { mapRecipe } from '~/server/utils/mappers'
import { enrichRecipesIngredientNames } from '~/server/utils/recipe-enrichment'

export default defineEventHandler(async (event) => {
  const queryParams = getQuery(event)

  const limit = Number(queryParams.limit) || 50
  const offset = Number(queryParams.offset) || 0
  const search = queryParams.search as string | undefined
  const difficulty = queryParams.difficulty as string | undefined
  const tagsParam = queryParams.tags as string | undefined
  const maxTime = Number(queryParams.maxTime)

  let sql = 'SELECT * FROM recipes WHERE 1=1'
  const params: unknown[] = []
  let paramIndex = 1

  if (search) {
    // Sök även i tags, så att t.ex. "hello-fresh" hittar importerade recept
    // utan att man måste använda en separat taggfiltrering.
    sql += ` AND (title ILIKE $${paramIndex} OR description ILIKE $${paramIndex} OR tags ILIKE $${paramIndex})`
    params.push(`%${search}%`)
    paramIndex++
  }

  if (difficulty) {
    sql += ` AND difficulty = $${paramIndex}`
    params.push(difficulty)
    paramIndex++
  }

  if (tagsParam) {
    sql += ` AND tags ILIKE $${paramIndex}`
    params.push(`%${tagsParam}%`)
    paramIndex++
  }

  if (Number.isFinite(maxTime) && maxTime > 0) {
    sql += ` AND prep_time + cook_time <= $${paramIndex}`
    params.push(maxTime)
    paramIndex++
  }

  sql += ' ORDER BY created_at DESC'
  sql += ` LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`
  params.push(limit, offset)

  const recipes = await query(sql, params)

  return enrichRecipesIngredientNames(recipes.map(r => mapRecipe(r as Record<string, unknown>)))
})
