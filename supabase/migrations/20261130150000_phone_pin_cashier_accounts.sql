-- Support admin-provisioned cashier accounts that authenticate with phone + PIN.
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

-- Only active, database-provisioned users may access shared table tabs.
DROP POLICY IF EXISTS "Cashiers can view shared sales tabs" ON public.sales_tabs;
CREATE POLICY "Cashiers can view shared sales tabs" ON public.sales_tabs
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));

DROP POLICY IF EXISTS "Cashiers can manage shared sales tabs" ON public.sales_tabs;
CREATE POLICY "Cashiers can manage shared sales tabs" ON public.sales_tabs
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager', 'cashier'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager', 'cashier'));
