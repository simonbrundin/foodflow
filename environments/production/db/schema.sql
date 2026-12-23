-- =====================================================================
-- Foodflow PostgreSQL schema - production
--
-- This file IS the desired schema. It is shipped to the cluster as the
-- ConfigMap foodflow-db-schema (environments/production/db/kustomization.yaml)
-- and applied declaratively by Atlas via the AtlasSchema CR
-- environments/common/db/atlas-schema.yaml. Edit this file to change the
-- schema; Atlas applies the diff on the next Flux reconcile.
--
-- It is the same DDL that Tilt applies to the local dev database, so dev and
-- production share one definition.
--
-- One-time prerequisite (done 2026-12-02, not expressible in this file):
-- Atlas connects with the application role, so that role must be able to
-- create objects in schema public:
--     ALTER DATABASE foodflow OWNER TO foodflow;
-- Without it, Atlas fails with "permission denied for schema public" on a
-- freshly bootstrapped cluster.
-- =====================================================================

-- No CREATE EXTENSION here: gen_random_uuid() is a core function since
-- PostgreSQL 13 and both dev (PG16) and production (PG17) are newer than that.
-- Atlas' declarative schema parser (community edition) rejects CREATE EXTENSION
-- with "extensions are available to logged-in users only", which aborted the
-- whole apply - so the schema must not contain extension statements.

-- =====================================================================
-- Lookup tables (fixed enums) - use TEXT for readable IDs
-- =====================================================================

CREATE TABLE IF NOT EXISTS units (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('weight', 'volume', 'count')),
    to_gram_factor REAL,
    to_ml_factor REAL,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================================
-- Entity tables - use UUID for global uniqueness
-- =====================================================================

CREATE TABLE IF NOT EXISTS ingredient_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    singular_name TEXT,
    plural_name TEXT,
    category TEXT NOT NULL,
    default_unit_id TEXT REFERENCES units(id),
    aliases TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ingredient_conversions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ingredient_type_id UUID REFERENCES ingredient_types(id) ON DELETE CASCADE,
    unit_from TEXT NOT NULL,
    unit_to TEXT NOT NULL,
    conversion_factor REAL NOT NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(ingredient_type_id, unit_from, unit_to)
);

CREATE TABLE IF NOT EXISTS recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    prep_time INTEGER NOT NULL DEFAULT 0,
    cook_time INTEGER NOT NULL DEFAULT 0,
    servings INTEGER NOT NULL DEFAULT 4,
    difficulty TEXT NOT NULL DEFAULT 'medium',
    source_url TEXT,
    source_name TEXT,
    ingredients JSONB NOT NULL DEFAULT '[]',
    instructions JSONB NOT NULL DEFAULT '[]',
    rating REAL,
    tags TEXT,
    nutrition_info JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    chain_id TEXT NOT NULL,
    address TEXT,
    latitude REAL,
    longitude REAL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_scraped TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS store_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    external_id TEXT,
    price_lookup_id TEXT,
    gtin TEXT,
    name TEXT NOT NULL,
    brand TEXT,
    category TEXT,
    price REAL NOT NULL,
    original_price REAL,
    unit TEXT NOT NULL,
    price_per_kg REAL NOT NULL,
    price_per_liter REAL,
    image_url TEXT,
    product_url TEXT,
    in_stock BOOLEAN NOT NULL DEFAULT true,
    is_available BOOLEAN NOT NULL DEFAULT true,
    last_updated TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id),
    store_id UUID NOT NULL REFERENCES stores(id),
    store_product_id UUID NOT NULL REFERENCES store_products(id),
    is_default BOOLEAN NOT NULL DEFAULT false,
    auto_select_cheapest BOOLEAN NOT NULL DEFAULT false,
    priority INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Personliga mappningar: en inloggad användares egen överridning av
-- ingrediens -> produkt per butik. Delade mappningar ligger kvar i
-- product_mappings. Personliga rader används före delade för samma användare.
CREATE TABLE IF NOT EXISTS user_product_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id),
    store_id UUID NOT NULL REFERENCES stores(id),
    store_product_id UUID NOT NULL REFERENCES store_products(id),
    is_default BOOLEAN NOT NULL DEFAULT false,
    auto_select_cheapest BOOLEAN NOT NULL DEFAULT false,
    priority INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Personliga visningsenheter: en användares eget val av visningsenhet per
