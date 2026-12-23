---
status: implemented
priority: high
tags: [core, mapping, stores]
created: 2026-01-13
---

# Produktmappning

## Bakgrund

Koppla en ingredienstyp (t.ex. "mjölk") till en specifik produkt i en specifik butik (t.ex. "Willys → Garant Mjölk 3% 1L"). Om ingen mappning finns ska användaren kunna välja en produkt via sökning sorterad på jämförelsepris.

## Beskrivning

### ProductMapping-Entity

```typescript
interface ProductMapping {
  id: string
  scope: 'shared' | 'personal'    // Delad (alla användare) eller personlig överridning
  ingredientTypeId: string          // "mjölk"
  storeId: string                    // "willys-helsingborg"
  storeProductId: string             // "willys-garant-mjolk-1l"
  isDefault: boolean                 // Standardval för denna kombination
  priority: number                   // Högre = visas först
  notes?: string                    // "Använd alltid denna variant"
  createdAt: Date
  updatedAt: Date
}
```

Ingredienser är gemensamma för alla användare. Delade mappningar (`product_mappings`) är en gemensam standard per ingrediens och butik — varje ingrediens ska ha en delad standardmappning i varje aktiv butik och täckningen visas på `/settings/mappings`. Endast admin (`NUXT_ADMIN_EMAILS` / `NUXT_ADMIN_USER_IDS`, Zitadel-id/e-post) får skapa, ändra eller ta bort delade mappningar samt bulk-importera.

Enskilda användare kan lägga till personliga mappningar (`user_product_mappings`, `scope: 'personal'`) för en ingrediens och butik. Personliga mappningar är privata för användaren och används före delade mappningar i varukorgsgenerering, prisberäkning och produktval. Tar användaren bort sin personliga mappning faller den tillbaka på den delade standardmappningen.

### Mappningslogik

**Flow när varukorg genereras:**

```
1. För varje ingrediens i veckoplanen:
   2. Kolla om det finns en mappning för (ingredientType, selectedStore):
      - Ja → Använd den mappade produkten
      - Nej → Visa produktväljare
3. Returnera lista med items + ev. unmapped ingredients
```

**Produktväljare (när ingen mappning finns):**

```
1. Visa sökfält för "{ingredientType.name}"
2. Sök i vald butik via butikens API/scraping
3. Sortera resultat efter pricePerKg (lägst först)
4. Visa:
   - Produktnamn
   - Märke
   - Pris + enhet
   - Jämförelsepris (kr/kg)
   - Bild (om tillgänglig)
5. Användaren väljer produkt
6. Spara mappning (isDefault: true)
7. Fortsätt till nästa ingrediens
```

### Funktionalitet

1. **Automatisk mappning**
   - Systemet försöker hitta matchande produkt baserat på:
     - Ingredienstypens namn
     - Kategori
     - Tidigare användning
   - Högst rankade resultat föreslås

2. **Manuell mappning**
   - Sök och välj produkt
   - Sätt som standard (isDefault)
   - Kan ha flera mappningar för samma ingrediens/butik (olika varianter)

3. **Bulk-mappning**
   - Importera mappningar från fil (CSV/JSON)
   - Förslag baserat på liknande användare

4. **Mappningshantering**
   - Lista alla mappningar
   - Redigera/ta bort mappningar
   - Exportera mappningar

### Mappningsförslag

```typescript
interface MappingSuggestion {
  ingredientType: IngredientType
  store: Store
  suggestions: {
    product: StoreProduct
    confidence: number               // 0-1, hur trolig matchningen är
    reason: string                   // "Namn-match", "Kategori-match", "Tidigare val"
  }[]
}
```

### Algoritm för matchning

```typescript
// Pseudo-kod för att hitta förslag
function findProductSuggestions(ingredientType, store) {
  // 1. Exakt namnmatch
  exactMatch = searchProducts(ingredientType.name, store)
  
  // 2. Alias-match
  aliasMatches = ingredientType.aliases.flatMap(alias => 
    searchProducts(alias, store)
  )
  
  // 3. Kategori-match
  categoryMatches = searchProducts(ingredientType.category, store)
  
  // 4. Kombinerar och rangordnar
  return combineAndRank([exactMatch, aliasMatches, categoryMatches])
    .sortBy(pricePerKg)
}
```

### Automatiskt billigast alternativ

En ingrediens och butik kan ha flera mappningar: en standardmappning
(`is_default = true`) och valfria alternativ (`is_default = false`).
`auto_select_cheapest` är en inställning per ingrediens + butik + scope
(personlig eller delad) och sätts på alla mappningar i samma grupp.

- När flaggan är på jämför `selectProductForIngredient`
  (`shared/utils/product-selection.ts`) alla mappade alternativ.
- Priset räknas för den **behövda mängden** med hela förpackningar
  (`calculateCartItemPricing`) - inte bara lägst kr/kg. Exempel: 500 g
  kycklingfilé kan bli billigare med ett 600g-paket än två 400g-paket.
