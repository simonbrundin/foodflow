import { query } from '~/server/utils/db'
import { mapStore } from '~/server/utils/mappers'

export default defineEventHandler(async () => {
  const stores = await query(`
    SELECT * FROM stores 
    WHERE is_active = true 
    ORDER BY name
  `)

  return stores.map(s => mapStore(s as Record<string, unknown>))
})
