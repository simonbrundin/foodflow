# Foodflow Specs

> Specifikationer för matplanering och inköpslistor

## Index

<!-- index -->
- [project-overview](project-overview.md) - Övergripande projektöversikt
- [recipe-database](recipe-database.md) - Receptdatabas
- [week-planning](week-planning.md) - Vecksplanering
- [store-integration](store-integration.md) - Butiksintegration
- [product-mapping](product-mapping.md) - Produktmappning
- [shopping-cart](shopping-cart.md) - Varukorg
- [recipe-import](recipe-import.md) - Receptimport från externa källor
- [ingredient-conversions](ingredient-conversions.md) - Ingrediens-konverteringar
- [custom-units-per-recipe](custom-units-per-recipe.md) - Egna enheter per recept
- [zitadel-auth](zitadel-auth.md) - Zitadel-inloggning
- [willys-cart](willys-cart.md) - Willys-varukorg (fyll butikens varukorg)
- [ica-cart](ica-cart.md) - ICA-varukorg (fyll Handlas varukorg)
- [user-store-accounts](user-store-accounts.md) - Butikskonton per användare
- [barcode-scanner](barcode-scanner.md) - Streckkodsskanning och beständig inköpslista
- [price-history](price-history.md) - Prishistorik och daglig prisspårning
<!-- /index -->

## Mappstruktur

```
specs/
├── README.md           # Denna fil
├── project-overview.md # Övergripande översikt
├── recipe-database.md  # Receptdatabas
├── week-planning.md    # Vecksplanering
├── store-integration.md # Butiksintegration
├── product-mapping.md  # Produktmappning
├── shopping-cart.md    # Varukorg
├── recipe-import.md    # Receptimport
├── ingredient-conversions.md   # Enhetskonverteringar
├── custom-units-per-recipe.md  # Enheter per recept
├── zitadel-auth.md     # Inloggning
├── ica-cart.md         # ICA-varukorg
├── willys-cart.md      # Willys-varukorg
├── barcode-scanner.md  # Streckkodsskanning
└── price-history.md    # Prishistorik
```

## Status-översikt

| Spec | Status | Kommentar |
|------|--------|-----------|
| project-overview | in-progress | Arkitekturen byggd och i drift; skissen avviker i mappstruktur/endpointnamn - se respektive spec |
| recipe-database | implemented | CRUD, sökning, filtrering, prisberäkning, duplicering |
| week-planning | implemented | Veckoplan med dag/måltid/person, ISO-veckor, navigering, kopiera/radera, drag-and-drop, portioner |
| store-integration | implemented | CRUD, produktsök, manuell synk mot Willys/Hemköp/Coop (ICA bot-skydd ger 502), jämförelsepris |
| product-mapping | implemented | Mappning per ingrediens/butik, sparas vid varukorgsköp, förslag, bulk-import/export (JSON/CSV), redigera/ta bort |
| shopping-cart | implemented | Generera från veckoplan, kvantiteter, priser, produktbyte, köpt-markering, export, dubblett-aggregering |
| recipe-import | implemented | URL-import (JSON-LD), AI-import, batch-import och varningsvisning |
| ingredient-conversions | implemented | dl/msk/tsk → gram per ingrediens, konvertering i receptvy och varukorgsaggregering |
| custom-units-per-recipe | implemented | Enheter per ingrediensrad |
| zitadel-auth | implemented | OAuth 2.0 + PKCE, kräver config i respektive miljö |
| willys-cart | implemented | Fyller Willys-varukorgen via ren HTTP och skickar till willys.se/varukorg för utcheckning |
| ica-cart | implemented | Fyller ICA Handlas varukorg via ren HTTP (IMS-inloggning) och skickar till handla.ica.se för utcheckning |
| user-store-accounts | implemented | Per-användare butikskonton (ICA, Willys), krypterat lagrade, används av varukorgspushen |
| price-history | in-progress | Dagliga prissnapshot (Willys/Hemköp/Coop/ICA), prishistorik-API + sparkline, backfill av produktkoder |
| barcode-scanner | implemented | Streckkodsskanning med enhets-token, GTIN-uppslagning, mappningskö och beständig "att köpa"-lista |