-- ingrediens (t.ex. vetemjöl i dl istället för gram). Receptets lagrade
-- mängd/enhet ändras inte; preferensen används bara vid visning och faller
-- tillbaka på ingredient_types.default_unit_id.
CREATE TABLE IF NOT EXISTS user_ingredient_units (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id) ON DELETE CASCADE,
    unit_id TEXT NOT NULL REFERENCES units(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (user_id, ingredient_type_id)
);

-- Butikskonton: varje användares egen inloggning mot en butikskedja
-- (t.ex. Willys). Lösenordet lagras AES-256-GCM-krypterat av
-- server/utils/store-credentials.ts, aldrig i klartext. En rad per
-- användare och kedja.
CREATE TABLE IF NOT EXISTS user_store_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    chain_id TEXT NOT NULL,
    username TEXT NOT NULL,
    secret_encrypted TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_verified_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS week_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT,
    name TEXT NOT NULL,
    week_number INTEGER NOT NULL,
    year INTEGER NOT NULL,
    start_date TIMESTAMP WITH TIME ZONE NOT NULL,
    end_date TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS week_plan_recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    week_plan_id UUID NOT NULL REFERENCES week_plans(id) ON DELETE CASCADE,
    recipe_id UUID NOT NULL REFERENCES recipes(id),
    servings INTEGER NOT NULL DEFAULT 4,
    day_of_week INTEGER,
    meal_type TEXT,
    person TEXT,
    notes TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    leftover_portions INTEGER NOT NULL DEFAULT 0,
    leftover_source_id UUID REFERENCES week_plan_recipes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shopping_carts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT,
    week_plan_id UUID REFERENCES week_plans(id),
    store_id UUID NOT NULL REFERENCES stores(id),
    status TEXT NOT NULL DEFAULT 'draft',
    total_price REAL NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shopping_cart_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id UUID NOT NULL REFERENCES shopping_carts(id) ON DELETE CASCADE,
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id),
    store_product_id UUID NOT NULL REFERENCES store_products(id),
    quantity REAL NOT NULL,
    unit TEXT NOT NULL,
    price_per_unit REAL NOT NULL,
    total_price REAL NOT NULL,
    is_resolved BOOLEAN NOT NULL DEFAULT true,
    is_optional BOOLEAN NOT NULL DEFAULT false,
    is_checked BOOLEAN NOT NULL DEFAULT false,
    notes TEXT
);


-- =====================================================================
-- Streckkodsskanning
-- =====================================================================

-- Streckkodsläsare kopplade till en användare och butik. Enhetens bearer-token
-- lagras bara som SHA-256-hash; klartexten visas en gång vid skapande/rotation.
CREATE TABLE IF NOT EXISTS scanner_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    store_id UUID NOT NULL REFERENCES stores(id),
    name TEXT NOT NULL DEFAULT 'Skanner',
    token_hash TEXT NOT NULL,
    last_seen_at TIMESTAMP WITH TIME ZONE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Inlärda streckkodsmappningar: GTIN -> ingredienstyp + butiksprodukt per
-- butik. Skapas när en okänd streckkod mappas i UI:t eller automatiskt när
-- butiksprodukten redan har en GTIN och en produktmappning.
CREATE TABLE IF NOT EXISTS barcode_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gtin TEXT NOT NULL,
    store_id UUID NOT NULL REFERENCES stores(id),
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id),
    store_product_id UUID NOT NULL REFERENCES store_products(id),
    created_by_user_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (gtin, store_id)
);

-- Beständig "att köpa"-lista för skannade förpackningar. Överlever att
-- veckans varukorg genereras om. packages = antal förpackningar av produkten.
CREATE TABLE IF NOT EXISTS scanned_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    store_id UUID NOT NULL REFERENCES stores(id),
    ingredient_type_id UUID NOT NULL REFERENCES ingredient_types(id),
    store_product_id UUID NOT NULL REFERENCES store_products(id),
    gtin TEXT,
    packages INTEGER NOT NULL DEFAULT 1 CHECK (packages > 0),
    is_checked BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Logg över varje skanning. status pending = okänd streckkod som väntar på
