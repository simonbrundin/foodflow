# Så fungerar applikationen

> **Senaste uppdaterad:** 2026-12-19

Den här sidan beskriver de viktigaste användarflödena och hur data rör sig
genom applikationen. API-detaljer finns i [api.md](api.md).

## Överblick

```
  Recept ──▶ Veckoplan ──▶ Varukorg ──▶ Export / handla
    ▲            │              ▲
    │            │              │
  Import      Rester      Produktmappningar
                              ▲
                              │
                      Butiker + produktsynk
```

## 1. Recept

- Recept består av titel, beskrivning, tider, portioner, svårighetsgrad,
  ingredienslista, instruktioner, taggar och ev. näringsinfo.
- Ingredienser pekar på en `ingredient_types`-post och har mängd + enhet
  (`g`, `kg`, `ml`, `dl`, `l`, `st`, `msk`, `tsk`, `krm`).
- **Lista/sök:** `GET /api/recipes` stödjer `search` (titel, beskrivning,
  taggar), `difficulty`, `tags`, `maxTime` och `limit`/`offset`.
- **Redigera:** receptdetaljsidan kan uppdatera receptet, duplicera det
  (`POST /api/recipes/:id/duplicate`), ta bort det och ändra en enskild
  ingrediens (mängd, enhet, anteckning, valfri).
- **Ingrediensnamn:** recept visar alltid aktuellt namn från
  `ingredient_types`; namnbyte sker på `/settings/ingredients`.
- **Pris:** `GET /api/recipes/:id/price?storeId=&servings=` räknar pris med
  hjälp av mappningarna. Utan `storeId` väljs den butik som har flest
  mappningar för receptets ingredienser. Priset visas bara om minst hälften
  av ingredienserna är mappade.

### Receptimport

```
Klistra in URL / text
        │
        ▼
Validera URL (url-safety, blockerar interna adresser)
        │
        ├── URL-import ──▶ hämta HTML ──▶ JSON-LD-parser (schema.org Recipe)
        │                                  └─ fallback: rubrik/text-extraktion
        │                                        │
        │                                        ▼
        │                                  matcha ingredienser mot ingredient_types
        │
        ├── AI-import ───▶ OpenAI (gpt-4o-mini) med strukturerad prompt
        │                  (nyckel från app_settings.openai_api_key eller OPENAI_API_KEY)
        ▼
Förhandsvisning + varningar för omatchade ingredienser
        │
        ├─ Spara granskat recept: POST /api/recipes/save-import
        ├─ Snabbimport direkt till DB: POST /api/recipes/quick-import
        └─ Batch: POST /api/recipes/import/batch (max 20 URL:er)
```

Importen returnerar en `ParsedRecipe` med `confidence`, `matches` och
`warnings`. URL:er begränsas av `shared/utils/url-safety.ts` för att undvika
att servern hämtar interna adresser.

## 2. Veckoplanering

- Veckor följer ISO-standard (år + vecka). `GET /api/week-plan/week/:year/:week`
  skapar planen om den inte finns (`ON CONFLICT (year, week_number)`), och
  `GET /api/week-plan/current` returnerar aktuell ISO-vecka.
- En rad i `week_plan_recipes` har:
  - `servings` – antal portioner (skalar receptets ingredienser),
  - `day_of_week` – 0 = måndag … 6 = söndag (eller null),
  - `meal_type` – `breakfast` / `lunch` / `dinner` / `snack`,
  - `person` – valfri person/måltidsmarkering,
  - `position` – ordning inom dag/måltid, uppdateras vid drag-and-drop,
  - `notes`, `leftover_portions`, `leftover_source_id`.
- **Navigering:** föregående/nästa/denna vecka, välj valfri ISO-vecka.
- **Kopiera vecka:** `POST /api/week-plan/:id/copy` kopierar receptraderna
  till nästa ISO-vecka (eller angivet mål) och mappar om resternas
  `leftover_source_id`. Samma vecka som källa ger 400.
- **Radera vecka:** kopplade varukorgar får `week_plan_id = NULL` innan
  planen raderas.
- **Rester:**
  - En måltid kan ange `leftover_portions` (portioner som sparas).
  - En rester-post i veckoplanen pekar på källmåltiden via
    `leftover_source_id` och får aldrig överstiga källans `leftover_portions`.
  - Rester visas som egna amber-markerade kort i veckovyn och kan väljas i
    "Lägg till"-modalen.
  - **Rester räknas inte med i inköpslistan** (`aggregateIngredients`/
    `generate` filtrerar bort rader med `leftover_source_id`), eftersom
    maten redan lagas en gång.

## 3. Varukorg

### Generera inköpslista

