-- Enforce account roles in Postgres, where API requests cannot bypass them.
ALTER TABLE public.app_settings ALTER COLUMN tax_rate TYPE numeric(7,4);

CREATE TABLE IF NOT EXISTS public.cashier_pin_attempts (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.cashier_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cashier_pin_attempts FROM anon, authenticated;
GRANT ALL ON public.cashier_pin_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT role FROM public.users WHERE id = auth.uid() AND active = true LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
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
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.begin_cashier_pin_attempt(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_attempt public.cashier_pin_attempts%ROWTYPE;
BEGIN
    INSERT INTO public.cashier_pin_attempts (user_id) VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO v_attempt FROM public.cashier_pin_attempts
     WHERE user_id = p_user_id FOR UPDATE;

    IF v_attempt.locked_until > now() THEN
        RETURN false;
    ELSIF v_attempt.locked_until IS NOT NULL THEN
        UPDATE public.cashier_pin_attempts
           SET failed_attempts = failed_attempts + 1, locked_until = NULL, updated_at = now()
         WHERE user_id = p_user_id;
        RETURN true;
    ELSIF v_attempt.failed_attempts >= 5 THEN
        UPDATE public.cashier_pin_attempts
           SET locked_until = now() + make_interval(mins => LEAST(60, 1 << LEAST(failed_attempts - 5, 6))),
               updated_at = now()
         WHERE user_id = p_user_id;
        RETURN false;
    END IF;

    UPDATE public.cashier_pin_attempts
       SET failed_attempts = failed_attempts + 1, updated_at = now()
     WHERE user_id = p_user_id;
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_cashier_pin_attempt(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_cashier_pin_attempt(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.reset_cashier_pin_attempts(p_user_id UUID)
RETURNS VOID
LANGUAGE SQL
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    DELETE FROM public.cashier_pin_attempts WHERE user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.reset_cashier_pin_attempts(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_cashier_pin_attempts(UUID) TO service_role;

DROP POLICY IF EXISTS "App settings are viewable by authenticated users" ON public.app_settings;
DROP POLICY IF EXISTS "App settings are editable by authenticated users" ON public.app_settings;
DROP POLICY IF EXISTS "Active users can read app settings" ON public.app_settings;
DROP POLICY IF EXISTS "Managers can update app settings" ON public.app_settings;
CREATE POLICY "Active users can read app settings" ON public.app_settings
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can update app settings" ON public.app_settings
    FOR UPDATE USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Categories are viewable by authenticated users" ON public.categories;
DROP POLICY IF EXISTS "Categories are editable by authenticated users" ON public.categories;
DROP POLICY IF EXISTS "Active users can read categories" ON public.categories;
DROP POLICY IF EXISTS "Managers can manage categories" ON public.categories;
CREATE POLICY "Active users can read categories" ON public.categories
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage categories" ON public.categories
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Customers are viewable by authenticated users" ON public.customers;
DROP POLICY IF EXISTS "Customers are editable by authenticated users" ON public.customers;
DROP POLICY IF EXISTS "Active users can read customers" ON public.customers;
DROP POLICY IF EXISTS "Managers can manage customers" ON public.customers;
CREATE POLICY "Active users can read customers" ON public.customers
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage customers" ON public.customers
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Suppliers are viewable by authenticated users" ON public.suppliers;
DROP POLICY IF EXISTS "Suppliers are editable by authenticated users" ON public.suppliers;
DROP POLICY IF EXISTS "Managers can read suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "Managers can manage suppliers" ON public.suppliers;
CREATE POLICY "Managers can read suppliers" ON public.suppliers
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage suppliers" ON public.suppliers
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Products are viewable by authenticated users" ON public.products;
DROP POLICY IF EXISTS "Products are editable by authenticated users" ON public.products;
DROP POLICY IF EXISTS "Active users can read products" ON public.products;
DROP POLICY IF EXISTS "Managers can manage products" ON public.products;
CREATE POLICY "Active users can read products" ON public.products
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage products" ON public.products
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Product batches are viewable by authenticated users" ON public.product_batches;
DROP POLICY IF EXISTS "Product batches are editable by authenticated users" ON public.product_batches;
DROP POLICY IF EXISTS "Managers can read product batches" ON public.product_batches;
DROP POLICY IF EXISTS "Managers can manage product batches" ON public.product_batches;
CREATE POLICY "Managers can read product batches" ON public.product_batches
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage product batches" ON public.product_batches
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Discounts are viewable by authenticated users" ON public.discounts;
DROP POLICY IF EXISTS "Discounts are editable by authenticated users" ON public.discounts;
DROP POLICY IF EXISTS "Active users can read discounts" ON public.discounts;
DROP POLICY IF EXISTS "Managers can manage discounts" ON public.discounts;
CREATE POLICY "Active users can read discounts" ON public.discounts
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage discounts" ON public.discounts
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Users can read their own profile or managers can read profiles" ON public.users;
DROP POLICY IF EXISTS "Admins can update user profiles" ON public.users;
DROP POLICY IF EXISTS "Admins can delete user profiles" ON public.users;
CREATE POLICY "Users can read their own profile or managers can read profiles" ON public.users
    FOR SELECT USING (
        id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );
CREATE POLICY "Admins can update user profiles" ON public.users
    FOR UPDATE USING (public.current_user_role() = 'admin')
    WITH CHECK (public.current_user_role() = 'admin');
CREATE POLICY "Admins can delete user profiles" ON public.users
    FOR DELETE USING (public.current_user_role() = 'admin');

DROP POLICY IF EXISTS "Sales are viewable by authenticated users" ON public.sales;
DROP POLICY IF EXISTS "Sales are editable by authenticated users" ON public.sales;
DROP POLICY IF EXISTS "Sales are viewable by owner and managers" ON public.sales;
DROP POLICY IF EXISTS "Authenticated users can create permitted sales" ON public.sales;
DROP POLICY IF EXISTS "Cashiers see their own sales and managers see all" ON public.sales;
DROP POLICY IF EXISTS "Active users can create attributed sales" ON public.sales;
DROP POLICY IF EXISTS "Managers can update sales" ON public.sales;
DROP POLICY IF EXISTS "Managers can delete sales" ON public.sales;
CREATE POLICY "Cashiers see their own sales and managers see all" ON public.sales
    FOR SELECT USING (
        public.current_user_role() IN ('admin', 'manager')
        OR (
            public.current_user_role() = 'cashier'
            AND (
                EXISTS (
                    SELECT 1 FROM public.cashier_shifts sh
                    WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid()
                )
                OR (sales.shift_id IS NULL AND sales.status = 'draft'
                    AND COALESCE(sales.notes, '') LIKE 'DRAFT_SALE%'
                    AND sales.cashier_id = auth.uid())
            )
        )
    );
CREATE POLICY "Active users can create attributed sales" ON public.sales
    FOR INSERT WITH CHECK (
        public.current_user_role() IS NOT NULL
        AND cashier_id = auth.uid()
        AND (
            (status IN ('completed', 'credit') AND shift_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.cashier_shifts sh
                WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid() AND sh.status = 'open'
            ))
            OR (status = 'draft' AND shift_id IS NULL
                AND COALESCE(notes, '') LIKE 'DRAFT_SALE%')
        )
    );
CREATE POLICY "Managers can update sales" ON public.sales
    FOR UPDATE USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can delete sales" ON public.sales
    FOR DELETE USING (public.current_user_role() IN ('admin', 'manager'));

DROP POLICY IF EXISTS "Cashier shifts visible to owner and managers" ON public.cashier_shifts;
DROP POLICY IF EXISTS "Users can open their own shift" ON public.cashier_shifts;
DROP POLICY IF EXISTS "Active users can read their own shifts and managers see all" ON public.cashier_shifts;
DROP POLICY IF EXISTS "Active users can open their own shifts" ON public.cashier_shifts;
CREATE POLICY "Active users can read their own shifts and managers see all" ON public.cashier_shifts
    FOR SELECT USING (
        (user_id = auth.uid() AND public.current_user_role() IS NOT NULL)
        OR public.current_user_role() IN ('admin', 'manager')
    );
CREATE POLICY "Active users can open their own shifts" ON public.cashier_shifts
    FOR INSERT WITH CHECK (
        user_id = auth.uid() AND status = 'open'
        AND public.current_user_role() IN ('admin', 'manager', 'cashier')
    );

DROP POLICY IF EXISTS "Cash movements visible to shift owner and managers" ON public.shift_cash_movements;
DROP POLICY IF EXISTS "Cashiers can record movements on their open shift" ON public.shift_cash_movements;
DROP POLICY IF EXISTS "Active users can read their shift cash movements" ON public.shift_cash_movements;
DROP POLICY IF EXISTS "Active users can record movements on their open shift" ON public.shift_cash_movements;
CREATE POLICY "Active users can read their shift cash movements" ON public.shift_cash_movements
    FOR SELECT USING (
        public.current_user_role() IS NOT NULL
        AND EXISTS (
            SELECT 1 FROM public.cashier_shifts s
            WHERE s.id = shift_id AND (
                s.user_id = auth.uid()
                OR public.current_user_role() IN ('admin', 'manager')
            )
        )
    );
CREATE POLICY "Active users can record movements on their open shift" ON public.shift_cash_movements
    FOR INSERT WITH CHECK (
        user_id = auth.uid()
        AND public.current_user_role() IN ('admin', 'manager', 'cashier')
        AND EXISTS (
            SELECT 1 FROM public.cashier_shifts s
            WHERE s.id = shift_id AND s.user_id = auth.uid() AND s.status = 'open'
        )
    );

DROP POLICY IF EXISTS "Managers can manage purchase orders" ON public.purchase_orders;
DROP POLICY IF EXISTS "Managers can manage purchase order items" ON public.purchase_order_items;
DROP POLICY IF EXISTS "Managers can view inventory movements" ON public.inventory_movements;
CREATE POLICY "Managers can manage purchase orders" ON public.purchase_orders
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage purchase order items" ON public.purchase_order_items
    FOR ALL USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can view inventory movements" ON public.inventory_movements
    FOR SELECT USING (public.current_user_role() IN ('admin', 'manager'));

ALTER TABLE public.inventory_movements
    DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;
ALTER TABLE public.inventory_movements
    ADD CONSTRAINT inventory_movements_movement_type_check
    CHECK (movement_type IN ('purchase_receipt', 'adjustment', 'sale'));

DROP POLICY IF EXISTS "Users can read their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can insert their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can update their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can delete their own sales tabs" ON public.sales_tabs;
CREATE POLICY "Users can read their own sales tabs" ON public.sales_tabs
    FOR SELECT USING (
        public.current_user_role() IS NOT NULL AND (
            user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')
        )
    );
CREATE POLICY "Users can insert their own sales tabs" ON public.sales_tabs
    FOR INSERT WITH CHECK (
        public.current_user_role() IN ('admin', 'manager', 'cashier')
        AND user_id = auth.uid()
    );
CREATE POLICY "Users can update their own sales tabs" ON public.sales_tabs
    FOR UPDATE USING (
        public.current_user_role() IS NOT NULL AND (
            user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')
        )
    )
    WITH CHECK (
        public.current_user_role() IN ('admin', 'manager') OR
        (public.current_user_role() = 'cashier' AND user_id = auth.uid())
    );
CREATE POLICY "Users can delete their own sales tabs" ON public.sales_tabs
    FOR DELETE USING (
        public.current_user_role() IS NOT NULL AND (
            user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')
        )
    );

CREATE OR REPLACE FUNCTION public.close_cashier_shift(p_shift_id UUID, p_counted_cash DECIMAL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_shift public.cashier_shifts%ROWTYPE;
    v_role TEXT := public.current_user_role();
    v_cash_sales DECIMAL(12,2);
    v_cash_in DECIMAL(12,2);
    v_cash_out DECIMAL(12,2);
    v_expected DECIMAL(12,2);
BEGIN
    IF auth.uid() IS NULL OR v_role IS NULL OR p_counted_cash IS NULL OR p_counted_cash < 0 THEN
        RAISE EXCEPTION 'An active account and non-negative cash count are required';
    END IF;
    SELECT * INTO v_shift FROM public.cashier_shifts WHERE id = p_shift_id FOR UPDATE;
    IF NOT FOUND OR v_shift.status <> 'open' THEN RAISE EXCEPTION 'This shift is not open'; END IF;
    IF v_shift.user_id <> auth.uid() AND v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot close another cashier shift';
    END IF;

    SELECT COALESCE(SUM(total), 0) INTO v_cash_sales
      FROM public.sales
     WHERE shift_id = p_shift_id AND payment_method = 'cash' AND status = 'completed';
    SELECT COALESCE(SUM(amount) FILTER (WHERE movement_type = 'in'), 0),
           COALESCE(SUM(amount) FILTER (WHERE movement_type = 'out'), 0)
      INTO v_cash_in, v_cash_out
      FROM public.shift_cash_movements WHERE shift_id = p_shift_id;
    v_expected := v_shift.opening_float + v_cash_sales + v_cash_in - v_cash_out;
    UPDATE public.cashier_shifts
       SET status = 'closed', cash_sales = v_cash_sales, cash_in = v_cash_in,
           cash_out = v_cash_out, expected_cash = v_expected,
           counted_cash = p_counted_cash, variance = p_counted_cash - v_expected,
           closed_at = now(), closed_by = auth.uid()
     WHERE id = p_shift_id;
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
    v_order public.purchase_orders%ROWTYPE;
    v_role TEXT := public.current_user_role();
    v_item public.purchase_order_items%ROWTYPE;
BEGIN
    IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only an active manager can receive stock';
    END IF;
    SELECT * INTO v_order FROM public.purchase_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND OR v_order.status <> 'open' THEN
        RAISE EXCEPTION 'This purchase order is not open';
    END IF;

    FOR v_item IN SELECT * FROM public.purchase_order_items WHERE purchase_order_id = p_order_id LOOP
        INSERT INTO public.inventory_movements (
            product_id, purchase_order_id, movement_type, quantity_delta,
            unit_cost, notes, created_by
        )
        SELECT v_item.product_id, p_order_id, 'purchase_receipt',
               CASE WHEN track_inventory THEN v_item.quantity ELSE 0 END,
               v_item.unit_cost, 'Received ' || v_order.order_number, auth.uid()
          FROM public.products WHERE id = v_item.product_id;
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
         WHERE id = v_item.product_id;
    END LOOP;
    UPDATE public.purchase_orders SET status = 'received', received_at = now()
     WHERE id = p_order_id;
END;
$$;
REVOKE ALL ON FUNCTION public.receive_purchase_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.generate_invoice_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_prefix TEXT;
    v_counter INTEGER;
BEGIN
    IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
        RAISE EXCEPTION 'An active account is required to reserve an invoice number';
    END IF;

    SELECT COALESCE(invoice_prefix, 'INV'), COALESCE(invoice_counter, 1000)
      INTO v_prefix, v_counter
      FROM public.app_settings
      ORDER BY id
      LIMIT 1
      FOR UPDATE;

    IF NOT FOUND THEN
        v_prefix := 'INV';
        v_counter := 1000;
    END IF;

    UPDATE public.app_settings
       SET invoice_counter = v_counter + 1, updated_at = now()
     WHERE id = (SELECT id FROM public.app_settings ORDER BY id LIMIT 1);

    RETURN v_prefix || '-' || LPAD((v_counter + 1)::TEXT, 6, '0');
END;
$$;
REVOKE ALL ON FUNCTION public.generate_invoice_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_number() TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_sale_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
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
    IF auth.uid() IS NULL OR v_role IS NULL THEN
        RAISE EXCEPTION 'An active account is required to record a sale';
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
            WHERE id = NEW.shift_id AND user_id = auth.uid() AND status = 'open'
        ) THEN
            RAISE EXCEPTION 'An open shift owned by the signed-in cashier is required';
        END IF;
        IF (NEW.status = 'credit') IS DISTINCT FROM (NEW.payment_method = 'credit') THEN
            RAISE EXCEPTION 'Sale status does not match its payment method';
        END IF;
    ELSIF NEW.shift_id IS NOT NULL OR COALESCE(NEW.notes, '') NOT LIKE 'DRAFT_SALE%' THEN
        RAISE EXCEPTION 'Draft sales must be clearly marked and cannot use a cashier shift';
    END IF;

    SELECT name INTO NEW.customer_name FROM public.customers WHERE id = NEW.customer_id;
    IF NEW.customer_id IS NULL THEN NEW.customer_name := NULL; END IF;

    SELECT COUNT(*) INTO v_line_count FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb));
    SELECT COUNT(*) INTO v_valid_count
      FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb)) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid
     WHERE p.active = true;
    IF v_line_count = 0 OR v_line_count <> v_valid_count THEN
        RAISE EXCEPTION 'Sale contains no items or an unavailable product';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.items) item
        JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid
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
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid;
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
         WHERE id = (v_applied->>'discountId')::uuid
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
                    SELECT price_tier INTO v_customer_tier FROM public.customers WHERE id = NEW.customer_id;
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
           OR NOT EXISTS (SELECT 1 FROM public.products WHERE id = v_product_id AND active = true) THEN
            RAISE EXCEPTION 'Sale contains an unavailable free gift';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) applied
            JOIN public.discounts d ON d.id = (applied.value->>'discountId')::uuid
            WHERE d.type = 'free_gift' AND d.active = true
              AND v_product_id::TEXT = ANY(COALESCE(d.free_gift_products, ARRAY[]::TEXT[]))
        ) THEN RAISE EXCEPTION 'Sale contains a gift that is not covered by an active discount'; END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb) || COALESCE(NEW.free_gifts, '[]'::jsonb)) item
          JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid
         WHERE p.age_restricted = true
    ) AND NEW.age_verified IS NOT TRUE THEN
        RAISE EXCEPTION 'Age verification is required for restricted products';
    END IF;

    SELECT COALESCE(tax_rate, 0) INTO v_tax_rate FROM public.app_settings ORDER BY id LIMIT 1;
    IF round(NEW.tax_amount, 2) <> round((NEW.subtotal - NEW.discount_amount) * v_tax_rate / 100, 2)
       OR round(NEW.total, 2) <> round(NEW.subtotal - NEW.discount_amount + NEW.tax_amount, 2) THEN
        RAISE EXCEPTION 'Sale tax or total does not match store settings';
    END IF;

    IF NEW.payment_method = 'credit' THEN
        IF NEW.customer_id IS NULL OR NEW.status <> 'credit' OR NOT EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = NEW.customer_id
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
DROP TRIGGER IF EXISTS enforce_sale_before_insert ON public.sales;
CREATE TRIGGER enforce_sale_before_insert
    BEFORE INSERT ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.enforce_sale_before_insert();

