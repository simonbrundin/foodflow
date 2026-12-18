# Foodflow dokumentation

> **Senaste uppdaterad:** 2026-12-19

Foodflow planerar veckans middagar och skapar inköpslistor kopplade till
faktiska butiksprodukter och priser.

## Översikt

Applikationen är en Nuxt 4-applikation (webb + Nitro-API i samma kodbas och
samma container-image) med PostgreSQL som databas. Den har fem
huvudområden:

| Område | Vad det gör |
|---|---|
| **Recept** | Receptdatabas med ingredienser, enheter, priser, duplicering och import (URL, batch och AI). |
| **Veckoplanering** | Planera recept per ISO-vecka, dag, måltid och person. Portioner, rester, drag-and-drop, kopiera/radera vecka. |
| **Varukorg** | Aggregera veckoplanens ingredienser, matcha mot butiksprodukter via produktmappningar, räkna pris, byta produkt, markera köpt och exportera. |
| **Butiker & mappningar** | Butiker med kedjor, produktsynk (Willys, Hemköp, Coop, ICA) och mappning ingrediens → produkt. |
| **Inställningar & inloggning** | Standardbutik, OpenAI-nyckel och Zitadel OAuth (PKCE). |

## Snabblankar

- [Arkitektur](architecture.md) – systemstruktur, datamodell, behörigheter och seedning
- [Så fungerar det](workflow.md) – recept, veckoplan, varukorg, mappning, priser och enheter
- [API-referens](api.md) – alla HTTP-endpoints grupperade per område
- [Köra och utveckla](running.md) – lokal utveckling, Tilt, tester och CI/deploy
- [Runbook](runbook.md) – drift, deploy, databas, backup och felsökning i produktion

## Arkitektur i ett nät

```
┌──────────────────────────────────────────────────────────────────────┐
│                         foodflow.simonbrundin.com                    │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│   Webbläsare                                                         │
│       │  https                                                        │
│       ▼                                                              │
│   simons-gateway (envoy)                                             │
│       ├── /            ──▶ nuxt-app (1 replika)                      │
│       │                     Nuxt 4 + SSR + Nitro, port 80             │
│       └── /api         ──▶ rust-api-service (2 replikor)             │
│                             samma Nuxt/Nitro-image, port 8080        │
│                                     │                                │
│                                     ▼                                │
│                             PostgreSQL foodflow-db                    │
│                             (CloudNativePG, 3 instanser)              │
│                                                                      │
└──────────────────────────────────────────────────────────────────────┘
```

Både `nuxt-app` och API-sloten (`rust-api`) kör **samma image** byggd från
`src/nuxt`. Skillnaden är bara miljövariabler: API-podden kör Nitro-servern
på port 8080 och hanterar `/api`, medan `nuxt-app` renderar sidorna på
port 80. Resurserna skapas av Crossplane-appen `foodflow` i
`environments/production/app.yaml`, inte av handskrivna Deployment-manifest.

## Källkod i korthet

```
foodflow/
├── src/nuxt/
│   ├── app/          # Vue-sidor, layout, komponenter, middleware, typer
│   ├── server/       # Nitro-API-rutter, middleware och server/utils
│   ├── shared/       # Domäntyper + ren affärslogik delad av klient och server
│   └── tests/        # Vitest-tester
├── environments/
│   ├── production/   # App-XR, schema.sql, secrets, HTTPRoute
│   ├── common/       # Referensmanifest för plattformsresurser
│   └── dev/          # Lokal dev: schema, seed, Tilt, docker-compose
├── specs/            # Detaljerade funktionsspecifikationer
└── docs/             # Denna dokumentation + runbook
```
