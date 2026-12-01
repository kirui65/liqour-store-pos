-- Apply this once to an existing Supabase database before using the liquor store fields.
-- New databases can use supabase_init.sql instead.

ALTER TABLE products
    ADD COLUMN IF NOT EXISTS brand TEXT,
    ADD COLUMN IF NOT EXISTS volume_ml INTEGER,
    ADD COLUMN IF NOT EXISTS abv DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS age_restricted BOOLEAN DEFAULT true;

UPDATE products SET age_restricted = true WHERE age_restricted IS NULL;
ALTER TABLE products ALTER COLUMN age_restricted SET DEFAULT true;
ALTER TABLE products ALTER COLUMN age_restricted SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_volume_ml_positive') THEN
        ALTER TABLE products ADD CONSTRAINT products_volume_ml_positive
            CHECK (volume_ml IS NULL OR volume_ml > 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_abv_valid') THEN
        ALTER TABLE products ADD CONSTRAINT products_abv_valid
            CHECK (abv IS NULL OR (abv >= 0 AND abv <= 100));
    END IF;
END $$;

ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS age_verified BOOLEAN NOT NULL DEFAULT false;
