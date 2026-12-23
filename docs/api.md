# API-referens

> **Senaste uppdaterad:** 2026-12-23

Alla API-rutter ligger under `src/nuxt/server/api/` och serveras av
Nitro-servern. Externt nås de via `https://foodflow.simonbrundin.com/api`
(HTTPRoute `foodflow-api-route` → `rust-api-service:8080`).

## Behörighet

- `GET`, `HEAD` och `OPTIONS` är öppna (behövs för SSR, hydration och
  readiness-probe).
- Skrivande metoder (`POST`, `PUT`, `PATCH`, `DELETE`) kräver en giltig
  Zitadel-session, utom:
  - `/api/auth/*` och `/api/_auth/*` (inloggning/session)
  - `POST /api/stores/search` och `POST /api/ingredient-types/search` (rena
    sökningar)
  - `POST /api/scan` (autentiseras med läsarens `Authorization: Bearer
    <enhets-token>` i stället för Zitadel-session)
- I `NODE_ENV=development` hoppas kontrollen över.
- Fel returneras som JSON med lämplig HTTP-status (400 validering, 404 saknas,
  409 dubblett, 502 extern butik).

## Health

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/health` | Liveness: svarar alltid 200 utan DB-åtkomst (används av kluster-probes). |
| `GET` | `/api/health` | Status + `database: ok/unavailable` efter `SELECT 1`. |

## Autentisering

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/auth/zitadel` | Startar OAuth 2.0 + PKCE mot Zitadel; med `?code=` byts koden mot token, userinfo hämtas och session skapas. |
| `*` | `/api/_auth/*` | Sessionsrutter från `nuxt-auth-utils` (session, logout m.m.). |

## Recept

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/recipes` | Lista recept. Query: `search`, `difficulty`, `tags`, `maxTime`, `limit`, `offset`. |
| `POST` | `/api/recipes` | Skapa recept. |
| `GET` | `/api/recipes/:id` | Hämta ett recept (med aktuella ingrediensnamn). |
| `PUT` | `/api/recipes/:id` | Uppdatera recept. |
| `DELETE` | `/api/recipes/:id` | Ta bort recept. |
| `POST` | `/api/recipes/:id/duplicate` | Duplicera recept. |
| `PUT` | `/api/recipes/:id/ingredients/:ingredientId` | Uppdatera mängd/enhet/anteckning/valfri för en ingrediensrad. |
| `GET` | `/api/recipes/:id/price` | Prisberäkning. Query: `storeId`, `servings`. Utan butik väljs den med flest mappningar; pris visas om ≥50 % är mappade. |
| `POST` | `/api/recipes/import` | Parsa recept från URL och matcha ingredienser; returnerar förhandsvisning + varningar. |
| `POST` | `/api/recipes/import/batch` | Parsa upp till 20 URL:er, ett resultat per URL. |
| `POST` | `/api/recipes/parse-ai` | Parsa inklistrad recepttext med OpenAI. |
| `POST` | `/api/recipes/save-import` | Spara granskat importerat recept med ingrediensmappningar. |
| `POST` | `/api/recipes/quick-import` | Parsa URL och spara direkt i databasen. |

## Veckoplanering

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/week-plan/current` | Hämta (eller skapa) planen för aktuell ISO-vecka. |
| `GET` | `/api/week-plan/week/:year/:week` | Hämta/skapa plan för angiven ISO-vecka; 400 vid ogiltig vecka. |
| `GET` | `/api/week-plan/planned-ingredients` | Unika ingrediens-id:n (ingredientTypeId) som finns i recept planerade i veckoplaner. |
| `GET` | `/api/week-plan/:id` | Hämta en specifik plan. |
| `POST` | `/api/week-plan` | Skapa veckoplan (409 vid dubblett av år+vecka). |
| `PUT` | `/api/week-plan/:id` | Uppdatera plan (t.ex. namn). |
| `DELETE` | `/api/week-plan/:id` | Radera plan; kopplade varukorgar kopplas loss. |
| `POST` | `/api/week-plan/:id/copy` | Kopiera vecka till nästa ISO-vecka (eller angivet mål); kopierar och mappar om rester. |
| `POST` | `/api/week-plan/recipes` | Lägg till recept i veckoplan (portioner, dag, måltid, person, rester). |
| `PUT` | `/api/week-plan/recipes/:id` | Uppdatera en veckoplanpost (portioner, dag/måltid, position, rester m.m.). |
| `DELETE` | `/api/week-plan/recipes/:id` | Ta bort en veckoplanpost. |

