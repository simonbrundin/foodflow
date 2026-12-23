import { runScheduledSnapshotIfDue } from '../utils/price-history'

const INITIAL_DELAY_MS = 20_000
const CHECK_INTERVAL_MS = 60 * 60 * 1000

/**
 * Schemalägger daglig prisspårning i Nuxt-app-processen. Flera repliker kör
 * samma timer, men capturePriceSnapshots tar en Postgres advisory lock och
 * runScheduledSnapshotIfDue ser till att bara en körning görs per dag.
 * Körs INTE i api-podden (PORT=8080) som bara har 256 MiB – den automatiska
 * ICA-cookie-refreshen startar Chromium (~370 MiB) och körs i nuxt-app-podden
 * (512 MiB). Stäng av med PRICE_SNAPSHOT_SCHEDULER_DISABLED=true.
 */
export default defineNitroPlugin(() => {
  if (process.env.PRICE_SNAPSHOT_SCHEDULER_DISABLED === 'true') return
  if (process.env.NODE_ENV === 'test') return
  if (process.env.PORT === '8080') return

  const tick = async () => {
    try {
      const result = await runScheduledSnapshotIfDue()
      if (result) {
        console.log(
          `[price-snapshot] ${result.status}: ${result.productsUpdated}/${result.productsChecked} uppdaterade, ${result.errors.length} fel`
        )
      }
    } catch (error) {
      console.warn(
        '[price-snapshot] kunde inte köra dagens snapshot:',
        error instanceof Error ? error.message : error
      )
    }
  }

  const initialTimer = setTimeout(() => {
    void tick()
    const interval = setInterval(() => {
      void tick()
    }, CHECK_INTERVAL_MS)
    interval.unref?.()
  }, INITIAL_DELAY_MS)
  initialTimer.unref?.()
})
