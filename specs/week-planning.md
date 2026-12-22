---
status: implemented
priority: high
tags: [core, ui, week-plan]
created: 2026-01-13
---

# Vecksplanering

## Bakgrund

Användaren ska kunna planera vilka recept som ska lagas under veckan och välja antal portioner för varje recept.

## Beskrivning

### WeekPlan-Entity

```typescript
interface WeekPlan {
  id: string
  name: string                      // "Vecka 3, 2026" eller eget namn
  weekNumber: number                 // 1-53
  year: number
  startDate: Date                   // Måndag
  endDate: Date                     // Söndag
  recipes: WeekPlanRecipe[]
  createdAt: Date
  updatedAt: Date
}

interface WeekPlanRecipe {
  id: string
  weekPlanId: string
  recipeId: string
  servings: number                  // Antal portioner (kan avvika från receptets standard)
  dayOfWeek?: number                 // 0=Måndag, 6=Söndag (valfritt)
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack'
  notes?: string                    // "Servera med sallad", "Ta rest till lunch"
  leftoverPortions?: number         // Portioner av måltiden som sparas som rester
  leftoverSourceId?: string         // Om posten är en rester-måltid: källmåltidens id
}
```

### Vecksvy

**Layout:** Grid med 7 dagar (Måndag-Söndag)

**För varje dag:**
- Dag namn
- Lista på recept för den dagen
- Total tid för dagen
- Lägg till recept-knapp

**Receptkort i veckovyn:**
- Receptnamn
- Antal portioner (justerbart)
- Tid
- Ikon för att ta bort
- Drag-handtag för att flytta

### Funktioner

1. **Skapa veckoplan**
   - Automatiskt baserat på aktuell vecka
   - Eller välj specifik vecka
   - Kopiera från föregående vecka

2. **Lägga till recept**
   - Sök bland alla recept
   - Välj antal portioner
   - Välj dag (eller "ingen specifik dag")
   - Välj måltidstyp

3. **Justera portioner**
   - Slider eller +/- knappar
   - Ingrediensmängder uppdateras automatiskt

4. **Flytta recept**
   - Drag and drop mellan dagar
   - Ändra ordning inom en dag

5. **Ta bort recept**
   - Enkelt klick på X
   - Bekräftelse vid fler än 1 recept

6. **Planera rester**
   - Utgå från en lagad måltid: ange lagade portioner och hur många som äts nu;
     resten blir undansatta rester (leftoverPortions)
   - Planera in resterna på en annan dag/måltid i veckan som en rester-post
     (leftoverSourceId -> källmåltiden) eller lämna dem oplanerade i poolen
   - Rester visas tydligt i veckovyn (amber-markerad kort med "Rester"-badge och
     texten "från dag/måltid") och kan även väljas via "Lägg till"-modalen
   - Rester får aldrig överstiga källmåltidens leftoverPortions; kopiering av en
     vecka kopierar även rester och mappar om leftoverSourceId
   - Rester-måltider räknas inte med när inköpslistan genereras (det lagas ju bara
     en gång)

### Översiktsvy

**Header:**
- Veckonummer och datum
- Navigering (föregående/nästa vecka)
- Totalt antal recept denna vecka
- Total tid för alla måltider
- Total portionskostnad (om priser kopplade)

**Actions:**
- "Skapa inköpslista" → Genererar varukorg
- "Kopiera vecka" → Skapa kopia
- "Radera vecka" → Ta bort hela planen

## API Endpoints

```
GET    /api/week-plan                     # Hämta aktuell vecka
GET    /api/week-plan/current             # Alias för ovan
GET    /api/week-plan/week/:year/:week    # Specifik vecka
GET    /api/week-plan/:id                  # En specifik plan
POST   /api/week-plan                      # Skapa ny veckoplan
PUT    /api/week-plan/:id                 # Uppdatera
DELETE /api/week-plan/:id                 # Ta bort

# Recipes in week plan
POST   /api/week-plan/:id/recipes         # Lägg till recept
PUT    /api/week-plan/:id/recipes/:recipeId  # Uppdatera
DELETE /api/week-plan/:id/recipes/:recipeId  # Ta bort
```

## UI Komponenter

- `WeekPlanGrid.vue` - Huvudkomponent med 7-dagars grid
- `WeekPlanHeader.vue` - Navigation och översikt
- `DayColumn.vue` - En dag i gridden
- `DayCard.vue` - Receptet i dagen (kompakt vy)
- `RecipePicker.vue` - Modal/drawer för att välja recept
- `ServingsAdjuster.vue` - Justera portioner
- `WeekSummary.vue` - Sammanfattning av veckan

## Acceptanskriterier

- [x] Skapa ny veckoplan fungerar
- [x] Lägga till/ta bort recept fungerar
- [x] Justera portioner fungerar
- [x] Navigera mellan veckor fungerar
- [x] Drag and drop mellan dagar fungerar
- [x] Kopiera vecka fungerar
- [x] Generera inköpslista fungerar
- [x] Planera rester från en måltid och visa dem tydligt i veckovyn fungerar

## Anteckningar

- 2026-12-16: Veckonavigering (föregående/nästa/denna vecka), välj specifik ISO-vecka,
  skapa/uppdatera/radera veckoplan, kopiera vecka till nästa samt justera portioner
  med +/- i veckovyn är på plats. Drag and drop mellan dagar/måltider och ändra
  ordning inom en dag sparas i week_plan_recipes.position via
  PUT /api/week-plan/recipes/:id.
- 2026-12-17: Rester tillagt: week_plan_recipes.leftover_portions (undansatta
  portioner) och leftover_source_id (självreferens med ON DELETE CASCADE) för
  rester-måltider. Veckovyn har omstylad mörk kalenderlayout, "Planera rester"-
  modal per måltid, rester-kort och rester-val i Lägg till-modalen. Inköpslistan
  hoppar över rester-poster.
- 2026-12-17 (senare): Förenklat rester-flödet: i Lägg till-modalen anger man
  "Äts nu" och "Blir rester" (totalt antal portioner räknas ut), och om rester
  finns kan man med en växel planera in dem direkt på nästa dags lunch/middag
  (standard: dagen efter, lunch efter middag via getDefaultLeftoverTarget).
  Båda posterna skapas med ett klick. Senast använda värden för äts nu/rester
  sparas i localStorage så nästa måltid är förifylld.
- 2026-12-19: Veckovyn har fått ny formgivning (veckonavigering, sammanfattningskort
  med måltider/rester/att handla för, dagmarkeringar Idag/Imorgon/Passerad och
  tydligare receptkort). Inköpslistan kan skapas från valfri dag i veckan
  (`fromDayOfWeek` i `POST /api/cart/generate`): pågående vecka börjar på dagens
  dag så passerade dagar hoppas över, framtida/passerade veckor och måndag tar
  hela veckan. Oplanerade recept (utan dag) ingår alltid. Hjälpare i
  `shared/utils/order-window.ts` med tester. Därmed spelar det ingen roll vilken
  veckodag man beställer.
- 2026-12-22: Veckoplaner per användare. `week_plans.user_id` (Zitadel-sub) med unik
  index `(user_id, year, week_number)` i stället för `(year, week_number)`;
  `findWeekPlan`/`getOrCreateWeekPlan` kräver userId. Alla veckoplan- och receptrutter
  (current, week, create/update/delete/copy, recipes POST/PUT/DELETE,
  planned-ingredients) samt `cart/generate` och `POST /api/cart` kontrollerar att
  planen tillhör inloggad användare.