## Varukorg

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/cart` | Hämta den senast skapade varukorgen med items. |
| `POST` | `/api/cart` | Skapa (eller återanvänd draft för samma vecka+butik) varukorg. |
| `POST` | `/api/cart/generate` | Generera förhandsvisning från veckoplan + butik: mappade/omappade ingredienser och estimerat pris. |
| `POST` | `/api/cart/add-item` | Lägg till en rad i varukorgen. |
| `POST` | `/api/cart/:id/aggregate` | Slå ihop dubbletter (samma produkt/enhet) i en transaktion, räkna om totalpris. |
| `GET` | `/api/cart/:id/export` | Exportera varukorgen. Query: `format=text` (default), `keep`, `markdown`. |
| `POST` | `/api/cart/:id/willys` | Fyll användarens Willys-varukorg från Foodflow-listans produkter; returnerar `cartUrl` till willys.se/varukorg. |
| `POST` | `/api/cart/:id/ica` | Fyll användarens ICA-varukorg (Handla) från Foodflow-listans produkter (inkl. scannade varor för samma butik); returnerar `cartUrl` till handla.ica.se. |
| `POST` | `/api/cart/:id/willys` (se ovan) | Willys-pushen inkluderar också användarens scannade varor för varukorgens butik. |
| `PUT` | `/api/cart/items/:id` | Uppdatera item: kvantitet, produktbyte (`storeProductId` måste tillhöra samma butik), köpt-markering, valfri. |
| `DELETE` | `/api/cart/items/:id` | Ta bort item och räkna om totalen. |

## Butiker och produkter

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/stores` | Lista butiker. |
| `POST` | `/api/stores` | Skapa butik. |
| `GET` | `/api/stores/:id` | Hämta butik. |
| `PUT` | `/api/stores/:id` | Uppdatera butik. |
| `DELETE` | `/api/stores/:id` | Soft delete (`is_active = false`). |
| `GET` | `/api/stores/:id/products` | Lista butikens cachade produkter. |
| `POST` | `/api/stores/:id/products/sync` | Synka produkter mot kedjans API (Willys/Hemköp/Coop/ICA). |
| `GET` | `/api/stores/:id/products/unlinked` | Mappade produkter i butiken som saknar produktkod (saknar uppslag eller ICA-kod). |
| `POST` | `/api/stores/:id/products/unlinked/suggestions` | Admin: sök kandidater för saknade produktkoder och ranka efter namn/enhet. |
| `POST` | `/api/stores/search` | Sök produkter i butik; live-sökning med fallback till lokal cache. |

## Prisspårning

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/store-products/:id/price-history` | Prishistorik för en produkt. Query: `days` (1–365, default 90). |
| `PUT` | `/api/store-products/:id/lookup` | Admin: spara `externalId`/`priceLookupId` för produkten. |
| `POST` | `/api/price-history/capture` | Admin: kör dagens prissnapshot manuellt (advisory lock hindrar samtidiga körningar; i prod proxas anropet till nuxt-app-podden där Chromium-refreshen kan köras). |

Prisspårningen körs automatiskt en gång per dag (Europe/Stockholm). ICA-cookien
förnyas automatiskt med headless Chromium och sparas i `store_scrape_sessions` –
inget manuellt secret behövs.

Varukorgsgenerering och receptpris väljer billigast mappade alternativ när en
mappning har `autoSelectCheapest` påslaget: priset räknas för behövda mängden
(hela förpackningar), slut i lager hoppas över och standardmappningen används
som fallback.
| `GET` | `/api/store-chains` | Lista butikskedjor (ICA, Willys, Coop m.fl.). |
| `GET` | `/api/store-chains/:chainId` | Hämta kedjekonfiguration. |

## Butikskonton (per användare)

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/store-accounts` | Lista inloggad användares kopplade butikskonton (utan hemligheter). |
| `PUT` | `/api/store-accounts/:chainId` | Spara/uppdatera koppling `{ username, password }` (ICA: personnummer + lösenord); kedjan måste stödja kontokoppling (ICA, Willys). |
| `DELETE` | `/api/store-accounts/:chainId` | Ta bort kopplingen. |
| `POST` | `/api/store-accounts/:chainId/test` | Verifiera kopplingen genom inloggning mot butiken; uppdaterar `lastVerifiedAt`. |

