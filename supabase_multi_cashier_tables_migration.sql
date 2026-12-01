-- Shared table bills, cashier attribution, and handoff support.
-- Apply after supabase_pos_operations_migration.sql in the Supabase SQL editor.

ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS table_name TEXT;

CREATE INDEX IF NOT EXISTS idx_sales_cashier_id ON sales(cashier_id);

-- PIN material stays inaccessible to authenticated clients; only the server-side
-- cashier-pin Edge Function uses the service role to verify or update credentials.
CREATE TABLE IF NOT EXISTS cashier_pins (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE cashier_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cashier_pins FROM anon, authenticated;
GRANT ALL ON cashier_pins TO service_role;

-- Preserve open table bills if the cashier who first opened one is removed.
ALTER TABLE sales_tabs
    DROP CONSTRAINT IF EXISTS sales_tabs_user_id_fkey;
ALTER TABLE sales_tabs
    ADD CONSTRAINT sales_tabs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

-- Keep old cashier carts distinct; admins and managers can oversee all tabs.
UPDATE sales_tabs AS tab
SET name = 'Saved ' || tab.name || ' · ' || COALESCE(users.name, 'Cashier') || ' · ' || LEFT(tab.id::TEXT, 6)
FROM users
WHERE tab.user_id = users.id
  AND tab.name ~ '^Sale [0-9]+$';

DROP POLICY IF EXISTS "Users can view their own sales tabs" ON sales_tabs;
DROP POLICY IF EXISTS "Users can manage their own sales tabs" ON sales_tabs;
DROP POLICY IF EXISTS "Cashiers can view shared sales tabs" ON sales_tabs;
DROP POLICY IF EXISTS "Cashiers can manage shared sales tabs" ON sales_tabs;

CREATE POLICY "Users can read their own sales tabs" ON sales_tabs
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

CREATE POLICY "Users can insert their own sales tabs" ON sales_tabs
    FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own sales tabs" ON sales_tabs
    FOR UPDATE
    USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    )
    WITH CHECK (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

CREATE POLICY "Users can delete their own sales tabs" ON sales_tabs
    FOR DELETE USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

DROP POLICY IF EXISTS "Users can read their own profile or admins can read profiles" ON users;
DROP POLICY IF EXISTS "Users can read their own profile or managers can read profiles" ON users;
CREATE POLICY "Users can read their own profile or managers can read profiles" ON users
    FOR SELECT USING (auth.uid() = id OR public.current_user_role() IN ('admin', 'manager'));
