# Arkitektur

> **Senaste uppdaterad:** 2026-12-19

## Systemstruktur

Foodflow är ett monorepo med en Nuxt 4-applikation. Klient och server delar
typer och affärslogik via `src/nuxt/shared/`.

```
src/nuxt/
├── app/                  # Klient (Vue 3 + Nuxt UI + Pinia)
│   ├── pages/            # Sidor / rutter
│   ├── layouts/          # Standardlayout med navigation
│   ├── components/       # recipe/* och store/*
│   ├── composables/      # useWeekPlan, useDebounceFn
│   ├── middleware/       # auth.global.ts (klientnavigering)
│   ├── types/            # Klienttyper
│   └── utils/            # errors.ts
├── server/               # Nitro (API + SSR-data)
│   ├── api/              # HTTP-endpoints (filbaserad routing)
│   ├── middleware/       # auth.ts (skydd av skrivande API-anrop)
│   ├── routes/           # health.get.ts (/health)
│   └── utils/            # db, mappers, parsers, prissättning, seeds
├── shared/
│   ├── types/            # Domäntyper för klient + server
│   └── utils/            # Ren logik: ISO-veckor, aggregering, priser,
│                         # enhetskonvertering, export, rester, ordning
└── tests/                # Vitest: shared/utils + server/utils
```

### Sidor

| Rutt | Fil | Innehåll |
|---|---|---|
| `/` | `pages/index.vue` | Dashboard: aktuell vecka, senaste recept, varukorg |
| `/recipes` | `pages/recipes/index.vue` | Receptlista med sök/filter |
| `/recipes/new` | `pages/recipes/new.vue` | Skapa recept |
| `/recipes/:id` | `pages/recipes/[id].vue` | Receptdetalj, redigera, duplicera, byta enhet, pris |
| `/week-plan` | `pages/week-plan/index.vue` | Veckokalender, rester, drag-and-drop, skapa inköpslista |
| `/cart` | `pages/cart/index.vue` | Varukorg, produktbyte, köpt-markering, export |
| `/settings` | `pages/settings/index.vue` | Standardbutik och OpenAI-nyckel |
| `/settings/ingredients` | `pages/settings/ingredients.vue` | Byt namn på ingredienstyper |
| `/settings/mappings` | `pages/settings/mappings.vue` | Produktmappningar, import/export |
| `/settings/stores` | `pages/settings/stores.vue` | Butiker, produktsök och synk |
| `/login` | `pages/login/index.vue` | Zitadel-inloggning |

## Request-flöde

1. Webbläsaren hämtar en sida från `nuxt-app`. SSR gör `useFetch`-anrop mot
   `/api/...` i samma Nitro-process (som också har DB-anslutning).
2. Efter hydration gör webbläsaren `/api/...`-anrop. Externt routas `/api`
   av `foodflow-api-route` till `rust-api-service:8080`.
3. Nitro kör `server/middleware/auth.ts`, sedan motsvarande endpoint i
   `server/api/**`.
4. Endpointen använder `server/utils/db.ts` (node-postgres-connection pool),
   mappar rader via `server/utils/mappers.ts` och returnerar JSON.

```
┌────────────┐   sidor (SSR)   ┌────────────────────┐
│ Webbläsare │ ──────────────▶ │ nuxt-app :80       │
│            │                 │ Nuxt + Nitro + DB  │
│            │   /api/*        └────────────────────┘
│            │ ───────┐                   │
└────────────┘        ▼                   │
             ┌────────────────────┐       │
             │ rust-api :8080     │       │
             │ samma Nitro-kod    │       │
             └─────────┬──────────┘       │
                       │                  │
                       ▼                  ▼
                 ┌────────────────────────────┐
                 │ PostgreSQL foodflow-db     │
                 │ (CNPG, 3 instanser i prod) │
                 └────────────────────────────┘
```

## Datamodell

Schemat definieras deklarativt i `environments/production/db/schema.sql`
(kopia för lokal dev i `environments/dev/db/schema.sql`). Det är samma DDL
som Tilt applicerar lokalt och som Atlas applicerar i produktion via
ConfigMap `foodflow-db-schema` och `AtlasSchema`.

```
┌──────────────┐       ┌──────────────────────┐
│ units        │◀──────│ ingredient_types     │
│ id, typ,     │       │ id, namn, kategori,  │
│ g/ml-faktor  │       │ default_unit_id      │
└──────────────┘       └──────┬───────────────┘
                              │
        ┌─────────────────────┼────────────────────────┐
        ▼                     ▼                        ▼
┌──────────────────┐  ┌────────────────┐   ┌─────────────────────┐
│ingredient_       │  │ product_       │   │ recipes             │
│conversions       │  │ mappings       │   │ id, titel, servings,│
│(enhet per ingr.) │  │(ingr.+butik →  │   │ ingredients JSONB,  │
└──────────────────┘  │ butiksprodukt) │   │ instructions JSONB, │
                      └───────┬────────┘   │ tags, källa, pris   │
┌──────────────┐              │            └─────────┬───────────┘
│ stores       │◀─────────────┘                      │
│ id, namn,    │              │                      │
│ chain_id     │              ▼                      │
└──────┬───────┘      ┌────────────────┐             │
       │              │ store_products │             │
       │              │ pris, enhet,   │             │
       │              │ price_per_kg   │             │
       │              └───────┬────────┘             │
       │                      │                      │
       ▼                      ▼                      ▼
┌──────────────────┐  ┌────────────────────┐  ┌─────────────────────┐
│ shopping_carts   │  │ shopping_cart_items│  │ week_plans          │
│ veckoplan, butik,│─▶│ ingr., produkt,    │  │ id, ISO-vecka, år   │
│ status, total    │  │ antal, pris, köpt  │  └──────────┬──────────┘
└──────────────────┘  └────────────────────┘             │
                                                         ▼
                                              ┌─────────────────────┐
                                              │ week_plan_recipes   │
                                              │ recept, portioner,  │
                                              │ dag, måltid, person │
                                              │ position, rester    │
                                              └─────────────────────┘

┌──────────────┐
│ app_settings │  key/value: default_store_id, openai_api_key m.m.
└──────────────┘
```