## Streckkodsskanning

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `POST` | `/api/scan` | Skannern skickar `{ barcode, scanId? }` med `Authorization: Bearer <enhets-token>`. Returnerar `{ status: 'added' \| 'pending_mapping' \| 'ignored', gtin, duplicate, ... }`. 400 vid ogiltig GTIN, 401 vid ogiltig/återkallad token. |
| `GET` | `/api/scanner-devices` | Lista inloggad användares aktiva läsare. |
| `POST` | `/api/scanner-devices` | Skapa läsare `{ name?, storeId, userId? }`. Returnerar `{ device, token }` – token visas bara en gång. `userId` för en annan användare kräver admin. |
| `POST` | `/api/scanner-devices/:id/rotate` | Rotera läsarens token och returnera den nya token. |
| `DELETE` | `/api/scanner-devices/:id` | Återkalla läsaren. |
| `GET` | `/api/barcode-scans` | Lista väntande okända streckkoder för inloggad användare. |
| `POST` | `/api/barcode-scans/:id/map` | Mappa `{ ingredientTypeId, storeProductId }` till streckkoden och lägg varan i listan. |
| `POST` | `/api/barcode-scans/:id/ignore` | Ignorera en okänd streckkod. |
| `GET` | `/api/scanned-items` | Hämta beständiga "att köpa"-listan (valfri `?storeId=`). |
| `PUT` | `/api/scanned-items/:id` | Uppdatera `{ packages?, isChecked? }`. |
| `DELETE` | `/api/scanned-items/:id` | Ta bort en skannad vara. |

## Produktmappningar

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/mappings` | Lista alla mappningar. |
| `POST` | `/api/mappings` | Skapa mappning (idempotent, validerar butikstillhörighet; `autoSelectCheapest` slår på billigast-val för ingrediensen/butiken). |
| `GET` | `/api/mappings/:ingredientTypeId` | Mappningar för en ingredienstyp. |
| `PUT` | `/api/mappings/:id` | Uppdatera mappning (produkt, standard, `autoSelectCheapest`, prioritet, anteckning). |
| `DELETE` | `/api/mappings/:id` | Ta bort mappning. |
| `GET` | `/api/mappings/store/:storeId` | Mappningar för en butik. |
| `GET` | `/api/mappings/suggest/:ingredientTypeId` | Rankade produktförslag. Query: `storeId`. |
| `GET` | `/api/mappings/export` | Exportera mappningar. Query: `format=json` (default) eller `csv`. |
| `POST` | `/api/mappings/bulk` | Bulk-importera/upserta mappningar från JSON-lista. |

## Ingredienser, enheter och inställningar

| Metod | Endpoint | Beskrivning |
|---|---|---|
| `GET` | `/api/ingredient-types` | Lista ingredienstyper. |
| `PUT` | `/api/ingredient-types/:id` | Byt namn på ingredienstyp (uppdaterar visningsnamn i recept). |
| `POST` | `/api/ingredient-types/search` | Sök ingredienstyper (publik POST-sökning). |
| `GET` | `/api/ingredient-conversions` | Lista enhetskonverteringar. Query: `ingredientTypeId`. |
| `POST` | `/api/ingredient-conversions` | Skapa enhetskonvertering. |
| `GET` | `/api/units` | Lista alla enheter sorterade efter `sort_order`. |
| `GET` | `/api/settings` | Lista inställningar; hemliga värden maskas. |
| `PUT` | `/api/settings` | Sätt inställning (`default_store_id`, `openai_api_key` m.fl.); validerar standardbutiken. |

## Exempel

```bash
# Hämta aktuell veckoplan
curl https://foodflow.simonbrundin.com/api/week-plan/current

# Generera inköpslisteförhandsvisning
curl -X POST https://foodflow.simonbrundin.com/api/cart/generate \
  -H 'Content-Type: application/json' \
  -d '{"weekPlanId":"<uuid>","storeId":"<uuid>"}'

# Exportera varukorg som Markdown
curl 'https://foodflow.simonbrundin.com/api/cart/<uuid>/export?format=markdown'
```

Skrivande anrop i produktion kräver sessionscookie från Zitadel-inloggningen.
