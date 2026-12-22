import { execute, query } from './db'
import { randomUUID } from 'crypto'

interface ConversionData {
  ingredientName: string
  unitFrom: string
  unitTo: string
  factor: number
  notes?: string
}

interface DensityGroup {
  gramsPerDl: number
  notes?: string
  ingredients: string[]
}

// Vikt per deciliter för ingredienser som mäts i volym. Värdena är typiska
// svenska köksmått (1 dl struken/tärnad/hackad vara). Källor: svenska
// mått- och vikttabeller (bl.a. Livsmedelsverket, Wellobe/Aftonbladet,
// Nutrition Data och Food by Drygast), kontrollerade 2026-12-22.
// Konverteringen lagras som dl→g; övriga volym- och viktenheter (msk, tsk,
// krm, ml, l, kg) härleds via konverteringsgrafen i
// shared/utils/unit-conversion.ts.
const DENSITY_GROUPS: DensityGroup[] = [
  {
    gramsPerDl: 140,
    notes: "sirap",
    ingredients: ["Granatäppelsirap", "Honung", "Sirap"]
  },
  {
    gramsPerDl: 130,
    notes: "sås/sirap",
    ingredients: ["Balsamicokräm", "Ketjap Manis"]
  },
  {
    gramsPerDl: 125,
    notes: "fint salt",
    ingredients: ["Salt"]
  },
  {
    gramsPerDl: 120,
    notes: "sås",
    ingredients: ["Gochujang", "Hoisinsås", "Ostronsås"]
  },
  {
    gramsPerDl: 115,
    notes: "sås",
    ingredients: ["Sojasås", "Sweet chilisås", "Teriyakisås", "Umamisås"]
  },
  {
    gramsPerDl: 110,
    notes: "paste",
    ingredients: ["Misopasta"]
  },
  {
    gramsPerDl: 110,
    notes: "sås",
    ingredients: ["Asiatisk woksås"]
  },
  {
    gramsPerDl: 110,
    notes: "sås/sylt",
    ingredients: [
      "Aji Chilli Style Paste", "Ananaschutney", "Aprikoschutney", "Black Garlic Paste",
      "Blåbärssylt", "Hallonsylt", "Kebabpaste", "Ketchup",
      "Lingonmarmelad", "Lingonsylt", "Sataysås", "Sriracha",
      "Tahini", "Worcestershiresås"
    ]
  },
  {
    gramsPerDl: 105,
    notes: "sås",
    ingredients: ["South Carolina Style BBQ Sauce"]
  },
  {
    gramsPerDl: 103,
    notes: "flytande",
    ingredients: ["Havredryck", "Mjölk", "Oatly iMat"]
  },
  {
    gramsPerDl: 100,
    notes: "mjuk ost",
    ingredients: ["Färskost", "Ricotta"]
  },
  {
    gramsPerDl: 100,
    notes: "paste",
    ingredients: ["Ingefärspasta"]
  },
  {
    gramsPerDl: 100,
    notes: "saft",
    ingredients: ["Citron", "Lime"]
  },
  {
    gramsPerDl: 100,
    notes: "sås",
    ingredients: ["Sambal oelek", "Tabasco"]
  },
  {
    gramsPerDl: 100,
    notes: "sås/paste",
    ingredients: [
      "Grön currypasta", "Gul currypasta", "Pepparrotskräm", "Röd currypasta",
      "Rökt paprikapaste", "Tikka masala"
    ]
  },
  {
    gramsPerDl: 100,
    notes: "vätska",
    ingredients: ["Ök"]
  },
  {
    gramsPerDl: 100,
    notes: "vätska/sås",
    ingredients: [
      "Asiatisk dressing", "Balsamvinäger", "Barbequesås", "BBQ-sås",
      "Bearnaisesås", "Brunsås", "Buljong", "Calabresepesto",
      "Chimichurri", "Churrascosås", "Crème fraiche", "Enchiladasås",
      "Fiskfond", "Fisksås", "Gazpacho", "Gräddfil",
      "Grönsaksbuljong", "Grönsaksfond", "Guacamole", "Hamburgerdressing",
      "Hummerfond", "Hummus", "Kalvfond", "Krämig pestodressing",
      "Majonnas", "Majonnäs", "Matlagningsgrädde", "Mornaysås",
      "Pesto", "Ponzudressing", "Pumpasoppa", "Remouladsås",
      "Röd Currysoppa", "Rödvinssås", "Rödvinsvinäger", "Salsasås",
      "Senap", "Sparat grönsaksvatten", "Sparat nudelvatten", "Sparat pastavatten",
      "Sparat potatisvatten", "Srirachamajonnäs", "Svamppesto", "Svart sesammajonnäs",
      "Thailändsk kycklingsoppa", "Vatten", "Vegansk asiatisk majonnäs", "Vegansk sesammajonnäs",
      "Vispgrädde", "Vitvinsvinäger", "Yoghurt", "Ättiksprit"
    ]
  },
  {
    gramsPerDl: 99,
    notes: "flytande",
    ingredients: ["Rödvin", "Vitt vin"]
  },
  {
    gramsPerDl: 96,
    notes: "flytande",
    ingredients: ["Kokosmjölk"]
  },
  {
    gramsPerDl: 95,
    notes: "fast",
    ingredients: ["Smör"]
  },
  {
    gramsPerDl: 95,
    notes: "flytande",
    ingredients: ["Cognac"]
  },
  {
    gramsPerDl: 95,
    notes: "kräm",
    ingredients: ["Aioli"]
  },
  {
    gramsPerDl: 90,
    notes: "konserv/puré",
    ingredients: ["Finkrossade tomater", "Krossade tomater", "Passata"]
  },
  {
    gramsPerDl: 90,
    notes: "kräm",
    ingredients: ["Jordnötssmör"]
  },
  {
    gramsPerDl: 90,
    notes: "olja",
    ingredients: ["Olivolja", "Rapsolja", "Sesamolja", "Tryffelolja"]
  },
  {
    gramsPerDl: 90,
    notes: "torr/rå",
    ingredients: [
      "Blandfärs", "Fläskfärs", "Köttfärs", "Lammfärs",
      "Nötfärs", "Röda linser"
    ]
  },
  {
    gramsPerDl: 85,
    notes: "färs/bitar",
    ingredients: ["Plantbaserade kycklingbitar", "Rotfruktsfärs", "Vegofärs"]
  },
  {
    gramsPerDl: 85,
    notes: "okokt",
    ingredients: [
      "Basmati vildris", "Basmatiris", "Jasminris", "Ris",
      "Råris", "Sushiris"
    ]
  },
  {
    gramsPerDl: 85,
    notes: "strösocker",
    ingredients: ["Socker"]
  },
  {
    gramsPerDl: 85,
    notes: "torr",
    ingredients: ["Gröna linser"]
  },
  {
    gramsPerDl: 80,
    notes: "kokta/torra",
    ingredients: ["Cannelinibönor", "Kidneybönor", "Kikärtor", "Svarta bönor"]
  },
  {
    gramsPerDl: 80,
    notes: "nötter",
    ingredients: ["Pinjenötter"]
  },
  {
    gramsPerDl: 80,
    notes: "torrt",
    ingredients: ["Bakpulver", "Orzo", "Pärlkorn"]
  },
  {
    gramsPerDl: 80,
    notes: "tärnad",
    ingredients: ["Avokado"]
  },
  {
    gramsPerDl: 75,
    notes: "kokta",
    ingredients: ["Pulled beans", "Röda bönor"]
  },
  {
    gramsPerDl: 75,
    notes: "torrt",
    ingredients: [
      "Bulgur", "Couscous", "Fullkornscouscous", "Pärlcouscous",
      "Quinoa"
    ]
  },
  {
    gramsPerDl: 75,
    notes: "tärnad/kokt",
    ingredients: ["Bakpotatis", "Nypotatis", "Potatis", "Småpotatis"]
  },
  {
    gramsPerDl: 70,
    notes: "...",
    ingredients: [
      "Majs", "Mango", "Persika", "Plommon",
      "Ärtor"
    ]
  },
  {
    gramsPerDl: 70,
    notes: "frön",
    ingredients: ["Chiafrön", "Solrosfrön", "Solroskärnor"]
  },
  {
    gramsPerDl: 70,
    notes: "knappar",
    ingredients: ["Vita chokladknappar"]
  },
  {
    gramsPerDl: 67,
    notes: "hackad",
    ingredients: ["Bifftomat", "Körsbärstomater", "Körsbärstomatmix", "Tomat"]
  },
  {
    gramsPerDl: 65,
    notes: "bitar",
    ingredients: ["Ananas", "Päron"]
  },
  {
    gramsPerDl: 65,
    notes: "frön",
    ingredients: ["Sesamfrön"]
  },
  {
    gramsPerDl: 65,
    notes: "färsk",
    ingredients: ["Gnocchi"]
  },
  {
    gramsPerDl: 65,
    notes: "hela/frön",
    ingredients: ["Jordnötter", "Mandlar"]
  },
  {
    gramsPerDl: 65,
    notes: "nötter",
    ingredients: ["Hasselnötter"]
  },
  {
    gramsPerDl: 65,
    notes: "skivor",
    ingredients: ["Ananasskivor"]
  },
  {
    gramsPerDl: 60,
    notes: "...",
    ingredients: [
      "Inlagd ingefära", "Kapris", "Kräftstjärtar", "Kungsräkor",
      "Oliver", "Räkor"
    ]
  },
  {
    gramsPerDl: 60,
    notes: "bitar",
    ingredients: [
      "Apelsin", "Blodapelsin", "Citrusfrukt", "Dadlar",
      "Granatäpple", "Mandarin", "Nätmelon", "Passionsfrukt"
    ]
  },
  {
    gramsPerDl: 60,
    notes: "färsk",
    ingredients: ["Färska lasagneplattor", "Svamptortelloni", "Tortelloni"]
  },
  {
    gramsPerDl: 60,
    notes: "kokta",
    ingredients: ["Blåmusslor"]
  },
  {
    gramsPerDl: 60,
    notes: "nötter/frön",
    ingredients: ["Cashewnötter", "Nöt- och pumpafrömix", "Pistagenötter", "Pumpakärnor"]
  },
  {
    gramsPerDl: 60,
    notes: "smulad/riven",
    ingredients: [
      "Feta", "Getost", "Grekisk ost", "Grekisk salladsost",
      "Grillost", "Halloumi", "Mozzarella", "Paneer"
    ]
  },
  {
    gramsPerDl: 60,
    notes: "socker",
    ingredients: ["Florsocker", "Vaniljsocker"]
  },
  {
    gramsPerDl: 60,
    notes: "struken",
    ingredients: ["Vetemjöl"]
  },
  {
    gramsPerDl: 60,
    notes: "torrjäst",
    ingredients: ["Jäst"]
  },
  {
    gramsPerDl: 60,
    notes: "tärnad",
    ingredients: [
      "Polkabeta", "Rotfruktsmix", "Rödbeta", "Rödbetor",
      "Tofu"
    ]
  },
  {
    gramsPerDl: 60,
    notes: "vetemjöl",
    ingredients: ["Mjöl"]
  },
  {
    gramsPerDl: 56,
    notes: "hackad",
    ingredients: ["Äpple"]
  },
  {
    gramsPerDl: 55,
    notes: "torkade",
    ingredients: ["Tranbär"]
  },
  {
    gramsPerDl: 55,
    notes: "torrt",
    ingredients: ["Chokladkaksmix", "Pannkaksmix", "Ströbröd"]
  },
  {
    gramsPerDl: 52,
    notes: "malen",
    ingredients: ["Kanel"]
  },
  {
    gramsPerDl: 50,
    notes: "hackad",
    ingredients: [
      "Bladselleri", "Blomkål", "Broccoli", "Brysselkål",
      "Gul lök", "Hackad lök", "Haricots verts", "Jordärtskocka",
      "Kronärtskockor", "Kålrabbi", "Morot", "Morötter Mini",
      "Palsternacka", "Rotselleri", "Rödlök", "Schalottenlök",
      "Vitlök"
    ]
  },
  {
    gramsPerDl: 50,
    notes: "mald/hackad",
    ingredients: ["Chili", "Kardemumma", "Svartpeppar", "Vitpeppar"]
  },
  {
    gramsPerDl: 50,
    notes: "oljeinlagda",
    ingredients: ["Soltorkade tomater"]
  },
  {
    gramsPerDl: 50,
    notes: "riven",
    ingredients: ["Ingefära"]
  },
  {
    gramsPerDl: 50,
    notes: "strimlad",
    ingredients: ["Sparris", "Thai wokmix", "Wokmix"]
  },
  {
    gramsPerDl: 50,
    notes: "torr",
    ingredients: ["Makaroner"]
  },
  {
    gramsPerDl: 47,
    notes: "pulver",
    ingredients: ["Rostat lökpulver"]
  },
  {
    gramsPerDl: 45,
    notes: "kryddmix/pulver",
    ingredients: [
      "Adobokrydda", "Ay Cajun-ba", "Baharat kryddmix", "BBQ-kryddmix",
      "Buon Appetito", "Burger Boost Smoky Twist", "Cayennepeppar", "Curry on",
      "Curry-On", "Dukkah", "Dukkah-njuta", "Fajitakryddmix",
      "Ga-Laksa", "Garam Masala", "Ginger Ninja", "Goan Xacuti",
      "Gult currypulver", "Harissakrydda", "Hello Copacabana", "Hello Fiesta",
      "Hello Mexico kryddmix", "Hello Piri Piri", "Hello Provence", "Hello Sunrise",
      "Italian Style kryddmix", "Italiensk kryddblandning", "Jorden Runt", "Mamas Favorit",
      "Medelhavets Pärla", "Milda Mahal", "Panamat", "Panamat Central American Spice",
      "Pepparkakskryddmix", "Rökt paprikapulver", "Saha-Ras", "Souvlaki-kryddmix",
      "Spiskummin", "Tacokrydda", "Tex-Mex", "Za'atar"
    ]
  },
  {
    gramsPerDl: 45,
    notes: "nötter",
    ingredients: ["Valnötter"]
  },
  {
    gramsPerDl: 45,
    notes: "riven/smulad",
    ingredients: [
      "Blåmögelost", "Grana Padano", "Parmesan", "Parmigiano Reggiano",
      "Parmigiano Reggiano PDO", "Pecorino Romano ost"
    ]
  },
  {
    gramsPerDl: 45,
    notes: "torr",
    ingredients: [
      "Casarecce", "Conchiglie", "Farfalle", "Fullkornsnudlar",
      "Linguine", "Mie-nudlar", "Nudlar", "Orecchiette",
      "Pappardelle", "Pasta", "Penne", "Rigatoni",
      "Sobanudlar", "Spagetti", "Tagliatelle", "Tagliolini",
      "Udonnudlar"
    ]
  },
  {
    gramsPerDl: 45,
    notes: "tärnad/hackad",
    ingredients: [
      "Butternutpumpa", "Hokkaido-pumpa", "Jalapeno", "Jalapeño",
      "Pumpa/Gresskar", "Rödkål", "Sockerärtor", "Spetskål",
      "Sötpotatis", "Vitkål"
    ]
  },
  {
    gramsPerDl: 44,
    notes: "hackad",
    ingredients: ["Gurka"]
  },
  {
    gramsPerDl: 42,
    notes: "hackad",
    ingredients: ["Paprika", "Spetspaprika"]
  },
  {
    gramsPerDl: 40,
    notes: "...",
    ingredients: ["Pommes frites", "Örtkrutonger"]
  },
  {
    gramsPerDl: 40,
    notes: "hackad",
    ingredients: [
      "Aubergine", "Chicorée", "Fänkål", "Grönkål",
      "Huvudsallat", "Isbergssallad", "Krispig kålmix", "Kål- och paprikamix",
      "Kålmix", "Mâchesallad", "Pak choi", "Radicchio",
      "Romansallad", "Rucola", "Saladmix med ärtskott", "Sallad",
      "Svartkål", "Zucchini"
    ]
  },
  {
    gramsPerDl: 40,
    notes: "pulver",
    ingredients: ["Kakaopulver"]
  },
  {
    gramsPerDl: 40,
    notes: "riven",
    ingredients: [
      "Cheddar-/goudamix", "Cheddarost", "Finriven ost", "Iberico-ost",
      "Italiensk hårdost", "Riven gouda", "Riven gruyère", "Riven-gruyere",
      "Shredded-präst-cheese-name"
    ]
  },
  {
    gramsPerDl: 40,
    notes: "snabbris",
    ingredients: ["Brunt snabbris"]
  },
  {
    gramsPerDl: 40,
    notes: "torrt",
    ingredients: ["Mandelspån", "Polenta"]
  },
  {
    gramsPerDl: 35,
    notes: "riven",
    ingredients: ["Riven kokos"]
  },
  {
    gramsPerDl: 35,
    notes: "skivad",
    ingredients: [
      "Champinjoner", "Ostronskivling", "Portabello", "Portobello",
      "Purjolök", "Shimeji-svamp", "Skogschampinjoner"
    ]
  },
  {
    gramsPerDl: 35,
    notes: "torrt",
    ingredients: ["Havregryn", "Pankoströbröd"]
  },
  {
    gramsPerDl: 30,
    notes: "frystorkade",
    ingredients: ["Frystorkade blåbär"]
  },
  {
    gramsPerDl: 30,
    notes: "färsk hackad",
    ingredients: ["Bladpersilja", "Koriander", "Kruspersilja"]
  },
  {
    gramsPerDl: 30,
    notes: "skivad",
    ingredients: ["Salladslök"]
  },
  {
    gramsPerDl: 25,
    notes: "blad",
    ingredients: ["Salladsmix"]
  },
  {
    gramsPerDl: 25,
    notes: "frystorkade",
    ingredients: ["Frystorkade jordgubbar"]
  },
  {
    gramsPerDl: 25,
    notes: "färsk hackad",
    ingredients: [
      "Dill", "Dragon", "Körvel", "Ramslök",
      "Rosmarin", "Salvia"
    ]
  },
  {
    gramsPerDl: 25,
    notes: "skivad",
    ingredients: ["Gräslök", "Rädisor"]
  },
  {
    gramsPerDl: 20,
    notes: "färsk",
    ingredients: ["Bladspenat - Färsk"]
  },
  {
    gramsPerDl: 20,
    notes: "färsk hackad",
    ingredients: [
      "Basilika - Färsk", "Glasört", "Krasse", "Mynta",
      "Oregano - Färsk", "Thaibasilika"
    ]
  },
  {
    gramsPerDl: 20,
    notes: "torkad",
    ingredients: ["Timjan - Torkad"]
  },
  {
    gramsPerDl: 15,
    notes: "torkad",
    ingredients: ["Oregano - Torkad", "Persilja - Torkad"]
  },
]

