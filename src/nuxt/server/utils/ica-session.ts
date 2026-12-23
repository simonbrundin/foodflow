import { existsSync } from 'node:fs'
import { DEFAULT_ICA_STORE_ID } from './ica-client'

export interface IcaCookieOptions {
  storeId?: string
  /** Om angivet: verifiera cookien genom att öppna bop-svaret i webbläsaren. */
  probeRetailerProductId?: string
  timeoutMs?: number
  chromiumPath?: string
}

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const ICA_BASE_URL = 'https://handlaprivatkund.ica.se'
const CHROMIUM_CANDIDATES = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable'
]

export function findChromiumPath(configured?: string): string | undefined {
  const candidates = [
    configured,
    process.env.CHROMIUM_PATH,
    ...CHROMIUM_CANDIDATES
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
  return candidates.find(candidate => existsSync(candidate))
}

/**
 * Löser ICA:s AWS WAF-challenge i en stealth-headless Chromium och returnerar
 * en Cookie-header för handlaprivatkund.ica.se. Kräver Chromium + playwright-core
 * i runtime-imagen; resultatet sparas i store_scrape_sessions av anroparen.
 */
export async function solveIcaWafCookie(options: IcaCookieOptions = {}): Promise<string> {
  const storeId = options.storeId?.trim() || DEFAULT_ICA_STORE_ID
  const executablePath = findChromiumPath(options.chromiumPath)
  if (!executablePath) {
    throw new Error('Chromium saknas i imagen (behövs för automatisk ICA-cookie-refresh)')
  }
  const timeoutMs = options.timeoutMs ?? 45_000
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-blink-features=AutomationControlled',
      '--renderer-process-limit=1',
      '--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints'
    ]
  })

  try {
    const context = await browser.newContext({
      locale: 'sv-SE',
      timezoneId: 'Europe/Stockholm',
      viewport: { width: 1366, height: 900 },
      userAgent: BROWSER_UA
    })
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      Object.defineProperty(navigator, 'languages', { get: () => ['sv-SE', 'sv', 'en'] })
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] })
    })

    const page = await context.newPage()
    const searchUrl = `${ICA_BASE_URL}/stores/${encodeURIComponent(storeId)}/search?q=mj%C3%B6lk`
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs }).catch(() => null)
    // Sök-HTML:en renderar först när WAF-challengen är löst (eller om ingen
    // challenge behövdes).
    await page.waitForSelector('[data-test="fop-price"]', { timeout: timeoutMs })

    if (options.probeRetailerProductId) {
      const probeUrl = `${ICA_BASE_URL}/stores/${encodeURIComponent(storeId)}/api/webproductpagews/v5/products/bop?retailerProductId=${encodeURIComponent(options.probeRetailerProductId)}`
      const probePage = await context.newPage()
      try {
        const responsePromise = probePage.waitForResponse(
          response => response.url().includes('/products/bop') && response.status() === 200,
          { timeout: timeoutMs }
        )
        await probePage.goto(probeUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs }).catch(() => null)
        const probeResponse = await responsePromise.catch(() => null)
        if (!probeResponse) {
          throw new Error('ICA-cookie kunde inte verifieras mot bop (WAF-challenge kvarstår)')
        }
      } finally {
        await probePage.close().catch(() => {})
      }
    }

    const cookies = (await context.cookies())
      .filter(cookie => cookie.domain.includes('handlaprivatkund.ica.se'))
    if (cookies.length === 0) {
      throw new Error('ICA gav inga cookies efter WAF-challenge')
    }
    return cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ')
  } finally {
    await browser.close().catch(() => {})
  }
}
