BEGIN;

CREATE TABLE IF NOT EXISTS public.stock_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name TEXT NOT NULL,
    product_sku TEXT NOT NULL,
    batch_id UUID REFERENCES public.product_batches(id) ON DELETE SET NULL,
    batch_number TEXT,
    reason TEXT NOT NULL CHECK (reason IN ('damaged', 'expired')),
    quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
    unit TEXT NOT NULL DEFAULT 'units',
    cost_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
    notes TEXT,
    reported_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE RESTRICT,
    reported_by_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    review_note TEXT,
    reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    inventory_movement_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_incidents_business_status_created_idx
    ON public.stock_incidents (business_id, status, created_at DESC);

ALTER TABLE public.stock_incidents ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.stock_incidents TO authenticated;
GRANT ALL ON public.stock_incidents TO service_role;
REVOKE UPDATE, DELETE ON public.stock_incidents FROM PUBLIC, anon, authenticated;

CREATE POLICY "Cashiers and managers read permitted stock incidents" ON public.stock_incidents
    FOR SELECT USING (
        business_id = public.current_business_id()
        AND (
            reported_by = auth.uid()
            OR public.has_business_role(business_id, ARRAY['manager', 'admin'])
        )
    );

CREATE POLICY "Cashiers report their own stock incidents" ON public.stock_incidents
    FOR INSERT WITH CHECK (
        business_id = public.current_business_id()
        AND reported_by = auth.uid()
        AND public.current_user_role() = 'cashier'
    );

CREATE OR REPLACE FUNCTION public.prepare_stock_incident()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_product public.products%ROWTYPE;
    v_batch public.product_batches%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR public.current_user_role() <> 'cashier' THEN
        RAISE EXCEPTION 'Only an active cashier can submit a damaged or expired stock report';
    END IF;

    SELECT * INTO v_product
      FROM public.products
     WHERE id = NEW.product_id AND business_id = public.current_business_id();
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Choose a product in your business';
    END IF;
    IF NEW.quantity > COALESCE(v_product.stock, 0) THEN
        RAISE EXCEPTION 'Reported quantity exceeds current stock';
    END IF;
    IF NOT COALESCE(v_product.is_weight_based, false) AND NEW.quantity <> trunc(NEW.quantity) THEN
        RAISE EXCEPTION 'Bottle and unit quantities must be whole numbers';
    END IF;

    IF NEW.batch_id IS NOT NULL THEN
        SELECT * INTO v_batch
          FROM public.product_batches
         WHERE id = NEW.batch_id AND product_id = NEW.product_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Choose a batch belonging to this product';
        END IF;
        IF NEW.quantity > COALESCE(v_batch.quantity, 0) THEN
            RAISE EXCEPTION 'Reported quantity exceeds this batch stock';
        END IF;
        NEW.batch_number := v_batch.batch_number;
    END IF;

    NEW.business_id := public.current_business_id();
    NEW.reported_by := auth.uid();
    NEW.reported_by_name := (SELECT name FROM public.users WHERE id = auth.uid());
    NEW.product_name := v_product.name;
    NEW.product_sku := v_product.sku;
    NEW.unit := COALESCE(NULLIF(v_product.unit, ''), 'units');
    NEW.cost_price := COALESCE(v_product.cost, 0);
    NEW.status := 'pending';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.inventory_movement_id := NULL;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS stock_incidents_prepare_insert ON public.stock_incidents;