const CONVERSION_DATA: ConversionData[] = DENSITY_GROUPS.flatMap(group =>
  group.ingredients.map(ingredientName => ({
    ingredientName,
    unitFrom: 'dl',
    unitTo: 'g',
    factor: group.gramsPerDl,
    notes: group.notes
  }))
)

export async function seedConversions(): Promise<void> {
  const ingredientTypes = await query<{ id: string, name: string }>(
    'SELECT id, name FROM ingredient_types'
  )

  // Normalisera Unicode (NFC) så att t.ex. Kokosmjölk och Kokosmjölk
  // (samma namn med olika kodning) båda hittas.
  const typeMap = new Map<string, string[]>()
  for (const type of ingredientTypes) {
    const key = type.name.normalize('NFC').toLowerCase()
    const ids = typeMap.get(key) ?? []
    ids.push(type.id)
    typeMap.set(key, ids)
  }

  let seededCount = 0

  for (const conversion of CONVERSION_DATA) {
    const ingredientTypeIds = typeMap.get(
      conversion.ingredientName.normalize('NFC').toLowerCase()
    ) ?? []

    for (const ingredientTypeId of ingredientTypeIds) {
      try {
        const result = await execute(`
          INSERT INTO ingredient_conversions (
            id, ingredient_type_id, unit_from, unit_to, conversion_factor, notes, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (ingredient_type_id, unit_from, unit_to) DO NOTHING
        `, [
          randomUUID(),
          ingredientTypeId,
          conversion.unitFrom,
          conversion.unitTo,
          conversion.factor,
          conversion.notes ?? null,
          new Date().toISOString()
        ])

        if (result.rowCount > 0) {
          seededCount++
        }
      } catch (error) {
        console.warn(
          `Kunde inte seeda konvertering för ${conversion.ingredientName}:`,
          error instanceof Error ? error.message : String(error)
        )
      }
    }
  }

  if (seededCount > 0) {
    console.log(`  Seeded ${seededCount} ingredient conversions`)
  }
}