Värt att notera:

- Receptingredienser och instruktioner ligger som JSONB i `recipes` —
  ingrediensraden pekar på `ingredient_types.id` (eller ett namn om importen
  inte matchat någon typ).
- `week_plan_recipes.leftover_portions` = antal portioner som sparas som
  rester. `leftover_source_id` pekar på originalmåltiden och gör rester till
  en egen rad i veckoplanen (självreferens, `ON DELETE CASCADE`).
- `shopping_cart_items.is_checked` = köpt-markering, `is_resolved` = om
  produkten är vald, `is_optional` = valfri ingrediens.
- `store_products.gtin` = kanonisk GTIN/EAN för streckkodsuppslagning.
- `scanner_devices` = läsare kopplade till `user_id` + `store_id` med hashade
  bearer-tokens; `barcode_mappings` = GTIN → ingrediens + butiksprodukt per
  butik; `scanned_items` = beständig "att köpa"-lista från skannern;
  `barcode_scans` = logg och mappningskö (`pending` / `added` / `ignored`).
- `week_plans` har ett unikt index på `(year, week_number)`.

## Behörigheter och inloggning

- **Inloggning:** Zitadel OAuth 2.0 med PKCE i `server/api/auth/zitadel.get.ts`.
  Sessionen hanteras av `nuxt-auth-utils` med `NUXT_SESSION_PASSWORD`.
- **Klientmiddleware** (`app/middleware/auth.global.ts`) skickar oinloggade
  användare till `/login` för alla sidor utom `/` och `/login`.
- **Servermiddleware** (`server/middleware/auth.ts`) skyddar skrivande
  API-anrop (`POST`/`PUT`/`PATCH`/`DELETE`) med `requireUserSession`. Läsning
  (`GET`) är öppen så att SSR, readiness-probe och hydration fungerar.
  Undantag finns för `/api/auth/`, `/api/_auth/`, de två POST-sökningarna och
  `POST /api/scan` (eget bearer-token för läsare)
  `/api/stores/search` och `/api/ingredient-types/search`.
- I `NODE_ENV=development` hoppas båda kontrollerna över.

## Schema och seedning

- **Schema:** `environments/production/db/schema.sql` är sanningskällan.
  Ändra filen och låt Flux/Atlas applicera diffen – handredigera inte
  databasen. `environments/dev/db/schema.sql` används av lokal utveckling.
- **Seedning:** När Nitro-modulen laddas kör `server/utils/db.ts` `initDb()`,
  som är idempotent och seedar units, ingredienstyper, butiker, butiksprodukter,
  exempelrecept, enhetskonverteringar och produktmappningar. Det sker i varje
  poddstart (både `nuxt-app` och API-podden), så seederna måste vara
  idempotenta.

## Shared-logik

Affärslogik som måste ge samma resultat på klient och server ligger i
`src/nuxt/shared/utils/`:

| Fil | Ansvar |
|---|---|
| `iso-week.ts` | ISO-veckor, måndag/söndag, validering, förskjutning |
| `week-plan-order.ts` | Positioner vid drag-and-drop mellan dagar/måltider |
| `week-plan-leftovers.ts` | Resterår: får inte överstiga källmåltidens portioner |
| `ingredient-aggregate.ts` | Skala receptportioner och slå ihop ingredienser |
| `unit-conversion.ts` | Konvertera mellan enheter (generella + per ingrediens) |
| `pricing.ts` | Beräkna pris per ingrediens och varukorgsrad |
| `cart-aggregate.ts`, `cart-selection.ts`, `cart-export.ts` | Dubblettaggregering, urval och export |
| `mapping-*.ts` | Förslag, export, bulk-import av produktmappningar |
| `recipe-import.ts`, `url-safety.ts` | Importformat, URL-validering (SSRF-skydd) |

## Drift och GitOps

- `environments/production/app.yaml` är en Crossplane `App`-resurs
  (`platform.simonbrundin.com/v1alpha1`) som skapar deployments, services,
  HTTPRoute, CNPG-kluster, AtlasSchema och backup. **Redigera inte
  `spec.images` för hand** – CI uppdaterar både `nuxt`- och `api`-imagen via
  bot-PR vid merge till `main`.
- CI (`.github/workflows/commit.yaml`) kör `pnpm test` + `pnpm typecheck`,
  bygger en multi-arch-image (amd64/arm64) från `src/nuxt/Dockerfile` och
  publicerar till `ghcr.io/simonbrundin/foodflow`.
- Se [runbook.md](runbook.md) för drift, backup och felsökning.
