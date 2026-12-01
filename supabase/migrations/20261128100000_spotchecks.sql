-- Daily stock spotchecks with role-safe responses and POS receipt reconciliation.

CREATE TABLE IF NOT EXISTS public.spotchecks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cashier_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    cashier_name TEXT NOT NULL,
    business_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'counting'
        CHECK (status IN ('counting', 'recount_required', 'pending_receipt', 'manager_review', 'completed')),
    attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    receipt_number TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (cashier_id, business_date)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_spotchecks_receipt_number
    ON public.spotchecks (receipt_number) WHERE receipt_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_spotchecks_business_date
    ON public.spotchecks (business_date DESC, started_at DESC);

CREATE TABLE IF NOT EXISTS public.spotcheck_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    spotcheck_id UUID NOT NULL REFERENCES public.spotchecks(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name TEXT NOT NULL,
    sku TEXT NOT NULL,
    category TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'piece',
    expected_quantity NUMERIC(14,3) NOT NULL CHECK (expected_quantity >= 0),
    counted_quantity NUMERIC(14,3) CHECK (counted_quantity IS NULL OR counted_quantity >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (spotcheck_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_spotcheck_items_spotcheck_id
    ON public.spotcheck_items (spotcheck_id);

CREATE TABLE IF NOT EXISTS public.spotcheck_reset_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    spotcheck_id UUID NOT NULL REFERENCES public.spotchecks(id) ON DELETE CASCADE,
    reset_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    previous_status TEXT NOT NULL,
    previous_attempts SMALLINT NOT NULL,
    previous_receipt_number TEXT,
    previous_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    reset_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_spotcheck_reset_history_spotcheck_id
    ON public.spotcheck_reset_history (spotcheck_id, reset_at DESC);

ALTER TABLE public.spotchecks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spotcheck_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spotcheck_reset_history ENABLE ROW LEVEL SECURITY;
-- No direct table policies are intentional. Reads and writes go through the
-- SECURITY DEFINER functions below so cashier responses cannot expose overages.

CREATE OR REPLACE FUNCTION public.spotcheck_payload(p_spotcheck_id UUID, p_mode TEXT)
RETURNS JSONB
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'id', s.id,
        'cashier_id', s.cashier_id,
        'cashier_name', s.cashier_name,
        'business_date', s.business_date,
        'status', s.status,
        'attempts', s.attempts,
        'receipt_number', s.receipt_number,
        'started_at', s.started_at,
        'submitted_at', s.submitted_at,
        'completed_at', s.completed_at,
        'shrinkage_identified', EXISTS (
            SELECT 1
            FROM public.spotcheck_items shortage
            WHERE shortage.spotcheck_id = s.id
              AND shortage.counted_quantity < shortage.expected_quantity
        ),
        'reset_history', CASE WHEN p_mode = 'admin' THEN COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'reset_at', h.reset_at,
                'reset_by_name', u.name,
                'previous_status', h.previous_status,
                'previous_attempts', h.previous_attempts,
                'previous_receipt_number', h.previous_receipt_number,
                'previous_items', h.previous_items
            ) ORDER BY h.reset_at DESC)
            FROM public.spotcheck_reset_history h
            JOIN public.users u ON u.id = h.reset_by
            WHERE h.spotcheck_id = s.id
        ), '[]'::jsonb) ELSE '[]'::jsonb END,
        'items', COALESCE((
            SELECT jsonb_agg(
                CASE
                    WHEN p_mode = 'admin' THEN jsonb_build_object(
                        'product_id', i.product_id,
                        'product_name', i.product_name,
                        'sku', i.sku,
                        'category', i.category,
                        'unit', i.unit,
                        'expected_quantity', i.expected_quantity,
                        'counted_quantity', i.counted_quantity,
                        'variance', i.counted_quantity - i.expected_quantity,
                        'variance_type', CASE
                            WHEN i.counted_quantity < i.expected_quantity THEN 'shortage'
                            WHEN i.counted_quantity > i.expected_quantity THEN 'excess'
                            ELSE 'matched'
                        END
                    )
                    WHEN p_mode = 'manager' THEN jsonb_build_object(
                        'product_id', i.product_id,
                        'product_name', i.product_name,
                        'sku', i.sku,
                        'category', i.category,
                        'unit', i.unit,
                        'expected_quantity', i.expected_quantity,
                        'counted_quantity', i.counted_quantity,
                        'variance', i.counted_quantity - i.expected_quantity,
                        'variance_type', CASE
                            WHEN i.counted_quantity < i.expected_quantity THEN 'shortage'
                            ELSE 'matched'
                        END
                    )
                    ELSE jsonb_build_object(
                        'product_id', i.product_id,
                        'product_name', i.product_name,
                        'sku', i.sku,
                        'category', i.category,
                        'unit', i.unit,
                        'counted_quantity', NULL,
                        'shortage_quantity', CASE
                            WHEN s.status = 'pending_receipt' AND i.counted_quantity < i.expected_quantity
                                THEN i.expected_quantity - i.counted_quantity
                            ELSE NULL
                        END
                    )
                END
                ORDER BY i.product_name
            )
            FROM public.spotcheck_items i
            WHERE i.spotcheck_id = s.id
              AND (p_mode <> 'manager' OR i.counted_quantity IS NULL OR i.counted_quantity <= i.expected_quantity)
        ), '[]'::jsonb)
    )
    FROM public.spotchecks s
    WHERE s.id = p_spotcheck_id;
