-- Add business tenancy, scoped memberships, and role-specific database access.
BEGIN;

CREATE TABLE IF NOT EXISTS public.businesses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS is_platform_owner BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.business_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK (role IN ('manager', 'admin', 'cashier')),
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (business_id, user_id)
);

DO $$
DECLARE
    v_business_id UUID;
    v_business_name TEXT;
    v_table TEXT;
BEGIN
    SELECT COALESCE(NULLIF(store_name, ''), 'Liquor Store')
      INTO v_business_name
      FROM public.app_settings
     ORDER BY created_at
     LIMIT 1;
    v_business_name := COALESCE(v_business_name, 'Liquor Store');

    INSERT INTO public.businesses (name, slug)
    VALUES (v_business_name, 'legacy-business')
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
    RETURNING id INTO v_business_id;

    FOREACH v_table IN ARRAY ARRAY[
        'app_settings', 'categories', 'customers', 'suppliers', 'products',
        'product_batches', 'discounts', 'sales', 'sales_tabs', 'cashier_shifts',
        'purchase_orders', 'purchase_order_items', 'inventory_movements',
        'shift_cash_movements', 'spotchecks', 'spotcheck_items',
        'spotcheck_reset_history'
    ] LOOP
        EXECUTE format(
            'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES public.businesses(id) ON DELETE RESTRICT',
            v_table
        );
        EXECUTE format('UPDATE public.%I SET business_id = $1 WHERE business_id IS NULL', v_table)
          USING v_business_id;
    END LOOP;

    INSERT INTO public.business_memberships (business_id, user_id, role, active)
    SELECT v_business_id,
           u.id,
           CASE u.role WHEN 'admin' THEN 'manager' WHEN 'manager' THEN 'admin' ELSE 'cashier' END,
           COALESCE(u.active, false)
      FROM public.users u
    ON CONFLICT (user_id) DO NOTHING;

    -- The old system's administrator becomes the business manager; old managers
    -- become business admins. Memberships now hold the authoritative business role.
    UPDATE public.users
       SET role = CASE role WHEN 'admin' THEN 'manager' WHEN 'manager' THEN 'admin' ELSE role END;

    FOREACH v_table IN ARRAY ARRAY[
        'app_settings', 'categories', 'customers', 'suppliers', 'products',
        'product_batches', 'discounts', 'sales', 'sales_tabs', 'cashier_shifts',
        'purchase_orders', 'purchase_order_items', 'inventory_movements',
        'shift_cash_movements', 'spotchecks', 'spotcheck_items',
        'spotcheck_reset_history'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN business_id SET NOT NULL', v_table);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT m.business_id
      FROM public.business_memberships m
      JOIN public.users u ON u.id = m.user_id AND u.active = true
      JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
     WHERE m.user_id = auth.uid() AND m.active = true
     LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT m.role
      FROM public.business_memberships m
      JOIN public.users u ON u.id = m.user_id AND u.active = true
      JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
     WHERE m.user_id = auth.uid() AND m.active = true
     LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_platform_owner()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users
         WHERE id = auth.uid() AND active = true AND is_platform_owner = true
    );
$$;

CREATE OR REPLACE FUNCTION public.has_business_role(p_business_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM public.business_memberships m
          JOIN public.users u ON u.id = m.user_id AND u.active = true
          JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
         WHERE m.user_id = auth.uid()
           AND m.business_id = p_business_id
           AND m.active = true
           AND m.role = ANY(p_roles)
    );
$$;

