# Foodflow

> Planera veckans middagar och skapa smarta inköpslistor

## Concept

Foodflow är en meal kit-applikation inspirerad av Hello Fresh. Planera vilka
recept du vill laga under veckan, och låt appen skapa en inköpslista baserat
på ingredienserna – kopplad till produkter i din favoritbutik. Rester från
lagade måltider kan planeras in i veckan utan att köpas igen, och
inköpslistan kan exporteras som text, Google Keep eller Markdown.

## Features

- 📅 **Veckoplanering** – Välj recept för veckan med portionsjustering, dag,
  måltid och person. Navigera mellan ISO-veckor, kopiera/radera vecka och
  drag-and-drop för att flytta recept.
- 🍲 **Rester** – Ange hur många portioner som sparas från en måltid och
  planera in resterna på en annan dag. Rester räknas inte med i inköpslistan.
- 📚 **Receptdatabas** – Sök och filtrera bland recept, duplicera, redigera
  ingredienser och se pris per portion.
- 🛒 **Smart inköpslista** – Aggregera veckoplanens ingredienser, konvertera
  enheter (t.ex. dl → g), koppla till butiksprodukter, byta produkt, markera
  köpt och exportera.
- 🛍️ **Butikskonton** – Koppla ditt ICA- eller Willys-konto och fyll din
  riktiga butiksvarukorg direkt från inköpslistan.
- 🏪 **Flera butiker** – Stöd för ICA, Willys, Coop, Hemköp m.fl. med
  produktsök och produktsynk.
- 🔗 **Produktmappning** – Koppla ingredienser till specifika produkter per
  butik; förslag, bulk-import och export (JSON/CSV).
- 📷 **Streckkodsskanner** – Koppla en läsare till din användare och skanna
  förpackningar som slängs; kända streckkoder läggs i den beständiga listan
  *Scannade varor* och okända mappas en gång under Inställningar → Skannrar.
- 📥 **Receptimport** – Importera recept från URL (JSON-LD), batch och med
  AI-tolkning av inklistrad text.
- 🔐 **Inloggning** – Zitadel OAuth 2.0 med PKCE.

## Dokumentation

- [Dokumentationsöversikt](docs/index.md)
- [Arkitektur](docs/architecture.md) – systemstruktur, datamodell, behörigheter
- [Så fungerar applikationen](docs/workflow.md) – recept, veckoplan, varukorg, mappning, priser
- [API-referens](docs/api.md) – alla HTTP-endpoints
- [Köra och utveckla](docs/running.md) – lokal utveckling, Tilt, tester, CI
- [Runbook](docs/runbook.md) – drift, deploy, databas, backup och felsökning i produktion

## Tech Stack

- **Framework**: [Nuxt 4](https://nuxt.com) med Nitro-server (SSR + API i samma app)
- **UI**: [Nuxt UI](https://ui.nuxt.com) + Tailwind CSS
- **Database**: PostgreSQL (node-postgres/`pg`); schemat ägs deklarativt av Atlas
- **Auth**: Zitadel OAuth 2.0 (PKCE) via `nuxt-auth-utils`
- **Icons**: Lucide
- **State**: Pinia
- **Testing**: Vitest

## Getting Started

### 1. Konfigurera OpenAI (valfritt)

För AI-parsning av recept behöver du en OpenAI API-nyckel (kan också anges i
appens inställningar):

```bash
cat > .env << EOF
OPENAI_API_KEY=sk-your-api-key-here
EOF
```

> Få en API-nyckel på https://platform.openai.com/api-keys

### 2. Starta PostgreSQL och läs in schemat

```bash
docker compose up -d
docker exec -i foodflow-db psql -U postgres -d foodflow \
  < environments/dev/db/schema.sql
```

Seed-data (enheter, ingredienser, butiker, exempelrecept m.m.) laddas
automatiskt av appen vid start.

### 3. Installera dependencies

```bash
cd src/nuxt
pnpm install
```

### 4. Starta utvecklingsserver

```bash
pnpm dev
```

Appen körs på http://localhost:3000. I dev-läge är inloggningen avstängd.

Alternativ med Tilt (inkl. pgAdmin, ChartDB och schema-viewer): se
[Köra och utveckla](docs/running.md).

### 5. Miljövariabler (valfritt)

Skapa en `.env`-fil:

```env
PGHOST=localhost
PGPORT=5432
PGDATABASE=foodflow
PGUSER=postgres
PGPASSWORD=postgres
```

Standardvärdena ansluter till Docker Compose PostgreSQL. Fullständig lista
över miljövariabler (inkl. OAuth och sessionsnyckel) finns i
[docs/running.md](docs/running.md#miljövariabler).

## Database Schema

```
┌─────────────────────┐     ┌──────────────────────────┐
│  units              │◀────│  ingredient_types        │
├─────────────────────┤     ├──────────────────────────┤
│  ingredient_conversions     │  recipes (JSONB-ingr.)   │
├─────────────────────┤     ├──────────────────────────┤
│  stores             │     │  store_products          │
├─────────────────────┤     ├──────────────────────────┤
│  product_mappings   │     │  shopping_carts          │
├─────────────────────┤     ├──────────────────────────┤
│  shopping_cart_items│     │  week_plans              │
├─────────────────────┤     ├──────────────────────────┤
│  week_plan_recipes  │     │  app_settings            │
└─────────────────────┘     └──────────────────────────┘
```

Se [Arkitektur → Datamodell](docs/architecture.md#datamodell) för
relationer, kolumner och rester-/köpt-fält.

## API Routes

API:t är Nitro-servern i samma Nuxt-app. Fullständig referens med metoder,
parametrar och behörighetsregler finns i [docs/api.md](docs/api.md).

| Område | Exempel |
|---|---|
| Health | `GET /health`, `GET /api/health` |
| Auth | `GET /api/auth/zitadel` |
| Recept | `GET/POST /api/recipes`, `POST /api/recipes/import`, `POST /api/recipes/parse-ai` |
| Veckoplan | `GET /api/week-plan/current`, `GET /api/week-plan/week/:year/:week`, `POST /api/week-plan/:id/copy` |
| Varukorg | `GET/POST /api/cart`, `POST /api/cart/generate`, `POST /api/cart/:id/aggregate`, `GET /api/cart/:id/export` |
| Butiker | `GET/POST /api/stores`, `POST /api/stores/search`, `POST /api/stores/:id/products/sync` |
| Mappningar | `GET/POST /api/mappings`, `GET /api/mappings/suggest/:ingredientTypeId`, `POST /api/mappings/bulk` |
| Inställningar | `GET/PUT /api/settings`, `GET /api/units`, `GET/POST /api/ingredient-conversions` |

## Scripts

```bash
pnpm dev          # Start development server
pnpm build        # Build for production
pnpm preview      # Preview production build
pnpm typecheck    # Run TypeScript checks
pnpm test         # Run tests
```

## Deploy

Push till `main` utlöser CI som testar, bygger en image till
`ghcr.io/simonbrundin/foodflow` och öppnar en bot-PR som uppdaterar
`environments/production/app.yaml`. Flux och Crossplane rullar ut ändringen.
Se [runbook.md](docs/runbook.md).

## License

MIT
