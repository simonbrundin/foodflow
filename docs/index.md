# Foodflow dokumentation

Foodflow planerar veckans middagar och skapar inköpslistor.

## Översikt

- Recept och veckoplanering
- Inköpslistor kopplade till butiksprodukter
- Receptimport och valfri AI-tolkning

## Arkitektur

- Webb och API: `src/nuxt` (Nuxt 4)
- API-slot: Nitro-servern i samma image, port 8080
- Databas: PostgreSQL (`foodflow-db`, CloudNativePG, 3 instanser)
- Deploy: Crossplane App `foodflow` i `environments/production`

## Länkar

- [Runbook](runbook.md)
- [README](../README.md)
