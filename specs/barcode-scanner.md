---
status: implemented
priority: high
tags: [barcode, scanner, cart, esp32, shopping-list]
created: 2026-12-23
---

# Streckkodsskanning

## Bakgrund

En fast streckkodsläsare under köksskåpen ska kunna skanna förpackningar som
slängs så att varorna automatiskt hamnar i inköpslistan. Läsaren är kopplad
till en användare och en butik i Foodflow, och okända streckkoder mappas en
gång i UI:t.

## Beskrivning

### Flöde

```
förpackning → streckkodsläsare (USB HID / UART) → ESP32/daemon
           → POST /api/scan (Bearer <enhets-token>)
           → GTIN-normalisering → barcode_mappings / store_products.gtin
           → scanned_items (beständig "att köpa"-lista)
```

- **Känd streckkod**: hittar `barcode_mappings` för `(gtin, store_id)`, eller
  en butiksprodukt med samma `gtin` vars produktmappning ger ingredienstypen
  (då lärs mappningen in automatiskt). Varans antal förpackningar ökas i
  `scanned_items`.
- **Okänd streckkod**: sparas som `pending` i `barcode_scans` och visas under
  Inställningar → Skannrar. Användaren väljer ingrediens + butiksprodukt en
  gång; mappningen sparas i `barcode_mappings` och varan läggs i listan.
  Därefter går samma streckkod automatiskt.
- **Ignorera**: en okänd streckkod kan markeras som ignorerad så att den inte
  frågas om igen.
- **Koppling läsare → användare**: varje läsare är en rad i `scanner_devices`
  med `user_id`, `store_id`, namn och SHA-256-hashad bearer-token. Klartexten
  visas bara en gång vid skapande/rotation. Admin kan skapa en läsare för en
  annan användares Zitadel-sub.

### Beständig lista (metod A)

Skannade varor lagras i `scanned_items` i stället för i den veckogenererade
varukorgen, eftersom `POST /api/cart` rensar draftens rader när veckans
varukorg sparas om. Listan visas som **Scannade varor** på `/cart` (även om
ingen veckovarukorg finns), kan checkas av, ändra antal förpackningar och tas
bort, och ingår i export samt i ICA-/Willys-pushen för samma butik.

## Databas

- `stores_products.gtin` (kanonisk 14-siffrig GTIN) fylls av butikssynken där
  API:et exponerar EAN/GTIN; Willys bild-URL innehåller GTIN som fallback.
- `scanner_devices`: `id`, `user_id`, `store_id`, `name`, `token_hash`,
  `last_seen_at`, `revoked_at`, tidsstämplar.
- `barcode_mappings`: unik `(gtin, store_id)` → `ingredient_type_id` +
  `store_product_id`.
- `scanned_items`: `user_id`, `store_id`, `ingredient_type_id`,
  `store_product_id`, `gtin`, `packages` (> 0), `is_checked`.
- `barcode_scans`: logg med `status` (`added` / `pending` / `ignored`),
  `idempotency_key` (en skanning per läsare) och delvis unikt index för
  väntande `(user_id, store_id, gtin)`.

## API-kontrakt

| Metod | Endpoint | Beskrivning |
|-------|----------|-------------|
| `POST` | `/api/scan` | Tar emot `{ barcode, scanId? }` med `Authorization: Bearer <enhets-token>`. Returnerar `status: added \| pending_mapping \| ignored`, `gtin`, `duplicate` och ev. produkt/ingrediens. 400 vid ogiltig GTIN, 401 vid saknad/ogiltig token. |
| `GET` | `/api/scanner-devices` | Lista inloggad användares aktiva läsare. |
| `POST` | `/api/scanner-devices` | Skapa läsare `{ name?, storeId, userId? }`; returnerar `{ device, token }` (token visas en gång). `userId` för annan användare kräver admin. |
| `POST` | `/api/scanner-devices/:id/rotate` | Rotera läsarens token; returnerar ny `token`. |
| `DELETE` | `/api/scanner-devices/:id` | Återkalla läsaren (mjuk borttagning, `revoked_at`). |
| `GET` | `/api/barcode-scans` | Lista väntande okända streckkoder för inloggad användare. |
| `POST` | `/api/barcode-scans/:id/map` | Mappa `{ ingredientTypeId, storeProductId }`; sparar `barcode_mappings`, lägger varan i `scanned_items` och markerar skanningen som `added`. |
| `POST` | `/api/barcode-scans/:id/ignore` | Ignorera väntande streckkod. |
| `GET` | `/api/scanned-items` | Hämta beständiga listan (valfri `?storeId=`). |
| `PUT` | `/api/scanned-items/:id` | Uppdatera `{ packages?, isChecked? }`. |
| `DELETE` | `/api/scanned-items/:id` | Ta bort en rad. |

`/api/scan` är undantagen servermiddlewarens sessionskontroll och
autentiseras i stället med läsarens bearer-token.

## UI

- `/settings/scanners` (Inställningar → Skannrar): skapa/rotera/ta bort läsare,
  visa token en gång, lista och mappa okända streckkoder.
- `/cart`: sektionen **Scannade varor** med köpt-markering, antal förpackningar
  (`1 förp.`), pris och borttagning. ICA-/Willys-knappen och exporten räknar
  med samma varor.

## Anteckningar

- 2026-12-23: Implementerat metod A med GTIN-normalisering (EAN-8/EAN-13/
  UPC-A/GTIN-14), enhets-token, mappningskö och skannad lista. Alla tester,
  typecheck och build OK samt röktest mot temporär Postgres 16 och byggd server
  (okänd/känd streckkod, mappning, ignorera, auto-inlärning via GTIN, paketräkning,
  export, tokenrotation/återkallande och behörighet utan session). Se
  `notes/foodflow-streckkodsskanner-metod-a` i wikin.
