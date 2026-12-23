#!/usr/bin/env node
// Debug-/verifieringsskript: hämtar en giltig Cookie-header för ICA Handla
// genom att lösa AWS WAF:s JS-challenge i en stealth-headless Chromium.
// Normalt behövs inte detta – prisspårningen förnyar cookien automatiskt och
// sparar den i store_scrape_sessions. Skriptet är användbart för att testa
// WAF-lösningen lokalt.
//
// Krav: playwright-core (finns i src/nuxt) eller Playwright via mise, samt
// /usr/bin/chromium.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function loadPlaywright() {
  for (const name of ['playwright-core', 'playwright']) {
    try {
      return require(name)
    } catch {}
  }
  const base = path.join(os.homedir(), '.local/share/mise/installs/npm-playwright')
  if (!fs.existsSync(base)) {
    throw new Error(`Playwright saknas i ${base} – installera med 'mise install npm:playwright'`)
  }
  const versions = ['latest', ...fs.readdirSync(base).sort().reverse()]
  for (const version of versions) {
    const mod = path.join(base, version, 'node_modules/playwright')
    if (fs.existsSync(mod)) return require(mod)
  }
  throw new Error(`Playwright saknas i ${base}`)
}

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const STORE_ID = process.env.ICA_STORE_ID || '1004599'
const TARGET = process.env.ICA_COOKIE_URL
  || `https://handlaprivatkund.ica.se/stores/${STORE_ID}/search?q=mj%C3%B6lk`

async function main() {
  const { chromium } = loadPlaywright()
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled']
  })
  try {
    const context = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      viewport: { width: 1366, height: 900 },
      userAgent: UA
    })
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      Object.defineProperty(navigator, 'languages', { get: () => ['sv-SE', 'sv', 'en'] })
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] })
    })
    const page = await context.newPage()
    await page.goto(TARGET, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => null)
    // WAF-challengen löses av JS och sidan laddas sedan om med produkter.
    await page.waitForSelector('[data-test="fop-price"]', { timeout: 45_000 })
    const cookies = (await context.cookies())
      .filter(cookie => cookie.domain.includes('handlaprivatkund.ica.se'))
    if (cookies.length === 0) {
      throw new Error('Inga cookies erhölls från ICA')
    }
    const header = cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ')
    process.stdout.write(header + '\n')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