- Produkter som är slut i lager (`in_stock = false`) hoppas över. Vid lika pris
  vinner standardprodukten. Om allt är slut i lager faller man tillbaka på
  standardmappningen.
- Används av `POST /api/cart/generate` och `GET /api/recipes/:id/price`
  (personliga mappningar går före delade, som tidigare).
- Alternativa produkter behöver också vara mappade; då spårar den dagliga
  prisspårningen deras priser automatiskt (den läser alla mappningar).
- UI: i `ProductMapper.vue` kan man lägga till en mappning som alternativ
  (standard av) och slå på **Välj billigast automatiskt**. I
  `/settings/mappings` kan flaggan slås av/på per ingrediens och butik.

## API Endpoints

```
GET    /api/mappings                           # Delade + inloggad användares personliga mappningar
GET    /api/auth/me                            # Inloggad användare + isAdmin
GET    /api/mappings/:ingredientTypeId         # Mappningar för en ingredienstyp (delade + egna)
GET    /api/mappings/store/:storeId             # Mappningar för en butik (delade + egna)
GET    /api/mappings/suggest/:ingredientTypeId  # Få förslag för mappning (valfri ?storeId=)

The following endpoint supports ?format=json (default) or ?format=csv:
GET    /api/mappings/export                     # Exportera delade mappningar

POST   /api/mappings                            # Skapa mappning (scope: 'shared' kräver admin, 'personal' gäller egna)
POST   /api/mappings/bulk                       # Bulk-importera delade mappningar (kräver admin)
PUT    /api/mappings/:id                        # Uppdatera mappning (delad kräver admin, personlig kräver ägare)
DELETE /api/mappings/:id                        # Ta bort mappning (delad kräver admin, personlig kräver ägare)
```

## UI Komponenter

- `ProductMapper.vue` - Huvudkomponent för att mappa produkter
- `MappingList.vue` - Lista alla mappningar
- `MappingRow.vue` - En mappning rad
- `ProductSelector.vue` - Sök och välj produkt
- `ProductSuggestion.vue` - Ett produktförslag
- `UnmappedIngredients.vue` - Lista ingredienser utan mappning
- `MappingImport.vue` - Importera mappningar

## Acceptanskriterier

- [x] Mappning sparas korrekt
- [x] Mappning används vid varukorgsgenerering
- [x] Sökning visar produkter sorterade på prisPerKg
- [x] Förslag genereras automatiskt (ProductMapper söker vid öppning och butiksbyte; suggest-endpoint finns)
- [x] Bulk-import/exporter fungerar (JSON/CSV i UI:t och API:et)
- [x] Mappningar kan redigeras/tas bort (PUT + "Gör standard" i UI:t, DELETE)
- [x] Flera mappningar per ingrediens/butik (standard + alternativ) med automatisk val av billigast för behövda mängden
- [x] Auto-valet hoppar över slut i lager, faller tillbaka på standard och används i varukorg + receptpris

## Anteckningar

- 2026-12-17: Completterat med butiksfilter, förslag, export (JSON/CSV), bulk-import
  (validering + upsert mot unika indexet) och PUT för redigering. UI:t på
  `/settings/mappings` har Import/Exportera-knappar och "Gör standard";
  `ProductMapper.vue` visar förslag automatiskt.
- 2026-12-17: Standardbutik (`app_settings.default_store_id`, UI på `/settings`) förväljs i
  `ProductMapper` och veckoplanens inköpslista. Mappningsflödet går automatiskt vidare till nästa
  omappade ingrediens i samma butik efter sparning, har "Hoppa över", visar resultatantal,
  tomträffar och spara-/sökfel. Ingrediensväljaren sorterar omappade först och markerar dem.
  Mappningslistan visar märke/pris/kr per kg; `POST /api/mappings` är idempotent och validerar
  att produkten tillhör butiken.
- 2026-12-23: Automatiskt billigast-alternativ: `auto_select_cheapest` på
  `product_mappings`/`user_product_mappings`, `selectProductForIngredient`,
  kandidering i `cart/generate` och `recipes/:id/price`, UI i `ProductMapper`
  och `/settings/mappings`. Enhetstester i `tests/shared/utils/product-selection.test.ts`.
- 2026-12-23 (live): Mergad som `f074a7aa`; CI 51334638422 grön; bot-PR #59
  (merge `d2d2b2c3`) satte image `sha256:1734323fba480767dbf8ac663408a136a2c58437345a434aaec1ba6738d79a23`.
  Atlas applicerade `auto_select_cheapest` på båda mappningstabellerna; nuxt-app
  och rust-api 2/2 redo; `/api/health` 200; `/api/mappings` returnerar
  `autoSelectCheapest` för alla 89 mappningar.
- 2026-12-19: Delade mappningar (admin-only ändringar) + personliga mappningar per Zitadel-användare
  (`user_product_mappings`). Täckningskort visar delade standardmappningar per butik; saknade
  ingredienser listas för admin. Personliga mappningar används före delade i varukorg och pris.
  Varukorgens add-item sparar nu personlig defaultmappning i stället för global.