CREATE TRIGGER stock_incidents_prepare_insert
BEFORE INSERT ON public.stock_incidents
FOR EACH ROW EXECUTE FUNCTION public.prepare_stock_incident();
REVOKE ALL ON FUNCTION public.prepare_stock_incident() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.resolve_stock_incident(
    p_incident_id UUID,
    p_approve BOOLEAN,
    p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_incident public.stock_incidents%ROWTYPE;
    v_product public.products%ROWTYPE;
    v_batch public.product_batches%ROWTYPE;
    v_movement_id UUID;
BEGIN
    IF auth.uid() IS NULL OR public.current_user_role() NOT IN ('manager', 'admin') THEN
        RAISE EXCEPTION 'Only a business manager or admin can review stock incidents';
    END IF;
    IF v_business_id IS NULL THEN
        RAISE EXCEPTION 'An active business is required';
    END IF;

    SELECT * INTO v_incident
      FROM public.stock_incidents
     WHERE id = p_incident_id AND business_id = v_business_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Stock incident not found';
    END IF;
    IF v_incident.status <> 'pending' THEN
        RAISE EXCEPTION 'This stock incident has already been reviewed';
    END IF;

    IF p_approve THEN
        SELECT * INTO v_product
          FROM public.products
         WHERE id = v_incident.product_id AND business_id = v_business_id
         FOR UPDATE;
        IF NOT FOUND OR COALESCE(v_product.stock, 0) < v_incident.quantity THEN
            RAISE EXCEPTION 'Current product stock is lower than the reported quantity';
        END IF;

        IF v_incident.batch_id IS NOT NULL THEN
            SELECT * INTO v_batch
              FROM public.product_batches
             WHERE id = v_incident.batch_id AND product_id = v_incident.product_id
             FOR UPDATE;
            IF NOT FOUND OR COALESCE(v_batch.quantity, 0) < v_incident.quantity THEN
                RAISE EXCEPTION 'Current batch stock is lower than the reported quantity';
            END IF;
            UPDATE public.product_batches
               SET quantity = quantity - v_incident.quantity,
                   updated_at = now()
             WHERE id = v_incident.batch_id;
        END IF;

        UPDATE public.products
           SET stock = stock - v_incident.quantity,
               updated_at = now()
         WHERE id = v_incident.product_id;

        INSERT INTO public.inventory_movements (
            business_id, product_id, movement_type, quantity_delta, notes, created_by
        ) VALUES (
            v_business_id,
            v_incident.product_id,
            'adjustment',
            -v_incident.quantity,
            'Approved ' || v_incident.reason || ' stock report ' || v_incident.id::TEXT,
            auth.uid()
        ) RETURNING id INTO v_movement_id;

        UPDATE public.stock_incidents
           SET status = 'approved',
               review_note = NULLIF(btrim(p_review_note), ''),
               reviewed_by = auth.uid(),
               reviewed_at = now(),
               inventory_movement_id = v_movement_id,
               updated_at = now()
         WHERE id = v_incident.id
         RETURNING * INTO v_incident;
    ELSE
        UPDATE public.stock_incidents
           SET status = 'rejected',
               review_note = NULLIF(btrim(p_review_note), ''),
               reviewed_by = auth.uid(),
               reviewed_at = now(),
               updated_at = now()
         WHERE id = v_incident.id
         RETURNING * INTO v_incident;
    END IF;

    RETURN to_jsonb(v_incident);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_stock_incident(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_stock_incident(UUID, BOOLEAN, TEXT) TO authenticated;

CREATE TABLE IF NOT EXISTS public.business_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID NOT NULL DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE RESTRICT,
    document_type TEXT NOT NULL CHECK (document_type IN ('invoice', 'quotation')),
    document_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'accepted', 'declined', 'void')),
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT,
    customer_phone TEXT,
    line_items JSONB NOT NULL CHECK (jsonb_typeof(line_items) = 'array' AND jsonb_array_length(line_items) > 0),
    subtotal NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
    tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total NUMERIC(12,2) NOT NULL CHECK (total >= 0),
    currency TEXT NOT NULL DEFAULT 'KES',
    notes TEXT,
    issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE,
    valid_until DATE,
    created_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (business_id, document_number)
);

CREATE INDEX IF NOT EXISTS business_documents_business_created_idx
    ON public.business_documents (business_id, created_at DESC);

ALTER TABLE public.business_documents ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.business_documents TO authenticated;
GRANT ALL ON public.business_documents TO service_role;
REVOKE DELETE ON public.business_documents FROM PUBLIC, anon, authenticated;

CREATE POLICY "Business managers and admins manage documents" ON public.business_documents
    FOR ALL USING (
        business_id = public.current_business_id()
        AND public.has_business_role(business_id, ARRAY['manager', 'admin'])
    ) WITH CHECK (
        business_id = public.current_business_id()
        AND public.has_business_role(business_id, ARRAY['manager', 'admin'])
    );

CREATE OR REPLACE FUNCTION public.validate_business_document_links()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_line JSONB;
    v_product_id UUID;
BEGIN
    IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.customers c
         WHERE c.id = NEW.customer_id AND c.business_id = NEW.business_id
    ) THEN
        RAISE EXCEPTION 'Choose a customer in this business';
    END IF;

    FOR v_line IN SELECT value FROM jsonb_array_elements(NEW.line_items)
    LOOP
        BEGIN
            v_product_id := (v_line->>'product_id')::UUID;
        EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'A document line contains an invalid product';
        END;
        IF NOT EXISTS (
            SELECT 1 FROM public.products p
             WHERE p.id = v_product_id AND p.business_id = NEW.business_id
        ) THEN
            RAISE EXCEPTION 'Choose products in this business';
        END IF;
        IF COALESCE((v_line->>'quantity')::NUMERIC, 0) <= 0
           OR COALESCE((v_line->>'unit_price')::NUMERIC, -1) < 0 THEN
            RAISE EXCEPTION 'Document quantities and prices must be valid';
        END IF;
    END LOOP;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS business_documents_validate_links ON public.business_documents;
CREATE TRIGGER business_documents_validate_links
BEFORE INSERT OR UPDATE OF business_id, customer_id, line_items ON public.business_documents
FOR EACH ROW EXECUTE FUNCTION public.validate_business_document_links();
REVOKE ALL ON FUNCTION public.validate_business_document_links() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_business_document_number(p_document_type TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_business_id UUID := public.current_business_id();
    v_prefix TEXT;
BEGIN
    IF p_document_type NOT IN ('invoice', 'quotation') THEN
        RAISE EXCEPTION 'Choose invoice or quotation';
    END IF;
    IF v_business_id IS NULL OR public.current_user_role() NOT IN ('manager', 'admin') THEN
        RAISE EXCEPTION 'Only a business manager or admin can create business documents';
    END IF;

    IF p_document_type = 'quotation' THEN
        v_prefix := 'QUO';
    ELSE
        SELECT COALESCE(NULLIF(invoice_prefix, ''), 'INV')
          INTO v_prefix
          FROM public.app_settings
         WHERE business_id = v_business_id
         LIMIT 1;
        v_prefix := COALESCE(v_prefix, 'INV');
    END IF;

    RETURN v_prefix || '-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 10));
END;
$$;

REVOKE ALL ON FUNCTION public.generate_business_document_number(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_business_document_number(TEXT) TO authenticated;

COMMIT;