REVOKE ALL ON FUNCTION public.current_business_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_platform_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_business_role(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_business_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_business_role(UUID, TEXT[]) TO authenticated;

DO $$
DECLARE
    v_table TEXT;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'app_settings', 'categories', 'customers', 'suppliers', 'products',
        'product_batches', 'discounts', 'sales', 'sales_tabs', 'cashier_shifts',
        'purchase_orders', 'purchase_order_items', 'inventory_movements',
        'shift_cash_movements', 'spotchecks', 'spotcheck_items',
        'spotcheck_reset_history'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN business_id SET DEFAULT public.current_business_id()', v_table);
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (business_id)', 'idx_' || v_table || '_business_id', v_table);
    END LOOP;
END;
$$;

-- Make business-local names unique while preserving global user and product IDs.
ALTER TABLE public.app_settings DROP CONSTRAINT IF EXISTS app_settings_business_id_key;
ALTER TABLE public.app_settings ADD CONSTRAINT app_settings_business_id_key UNIQUE (business_id);
ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_name_key;
ALTER TABLE public.categories ADD CONSTRAINT categories_business_name_key UNIQUE (business_id, name);
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_sku_key;
ALTER TABLE public.products ADD CONSTRAINT products_business_sku_key UNIQUE (business_id, sku);
ALTER TABLE public.sales DROP CONSTRAINT IF EXISTS sales_invoice_number_key;
ALTER TABLE public.sales ADD CONSTRAINT sales_business_invoice_number_key UNIQUE (business_id, invoice_number);
ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_order_number_key;
ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_business_order_number_key UNIQUE (business_id, order_number);

CREATE OR REPLACE FUNCTION public.validate_business_record_links()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_id UUID;
    v_text_id TEXT;
    v_condition JSONB;
BEGIN
    IF TG_TABLE_NAME = 'product_batches' THEN
        IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = NEW.product_id AND business_id = NEW.business_id) THEN
            RAISE EXCEPTION 'Batch product must belong to this business';
        END IF;
    ELSIF TG_TABLE_NAME = 'sales' THEN
        IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.customers WHERE id = NEW.customer_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Sale customer must belong to this business'; END IF;
        IF NEW.shift_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.cashier_shifts WHERE id = NEW.shift_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Sale shift must belong to this business'; END IF;
        IF NEW.cashier_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.cashier_id AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Sale cashier must belong to this business'; END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) item
             WHERE NOT EXISTS (
                SELECT 1 FROM public.products p
                 WHERE p.id = (item.value #>> '{product,id}')::UUID
                   AND p.business_id = NEW.business_id
             )
        ) OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.free_gifts, '[]'::jsonb)) item
             WHERE NOT EXISTS (
                SELECT 1 FROM public.products p
                 WHERE p.id = (item.value #>> '{product,id}')::UUID
                   AND p.business_id = NEW.business_id
             )
        ) THEN RAISE EXCEPTION 'Sale products must belong to this business'; END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) item
             WHERE NOT EXISTS (
                SELECT 1 FROM public.discounts d
                 WHERE d.id = (item.value->>'discountId')::UUID
                   AND d.business_id = NEW.business_id
             )
        ) THEN RAISE EXCEPTION 'Sale discounts must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'sales_tabs' THEN
        IF NEW.selected_customer_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.customers WHERE id = NEW.selected_customer_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Table customer must belong to this business'; END IF;
        IF NEW.user_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.user_id AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Table owner must belong to this business'; END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.cart, '[]'::jsonb)) item
             WHERE NOT EXISTS (
                SELECT 1 FROM public.products p
                 WHERE p.id = (item.value #>> '{product,id}')::UUID
                   AND p.business_id = NEW.business_id
             )
        ) THEN RAISE EXCEPTION 'Table products must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'cashier_shifts' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.user_id AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Shift cashier must belong to this business'; END IF;
        IF NEW.closed_by IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.closed_by AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Shift closer must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'purchase_orders' THEN
        IF NOT EXISTS (SELECT 1 FROM public.suppliers WHERE id = NEW.supplier_id AND business_id = NEW.business_id) THEN
            RAISE EXCEPTION 'Purchase supplier must belong to this business';
        END IF;
        IF NEW.created_by IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.created_by AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Purchase creator must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'purchase_order_items' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.purchase_orders WHERE id = NEW.purchase_order_id AND business_id = NEW.business_id
        ) OR NOT EXISTS (
            SELECT 1 FROM public.products WHERE id = NEW.product_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Purchase order items must reference records in this business'; END IF;
    ELSIF TG_TABLE_NAME = 'inventory_movements' THEN
        IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = NEW.product_id AND business_id = NEW.business_id) THEN
            RAISE EXCEPTION 'Inventory product must belong to this business';
        END IF;
        IF NEW.purchase_order_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.purchase_orders WHERE id = NEW.purchase_order_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Inventory purchase order must belong to this business'; END IF;
        IF NEW.created_by IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.created_by AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Inventory actor must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'shift_cash_movements' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.cashier_shifts WHERE id = NEW.shift_id AND business_id = NEW.business_id
        ) OR NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.user_id AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Cash movements must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'spotchecks' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.cashier_id AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Spotcheck cashier must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'spotcheck_items' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.spotchecks WHERE id = NEW.spotcheck_id AND business_id = NEW.business_id
        ) OR NOT EXISTS (
            SELECT 1 FROM public.products WHERE id = NEW.product_id AND business_id = NEW.business_id
        ) THEN RAISE EXCEPTION 'Spotcheck items must reference records in this business'; END IF;
    ELSIF TG_TABLE_NAME = 'spotcheck_reset_history' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.spotchecks WHERE id = NEW.spotcheck_id AND business_id = NEW.business_id
        ) OR NOT EXISTS (
            SELECT 1 FROM public.business_memberships
             WHERE user_id = NEW.reset_by AND business_id = NEW.business_id AND active = true
        ) THEN RAISE EXCEPTION 'Spotcheck reset history must belong to this business'; END IF;
    ELSIF TG_TABLE_NAME = 'discounts' THEN
        IF EXISTS (
            SELECT 1
              FROM jsonb_array_elements(COALESCE(NEW.conditions, '[]'::jsonb)) condition
              CROSS JOIN LATERAL jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(condition.value->'value') = 'array'
                       THEN condition.value->'value' ELSE '[]'::jsonb END
              ) product_id(value)
             WHERE condition.value->>'type' = 'specific_products'
               AND NOT EXISTS (
                    SELECT 1 FROM public.products p
                     WHERE p.id = product_id.value::UUID AND p.business_id = NEW.business_id
               )
        ) THEN RAISE EXCEPTION 'Discount products must belong to this business'; END IF;
        FOREACH v_text_id IN ARRAY COALESCE(NEW.free_gift_products, ARRAY[]::TEXT[]) LOOP
            IF NOT EXISTS (
                SELECT 1 FROM public.products p
                 WHERE p.id = v_text_id::UUID AND p.business_id = NEW.business_id
            ) THEN RAISE EXCEPTION 'Discount gifts must belong to this business'; END IF;
        END LOOP;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_current_business_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF auth.uid() IS NOT NULL
       AND NEW.business_id IS DISTINCT FROM public.current_business_id() THEN
        RAISE EXCEPTION 'This record belongs to a different business';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_current_business_scope() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_business_record_links() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    v_table TEXT;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'app_settings', 'categories', 'customers', 'suppliers', 'products',
        'product_batches', 'discounts', 'sales', 'sales_tabs', 'cashier_shifts',
        'purchase_orders', 'purchase_order_items', 'inventory_movements',
        'shift_cash_movements', 'spotchecks', 'spotcheck_items', 'spotcheck_reset_history'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS enforce_current_business_scope ON public.%I', v_table);
        EXECUTE format(
            'CREATE TRIGGER enforce_current_business_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_current_business_scope()',
            v_table
        );
    END LOOP;

    FOREACH v_table IN ARRAY ARRAY[
        'product_batches', 'sales', 'sales_tabs', 'cashier_shifts', 'purchase_orders',
        'purchase_order_items', 'inventory_movements', 'shift_cash_movements',
        'spotchecks', 'spotcheck_items', 'spotcheck_reset_history', 'discounts'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS validate_business_record_links ON public.%I', v_table);
        EXECUTE format(
            'CREATE TRIGGER validate_business_record_links BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.validate_business_record_links()',
            v_table
        );
    END LOOP;
END;
$$;

-- Remove older global-role policies before installing business-scoped policies.
DO $$
DECLARE
    v_policy RECORD;
BEGIN
    FOR v_policy IN
        SELECT schemaname, tablename, policyname
          FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = ANY (ARRAY[
               'businesses', 'business_memberships', 'app_settings', 'users', 'categories',
               'customers', 'suppliers', 'products', 'product_batches', 'discounts',
               'sales', 'sales_tabs', 'cashier_shifts', 'shift_cash_movements',
               'purchase_orders', 'purchase_order_items', 'inventory_movements',
               'spotchecks', 'spotcheck_items', 'spotcheck_reset_history'
           ])
    LOOP
        EXECUTE format('DROP POLICY %I ON %I.%I', v_policy.policyname, v_policy.schemaname, v_policy.tablename);
    END LOOP;
END;
$$;

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_memberships ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.businesses, public.business_memberships TO authenticated;
GRANT ALL ON public.businesses, public.business_memberships TO service_role;

CREATE POLICY "Business members and platform owners can read businesses" ON public.businesses
    FOR SELECT USING (
        public.is_platform_owner()
        OR public.has_business_role(id, ARRAY['manager', 'admin', 'cashier'])
    );
CREATE POLICY "Users can read their own business membership" ON public.business_memberships
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.is_platform_owner()
        OR public.has_business_role(business_id, ARRAY['manager', 'admin'])
    );
