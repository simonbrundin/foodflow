---
status: implemented
priority: high
tags: [stores, willys, cart, integration]
created: 2026-12-19
---

# Willys-varukorg

## Bakgrund

Från Foodflows varukorg ska användaren kunna fylla sin riktiga Willys-varukorg
med varorna och sedan skickas till willys.se för utcheckning och betalning.

## Beskrivning

Knappen **"Lägg i Willys varukorg"** visas i `/cart` när varukorgens butik är
Willys. Den anropar `POST /api/cart/:id/willys` som:

1. Läser varukorgen och butikens kedja (måste vara `willys`).
2. Hoppar över varor markerade som köpta (`is_checked`) och rapporterar hur
   många som hoppades över.
3. Validerar att varje vara har en Willys-produktkod (`store_products.external_id`)
   och kan räknas om till hela förpackningar med
   `shared/utils/package-count.ts`.
4. Loggar in mot Willys över ren HTTP (ingen webbläsare):
   `POST https://www.willys.se/login` med AES-krypterade uppgifter, cookie-jar
   och CSRF-token.
5. Läser nuvarande Willys-varukorg (`GET /axfood/rest/cart`), räknar diff och
   skickar **en** `POST /axfood/rest/cart/addProducts` med absoluta antal för
   Foodflow-listans produkter. Varor som redan ligger i Willys-varukorgen men
   inte finns i Foodflow-listan lämnas **orörda** – inga `qty: 0` skickas.
   Samma produkt som finns i bägge sätts till Foodflow-listans antal
   (idempotent: knappen kan tryckas flera gånger).
6. Returnerar `cartUrl: https://www.willys.se/varukorg`; UI:t navigerar dit.
   Inget orderläggande eller betalning sker i Foodflow – sista klicket är
   användarens.

### API-kontrakt (Willys)

| Steg | Anrop |
|------|-------|
| CSRF | `GET /axfood/rest/csrf-token` (token i `X-CSRF-TOKEN` för varukorgsanrop) |
| Login | `POST /login` med `{j_username, j_username_key, j_password, j_password_key, j_remember_me}` (AES-128-CBC, PBKDF2-SHA1 1000 iterationer, 16-siffrig nyckel) |
| Läs | `GET /axfood/rest/cart` |
| Uppdatera | `POST /axfood/rest/cart/addProducts` med `{products:[{productCodePost, qty, pickUnit:"pieces", hideDiscountToolTip:false, noReplacementFlag:false}]}` |

Cookies som behövs: `JSESSIONID`, `axfoodRememberMe`, `__Host-csrf-token`,
`ROUTE`. `qty` är absolut antal (1 → 2 ger 2, inte 3) och `qty: 0` tar bort raden.

### Enhetskonvertering

`packagesNeeded(quantity, unit, product.unit)`:

- Vikt/volym → gram/ml enligt samma antaganden som `UNIT_TO_GRAMS` i
  `pricing.ts`, delat med förpackningens storlek (t.ex. 600 g mot `500g` → 2).
  Avrundas alltid uppåt.
- `st` → första siffran i förpackningsstorleken (`10p` = 10 st), annars 1.
- Styckförpackning mot vikt/volym → `null` och rapport som fel; inget skrivs
  till Willys innan alla rader validerats.

### Butikskonton

Varje användare kopplar sitt eget Willys-konto under Inställningar →
Anslutningar (`/settings/connections`); se
[user-store-accounts](user-store-accounts.md). Kontouppgifterna lagras
krypterat i `user_store_accounts` och `POST /api/cart/:id/willys` använder
den inloggade användarens konto.

`WILLYS_USERNAME` och `WILLYS_PASSWORD` i den SOPS-krypterade
`environments/production/secrets/foodflow-app-secrets.enc.yaml` (injicerade
i både `nuxtEnv` och `env` i `environments/production/app.yaml`) finns kvar
men används bara som fallback i utvecklingsläge – i produktion ignoreras de
så att användare aldrig delar konto.

Fälla vid uppslagning: `op item get ... --fields password` **utan**
`--reveal` returnerar en hjälptext, inte lösenordet. Använd
`op read "op://Private/Willys/password"`.

## Acceptanskriterier

- [x] Knapp i varukorgen för Willys som fyller butikens varukorg
- [x] Ren HTTP mot Willys (ingen Playwright/webbläsare)
- [x] Idempotent synk (absoluta antal för listans produkter)
- [x] Befintliga varor i Willys-varukorgen som inte finns i listan tas aldrig bort
- [x] Varor markerade som köpta hoppas över
- [x] Saknad produktkod eller omöjlig förpackningsomvandling ger tydligt fel innan något skrivs
- [x] Redirect till willys.se/varukorg för utcheckning
- [x] Enhetstester för förpackningsräkning och Willys-klienten

## Anteckningar

- 2026-12-19: Implementerat. Verifierat live mot Willys-kontot (inloggning,
  varukorg läs/skriv: 1 → 2 absolut, `qty: 0` bort), alla vitest-tester,
  typecheck och build. Kod: `server/utils/willys-client.ts`,
  `server/api/cart/[id]/willys.post.ts`,
  `shared/utils/package-count.ts` samt knappen i `app/pages/cart/index.vue`.
- 2026-12-19 (uppföljning): Efter önskemål ändrad till att aldrig ta bort varor.
  Tidigare skickades `qty: 0` för Willys-varukorgsrader som saknades i
  Foodflow-listan; nu uppdateras enbart listans produktkoder och allt annat i
  Willys-varukorgen lämnas orört.
