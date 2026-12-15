/**
 * Liveness-endpoint för klustrets probes.
 *
 * Svarar alltid 200 så länge Nitro-processen lever (ingen DB-åtkomst).
 * /api/health finns kvar för uptime-övervakning med databasstatus.
 */
export default defineEventHandler(() => ({ status: 'ok' }))