CREATE POLICY "Users can read own or same-business profiles" ON public.users
    FOR SELECT USING (
        id = auth.uid()
        OR public.is_platform_owner()
        OR EXISTS (
            SELECT 1 FROM public.business_memberships m
             WHERE m.user_id = users.id
               AND public.has_business_role(m.business_id, ARRAY['manager', 'admin'])
        )
    );

CREATE POLICY "Business users can read settings" ON public.app_settings
    FOR SELECT USING (public.has_business_role(business_id, ARRAY['manager', 'admin', 'cashier']));
CREATE POLICY "Business managers update settings" ON public.app_settings
    FOR UPDATE USING (public.has_business_role(business_id, ARRAY['manager']))
    WITH CHECK (public.has_business_role(business_id, ARRAY['manager']));

DO $$
DECLARE
    v_table TEXT;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'categories', 'customers', 'products', 'discounts'
    ] LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin'', ''cashier'']))',
            v_table || '_business_read', v_table
        );
    END LOOP;

    FOREACH v_table IN ARRAY ARRAY[
        'suppliers', 'product_batches', 'purchase_orders', 'purchase_order_items', 'inventory_movements'
    ] LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_read', v_table
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_insert', v_table
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin''])) WITH CHECK (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_update', v_table
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_delete', v_table
        );
    END LOOP;

    FOREACH v_table IN ARRAY ARRAY[
        'categories', 'customers', 'products', 'discounts'
    ] LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_insert', v_table
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin''])) WITH CHECK (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_update', v_table
        );
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE USING (public.has_business_role(business_id, ARRAY[''manager'', ''admin'']))',
            v_table || '_business_delete', v_table
        );
    END LOOP;
END;
$$;

CREATE POLICY "Business users read permitted sales" ON public.sales
    FOR SELECT USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND EXISTS (
            SELECT 1 FROM public.cashier_shifts sh
             WHERE sh.id = sales.shift_id AND sh.business_id = sales.business_id AND sh.user_id = auth.uid()
        ))
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND sales.status = 'draft'
            AND sales.cashier_id = auth.uid() AND COALESCE(sales.notes, '') LIKE 'DRAFT_SALE%')
    );
CREATE POLICY "Business members create attributed sales" ON public.sales
    FOR INSERT WITH CHECK (
        business_id = public.current_business_id()
        AND cashier_id = auth.uid()
        AND public.has_business_role(business_id, ARRAY['manager', 'admin', 'cashier'])
        AND (
            (status IN ('completed', 'credit') AND shift_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.cashier_shifts sh
                 WHERE sh.id = sales.shift_id AND sh.business_id = sales.business_id
                   AND sh.user_id = auth.uid() AND sh.status = 'open'
            ))
            OR (status = 'draft' AND shift_id IS NULL AND COALESCE(notes, '') LIKE 'DRAFT_SALE%')
        )
    );
CREATE POLICY "Business managers update sales" ON public.sales
    FOR UPDATE USING (public.has_business_role(business_id, ARRAY['manager', 'admin']))
    WITH CHECK (public.has_business_role(business_id, ARRAY['manager', 'admin']));
CREATE POLICY "Business managers delete sales" ON public.sales
    FOR DELETE USING (public.has_business_role(business_id, ARRAY['manager']));

CREATE POLICY "Sales tabs are visible to owner and managers" ON public.sales_tabs
    FOR SELECT USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND user_id = auth.uid())
    );
CREATE POLICY "Users create own sales tabs" ON public.sales_tabs
    FOR INSERT WITH CHECK (
        business_id = public.current_business_id()
        AND user_id = auth.uid()
        AND public.has_business_role(business_id, ARRAY['manager', 'admin', 'cashier'])
    );
CREATE POLICY "Users update own sales tabs" ON public.sales_tabs
    FOR UPDATE USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND user_id = auth.uid())
    ) WITH CHECK (
        business_id = public.current_business_id()
        AND (public.has_business_role(business_id, ARRAY['manager', 'admin']) OR user_id = auth.uid())
    );
CREATE POLICY "Users delete own sales tabs" ON public.sales_tabs
    FOR DELETE USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND user_id = auth.uid())
    );

CREATE POLICY "Users read own shifts and managers see business shifts" ON public.cashier_shifts
    FOR SELECT USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (public.has_business_role(business_id, ARRAY['cashier']) AND user_id = auth.uid())
    );
