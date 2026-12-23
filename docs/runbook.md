# Runbook: foodflow

Veckoplanering av middagar med recept, portionsjustering och automatiska
inköpslistor.

> Detta är drift-runbooken för produktion. För hur applikationen fungerar, se
> [index.md](index.md), [architecture.md](architecture.md),
> [workflow.md](workflow.md) och [api.md](api.md). För lokal utveckling, se
> [running.md](running.md).

| | |
|---|---|
| URL | <https://foodflow.simonbrundin.com> |
| Namespace | `foodflow` |
| Flux-kustomization | `foodflow` i `flux-system` (källa: `github.com/simonbrundin/foodflow`) |
| Manifests | `environments/production` (Crossplane App + schema/secrets) |
| CI | `.github/workflows/commit.yaml` |

## Vad tjänsten gör

Appen består av två deployments som skapas av en Crossplane `App`-resurs
(`platform.simonbrundin.com/v1alpha1`, namn `foodflow`):

- `nuxt-app` (1 replika) - SSR-renderade sidor (Nuxt + Nitro) på port 80.
- `rust-api` (2 replikor) - API-sloten, port 8080, readiness på
  `/api/settings` och liveness på `/health`. Trots namnet kör den **samma
  Nuxt/Nitro-image** som `nuxt-app`; skillnaden är bara port och env.

Båda deploymenten använder samma image-digest i `spec.images.nuxt` och
`spec.images.api`. Extern trafik går via `simons-gateway` i namespace `envoy`:
`foodflow-service` tar `/`, och `rust-api-service:8080` tar `/api` (HTTPRoute
`foodflow-api-route`). Domänen är `foodflow.simonbrundin.com`.

Resurserna (deployments, services, routes, databas, AtlasSchema, backup) ägs av
Crossplane-kompositionen, inte av handskrivna Deployment-manifest i detta repo.
`environments/common/` innehåller referensmanifest för motsvarande resurser.

## Deploy

`environments/production/app.yaml` är en `App`-resurs. Kommentaren i filen är
viktig: **redigera inte `spec.images` för hand** - fälten uppdateras av
`.github/workflows/commit.yaml` när kod mergas till `main` (bot-PR på branch
`bot/update-foodflow-images` som ändrar `environments/production/app.yaml`).

```bash
# Se status för Crossplane-appen och poddarna
kubectl --context admin@cluster1 -n foodflow get apps.platform.simonbrundin.com
kubectl --context admin@cluster1 -n foodflow describe app foodflow
kubectl --context admin@cluster1 -n foodflow get deploy,pods
kubectl --context admin@cluster1 -n foodflow logs deploy/nuxt-app --tail=100
kubectl --context admin@cluster1 -n foodflow logs deploy/rust-api --tail=100

# Tvinga Flux att läsa om git (t.ex. efter merge)
flux reconcile kustomization foodflow --with-source --context admin@cluster1
```

## Rollback

Rulla tillbaka genom att merge:a en ändring som sätter föregående image-digest
i `environments/production/app.yaml` (eller `git revert` av bot-PR:en). Flux
applicerar ändringen och Crossplane uppdaterar deploymenten. Crossplane-resursen
har `timeout: 30s` och healthPath `/api/settings`; håll koll på att appen blir
`Ready` efter bytet.

Schemapåverkan: `environments/production/db/schema.sql` appliceras deklarativt av
Atlas. En schemaändring rullas tillbaka genom att återställa `schema.sql` i git,
inte genom att handredigera databasen.

## Databas och backup

- CloudNativePG-kluster `foodflow-db` i namespace `foodflow`, 3 instanser,
  2 Gi lagring (skapas av App-kompositionen).
- Anslutningssträng: secret `foodflow-db-app` (CNPG skapar den; appen läser
  `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`).
- Schema: `environments/production/db/schema.sql` via ConfigMap
  `foodflow-db-schema` och AtlasSchema `foodflow-db-schema`.
- Backup: App-kompositionen skapar ObjectStore för
  `s3://plan-backups/foodflow-db` (retention 30 dagar) och daglig
  `ScheduledBackup` med schema `"0 30 5 * * *"` (05:30). R2-nycklarna ligger i
  secret `foodflow-db-backup`.
- Återställning: se `infrastructure/docs/backup-och-aterstallning.md`.

```bash
kubectl --context admin@cluster1 -n foodflow get clusters.postgresql.cnpg.io
kubectl --context admin@cluster1 -n foodflow get objectstores,scheduledbackups
kubectl --context admin@cluster1 -n foodflow get backups.postgresql.cnpg.io
```

## Hemligheter

SOPS-krypterade filer i `environments/production/secrets/` (dekrypteras av
Flux med `sops-age`). Klartext ligger i 1Password.

