BEGIN;

ALTER TABLE public.businesses
    ADD COLUMN IF NOT EXISTS business_type TEXT NOT NULL DEFAULT 'retail'
    CHECK (business_type IN ('retail', 'butchery', 'liquor_store', 'bar', 'cosmetics', 'veterinary'));

ALTER TABLE public.businesses ALTER COLUMN business_type SET DEFAULT 'retail';
ALTER TABLE public.app_settings ALTER COLUMN store_name SET DEFAULT 'Jay POS Ltd';
ALTER TABLE public.app_settings ALTER COLUMN currency SET DEFAULT 'KSh';
ALTER TABLE public.business_documents ALTER COLUMN currency SET DEFAULT 'KSh';
ALTER TABLE public.products ALTER COLUMN age_restricted SET DEFAULT false;
ALTER TABLE public.products
    ALTER COLUMN stock TYPE NUMERIC(14,3),
    ALTER COLUMN min_stock TYPE NUMERIC(14,3);
ALTER TABLE public.inventory_movements ALTER COLUMN quantity_delta TYPE NUMERIC(14,3);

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
               SUM(
                   CASE WHEN p.is_weight_based
                       THEN COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1)
                            * COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
                       ELSE COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0)
                   END
               ) AS quantity
          FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::jsonb) || COALESCE(NEW.free_gifts, '[]'::jsonb)) item
          JOIN public.products p ON p.id = (item.value #>> '{product,id}')::UUID
           AND p.business_id = NEW.business_id
         GROUP BY p.id, p.track_inventory
    LOOP
        IF v_line.track_inventory THEN
            UPDATE public.products
               SET stock = stock - v_line.quantity, updated_at = now()
             WHERE id = v_line.id AND business_id = NEW.business_id
               AND active = true AND stock >= v_line.quantity;
            GET DIAGNOSTICS v_rows = ROW_COUNT;
            IF v_rows <> 1 THEN
                RAISE EXCEPTION 'Insufficient stock to complete this sale';
            END IF;
            INSERT INTO public.inventory_movements (
                business_id, product_id, movement_type, quantity_delta, notes, created_by
            ) VALUES (
                NEW.business_id, v_line.id, 'sale', -v_line.quantity,
                'Sale ' || NEW.invoice_number, NEW.cashier_id
            );
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_sale_inventory() FROM PUBLIC, anon, authenticated;

COMMIT;
