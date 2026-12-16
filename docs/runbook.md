# Runbook: foodflow

Veckoplanering av middagar med recept, portionsjustering och automatiska
inköpslistor.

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

- `nuxt-app` (1 replika) - Nuxt-frontend och Nitro.
- `rust-api` (2 replikor) - API:t, port 8080, health på `/api/settings`.

Extern trafik går via `simons-gateway` i namespace `envoy`:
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
| `foodflow-app-secrets` | `NUXT_OAUTH_ZITADEL_CLIENT_ID`, `NUXT_OAUTH_ZITADEL_DOMAIN`, `NUXT_OAUTH_ZITADEL_REDIRECT_URL`, `APP_URL`, `PGDATABASE`, `PGUSER`, `NUXT_SESSION_PASSWORD` |
| `foodflow-db-backup` | `ACCESS_KEY_ID`, `ACCESS_SECRET_KEY` för R2-backupen |

Dekrypt: `sops --decrypt environments/production/secrets/<fil>.enc.yaml`.

## Felsökning

- **Appen blir inte Ready efter deploy:** `describe app foodflow` visar
  kompositionens status; `kubectl get events -n foodflow --sort-by=.lastTimestamp`
  visar Crossplane/pod-händelser.
- **Readiness mot `/api/settings` failar:** readiness är en billig läsning mot
  `app_settings`; saknas schemat blir podden NotReady (inte restart-loop) och
  Atlas-jobbet syns i `kubectl -n foodflow get jobs,pods`.
- **API 502/504:** kontrollera `rust-api`-poddarna och HTTPRoute
  `foodflow-api-route` (prefix `/api` -> `rust-api-service:8080`).
- **OIDC-inloggning:** client-id/secret och redirect-URL ligger i
  `foodflow-app-secrets`, inte i manifesten.
- **GitOps-drift:** `flux get kustomization foodflow --context admin@cluster1`
  visar senaste revision och om någon resurs avvisats.

## Eskalering

Ägare: `simonbrundin`. Tier: 3. Se tjänstens sida i katalogen för status och
beroenden.