-- mappning i UI:t; ignored = användaren har valt att ignorera streckkoden.
CREATE TABLE IF NOT EXISTS barcode_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    device_id UUID REFERENCES scanner_devices(id) ON DELETE SET NULL,
    store_id UUID NOT NULL REFERENCES stores(id),
    gtin TEXT NOT NULL,
    idempotency_key TEXT,
    status TEXT NOT NULL CHECK (status IN ('added', 'pending', 'ignored')),
    store_product_id UUID REFERENCES store_products(id),
    ingredient_type_id UUID REFERENCES ingredient_types(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- =====================================================================
-- Prishistorik
-- =====================================================================

-- En rad per butiksprodukt och dag (idempotent snapshot). captured_on är
-- datum i Europe/Stockholm så en dag får ett tydligt pris även om jobbet
-- körs över midnatt UTC.
CREATE TABLE IF NOT EXISTS product_price_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_product_id UUID NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
    price REAL NOT NULL,
    original_price REAL,
    price_per_kg REAL,
    price_per_liter REAL,
    in_stock BOOLEAN NOT NULL DEFAULT true,
    captured_on DATE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (store_product_id, captured_on)
);

-- Logg över varje prisspårningskörning (daglig eller manuell) så schemat
-- kan köras en gång per dag och felsökning syns i databasen.
CREATE TABLE IF NOT EXISTS price_scrape_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMP WITH TIME ZONE,
    status TEXT NOT NULL DEFAULT 'running'
        CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
    products_checked INTEGER NOT NULL DEFAULT 0,
    products_updated INTEGER NOT NULL DEFAULT 0,
    errors JSONB NOT NULL DEFAULT '[]',
    error_message TEXT
);

-- Automatiskt förnyade WAF-cookies/sessioner per kedja (t.ex. ICA).
-- Cookien är kortlivad och uppdateras av prisspårningen när svaret blir en
-- WAF-challenge; inget manuellt secret behövs.
CREATE TABLE IF NOT EXISTS store_scrape_sessions (
    chain_id TEXT PRIMARY KEY,
    cookie TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- =====================================================================
-- Indexes for better query performance
-- =====================================================================

CREATE INDEX IF NOT EXISTS idx_recipes_title ON recipes(title);
CREATE INDEX IF NOT EXISTS idx_recipes_difficulty ON recipes(difficulty);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipes_source_url_unique ON recipes(source_url) WHERE source_url IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_week_plans_user_year_week_unique ON week_plans(user_id, year, week_number);
CREATE INDEX IF NOT EXISTS idx_product_mappings_ingredient ON product_mappings(ingredient_type_id);
CREATE INDEX IF NOT EXISTS idx_product_mappings_store ON product_mappings(store_id);
CREATE INDEX IF NOT EXISTS idx_user_product_mappings_ingredient ON user_product_mappings(ingredient_type_id);
CREATE INDEX IF NOT EXISTS idx_user_product_mappings_store ON user_product_mappings(store_id);
CREATE INDEX IF NOT EXISTS idx_store_products_name ON store_products(name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_store_products_store_name_unit ON store_products(store_id, name, unit);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_mappings_unique ON product_mappings(ingredient_type_id, store_id, store_product_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_product_mappings_unique ON user_product_mappings(user_id, ingredient_type_id, store_id, store_product_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_mappings_one_default ON product_mappings(ingredient_type_id, store_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_product_mappings_one_default ON user_product_mappings(user_id, ingredient_type_id, store_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_store_accounts_user_chain ON user_store_accounts(user_id, chain_id);
CREATE INDEX IF NOT EXISTS idx_ingredient_conversions_ingredient ON ingredient_conversions(ingredient_type_id);
CREATE INDEX IF NOT EXISTS idx_shopping_carts_user_created ON shopping_carts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_week_plan_recipes_position ON week_plan_recipes(week_plan_id, day_of_week, meal_type, position);
CREATE INDEX IF NOT EXISTS idx_week_plan_recipes_leftover_source ON week_plan_recipes(leftover_source_id);
CREATE INDEX IF NOT EXISTS idx_store_products_gtin ON store_products(gtin) WHERE gtin IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_scanner_devices_token_hash ON scanner_devices(token_hash);
CREATE INDEX IF NOT EXISTS idx_scanner_devices_user ON scanner_devices(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_barcode_mappings_store_product ON barcode_mappings(store_product_id);
CREATE INDEX IF NOT EXISTS idx_scanned_items_user_store ON scanned_items(user_id, store_id, is_checked);
CREATE UNIQUE INDEX IF NOT EXISTS idx_barcode_scans_pending_unique ON barcode_scans(user_id, store_id, gtin) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS idx_barcode_scans_idempotency_unique ON barcode_scans(device_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_barcode_scans_user_status ON barcode_scans(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_price_history_product_date ON product_price_history(store_product_id, captured_on DESC);
CREATE INDEX IF NOT EXISTS idx_price_scrape_runs_started ON price_scrape_runs(started_at DESC);
