-- Shared table bills, quick cashier authentication, and attribution support.

ALTER TABLE public.sales
    ADD COLUMN IF NOT EXISTS cashier_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS table_name TEXT;
CREATE INDEX IF NOT EXISTS idx_sales_cashier_id ON public.sales(cashier_id);

CREATE TABLE IF NOT EXISTS public.cashier_pins (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.cashier_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cashier_pins FROM anon, authenticated;
GRANT ALL ON public.cashier_pins TO service_role;

ALTER TABLE public.sales_tabs
    DROP CONSTRAINT IF EXISTS sales_tabs_user_id_fkey;
ALTER TABLE public.sales_tabs
    ADD CONSTRAINT sales_tabs_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

UPDATE public.sales_tabs AS tab
SET name = 'Saved ' || tab.name || ' · ' || COALESCE(users.name, 'Cashier') || ' · ' || LEFT(tab.id::TEXT, 6)
FROM public.users
WHERE tab.user_id = users.id
  AND tab.name ~ '^Sale [0-9]+$';

DROP POLICY IF EXISTS "Users can view their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can manage their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Cashiers can view shared sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Cashiers can manage shared sales tabs" ON public.sales_tabs;
CREATE POLICY "Cashiers can view shared sales tabs" ON public.sales_tabs
    FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Cashiers can manage shared sales tabs" ON public.sales_tabs
    FOR ALL USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Users can read their own profile or admins can read profiles" ON public.users;
DROP POLICY IF EXISTS "Users can read their own profile or managers can read profiles" ON public.users;
CREATE POLICY "Users can read their own profile or managers can read profiles" ON public.users
    FOR SELECT USING (auth.uid() = id OR public.current_user_role() IN ('admin', 'manager'));
