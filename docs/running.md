# Köra och utveckla

> **Senaste uppdaterad:** 2026-12-19

## Förutsättningar

- Node 24+ och pnpm 12.5.1 (samma version som i `package.json` och CI)
- Docker
- För Tilt/kind: `tilt`, `kubectl`, `kustomize` (och `kind`/`ctlptl` för
  kind-läget)
- PostgreSQL 16 eller 17

## Alternativ 1: Tilt (rekommenderat)

`environments/dev/Tiltfile` har två lägen beroende på kube-kontext:

### Lokalt Docker-läge (ingen kluster krävs)

Körs när kontexten inte är `kind-foodflow`. Startar allt i Docker:
PostgreSQL med `schema.sql` applicerat, Nuxt dev-server, pgAdmin, pg-view,
ChartDB och en schema-server.

```bash
cd src/nuxt && pnpm install   # en gång; node_modules är host-monterad
cd ../../environments/dev
tilt up
```

| Tjänst | URL |
|---|---|
| Nuxt | <http://localhost:3500> |
| PostgreSQL | `localhost:5433` |
| pgAdmin | <http://localhost:3502> (admin@pg.app / admin@pg.app) |
| pg-view | <http://localhost:3503> |
| ChartDB | <http://localhost:3504> |
| Schema-viewer | <http://localhost:8080> |

I dev-läge är `NODE_ENV=development` och både klient- och server-auth är
avstängda, så du kan testa utan Zitadel. Seedningen körs automatiskt av Nitro
vid start.

### Kind-läge

Körs när kontexten heter `kind-foodflow` (se `scripts/setup-kind.sh`).
Bygger dev-imagen från `src/nuxt/Dockerfile.dev`, deployar
`environments/dev` med kustomize och använder Tilts live-update för
`app/`, `server/` och `shared/`.

| Tjänst | URL |
|---|---|
| Nuxt (`foodflow-app`) | <http://localhost:3500> |
| API (`foodflow-api`) | <http://localhost:3501> |
| PostgreSQL | `localhost:5433` |
| pgAdmin | <http://localhost:30002> |
| ChartDB | <http://localhost:3504> |

## Alternativ 2: Docker Compose + `pnpm dev`

Snabbaste vägen utan Tilt. Observera att schemafilen måste laddas in i
databasen – `/api` och seedningen skapar inte tabeller själva.

```bash
# 1. Starta PostgreSQL (root docker-compose.yml, port 5432)
docker compose up -d

# 2. Läs in schemat
docker exec -i foodflow-db psql -U postgres -d foodflow \
  < environments/dev/db/schema.sql

# 3. Starta Nuxt i dev-läge
cd src/nuxt
pnpm install
pnpm dev
```

Appen körs på <http://localhost:3000>. Standardvärdena i `server/utils/db.ts`
pekar på `localhost:5432`, databas `foodflow`, användare/lösen `postgres`.

Det finns också `environments/dev/docker-compose.backend.yml`, som bygger
`Dockerfile.dev`, startar Postgres på port 5432 med schemat monterat i
`/docker-entrypoint-initdb.d/` och API-servern på port 8080.

## Alternativ 3: Tester och typkontroll

```bash
cd src/nuxt
pnpm test        # Vitest: shared/utils + server/utils (ingen DB krävs)
pnpm typecheck   # nuxt typecheck / vue-tsc
pnpm build       # produktionsbuild (.output)
pnpm preview     # förhandsvisa bygget
```

## Miljövariabler

| Variabel | Default / var | Beskrivning |
|---|---|---|
| `PGHOST` | `localhost` | PostgreSQL-host |
| `PGPORT` | `5432` | PostgreSQL-port |
| `PGDATABASE` | `foodflow` | Databasnamn |
| `PGUSER` | `postgres` | Användare |
| `PGPASSWORD` | `postgres` | Lösenord |
| `NODE_ENV` | – | `development` stänger av auth-middleware; `production` i drift |
| `HOST` / `PORT` | `0.0.0.0` / `3000` | Nitro-serverns bindning. `nuxt-app` kör port 80 och API-sloten 8080 i produktion. |
| `NUXT_PUBLIC_APP_URL` | `''` | Publik bas-URL, t.ex. `https://foodflow.simonbrundin.com` |
| `NUXT_PUBLIC_API_URL` | sätts i `app.yaml` | Publik API-bas (`.../api`); klienten använder annars relativa `/api`. |
| `NUXT_SESSION_PASSWORD` | – | Hemlighet för `nuxt-auth-utils`-sessionen (minst 32 tecken) |
| `NUXT_OAUTH_ZITADEL_CLIENT_ID` | – | Zitadel OAuth-klient-ID |
| `NUXT_OAUTH_ZITADEL_DOMAIN` | – | Zitadel-domän, t.ex. `auth.simonbrundin.com` |
| `NUXT_OAUTH_ZITADEL_REDIRECT_URL` | `<appUrl>/api/auth/zitadel` | Registrerad callback-URL |
| `APP_URL` | – | Appens absoluta URL (används som fallback för redirect) |
| `OPENAI_API_KEY` | – | OpenAI-nyckel för AI-import; annars används `app_settings.openai_api_key` |

I produktion kommer PG- och OAuth-värdena från secrets (`foodflow-db-app`,
`foodflow-app-secrets`) via `environments/production/app.yaml`.

## Docker-image

`src/nuxt/Dockerfile` är en multi-stage-build:

1. **Build:** `node:lts-alpine` med pnpm 12.5.1, `pnpm fetch` +
   `pnpm install --offline --frozen-lockfile`, `nuxi prepare` och
   `pnpm run build`. Byggs på native-arkitektur (`$BUILDPLATFORM`) för att
   undvika QEMU-problem vid arm64-publicering.
2. **Runtime:** minimal `node:lts-alpine`, endast `.output`, körs som `node`,
   `CMD ["node", "server/index.mjs"]`.

Samma image används för både `nuxt-app` och API-sloten (`rust-api`).

## CI och deploy

```
push till main (src/nuxt/** eller workflowen)
        │
        ▼
verify: pnpm test + pnpm typecheck
        │
        ▼
build-publish-image: amd64 + arm64 → ghcr.io/simonbrundin/foodflow
        │
        ▼
update-deployment: bot-PR ändrar spec.images.nuxt + spec.images.api
                   i environments/production/app.yaml
        │
        ▼
merge till main → Flux applicerar App-XR → Crossplane rullar ut
```

`spec.images` i `environments/production/app.yaml` ska aldrig redigeras för
hand. Se [runbook.md](runbook.md) för deploy, rollback och felsökning.

## Ändra databasschemat

1. Redigera `environments/production/db/schema.sql` (sanningskällan).
2. Håll `environments/dev/db/schema.sql` i synk för lokal utveckling.
3. Skicka ändringen via git – Atlas applicerar diffen deklarativt vid nästa
   Flux-reconcile i produktion (ConfigMap `foodflow-db-schema` → `AtlasSchema`
   `foodflow-db-schema`). Gör inga manuella DDL-ändringar i produktions-DB:n.
4. Lokalt: starta om Tilt (schemat laddas in i dev-databasen) eller läs in
   filen manuellt enligt ovan.
