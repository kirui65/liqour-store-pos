-- Admin-provisioned cashier accounts using phone + six-digit PIN.
-- Apply after supabase_multi_cashier_tables_migration.sql.

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.users
    ALTER COLUMN email DROP NOT NULL;

UPDATE public.users AS profile
SET phone = auth_user.phone
FROM auth.users AS auth_user
WHERE auth_user.id = profile.id
  AND NULLIF(auth_user.phone, '') IS NOT NULL
  AND profile.phone IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key
    ON public.users (phone)
    WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_case_insensitive_key
    ON public.users (lower(username));

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.users (id, username, name, email, phone, role, permissions, active)
    VALUES (
        NEW.id,
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'username', ''), 'user_' || LEFT(NEW.id::TEXT, 8)),
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'name', ''), split_part(COALESCE(NEW.email, NEW.phone, ''), '@', 1)),
        NULLIF(NEW.email, ''),
        NULLIF(NEW.phone, ''),
        'cashier',
        ARRAY['pos_access'],
        false
    );
    RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS "Cashiers can view shared sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Cashiers can manage shared sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can view their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can manage their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can read their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can insert their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can update their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can delete their own sales tabs" ON public.sales_tabs;
CREATE POLICY "Users can read their own sales tabs" ON public.sales_tabs
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );
CREATE POLICY "Users can insert their own sales tabs" ON public.sales_tabs
    FOR INSERT WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users can update their own sales tabs" ON public.sales_tabs
    FOR UPDATE
    USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    )
    WITH CHECK (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );
CREATE POLICY "Users can delete their own sales tabs" ON public.sales_tabs
    FOR DELETE USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

DROP POLICY IF EXISTS "Sales are viewable by owner and managers" ON public.sales;
CREATE POLICY "Sales are viewable by owner and managers" ON public.sales
    FOR SELECT USING (
        public.current_user_role() IN ('admin', 'manager')
        OR EXISTS (
            SELECT 1 FROM public.cashier_shifts sh
            WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid()
        )
        OR (
            shift_id IS NULL
            AND COALESCE(notes, '') LIKE 'DRAFT_SALE%'
            AND cashier_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Authenticated users can create permitted sales" ON public.sales;
CREATE POLICY "Authenticated users can create permitted sales" ON public.sales
    FOR INSERT WITH CHECK (
        auth.uid() IS NOT NULL
        AND (
            public.current_user_role() IN ('admin', 'manager')
            OR EXISTS (
                SELECT 1 FROM public.cashier_shifts sh
                WHERE sales.shift_id IS NOT NULL AND sh.id = sales.shift_id AND sh.user_id = auth.uid()
            )
            OR (
                shift_id IS NULL
                AND COALESCE(notes, '') LIKE 'DRAFT_SALE%'
                AND cashier_id = auth.uid()
            )
        )
    );