CREATE POLICY "Users open own business shift" ON public.cashier_shifts
    FOR INSERT WITH CHECK (
        business_id = public.current_business_id()
        AND user_id = auth.uid() AND status = 'open'
        AND public.has_business_role(business_id, ARRAY['manager', 'admin', 'cashier'])
    );

CREATE POLICY "Users read their shift movements" ON public.shift_cash_movements
    FOR SELECT USING (
        public.has_business_role(business_id, ARRAY['manager', 'admin'])
        OR (user_id = auth.uid() AND public.has_business_role(business_id, ARRAY['cashier']))
    );
CREATE POLICY "Users record movements on own open shift" ON public.shift_cash_movements
    FOR INSERT WITH CHECK (
        business_id = public.current_business_id()
        AND user_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.cashier_shifts sh
             WHERE sh.id = shift_id AND sh.business_id = business_id
               AND sh.user_id = auth.uid() AND sh.status = 'open'
        )
        AND public.has_business_role(business_id, ARRAY['manager', 'admin', 'cashier'])
    );

CREATE POLICY "Spotchecks are readable only through scoped RPCs" ON public.spotchecks
    FOR SELECT USING (false);
CREATE POLICY "Spotcheck items are readable only through scoped RPCs" ON public.spotcheck_items
    FOR SELECT USING (false);
CREATE POLICY "Spotcheck reset history is readable only through scoped RPCs" ON public.spotcheck_reset_history
    FOR SELECT USING (false);

CREATE OR REPLACE FUNCTION public.spotcheck_start()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_business_id UUID := public.current_business_id();
    v_id UUID;
    v_created BOOLEAN := false;
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL THEN
        RAISE EXCEPTION 'Sign in to an active business before starting a spotcheck';
    END IF;
    SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND active = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'An active user profile is required'; END IF;

    INSERT INTO public.spotchecks (business_id, cashier_id, cashier_name, business_date)
    VALUES (v_business_id, v_user.id, v_user.name, timezone('Africa/Nairobi', now())::date)
    ON CONFLICT (cashier_id, business_date) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
        v_created := true;
    ELSE
        SELECT id INTO v_id FROM public.spotchecks
         WHERE cashier_id = v_user.id AND business_date = timezone('Africa/Nairobi', now())::date
           AND business_id = v_business_id;
    END IF;

    IF v_created THEN
        INSERT INTO public.spotcheck_items (
            business_id, spotcheck_id, product_id, product_name, sku, category, unit, expected_quantity
        )
        SELECT v_business_id, v_id, p.id, p.name, p.sku, p.category,
               COALESCE(p.unit, 'piece'), COALESCE(p.stock, 0)
          FROM public.products p
         WHERE p.business_id = v_business_id AND p.active = true
           AND COALESCE(p.track_inventory, true) = true
         ORDER BY p.name;
    END IF;
    RETURN public.spotcheck_payload(v_id, 'cashier');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_get_today()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_id UUID;
    v_active BOOLEAN;
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL THEN
        RAISE EXCEPTION 'Sign in to view spotchecks';
    END IF;
    SELECT active INTO v_active FROM public.users WHERE id = auth.uid();
    IF v_active IS DISTINCT FROM true THEN RAISE EXCEPTION 'An active user profile is required'; END IF;
    SELECT id INTO v_id FROM public.spotchecks
     WHERE cashier_id = auth.uid()
       AND business_date = timezone('Africa/Nairobi', now())::date
       AND business_id = v_business_id;
    IF v_id IS NULL THEN RETURN NULL; END IF;
    RETURN public.spotcheck_payload(v_id, 'cashier');
END;
$$;