| Secret | Innehåll (namn) |
|---|---|
| `foodflow-app-secrets` | `NUXT_OAUTH_ZITADEL_CLIENT_ID`, `NUXT_OAUTH_ZITADEL_DOMAIN`, `NUXT_OAUTH_ZITADEL_REDIRECT_URL`, `APP_URL`, `PGDATABASE`, `PGUSER`, `NUXT_SESSION_PASSWORD`, `WILLYS_USERNAME`, `WILLYS_PASSWORD` (endast dev-fallback, används inte i produktion) |
| `foodflow-db-backup` | `ACCESS_KEY_ID`, `ACCESS_SECRET_KEY` för R2-backupen |

Dekrypt: `sops --decrypt environments/production/secrets/<fil>.enc.yaml`.

## Prisspårning

Dagligen sparas ett prissnapshot per mappad butiksprodukt (se
[specs/price-history.md](../specs/price-history.md)). Körningen sker i
nuxt-app-podden (`server/plugins/price-snapshot-scheduler.ts`, 512 MiB) med en
Postgres advisory lock och högst en körning per svensk kalenderdag. Api-podden
(`PORT=8080`, 256 MiB) hoppar över timern eftersom Chromium-refreshen behöver
mer minne. Stäng av med `PRICE_SNAPSHOT_SCHEDULER_DISABLED=true`.

```bash
# Se senaste körningar och fel
kubectl --context admin@cluster1 -n foodflow exec foodflow-db-1 -c postgres -- \
  psql -U postgres -d app -c "SELECT started_at, finished_at, status, products_checked, products_updated, error_message FROM price_scrape_runs ORDER BY started_at DESC LIMIT 5;"

# Tvinga en manuell körning (kräver admin-session; proxas till nuxt-app i prod)
curl -X POST https://foodflow.simonbrundin.com/api/price-history/capture -b <session-cookie>
```

Willys/Hemköp och Coop kräver ingen extra konfiguration. ICA ligger bakom AWS
WAF, men prisspårningen förnyar cookien helt automatiskt: stealth-headless
Chromium (`playwright-core` + `/usr/bin/chromium` i runtime-imagen) löser
JS-challengen, verifierar svaret mot `bop` och sparar cookien i
`store_scrape_sessions`. Vid WAF-challenge görs uppslaget om en gång. Inget
manuellt cookie eller secret behövs; misslyckas en förnyelse hamnar felet per
ICA-produkt i `price_scrape_runs.errors` medan övriga kedjor fortsätter.
Saknade produktkoder för mappade produkter kan fyllas i under
`/settings/stores` → **Saknade produktkoder**.

Om du vill felsöka WAF-lösningen lokalt finns `node scripts/ica-waf-cookie.mjs`
(skriver en Cookie-header till stdout; används inte av driften).

## Felsökning

- **Appen blir inte Ready efter deploy:** `describe app foodflow` visar
  kompositionens status; `kubectl get events -n foodflow --sort-by=.lastTimestamp`
  visar Crossplane/pod-händelser.
- **Readiness mot `/api/settings` failar:** readiness är en billig läsning mot
  `app_settings`; saknas schemat blir podden NotReady (inte restart-loop) och
  Atlas-jobbet syns i `kubectl -n foodflow get jobs,pods`. Liveness är `/health`
  (svarar 200 utan DB-åtkomst); `/api/health` rapporterar även
  `database: ok/unavailable`.
- **Saknade recept eller tom lista efter host-omstart:** `initDb()` i Nitro
  seedar idempotent vid poddstart (units, ingredienser, butiker, produkter,
  exempelrecept, konverteringar, mappningar); schemat ägs av
  `environments/production/db/schema.sql` via Atlas.
- **API 502/504:** kontrollera `rust-api`-poddarna och HTTPRoute
  `foodflow-api-route` (prefix `/api` -> `rust-api-service:8080`).
- **OIDC-inloggning:** client-id/secret och redirect-URL ligger i
  `foodflow-app-secrets`, inte i manifesten.
- **"Lägg i Willys varukorg" ger 400/502:** 400 ("Inget Willys-konto är
  kopplat") betyder att den inloggade användaren inte anslutit sitt
  Willys-konto under Inställningar → Anslutningar (`user_store_accounts`,
  lösenord AES-256-GCM-krypterat med nyckel från `STORE_CREDENTIALS_KEY`
  eller `NUXT_SESSION_PASSWORD`). 502 betyder att Willys avvisat inloggningen
  eller att deras API ändrats; flödet är ren HTTP (ingen webbläsare) och
  lägger aldrig order – användaren skickas till willys.se/varukorg och
  betalar själv.
- **GitOps-drift:** `flux get kustomization foodflow --context admin@cluster1`
  visar senaste revision och om någon resurs avvisats.

## Eskalering

Ägare: `simonbrundin`. Tier: 3. Se tjänstens sida i katalogen för status och
beroenden.