```
Veckoplanens recept (utan rester)
        │
        ▼  skala ingredienser: servings / receptets standardportioner
Aggregera per ingredienstyp
        │  konvertera enheter om regel finns (t.ex. dl → g per ingrediens)
        │  annars separata rader (t.ex. st vs g)
        ▼
Slå upp ProductMapping(ingredient_type, store)
        │
        ├── finns mappning ──▶ använd butiksprodukt, räkna pris
        └── saknas ──────────▶ hamnar i unmapped-listan
        ▼
Förhandsvisning: mappedIngredients + unmappedIngredients + summary.estimatedPrice
```

- `POST /api/cart/generate` returnerar en förhandsvisning (sparar inget).
- UI:t låter användaren mappa saknade ingredienser (via `ProductMapper`), och
  sparar sedan varukorgen:
  - `POST /api/cart` återanvänder befintlig `draft` för samma vecka + butik
    och tömmer dess rader, annars skapas en ny.
  - `POST /api/cart/add-item` lägger till rader.
  - `POST /api/cart/:id/aggregate` slår ihop dubbletter (samma produkt och
    konverterbar enhet) i en transaktion och räknar om totalen.
- `/api/cart` (GET) returnerar den senast skapade varukorgen.

### Ändra och använda varukorgen

| Funktion | Hur |
|---|---|
| Justera kvantitet / ta bort | `PUT` / `DELETE /api/cart/items/:id` |
| Byt produkt | `PUT /api/cart/items/:id` med `storeProductId` (validerar samma butik), UI-modal med sökning |
| Markera köpt | `is_checked` på item, sparas via samma PUT |
| Räkna om total | Servern räknar alltid om `total_price` från raderna vid varje ändring |
| Exportera | `GET /api/cart/:id/export?format=text\|keep\|markdown` |

Priset räknas alltid i `shared/utils/pricing.ts` (samma kod på klient och
server). Klientens eventuella pris används aldrig för att sätta totalen.

## 4. Butiker, produktsynk och mappningar

- **Butiker:** CRUD i `/settings/stores`. Borttagning är soft delete
  (`is_active = false`). Varje butik har en `chain_id` (ica, willys, coop,
  hemkop, citygross, netto, lidl).
- **Produktsynk:** `POST /api/stores/:id/products/sync` hämtar produkter via
  adapter i `server/utils/store-sync.ts` per kedja:
  - Willys/Hemköp: sök-JSON
  - Coop: external.api.coop.se personalization search
  - ICA: v6-endpointen (publika API:t svarar ofta tomt p.g.a. bot-skydd →
    tydligt 502-fel i stället för tyst 0 produkter)
  Produkter upsertas i `store_products` på `(store_id, name, unit)` och
  `stores.last_scraped` uppdateras.
- **Produktsökning:** `POST /api/stores/search` försöker live-sökning mot
  kedjan och sparar träffarna, med fallback till lokala `store_products`.
- **Produktmappning:** kopplar `ingredient_type` + butik → `store_product`.
  - `GET /api/mappings` (alla), per ingrediens, per butik
  - `GET /api/mappings/suggest/:ingredientTypeId?storeId=` ger rankade
    förslag (namnmatchning + lägst jämförelsepris)
  - `POST /api/mappings` är idempotent och validerar att produkten tillhör
    butiken
  - `PUT`/`DELETE /api/mappings/:id`, `POST /api/mappings/bulk` (upsert),
    `GET /api/mappings/export?format=json\|csv`
- **Standardbutik:** `app_settings.default_store_id` förväljs i mappnings-
  och inköpslisteflödet.

## 5. Enheter och priser

- **Generella enheter:** `units` har `type` (weight/volume/count) samt
  `to_gram_factor`/`to_ml_factor`.
- **Ingrediensspecifika konverteringar:** `ingredient_conversions` anger
  t.ex. `1 dl mjöl = 60 g`. Dessa används både i receptvyn och när
  ingredienser aggregeras i varukorgen. Enheter som inte kan konverteras
  hålls isär i stället för att summeras fel.
- **Prisberäkning** (`shared/utils/pricing.ts`):
  - Vikt/volym: konvertera mängd till gram via `UNIT_TO_GRAMS` och
    multiplicera med `price_per_kg / 1000`.
  - `st`: pris per styck = produktpris delat med antalet styck i
    produktens `unit` (första talet i strängen, t.ex. "6 st").
  - Avrundning till två decimaler.

## 6. Inställningar

- `/settings`: välj standardbutik och spara OpenAI API-nyckel.
- `GET /api/settings` maskar värden för nycklar som innehåller `key`,
  `secret` eller `password` (visar bara första 8 tecken + `...`).
- `openai_api_key` används av AI-receptimporten; `OPENAI_API_KEY` i miljön
  har företräde i utveckling.