ALTER FUNCTION public.spotcheck_submit(UUID, JSONB) RENAME TO spotcheck_submit_unscoped;
REVOKE ALL ON FUNCTION public.spotcheck_submit_unscoped(UUID, JSONB) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.spotcheck_submit(p_spotcheck_id UUID, p_counts JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF public.current_business_id() IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.spotchecks
         WHERE id = p_spotcheck_id AND business_id = public.current_business_id()
    ) THEN
        RAISE EXCEPTION 'Spotcheck not found';
    END IF;
    RETURN public.spotcheck_submit_unscoped(p_spotcheck_id, p_counts);
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_reconcile_receipt(p_spotcheck_id UUID, p_receipt_number TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_check public.spotchecks%ROWTYPE;
    v_role TEXT := public.current_user_role();
    v_sale public.sales%ROWTYPE;
    v_sale_count INTEGER;
    v_has_excess BOOLEAN;
    v_receipt TEXT := NULLIF(btrim(regexp_replace(btrim(p_receipt_number), '^#+', '')), '');
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR v_receipt IS NULL THEN
        RAISE EXCEPTION 'Enter a valid completed POS receipt number';
    END IF;
    SELECT * INTO v_check FROM public.spotchecks
     WHERE id = p_spotcheck_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Spotcheck not found'; END IF;
    IF v_role IS NULL THEN RAISE EXCEPTION 'An active user profile is required'; END IF;
    IF v_check.cashier_id <> auth.uid() AND v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot reconcile this spotcheck';
    END IF;
    IF v_check.status <> 'pending_receipt' OR v_check.attempts <> 3 THEN
        RAISE EXCEPTION 'This spotcheck is not waiting for a receipt';
    END IF;

    SELECT count(*) INTO v_sale_count
      FROM public.sales s
      JOIN public.cashier_shifts sh
        ON sh.id = s.shift_id AND sh.business_id = v_business_id
       AND sh.user_id = v_check.cashier_id
     WHERE s.business_id = v_business_id
       AND btrim(COALESCE(s.receipt_number, '')) = v_receipt
       AND s.status = 'completed' AND s.created_at >= v_check.submitted_at
       AND COALESCE(s.notes, '') NOT LIKE 'DRAFT_SALE%';
    IF v_sale_count <> 1 THEN
        RAISE EXCEPTION 'Receipt not found for this cashier, or it is not a completed POS sale';
    END IF;

    SELECT s.* INTO v_sale
      FROM public.sales s
      JOIN public.cashier_shifts sh
        ON sh.id = s.shift_id AND sh.business_id = v_business_id
       AND sh.user_id = v_check.cashier_id
     WHERE s.business_id = v_business_id
       AND btrim(COALESCE(s.receipt_number, '')) = v_receipt
       AND s.status = 'completed' AND s.created_at >= v_check.submitted_at
       AND COALESCE(s.notes, '') NOT LIKE 'DRAFT_SALE%'
     LIMIT 1;

    IF EXISTS (
        SELECT 1 FROM public.spotcheck_items i
         WHERE i.business_id = v_business_id AND i.spotcheck_id = v_check.id
           AND i.counted_quantity < i.expected_quantity
           AND COALESCE((
               SELECT sum(COALESCE(NULLIF(line->>'weight', '')::NUMERIC, NULLIF(line->>'quantity', '')::NUMERIC, 0))
                 FROM jsonb_array_elements(v_sale.items) line
                WHERE line #>> '{product,id}' = i.product_id::TEXT
           ), 0) <> i.expected_quantity - i.counted_quantity
    ) THEN
        RAISE EXCEPTION 'That receipt does not contain the exact missing product quantities';
    END IF;

    SELECT COALESCE(bool_or(i.counted_quantity > i.expected_quantity), false)
      INTO v_has_excess
      FROM public.spotcheck_items i
     WHERE i.business_id = v_business_id AND i.spotcheck_id = v_check.id;
    UPDATE public.spotchecks
       SET receipt_number = v_receipt,
           status = CASE WHEN v_has_excess THEN 'manager_review' ELSE 'completed' END,
           completed_at = CASE WHEN v_has_excess THEN NULL ELSE now() END,
           updated_at = now()
     WHERE id = v_check.id AND business_id = v_business_id;
    RETURN public.spotcheck_payload(v_check.id, 'cashier');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_role TEXT := public.current_user_role();
    v_mode TEXT;
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'Sign in to view spotchecks';
    END IF;
    IF v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only business admins and managers can review spotchecks';
    END IF;
    v_mode := CASE WHEN v_role = 'manager' THEN 'admin' ELSE 'manager' END;
    SELECT COALESCE(jsonb_agg(public.spotcheck_payload(s.id, v_mode) ORDER BY s.business_date DESC, s.started_at DESC), '[]'::jsonb)
      INTO v_result
      FROM (
          SELECT id, business_date, started_at
            FROM public.spotchecks
           WHERE business_id = v_business_id
           ORDER BY business_date DESC, started_at DESC
           LIMIT 100
      ) s;
    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_approve_excess(p_spotcheck_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_role TEXT := public.current_user_role();
    v_check public.spotchecks%ROWTYPE;
    v_item public.spotcheck_items%ROWTYPE;
    v_delta NUMERIC(14,3);
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR v_role IS DISTINCT FROM 'manager' THEN
        RAISE EXCEPTION 'Only this business manager can approve excess stock';
    END IF;
    SELECT * INTO v_check FROM public.spotchecks
     WHERE id = p_spotcheck_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND OR v_check.status <> 'manager_review' THEN
        RAISE EXCEPTION 'This spotcheck is not waiting for manager review';
    END IF;
    FOR v_item IN
        SELECT * FROM public.spotcheck_items
         WHERE spotcheck_id = v_check.id AND business_id = v_business_id
           AND counted_quantity > expected_quantity
         FOR UPDATE
    LOOP
        v_delta := v_item.counted_quantity - v_item.expected_quantity;
        UPDATE public.products SET stock = stock + v_delta, updated_at = now()
         WHERE id = v_item.product_id AND business_id = v_business_id;
        INSERT INTO public.inventory_movements (
            business_id, product_id, movement_type, quantity_delta, notes, created_by
        ) VALUES (
            v_business_id, v_item.product_id, 'spotcheck_excess', v_delta,
            'Manager approved spotcheck ' || v_check.id::TEXT, auth.uid()
        );
    END LOOP;
    UPDATE public.spotchecks SET status = 'completed', completed_at = now(), updated_at = now()
     WHERE id = v_check.id AND business_id = v_business_id;
    RETURN public.spotcheck_payload(v_check.id, 'admin');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_reset(p_spotcheck_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_role TEXT := public.current_user_role();
    v_check public.spotchecks%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR v_role IS DISTINCT FROM 'manager' THEN
        RAISE EXCEPTION 'Only this business manager can reset a spotcheck';
    END IF;
    SELECT * INTO v_check FROM public.spotchecks
     WHERE id = p_spotcheck_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Spotcheck not found'; END IF;
    IF v_check.business_date <> timezone('Africa/Nairobi', now())::date THEN
        RAISE EXCEPTION 'Only today’s spotcheck can be reset';
    END IF;

    INSERT INTO public.spotcheck_reset_history (
        business_id, spotcheck_id, reset_by, previous_status, previous_attempts,
        previous_receipt_number, previous_items
    )
    SELECT v_business_id, v_check.id, auth.uid(), v_check.status, v_check.attempts,
           v_check.receipt_number,
           COALESCE(jsonb_agg(jsonb_build_object(
               'product_id', i.product_id,
               'product_name', i.product_name,
               'sku', i.sku,
               'expected_quantity', i.expected_quantity,
               'counted_quantity', i.counted_quantity,
               'variance', i.counted_quantity - i.expected_quantity
           ) ORDER BY i.product_name) FILTER (WHERE i.id IS NOT NULL), '[]'::jsonb)
      FROM public.spotchecks s
      LEFT JOIN public.spotcheck_items i
        ON i.spotcheck_id = s.id AND i.business_id = v_business_id
     WHERE s.id = v_check.id AND s.business_id = v_business_id
     GROUP BY s.id;

    DELETE FROM public.spotcheck_items
     WHERE spotcheck_id = v_check.id AND business_id = v_business_id;
    INSERT INTO public.spotcheck_items (
        business_id, spotcheck_id, product_id, product_name, sku, category, unit, expected_quantity
    )
    SELECT v_business_id, v_check.id, p.id, p.name, p.sku, p.category,
           COALESCE(p.unit, 'piece'), COALESCE(p.stock, 0)
      FROM public.products p
     WHERE p.business_id = v_business_id AND p.active = true
       AND COALESCE(p.track_inventory, true) = true
     ORDER BY p.name;
    UPDATE public.spotchecks
       SET status = 'counting', attempts = 0, receipt_number = NULL,
           submitted_at = NULL, completed_at = NULL, updated_at = now()
     WHERE id = v_check.id AND business_id = v_business_id;
    RETURN public.spotcheck_payload(v_check.id, 'admin');
END;
$$;

REVOKE ALL ON FUNCTION public.spotcheck_start() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_get_today() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_submit(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_reconcile_receipt(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_approve_excess(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spotcheck_reset(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spotcheck_start() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_get_today() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_submit(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_reconcile_receipt(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_approve_excess(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_reset(UUID) TO authenticated;

-- Security-definer routines must apply the same tenant boundary as direct table access.
CREATE OR REPLACE FUNCTION public.generate_invoice_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_prefix TEXT;
    v_counter INTEGER;
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR public.current_user_role() IS NULL THEN
        RAISE EXCEPTION 'An active business account is required to reserve an invoice number';
    END IF;

    SELECT COALESCE(invoice_prefix, 'INV'), COALESCE(invoice_counter, 1000)
      INTO v_prefix, v_counter
      FROM public.app_settings
     WHERE business_id = v_business_id
     ORDER BY id
     LIMIT 1
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Business settings are not configured';
    END IF;

    UPDATE public.app_settings
       SET invoice_counter = v_counter + 1, updated_at = now()
     WHERE business_id = v_business_id;

    RETURN v_prefix || '-' || LPAD((v_counter + 1)::TEXT, 6, '0');
END;
$$;
REVOKE ALL ON FUNCTION public.generate_invoice_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_number() TO authenticated;

CREATE OR REPLACE FUNCTION public.close_cashier_shift(p_shift_id UUID, p_counted_cash DECIMAL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_shift public.cashier_shifts%ROWTYPE;
    v_role TEXT := public.current_user_role();
    v_cash_sales DECIMAL(12,2);
    v_cash_in DECIMAL(12,2);
    v_cash_out DECIMAL(12,2);
    v_expected DECIMAL(12,2);
BEGIN
    IF auth.uid() IS NULL OR v_business_id IS NULL OR v_role IS NULL OR p_counted_cash IS NULL OR p_counted_cash < 0 THEN
        RAISE EXCEPTION 'An active account and non-negative cash count are required';
    END IF;
    SELECT * INTO v_shift
      FROM public.cashier_shifts
     WHERE id = p_shift_id AND business_id = v_business_id
     FOR UPDATE;
    IF NOT FOUND OR v_shift.status <> 'open' THEN RAISE EXCEPTION 'This shift is not open'; END IF;
    IF v_shift.user_id <> auth.uid() AND v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot close another cashier shift';
    END IF;

    SELECT COALESCE(SUM(total), 0) INTO v_cash_sales
      FROM public.sales
     WHERE business_id = v_business_id AND shift_id = p_shift_id
       AND payment_method = 'cash' AND status = 'completed';
    SELECT COALESCE(SUM(amount) FILTER (WHERE movement_type = 'in'), 0),
           COALESCE(SUM(amount) FILTER (WHERE movement_type = 'out'), 0)
      INTO v_cash_in, v_cash_out
      FROM public.shift_cash_movements
     WHERE business_id = v_business_id AND shift_id = p_shift_id;
    v_expected := v_shift.opening_float + v_cash_sales + v_cash_in - v_cash_out;
    UPDATE public.cashier_shifts
       SET status = 'closed', cash_sales = v_cash_sales, cash_in = v_cash_in,
           cash_out = v_cash_out, expected_cash = v_expected,
           counted_cash = p_counted_cash, variance = p_counted_cash - v_expected,
           closed_at = now(), closed_by = auth.uid()
     WHERE id = p_shift_id AND business_id = v_business_id;
END;
$$;
REVOKE ALL ON FUNCTION public.close_cashier_shift(UUID, DECIMAL) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_cashier_shift(UUID, DECIMAL) TO authenticated;

CREATE OR REPLACE FUNCTION public.receive_purchase_order(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_order public.purchase_orders%ROWTYPE;
    v_role TEXT := public.current_user_role();
    v_item public.purchase_order_items%ROWTYPE;
BEGIN
    IF v_business_id IS NULL OR v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only an active business manager or admin can receive stock';
    END IF;
    SELECT * INTO v_order
      FROM public.purchase_orders
     WHERE id = p_order_id AND business_id = v_business_id
     FOR UPDATE;
    IF NOT FOUND OR v_order.status <> 'open' THEN
        RAISE EXCEPTION 'This purchase order is not open';
    END IF;

    FOR v_item IN
        SELECT * FROM public.purchase_order_items
         WHERE purchase_order_id = p_order_id AND business_id = v_business_id
    LOOP
        INSERT INTO public.inventory_movements (
            business_id, product_id, purchase_order_id, movement_type,
            quantity_delta, unit_cost, notes, created_by
        )
        SELECT v_business_id, v_item.product_id, p_order_id, 'purchase_receipt',
               CASE WHEN p.track_inventory THEN v_item.quantity ELSE 0 END,
               v_item.unit_cost, 'Received ' || v_order.order_number, auth.uid()
          FROM public.products p
         WHERE p.id = v_item.product_id AND p.business_id = v_business_id;

        UPDATE public.products
           SET stock = CASE WHEN track_inventory THEN stock + v_item.quantity ELSE stock END,
               cost = CASE
                   WHEN NOT track_inventory THEN v_item.unit_cost
                   WHEN stock + v_item.quantity > 0 THEN
                       ROUND(((COALESCE(cost, v_item.unit_cost) * stock)
                            + (v_item.unit_cost * v_item.quantity))
                            / (stock + v_item.quantity), 2)
                   ELSE v_item.unit_cost
               END,
               updated_at = now()
         WHERE id = v_item.product_id AND business_id = v_business_id;
    END LOOP;
    UPDATE public.purchase_orders SET status = 'received', received_at = now()
     WHERE id = p_order_id AND business_id = v_business_id;
END;
$$;
REVOKE ALL ON FUNCTION public.receive_purchase_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(UUID) TO authenticated;

-- Keep sale validation reads within the authenticated business.
CREATE OR REPLACE FUNCTION public.enforce_sale_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_role TEXT := public.current_user_role();
    v_name TEXT;
    v_subtotal NUMERIC(14,4);
    v_tax_rate NUMERIC(7,4) := 0;
    v_manual_discount NUMERIC(14,4) := 0;
    v_rule_discount NUMERIC(14,4) := 0;
    v_expected_discount NUMERIC(14,4);
    v_applied JSONB;
    v_condition JSONB;
    v_gift JSONB;
    v_discount public.discounts%ROWTYPE;
    v_product_id UUID;
    v_customer_tier TEXT;
    v_condition_ok BOOLEAN;
    v_condition_value NUMERIC;
    v_today INTEGER := extract(dow FROM (now() AT TIME ZONE 'Africa/Nairobi'))::INTEGER;
    v_line_count INTEGER;
    v_valid_count INTEGER;
BEGIN
    IF auth.uid() IS NULL OR v_role IS NULL OR v_business_id IS NULL THEN
        RAISE EXCEPTION 'An active business account is required to record a sale';
    END IF;
    IF NEW.business_id IS DISTINCT FROM v_business_id THEN
        RAISE EXCEPTION 'Sale belongs to a different business';
    END IF;
    IF NEW.cashier_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'A sale must be attributed to the signed-in cashier';
    END IF;
    SELECT name INTO v_name FROM public.users WHERE id = auth.uid() AND active = true;
    NEW.cashier := v_name;

    IF NEW.status NOT IN ('completed', 'credit', 'draft') THEN
        RAISE EXCEPTION 'This sale status cannot be created directly';
    END IF;
    IF NEW.status IN ('completed', 'credit') THEN
        IF NEW.shift_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM public.cashier_shifts
            WHERE id = NEW.shift_id AND business_id = v_business_id AND user_id = auth.uid() AND status = 'open'
        ) THEN
            RAISE EXCEPTION 'An open shift owned by the signed-in cashier is required';
        END IF;
        IF (NEW.status = 'credit') IS DISTINCT FROM (NEW.payment_method = 'credit') THEN
            RAISE EXCEPTION 'Sale status does not match its payment method';
        END IF;
    ELSIF NEW.shift_id IS NOT NULL OR COALESCE(NEW.notes, '') NOT LIKE 'DRAFT_SALE%' THEN
        RAISE EXCEPTION 'Draft sales must be clearly marked and cannot use a cashier shift';
    END IF;

    SELECT name INTO NEW.customer_name FROM public.customers WHERE id = NEW.customer_id AND business_id = v_business_id;
    IF NEW.customer_id IS NULL THEN NEW.customer_name := NULL; END IF;

    SELECT COUNT(*) INTO v_line_count FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb));
    SELECT COUNT(*) INTO v_valid_count
      FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid AND p.business_id = v_business_id
     WHERE p.active = true;
    IF v_line_count = 0 OR v_line_count <> v_valid_count THEN
        RAISE EXCEPTION 'Sale contains no items or an unavailable product';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.items) item
        JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid AND p.business_id = v_business_id
        WHERE COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0) <= 0
           OR (p.is_weight_based AND COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1) <= 0)
    ) THEN
        RAISE EXCEPTION 'Sale item quantities must be greater than zero';
    END IF;

    SELECT COALESCE(SUM(
        (CASE WHEN p.is_weight_based
            THEN COALESCE(p.price_per_unit, 0) * COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1)
            ELSE p.price
         END) * COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
    ), 0)
      INTO v_subtotal
      FROM jsonb_array_elements(NEW.items) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid AND p.business_id = v_business_id;
    IF round(v_subtotal, 2) <> round(NEW.subtotal, 2) THEN
        RAISE EXCEPTION 'Sale subtotal does not match current product prices';
    END IF;

    SELECT COALESCE(SUM(COALESCE(NULLIF(item.value->>'discount', '')::NUMERIC, 0)), 0)
      INTO v_manual_discount
      FROM jsonb_array_elements(NEW.items) item;
    IF v_manual_discount < 0 OR v_manual_discount > NEW.subtotal THEN
        RAISE EXCEPTION 'Sale item discount is invalid';
    END IF;
    IF v_role = 'cashier' AND v_manual_discount <> 0 THEN
        RAISE EXCEPTION 'Cashiers cannot apply manual item discounts';
    END IF;

    FOR v_applied IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) LOOP
        SELECT * INTO v_discount FROM public.discounts
         WHERE id = (v_applied->>'discountId')::uuid AND business_id = v_business_id
           AND active = true AND now() BETWEEN valid_from AND valid_to;
        IF NOT FOUND THEN RAISE EXCEPTION 'An applied discount is inactive or expired'; END IF;
        IF cardinality(COALESCE(v_discount.valid_days, ARRAY[0,1,2,3,4,5,6])) > 0
           AND NOT (v_today = ANY(v_discount.valid_days)) THEN
            RAISE EXCEPTION 'An applied discount is not valid today';
        END IF;
        v_expected_discount := CASE v_discount.type
            WHEN 'percentage' THEN LEAST(
                NEW.subtotal * v_discount.value / 100,
                COALESCE(v_discount.max_discount, NEW.subtotal)
            )
            WHEN 'fixed' THEN v_discount.value
            ELSE 0
        END;
        IF round(COALESCE(NULLIF(v_applied->>'discountAmount', '')::NUMERIC, 0), 2)
           <> round(v_expected_discount, 2) THEN
            RAISE EXCEPTION 'Applied discount amount does not match its rule';
        END IF;

        FOR v_condition IN SELECT value FROM jsonb_array_elements(COALESCE(v_discount.conditions, '[]'::jsonb)) LOOP
            v_condition_ok := true;
            CASE v_condition->>'type'
                WHEN 'min_amount' THEN
                    v_condition_value := NULLIF(v_condition->>'value', '')::NUMERIC;
                    v_condition_ok := NEW.subtotal >= v_condition_value;
                WHEN 'payment_method' THEN
                    v_condition_ok := NEW.payment_method = v_condition->>'value';
                WHEN 'customer_tier' THEN
                    SELECT price_tier INTO v_customer_tier FROM public.customers WHERE id = NEW.customer_id AND business_id = v_business_id;
                    v_condition_ok := v_customer_tier = v_condition->>'value';
                WHEN 'card_type' THEN
                    v_condition_ok := NEW.payment_method = 'card'
                        AND NEW.card_details->>'cardType' = v_condition->>'value';
                WHEN 'bank_name' THEN
                    v_condition_ok := NEW.payment_method = 'card'
                        AND NEW.card_details->>'bankName' = v_condition->>'value';
                WHEN 'specific_products' THEN
                    IF jsonb_typeof(v_condition->'value') <> 'array' THEN
                        v_condition_ok := false;
                    ELSE
                        v_condition_ok := NOT EXISTS (
                            SELECT 1
                              FROM jsonb_array_elements_text(v_condition->'value') required(product_id)
                             WHERE NOT EXISTS (
                                SELECT 1 FROM jsonb_array_elements(NEW.items) item
                                 WHERE item.value #>> '{product,id}' = required.product_id
                                   AND COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
                                       >= COALESCE(NULLIF(v_condition->>'minQuantity', '')::NUMERIC, 1)
                             )
                        );
                    END IF;
                ELSE
                    v_condition_ok := true;
            END CASE;
            IF NOT v_condition_ok THEN RAISE EXCEPTION 'Sale does not meet an applied discount condition'; END IF;
        END LOOP;
        v_rule_discount := v_rule_discount + v_expected_discount;
    END LOOP;

    IF round(NEW.discount_amount, 2) <> round(v_manual_discount + v_rule_discount, 2)
       OR NEW.discount_amount < 0 OR NEW.discount_amount > NEW.subtotal THEN
        RAISE EXCEPTION 'Sale discount total is invalid';
    END IF;

    FOR v_gift IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.free_gifts, '[]'::jsonb)) LOOP
        v_product_id := (v_gift #>> '{product,id}')::uuid;
        IF COALESCE(NULLIF(v_gift->>'quantity', '')::NUMERIC, 0) <= 0
           OR NOT EXISTS (SELECT 1 FROM public.products WHERE id = v_product_id AND business_id = v_business_id AND active = true) THEN
            RAISE EXCEPTION 'Sale contains an unavailable free gift';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) applied
            JOIN public.discounts d ON d.id = (applied.value->>'discountId')::uuid AND d.business_id = v_business_id
            WHERE d.type = 'free_gift' AND d.active = true
              AND v_product_id::TEXT = ANY(COALESCE(d.free_gift_products, ARRAY[]::TEXT[]))
        ) THEN RAISE EXCEPTION 'Sale contains a gift that is not covered by an active discount'; END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb) || COALESCE(NEW.free_gifts, '[]'::jsonb)) item
          JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid AND p.business_id = v_business_id
         WHERE p.age_restricted = true
    ) AND NEW.age_verified IS NOT TRUE THEN
        RAISE EXCEPTION 'Age verification is required for restricted products';
    END IF;

    SELECT COALESCE(tax_rate, 0) INTO v_tax_rate FROM public.app_settings WHERE business_id = v_business_id ORDER BY id LIMIT 1;
    IF round(NEW.tax_amount, 2) <> round((NEW.subtotal - NEW.discount_amount) * v_tax_rate / 100, 2)
       OR round(NEW.total, 2) <> round(NEW.subtotal - NEW.discount_amount + NEW.tax_amount, 2) THEN
        RAISE EXCEPTION 'Sale tax or total does not match store settings';
    END IF;

    IF NEW.payment_method = 'credit' THEN
        IF NEW.customer_id IS NULL OR NEW.status <> 'credit' OR NOT EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = NEW.customer_id AND c.business_id = v_business_id
              AND c.credit_limit - c.credit_used >= NEW.total
        ) THEN
            RAISE EXCEPTION 'The selected customer does not have enough credit available';
        END IF;
    END IF;

    IF NEW.payment_method = 'card' THEN
        IF COALESCE(NEW.card_details->>'bankName', '') = ''
           OR COALESCE(NEW.card_details->>'cardType', 'unknown') = 'unknown'
           OR COALESCE(NEW.card_details->>'lastFourDigits', '') !~ '^[0-9]{4}$' THEN
            RAISE EXCEPTION 'Valid card network, provider, and last four digits are required';
        END IF;
        NEW.card_details := jsonb_build_object(
            'bankName', NEW.card_details->>'bankName',
            'cardType', NEW.card_details->>'cardType',
            'lastFourDigits', right(NEW.card_details->>'lastFourDigits', 4)
        );
    ELSE
        NEW.card_details := NULL;
    END IF;

    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_sale_before_insert() FROM PUBLIC, anon, authenticated;

COMMIT;