CREATE OR REPLACE FUNCTION public.sanitize_sale_card_details()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.payment_method = 'card' AND NEW.card_details IS NOT NULL THEN
        NEW.card_details := jsonb_build_object(
            'bankName', COALESCE(NEW.card_details->>'bankName', ''),
            'cardType', COALESCE(NEW.card_details->>'cardType', 'unknown'),
            'lastFourDigits', right(regexp_replace(
                COALESCE(NEW.card_details->>'lastFourDigits', NEW.card_details->>'cardNumber', NEW.card_details->>'card_number', ''),
                '[^0-9]', '', 'g'
            ), 4)
        );
    ELSE
        NEW.card_details := NULL;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sanitize_sale_card_details() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sanitize_sale_card_details ON public.sales;
CREATE TRIGGER sanitize_sale_card_details
    BEFORE UPDATE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.sanitize_sale_card_details();

CREATE OR REPLACE FUNCTION public.apply_sale_inventory()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_line RECORD;
    v_rows INTEGER;
BEGIN
    IF NEW.status NOT IN ('completed', 'credit') THEN RETURN NEW; END IF;

    FOR v_line IN
        SELECT p.id,
               p.track_inventory,
               CEIL(SUM(
                   CASE WHEN p.is_weight_based
                       THEN COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1)
                            * COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
                       ELSE COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
                   END
               ))::INTEGER AS quantity
          FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb) || COALESCE(NEW.free_gifts, '[]'::jsonb)) item
          JOIN public.products p ON p.id = (item.value #>> '{product,id}')::uuid
         GROUP BY p.id, p.track_inventory
    LOOP
        IF v_line.track_inventory THEN
            UPDATE public.products
               SET stock = stock - v_line.quantity, updated_at = now()
             WHERE id = v_line.id AND active = true AND stock >= v_line.quantity;
            GET DIAGNOSTICS v_rows = ROW_COUNT;
            IF v_rows <> 1 THEN
                RAISE EXCEPTION 'Insufficient stock to complete this sale';
            END IF;
            INSERT INTO public.inventory_movements (
                product_id, movement_type, quantity_delta, notes, created_by
            ) VALUES (
                v_line.id, 'sale', -v_line.quantity,
                'Sale ' || NEW.invoice_number, NEW.cashier_id
            );
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_sale_inventory() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS apply_sale_inventory_after_insert ON public.sales;
CREATE TRIGGER apply_sale_inventory_after_insert
    AFTER INSERT ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.apply_sale_inventory();

-- Keep customer totals consistent when completed or credit sales change.
CREATE OR REPLACE FUNCTION public.update_customer_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_old_eligible BOOLEAN := false;
    v_new_eligible BOOLEAN := false;
    v_customer_id UUID;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        v_old_eligible := OLD.customer_id IS NOT NULL AND OLD.status IN ('completed', 'credit');
    END IF;
    IF TG_OP <> 'DELETE' THEN
        v_new_eligible := NEW.customer_id IS NOT NULL AND NEW.status IN ('completed', 'credit');
    END IF;

    IF v_old_eligible THEN
        UPDATE public.customers
           SET total_purchases = GREATEST(0, total_purchases - OLD.total),
               credit_used = GREATEST(0, credit_used - CASE WHEN OLD.status = 'credit' THEN OLD.total ELSE 0 END)
         WHERE id = OLD.customer_id;
    END IF;
    IF v_new_eligible THEN
        UPDATE public.customers
           SET total_purchases = total_purchases + NEW.total,
               credit_used = credit_used + CASE WHEN NEW.status = 'credit' THEN NEW.total ELSE 0 END,
               last_purchase = GREATEST(COALESCE(last_purchase, NEW.created_at), NEW.created_at)
         WHERE id = NEW.customer_id;
    END IF;

    FOR v_customer_id IN
        SELECT DISTINCT customer_id FROM (
            SELECT CASE WHEN v_old_eligible THEN OLD.customer_id END AS customer_id
            UNION ALL
            SELECT CASE WHEN v_new_eligible THEN NEW.customer_id END AS customer_id
        ) affected WHERE customer_id IS NOT NULL
    LOOP
        UPDATE public.customers c
           SET last_purchase = (
               SELECT MAX(s.created_at) FROM public.sales s
               WHERE s.customer_id = v_customer_id AND s.status IN ('completed', 'credit')
           )
         WHERE c.id = v_customer_id
           AND (NOT v_new_eligible OR NEW.customer_id IS DISTINCT FROM v_customer_id
                OR NEW.status NOT IN ('completed', 'credit'));
    END LOOP;

    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.update_customer_stats() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trigger_update_customer_stats ON public.sales;
CREATE TRIGGER trigger_update_customer_stats
    AFTER INSERT OR UPDATE OR DELETE ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.update_customer_stats();

-- Remove previously stored card numbers; only provider, network, and last four remain.
UPDATE public.sales
   SET card_details = jsonb_build_object(
       'bankName', COALESCE(card_details->>'bankName', ''),
       'cardType', COALESCE(card_details->>'cardType', 'unknown'),
       'lastFourDigits', right(regexp_replace(COALESCE(card_details->>'lastFourDigits', card_details->>'cardNumber', card_details->>'card_number', ''), '[^0-9]', '', 'g'), 4)
   )
 WHERE card_details IS NOT NULL
   AND (card_details ? 'cardNumber' OR card_details ? 'card_number' OR card_details ? 'holderName');
