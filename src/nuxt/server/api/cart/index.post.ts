import { createError, defineEventHandler, readBody } from 'h3'
import { queryOne, execute } from '~/server/utils/db'
import { requireSessionUser } from '~/server/utils/authz'
import { randomUUID } from 'crypto'

interface CreateCartRequest {
  weekPlanId: string
  storeId: string
}

interface StoreRow {
  name: string
}

interface ExistingCartRow {
  id: string
  status: string
  created_at: string
}

export default defineEventHandler(async (event) => {
  const body = await readBody<CreateCartRequest>(event)

  const { weekPlanId, storeId } = body

  if (!weekPlanId || !storeId) {
    throw createError({
      statusCode: 400,
      message: 'weekPlanId and storeId are required'
    })
  }

  const user = await requireSessionUser(event)
  const weekPlan = await queryOne<{ id: string }>(
    'SELECT id FROM week_plans WHERE id = $1 AND user_id = $2',
    [weekPlanId, user.id]
  )
  if (!weekPlan) {
    throw createError({ statusCode: 404, message: 'Week plan not found' })
  }

  // Get store
  const store = await queryOne<StoreRow>('SELECT name FROM stores WHERE id = $1', [storeId])
  if (!store) {
    throw createError({ statusCode: 404, message: 'Store not found' })
  }

  const now = new Date().toISOString()

  // Återanvänd den befintliga draften för samma vecka/butik i stället för att
  // skapa en ny varje gång "spara varukorg" körs. Annars ackumulerades gamla
  // drafts, och /api/cart visar bara den senaste.
  const existing = await queryOne<ExistingCartRow>(
    `SELECT id, status, created_at FROM shopping_carts
     WHERE week_plan_id = $1 AND store_id = $2 AND user_id = $3 AND status = 'draft'
     ORDER BY created_at DESC
     LIMIT 1`,
    [weekPlanId, storeId, user.id]
  )

  if (existing) {
    await execute('DELETE FROM shopping_cart_items WHERE cart_id = $1', [existing.id])
    await execute(
      'UPDATE shopping_carts SET total_price = 0, updated_at = $1 WHERE id = $2',
      [now, existing.id]
    )

    return {
      id: existing.id,
      weekPlanId,
      storeId,
      storeName: store.name,
      status: existing.status,
      totalPrice: 0,
      createdAt: existing.created_at
    }
  }

  const id = randomUUID()

  await execute(`
    INSERT INTO shopping_carts (id, user_id, week_plan_id, store_id, status, total_price, created_at, updated_at)
    VALUES ($1, $2, $3, $4, 'draft', 0, $5, $5)
  `, [id, user.id, weekPlanId, storeId, now])

  return {
    id,
    weekPlanId,
    storeId,
    storeName: store.name,
    status: 'draft',
    totalPrice: 0,
    createdAt: now
  }
})
