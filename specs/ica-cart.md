---
status: implemented
priority: high
tags: [stores, ica, cart, integration]
created: 2026-12-22
---

# ICA-varukorg

## Bakgrund

Från Foodflows varukorg ska användaren kunna fylla sin riktiga ICA-varukorg
(Handla) och sedan skickas till handla.ica.se för utcheckning och betalning,
precis som för Willys.

## Beskrivning

Knappen **"Lägg i ICA varukorgen"** visas i `/cart` när varukorgens butik är
ICA. Den anropar `POST /api/cart/:id/ica` som:

1. Läser varukorgen (måste tillhöra kedjan `ica`), hoppar över köpta varor
   (`is_checked`) och räknar om mängder till hela förpackningar med samma
   planering som Willys (`shared/utils/willys-cart.ts`).
2. Validerar att varje vara har en ICA-produktkod (`store_products.external_id`)
   innan något skrivs. För ICA är koden Handlas produkt-UUID (`productId`).
3. Loggar in mot ICA Handla via ren HTTP: butikens `/stores/<storeId>/login`
   → IMS `Oauth`-auktorisering för klienten `OcadoB2C` → IMS
   `POST /authn/authenticate/IcaCustomers` med personnummer (normaliserat till
   12 siffror) och lösenord → redirect tillbaka till
   `handlaprivatkund.ica.se/sso-login` som sätter sessionscookien.
4. Hämtar CSRF-token ur butikssidans HTML (`"csrf":{"token":"..."}`), läser
   nuvarande varukorg (`GET /stores/<storeId>/api/cart/v1/carts/active`) och
   räknar diff per Foodflow-produkt.
5. Skickar **ett** `POST /stores/<storeId>/api/cart/v1/carts/active/apply-quantity`
   med `X-CSRF-TOKEN` och `[{ productId, quantity }]`. Handla tolkar `quantity`
   som ett **delta** (positivt lägger till, negativt drar ifrån, 0 tar bort).
   Diffen gör därför anropet idempotent. Produkter som inte finns i
   Foodflow-listan skickas aldrig, så övriga varor i kundens ICA-varukorg
   lämnas orörda.
6. Returnerar `cartUrl: https://handlaprivatkund.ica.se/stores/1004599/basket`;
   UI:t navigerar dit. Inget orderläggande eller betalning sker i Foodflow.

### Handla-kontrakt

| Steg | Anrop |
|------|-------|
| Login-start | `GET https://handlaprivatkund.ica.se/stores/1004599/login` (302 till IMS) |
| IMS-authorize | `GET https://ims.icagruppen.se/oauth/v2/authorize?...&client_id=OcadoB2C&redirect_uri=https://handlaprivatkund.ica.se/sso-login` |
| Lösenordsformulär | `GET/POST https://ims.icagruppen.se/authn/authenticate/IcaCustomers` (`userName`, `password`) |
| CSRF | `GET /stores/1004599/` – token ur HTML |
| Läs varukorg | `GET /stores/1004599/api/cart/v1/carts/active` |
| Uppdatera | `POST /stores/1004599/api/cart/v1/carts/active/apply-quantity` med `X-CSRF-TOKEN`, `Origin`, `Referer`, JSON-body `[{productId, quantity}]` |

Cookies måste bevaras mellan domänerna (`handlaprivatkund.ica.se` och
`ims.icagruppen.se`), inklusive sökvägsstyrda cookies. Vid 403 på
`apply-quantity` förnyas CSRF-token och anropet görs om en gång.

### Butikskonton

Varje användare kopplar sitt eget ICA-konto under Inställningar → Anslutningar
(`/settings/connections`) med personnummer + lösenord; se
[user-store-accounts](user-store-accounts.md). Uppgifterna lagras krypterat i
`user_store_accounts` (kedja `ica`) och `POST /api/cart/:id/ica` använder den
inloggade användarens konto. `POST /api/store-accounts/ica/test` loggar in och
läser varukorgen för att verifiera kopplingen.

### Produktkod och butiks-id

- Handla-butiken som används är `1004599` (`DEFAULT_ICA_STORE_ID`), samma butik
  som produktsynken använder.
- `parseIcaProducts` sparar numera Handlas `productId` (UUID) i `external_id`
  före `retailerProductId`, eftersom `apply-quantity` kräver UUID:t. Redan
  synkade ICA-produkter behöver synkas om för att få UUID:n i `external_id`.

## API-kontrakt

| Metod | Endpoint | Beskrivning |
|-------|----------|-------------|
| `POST` | `/api/cart/:id/ica` | Fyll användarens ICA-varukorg (Handla) från varukorgen; returnerar `cartUrl`. |
| `POST` | `/api/store-accounts/ica/test` | Verifiera sparat ICA-konto (inloggning + läs varukorg). |

## Acceptanskriterier

- [x] ICA kan kopplas under Inställningar → Anslutningar (personnummer + lösenord)
- [x] Inloggning mot Handla sker utan webbläsare via IMS `IcaCustomers`
- [x] Knapp i varukorgen för ICA som fyller Handlas varukorg
- [x] Idempotent synk med relativa kvantitetsändringar (delta)
- [x] Befintliga varor i ICA-varukorgen som inte finns i listan tas aldrig bort
- [x] Varor markerade som köpta hoppas över
- [x] Saknad produktkod eller omöjlig förpackningsomvandling ger tydligt fel innan något skrivs
- [x] Redirect till handla.ica.se för utcheckning
- [x] Enhetstester för ICA-klienten, inloggning, cookiehantering och CSRF-förnyelse

## Anteckningar

- 2026-12-22: Implementerat. Kod: `server/utils/ica-client.ts`,
  `server/api/cart/[id]/ica.post.ts`, `server/utils/cart-push.ts`,
  `app/components/store/ConnectionCard.vue` samt uppdaterad
  `app/pages/settings/connections.vue` och `app/pages/cart/index.vue`.
  Verifierat med vitest (221 tester), typecheck, build och röktest mot temporär
  Postgres + `nuxt dev`: `/settings/connections` 200 med ICA- och Willys-kort,
  PUT/list/test/DELETE för `/api/store-accounts/ica` (krypterad rad `v1:` i DB).
  Committat i `070d36ce`; live i prod 2026-12-22 23:40 via imagen
  `ghcr.io/simonbrundin/foodflow@sha256:e453b385ad72f97e092b2ee2f6736be7a8d071452b241554ae8f649c7d834ba2`
  (CI-run 51187678974, bot-PR #57 mergad som `5c109755`, Flux revision
  `main@sha1:5c109755`, App Ready=True, båda deploymenten 2/2 redo).
  Riktig ICA-inloggning med skarpa kontouppgifter är inte provad här – testa
  anslutningen i UI:t.
