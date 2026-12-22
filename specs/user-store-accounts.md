---
status: implemented
priority: high
tags: [stores, willys, auth, integration]
created: 2026-12-22
---

# Butikskonton per användare

## Bakgrund

Appen har tidigare haft en enda Willys-inloggning (`WILLYS_USERNAME` /
`WILLYS_PASSWORD`) som delades av alla användare – varje varukorgs-export gick
till samma Willys-konto. Varje inloggad användare ska kunna koppla sitt eget
konto per butikskedja (ICA och Willys).

## Beskrivning

- Tabell `user_store_accounts`: `user_id` (Zitadel-sub), `chain_id`, `username`,
  `secret_encrypted`, `last_verified_at`, `created_at`, `updated_at`,
  unik per `(user_id, chain_id)`.
- Lösenord krypteras med AES-256-GCM i appen innan det sparas. Nyckeln härleds
  med HKDF-SHA256 från `STORE_CREDENTIALS_KEY` om satt, annars
  `NUXT_SESSION_PASSWORD`; i utvecklingsläge finns en fast dev-nyckel.
  Klartext lämnar aldrig servern och API:et returnerar aldrig hemligheten.
- API (kräver session):
  - `GET /api/store-accounts` – listar inloggad användares kopplingar.
  - `PUT /api/store-accounts/:chainId` – skapar/uppdaterar
    `{ username, password }` (för ICA: personnummer + lösenord); 400 för kedjor
    utan kontostöd.
  - `DELETE /api/store-accounts/:chainId` – tar bort kopplingen (404 om ingen finns).
  - `POST /api/store-accounts/:chainId/test` – loggar in och ut mot butiken med
    sparade uppgifter, sätter `last_verified_at`; 502 vid avvisad inloggning.
- `POST /api/cart/:id/willys` använder den inloggade användarens Willys-konto.
  Saknas koppling ger 400 med instruktion att ansluta under
  Inställningar → Anslutningar. `WILLYS_USERNAME` / `WILLYS_PASSWORD` används
  endast i utvecklingsläge (dev-användaren) – aldrig som fallback i produktion,
  så att två användare aldrig delar konto.
- UI: `/settings/connections` (fliken "Anslutningar" på `/settings`) visar
  status och låter användaren spara, testa, ändra och ta bort Willys-kontot.
- Kedjor som stöder kontokoppling listas i `ACCOUNT_CONNECTABLE_CHAIN_IDS` i
  `shared/utils/store-chains.ts` (ICA och Willys: `['ica', 'willys']`).

## Acceptanskriterier

- [x] Varje användare har en egen Willys-koppling (en per användare och kedja)
- [x] Lösenord sparas aldrig i klartext och returneras aldrig av API:t
- [x] Användaren kan spara, testa, ändra och ta bort kopplingen
- [x] Varukorgspushen använder den inloggade användarens konto; saknad koppling ger tydligt 400
- [x] Produktion delar aldrig ut en gemensam env-inloggning till andra användare
- [x] Enhetstester för kryptering och credential-upplösning

## Anteckningar

- 2026-12-22 (ICA): Lade till ICA-kontot i Anslutningar. ICA loggar in mot
  Handla via IMS `IcaCustomers` (personnummer normaliserat till 12 siffror +
  lösenord) och kan fylla ICA-varukorgen; se [ica-cart](ica-cart.md).
- 2026-12-22: Implementerat och verifierat lokalt (vitest 195/195, typecheck 0,
  build 0; röktest mot temporär Postgres 16 + `nuxt dev`: CRUD, upsert,
  validering, krypterad rad i databasen, isolering mellan användare,
  Willys-push utan koppling → 400, SSR-sidan 200). Ej committat/deployat ännu.
