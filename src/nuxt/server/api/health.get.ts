import { queryOne } from '~/server/utils/db'

/**
 * Health-endpoint för externa checks.
 *
 * Svarar 200 så länge processen lever; databasen kontrolleras separat och
 * rapporteras som ett fält. Probes i klustret använder /api/settings för
 * readiness, men /api/health finns för uptime-övervakning och för att
 * auth-middlewarens publika lista ska stämma.
 */
export default defineEventHandler(async () => {
  let database = 'ok'

  try {
    await queryOne('SELECT 1 AS ok')
  } catch {
    database = 'unavailable'
  }

  return {
    status: 'ok',
    database,
    timestamp: new Date().toISOString()
  }
})
