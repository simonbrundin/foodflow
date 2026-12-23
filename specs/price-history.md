---
status: implemented
priority: high
tags: [stores, pricing, scraping, history]
created: 2026-12-23
---

# Prishistorik

## Bakgrund

Varje vara som är mappad till en ingrediens ska visa hur priset har utvecklats
över tid. Butikernas priser ändras löpande, så Foodflow sparar ett snapshot per
dag och visar en sparkline i butikssökningen.

## Beskrivning

### Datamodell

- `product_price_history` – en rad per `store_product_id` och `captured_on`
  (datum i Europe/Stockholm), unik nyckel `(store_product_id, captured_on)`.
  Kolumner: `price`, `original_price`, `price_per_kg`, `price_per_liter`,
  `in_stock`.
- `price_scrape_runs` – logg över varje körning (status
  `running/succeeded/partial/failed`, antal kontrollerade/uppdaterade, `errors`
  som JSONB, `error_message`).
- `store_scrape_sessions` – automatiskt förnyade WAF-cookies per kedja
  (`chain_id` = `ica`, `cookie`, `updated_at`). Cookien sparas när prisspårningen
  löser en WAF-challenge.
- `store_products.price_lookup_id` – generisk prisuppslags-kod. ICA behöver
  `retailerProductId` för `bop`-endpointen medan `external_id` är Handlas
  `productId` (UUID) som varukorgen kräver. För Willys/Hemköp/Coop faller
  uppslaget tillbaka på `external_id`.

### Uppslag per kedja

| Kedja | Uppslag | Prisfält |
|---|---|---|
| Willys/Hemköp | `GET https://www.<kedja>.se/axfood/rest/p/{external_id}` | `priceValue`, `comparePrice` + enhet, `outOfStock`/`online` |
| Coop | `POST external.api.coop.se/personalization/search/global` med EAN i `query` | `salesPriceData.b2cPrice`, `comparativePriceData` + enhet, `availableOnline` |
| ICA | `GET /stores/1004599/api/webproductpagews/v5/products/bop?retailerProductId=<price_lookup_id>` med cookie från `store_scrape_sessions` | `product.price.amount`, `unitPrice`, `available`, `isInCurrentCatalog` |

ICA ligger bakom AWS WAF (HTTP 202/405 challenge eller captcha).
`server/utils/ica-session.ts` startar stealth-headless Chromium
(`playwright-core` + `/usr/bin/chromium` i runtime-imagen), löser JS-challengen,
verifierar mot `bop` och returnerar en Cookie-header. `capturePriceSnapshots`
läser/sparar cookien i `store_scrape_sessions` (`chain_id='ica'`) och förnyar den
automatiskt vid WAF-challenge (uppslaget görs om en gång). Ingen manuell cookie
eller secret behövs. Om WAF ger captcha eller Chromium inte kan starta sparas
felet per ICA-produkt i `price_scrape_runs.errors` utan att övriga kedjor
påverkas. `scripts/ica-waf-cookie.mjs` finns kvar som manuellt debug-skript.

### Daglig körning

- `server/utils/price-history.ts` `capturePriceSnapshots()` läser alla
  mappade produkter (delade + personliga mappningar) i aktiva butiker med
  stödda kedjor, slår upp priset, upsertar dagens snapshot och uppdaterar
  `store_products` aktuella pris/lager.
- En Postgres advisory lock (`pg_try_advisory_lock`) gör att bara en körning går
  åt gången även med flera api-repliker.
- `server/plugins/price-snapshot-scheduler.ts` checkar varje timme och kör
  `runScheduledSnapshotIfDue()`: en gång per svensk kalenderdag, med upp till
  tre försök om körningen misslyckas (minst en timme mellan försöken).
  Schemaläggaren körs i nuxt-app-podden (`PORT != 8080`, 512 MiB) eftersom
  Chromium-refreshen behöver minnet; api-podden (256 MiB) hoppar över timern.
  Stäng av med `PRICE_SNAPSHOT_SCHEDULER_DISABLED=true`.
- Manuell trigger: `POST /api/price-history/capture` (admin). I prod proxar
  api-podden anropet till den interna routen `/internal/price-history/capture`
  i nuxt-app-podden så att även manuell körning kan starta Chromium.

### Backfill av saknade produktkoder

Många äldre seed-produkter saknar `external_id`/`price_lookup_id`.
- `GET /api/stores/:id/products/unlinked` listar mappade produkter som saknar
  kod (för ICA krävs både `external_id` och `price_lookup_id`).
- `POST /api/stores/:id/products/unlinked/suggestions` (admin) söker produkter
  hos butiken och rankar kandidater med namn-/enhetsmatchning
  (`rankProductCandidates`).
- `PUT /api/store-products/:id/lookup` (admin) sparar vald `externalId` och
  `priceLookupId`.
- UI: `/settings/stores` → **Saknade produktkoder**.

### API och UI

- `GET /api/store-products/:id/price-history?days=90` returnerar produkt +
  punkter `{ date, price, originalPrice, pricePerKg, pricePerLiter, inStock }`.
- Butikssidans sökresultat har en knapp som fäller ut
  `PriceHistorySparkline` (SVG, senaste pris och förändring).

## Acceptanskriterier

- [x] Schema för dagliga snapshots och körningslogg
- [x] Prisuppslag för Willys/Hemköp, Coop och ICA (automatisk cookie-förnyelse)
- [x] Daglig schemaläggning med advisory lock och en körning per dag
- [x] Manuell admin-trigger
- [x] Backfill-API och UI för saknade produktkoder
- [x] Prishistorik-API + sparkline i butikssökningen
- [x] Enhetstester för parsning, uppslag och matchning
- [x] Första livekörning i prod efter deploy

## Anteckningar

- 2026-12-23: Implementerat i foodflow. Verifierat med `pnpm test` (254 tester),
  `pnpm typecheck` och `pnpm build`. Butiks-API:erna provades live mot prod-data
  innan implementationen (se wiki-noten om butiks-API:er och ICA WAF).
- 2026-12-23 (uppföljning): ICA-cookie-refreshen är helt automatisk –
  `server/utils/ica-session.ts` löser WAF i Chromium och sparar cookien i
  `store_scrape_sessions`; inget manuellt secret. Chromium + playwright-core
  finns i runtime-imagen (Alpine `chromium`, ~370 MiB peak). Schemaläggaren
  flyttades till nuxt-app-podden och manuell capture proxas dit.
- 2026-12-23 (live): Mergad till main som `fdcfe4f7`; bot-PR #58 uppdaterade
  app.yaml till image `sha256:fd57eab6ff29d20a631e55cdb4f001db51f1d382a21266b9e4dca872b7a3f852`
  (merge `daf9d4fa`). Atlas applicerade schemat; nuxt-app och rust-api rullade ut
  2/2 redo. Första schemalagda prisspårningen 10:34–10:35 UTC: **39/39
  uppdaterade, 0 fel** (Willys + Coop), 39 rader i `product_price_history`.
  `/api/store-products/:id/price-history` och
  `/api/stores/:id/products/unlinked` verifierade live (ICA-butiken listar 7
  produkter som saknar produktkod – ICA börjar spåras först när de kopplas i
  `/settings/stores`).