$$;
REVOKE ALL ON FUNCTION public.spotcheck_payload(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.spotcheck_start()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_id UUID;
    v_created BOOLEAN := false;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in before starting a spotcheck';
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND active = true;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'An active user profile is required';
    END IF;

    INSERT INTO public.spotchecks (cashier_id, cashier_name, business_date)
    VALUES (v_user.id, v_user.name, timezone('Africa/Nairobi', now())::date)
    ON CONFLICT (cashier_id, business_date) DO NOTHING
    RETURNING id INTO v_id;

    IF v_id IS NOT NULL THEN
        v_created := true;
    ELSE
        SELECT id INTO v_id
        FROM public.spotchecks
        WHERE cashier_id = v_user.id
          AND business_date = timezone('Africa/Nairobi', now())::date;
    END IF;

    IF v_created THEN
        INSERT INTO public.spotcheck_items (
            spotcheck_id, product_id, product_name, sku, category, unit, expected_quantity
        )
        SELECT v_id, p.id, p.name, p.sku, p.category, COALESCE(p.unit, 'piece'), COALESCE(p.stock, 0)
        FROM public.products p
        WHERE p.active = true AND COALESCE(p.track_inventory, true) = true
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
SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_active BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in to view spotchecks';
    END IF;

    SELECT active INTO v_active FROM public.users WHERE id = auth.uid();
    IF v_active IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'An active user profile is required';
    END IF;

    SELECT id INTO v_id
    FROM public.spotchecks
    WHERE cashier_id = auth.uid()
      AND business_date = timezone('Africa/Nairobi', now())::date;

    IF v_id IS NULL THEN
        RETURN NULL;
    END IF;

    RETURN public.spotcheck_payload(v_id, 'cashier');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_submit(p_spotcheck_id UUID, p_counts JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_check public.spotchecks%ROWTYPE;
    v_role TEXT;
    v_expected_count INTEGER;
    v_submitted_count INTEGER;
    v_distinct_count INTEGER;
    v_attempt SMALLINT;
    v_has_shortage BOOLEAN;
    v_has_excess BOOLEAN;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in before submitting a spotcheck';
    END IF;

    SELECT role INTO v_role FROM public.users WHERE id = auth.uid() AND active = true;
    SELECT * INTO v_check FROM public.spotchecks WHERE id = p_spotcheck_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Spotcheck not found';
    END IF;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active user profile is required';
    END IF;
    IF v_check.cashier_id <> auth.uid() THEN
        RAISE EXCEPTION 'Only the cashier who started this spotcheck can submit its count';
    END IF;
    IF v_check.status NOT IN ('counting', 'recount_required') OR v_check.attempts >= 3 THEN
        RAISE EXCEPTION 'This spotcheck cannot accept another count';
    END IF;
    IF jsonb_typeof(p_counts) <> 'array' THEN
        RAISE EXCEPTION 'Enter a quantity for every listed product';
    END IF;

    SELECT count(*) INTO v_expected_count
    FROM public.spotcheck_items WHERE spotcheck_id = v_check.id;
    SELECT count(*), count(DISTINCT x.product_id)
      INTO v_submitted_count, v_distinct_count
    FROM jsonb_to_recordset(p_counts) AS x(product_id UUID, counted_quantity NUMERIC);
    IF v_submitted_count <> v_expected_count OR v_distinct_count <> v_expected_count THEN
        RAISE EXCEPTION 'Enter a quantity for every listed product exactly once';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_counts) AS x(product_id UUID, counted_quantity NUMERIC)
        WHERE x.product_id IS NULL OR x.counted_quantity IS NULL OR x.counted_quantity < 0
           OR x.counted_quantity <> trunc(x.counted_quantity)
    ) THEN
        RAISE EXCEPTION 'Stock quantities must be whole numbers and cannot be negative';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_counts) AS x(product_id UUID, counted_quantity NUMERIC)
        LEFT JOIN public.spotcheck_items i
          ON i.spotcheck_id = v_check.id AND i.product_id = x.product_id
        WHERE i.product_id IS NULL
    ) THEN
        RAISE EXCEPTION 'This count includes a product outside the spotcheck';
    END IF;

    UPDATE public.spotcheck_items i
       SET counted_quantity = x.counted_quantity
      FROM jsonb_to_recordset(p_counts) AS x(product_id UUID, counted_quantity NUMERIC)
     WHERE i.spotcheck_id = v_check.id AND i.product_id = x.product_id;

    v_attempt := v_check.attempts + 1;
    SELECT
        COALESCE(bool_or(i.counted_quantity < i.expected_quantity), false),
        COALESCE(bool_or(i.counted_quantity > i.expected_quantity), false)
      INTO v_has_shortage, v_has_excess
    FROM public.spotcheck_items i
    WHERE i.spotcheck_id = v_check.id;

    UPDATE public.spotchecks
       SET attempts = v_attempt,
           submitted_at = now(),
           updated_at = now(),
           status = CASE
               WHEN NOT v_has_shortage AND NOT v_has_excess THEN 'completed'
               WHEN v_attempt < 3 THEN 'recount_required'
               WHEN v_has_shortage THEN 'pending_receipt'
               ELSE 'manager_review'
           END,
           completed_at = CASE WHEN NOT v_has_shortage AND NOT v_has_excess THEN now() ELSE NULL END
     WHERE id = v_check.id;

    RETURN public.spotcheck_payload(v_check.id, 'cashier');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_reconcile_receipt(p_spotcheck_id UUID, p_receipt_number TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_check public.spotchecks%ROWTYPE;
    v_role TEXT;
    v_sale public.sales%ROWTYPE;
    v_sale_count INTEGER;
    v_has_excess BOOLEAN;
    v_receipt TEXT := NULLIF(btrim(regexp_replace(btrim(p_receipt_number), '^#+', '')), '');
BEGIN
    IF auth.uid() IS NULL OR v_receipt IS NULL THEN
        RAISE EXCEPTION 'Enter a valid completed POS receipt number';
    END IF;

    SELECT role INTO v_role FROM public.users WHERE id = auth.uid() AND active = true;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active user profile is required';
    END IF;
    SELECT * INTO v_check FROM public.spotchecks WHERE id = p_spotcheck_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Spotcheck not found';
    END IF;
    IF v_check.cashier_id <> auth.uid() AND COALESCE(v_role, '') NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot reconcile this spotcheck';
    END IF;
    IF v_check.status <> 'pending_receipt' OR v_check.attempts <> 3 THEN
        RAISE EXCEPTION 'This spotcheck is not waiting for a receipt';
    END IF;

    SELECT count(*) INTO v_sale_count
    FROM public.sales s
    JOIN public.cashier_shifts sh ON sh.id = s.shift_id AND sh.user_id = v_check.cashier_id
    WHERE btrim(COALESCE(s.receipt_number, '')) = v_receipt
      AND s.status = 'completed'
      AND s.created_at >= v_check.submitted_at
      AND COALESCE(s.notes, '') NOT LIKE 'DRAFT_SALE%';
    IF v_sale_count <> 1 THEN
        RAISE EXCEPTION 'Receipt not found for this cashier, or it is not a completed POS sale';
    END IF;

    SELECT s.* INTO v_sale
    FROM public.sales s
    JOIN public.cashier_shifts sh ON sh.id = s.shift_id AND sh.user_id = v_check.cashier_id
    WHERE btrim(COALESCE(s.receipt_number, '')) = v_receipt
      AND s.status = 'completed'
      AND s.created_at >= v_check.submitted_at
      AND COALESCE(s.notes, '') NOT LIKE 'DRAFT_SALE%'
    LIMIT 1;

    IF EXISTS (
        SELECT 1
        FROM public.spotcheck_items i
        WHERE i.spotcheck_id = v_check.id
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
    WHERE i.spotcheck_id = v_check.id;

    UPDATE public.spotchecks
       SET receipt_number = v_receipt,
           status = CASE WHEN v_has_excess THEN 'manager_review' ELSE 'completed' END,
           completed_at = CASE WHEN v_has_excess THEN NULL ELSE now() END,
           updated_at = now()
     WHERE id = v_check.id;

    RETURN public.spotcheck_payload(v_check.id, 'cashier');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_mode TEXT;
    v_result JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in to view spotchecks';
    END IF;
    SELECT role INTO v_role FROM public.users WHERE id = auth.uid() AND active = true;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active user profile is required';
    END IF;
    IF COALESCE(v_role, '') NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only managers and administrators can review spotchecks';
    END IF;
    v_mode := CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'manager' END;

    SELECT COALESCE(jsonb_agg(public.spotcheck_payload(s.id, v_mode) ORDER BY s.business_date DESC, s.started_at DESC), '[]'::jsonb)
      INTO v_result
    FROM (
        SELECT id, business_date, started_at
        FROM public.spotchecks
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
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_check public.spotchecks%ROWTYPE;
    v_item public.spotcheck_items%ROWTYPE;
    v_delta NUMERIC(14,3);
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in before approving a spotcheck';
    END IF;
    SELECT role INTO v_role FROM public.users WHERE id = auth.uid() AND active = true;
    IF COALESCE(v_role, '') <> 'admin' THEN
        RAISE EXCEPTION 'Only an administrator can review excess stock';
    END IF;

    SELECT * INTO v_check FROM public.spotchecks WHERE id = p_spotcheck_id FOR UPDATE;
    IF NOT FOUND OR v_check.status <> 'manager_review' THEN
        RAISE EXCEPTION 'This spotcheck is not waiting for administrator review';
    END IF;

    FOR v_item IN
        SELECT * FROM public.spotcheck_items
        WHERE spotcheck_id = v_check.id AND counted_quantity > expected_quantity
        FOR UPDATE
    LOOP
        v_delta := v_item.counted_quantity - v_item.expected_quantity;
        UPDATE public.products
           SET stock = stock + v_delta,
               updated_at = now()
         WHERE id = v_item.product_id;

        INSERT INTO public.inventory_movements (
            product_id, movement_type, quantity_delta, notes, created_by
        ) VALUES (
            v_item.product_id,
            'spotcheck_excess',
            v_delta,
            'Administrator approved spotcheck ' || v_check.id::TEXT,
            auth.uid()
        );
    END LOOP;

    UPDATE public.spotchecks
       SET status = 'completed', completed_at = now(), updated_at = now()
     WHERE id = v_check.id;

    RETURN public.spotcheck_payload(v_check.id, 'admin');
END;
$$;

CREATE OR REPLACE FUNCTION public.spotcheck_reset(p_spotcheck_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_check public.spotchecks%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in before resetting a spotcheck';
    END IF;
    SELECT role INTO v_role FROM public.users WHERE id = auth.uid() AND active = true;
    IF COALESCE(v_role, '') <> 'admin' THEN
        RAISE EXCEPTION 'Only an administrator can reset a spotcheck';
    END IF;

    SELECT * INTO v_check FROM public.spotchecks WHERE id = p_spotcheck_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Spotcheck not found';
    END IF;
    IF v_check.business_date <> timezone('Africa/Nairobi', now())::date THEN
        RAISE EXCEPTION 'Only today’s spotcheck can be reset';
    END IF;

    INSERT INTO public.spotcheck_reset_history (
        spotcheck_id, reset_by, previous_status, previous_attempts, previous_receipt_number, previous_items
    )
    SELECT
        v_check.id,
        auth.uid(),
        v_check.status,
        v_check.attempts,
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
    LEFT JOIN public.spotcheck_items i ON i.spotcheck_id = s.id
    WHERE s.id = v_check.id
    GROUP BY s.id;

    DELETE FROM public.spotcheck_items WHERE spotcheck_id = v_check.id;
    INSERT INTO public.spotcheck_items (
        spotcheck_id, product_id, product_name, sku, category, unit, expected_quantity
    )
    SELECT v_check.id, p.id, p.name, p.sku, p.category, COALESCE(p.unit, 'piece'), COALESCE(p.stock, 0)
    FROM public.products p
    WHERE p.active = true AND COALESCE(p.track_inventory, true) = true
    ORDER BY p.name;

    UPDATE public.spotchecks
       SET status = 'counting',
           attempts = 0,
           receipt_number = NULL,
           submitted_at = NULL,
           completed_at = NULL,
           updated_at = now()
     WHERE id = v_check.id;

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
