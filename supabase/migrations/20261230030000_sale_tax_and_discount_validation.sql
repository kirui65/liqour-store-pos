BEGIN;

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
    v_taxable_after_manual NUMERIC;
    v_after_manual NUMERIC;
    v_taxable_base NUMERIC;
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
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.items) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::UUID AND p.business_id = v_business_id
      WHERE COALESCE(NULLIF(item.value->>'discount', '')::NUMERIC, 0) < 0
        OR COALESCE(NULLIF(item.value->>'discount', '')::NUMERIC, 0) >
          (CASE WHEN p.is_weight_based THEN COALESCE(p.price_per_unit, 0)
            * COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1) ELSE p.price END)
            * (item.value->>'quantity')::NUMERIC
    ) OR v_manual_discount < 0 OR v_manual_discount > NEW.subtotal THEN
        RAISE EXCEPTION 'Sale item discount is invalid';
    END IF;
    IF v_role = 'cashier' AND v_manual_discount <> 0 THEN
        RAISE EXCEPTION 'Cashiers cannot apply manual item discounts';
    END IF;

    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) applied
      GROUP BY applied.value->>'discountId' HAVING count(*) > 1
    ) THEN RAISE EXCEPTION 'A discount rule cannot be applied more than once'; END IF;

    FOR v_applied IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.applied_discounts, '[]'::jsonb)) LOOP
        SELECT * INTO v_discount FROM public.discounts
         WHERE id = (v_applied->>'discountId')::uuid AND business_id = v_business_id
           AND active = true AND now() BETWEEN valid_from AND valid_to;
        IF NOT FOUND THEN RAISE EXCEPTION 'An applied discount is inactive or expired'; END IF;
        IF NEW.subtotal < COALESCE(v_discount.min_amount, 0) THEN
            RAISE EXCEPTION 'Sale does not meet the discount minimum amount';
        END IF;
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
                             WHERE COALESCE((
                                SELECT SUM(COALESCE(NULLIF(item.value->>'quantity', '')::NUMERIC, 0))
                                  FROM jsonb_array_elements(NEW.items) item
                                 WHERE item.value #>> '{product,id}' = required.product_id
                             ), 0) < COALESCE(NULLIF(v_condition->>'minQuantity', '')::NUMERIC, 1)
                        );
                    END IF;
                ELSE
                    v_condition_ok := true;
            END CASE;
            IF v_condition_ok IS NOT TRUE THEN RAISE EXCEPTION 'Sale does not meet an applied discount condition'; END IF;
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
    SELECT SUM(CASE WHEN COALESCE(p.taxable, true) THEN
        (CASE WHEN p.is_weight_based THEN COALESCE(p.price_per_unit, 0)
            * COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1) ELSE p.price END)
            * (item.value->>'quantity')::NUMERIC
            - COALESCE(NULLIF(item.value->>'discount', '')::NUMERIC, 0)
        ELSE 0 END)
      INTO v_taxable_after_manual
      FROM jsonb_array_elements(NEW.items) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::UUID AND p.business_id = v_business_id;
    SELECT SUM((CASE WHEN p.is_weight_based THEN COALESCE(p.price_per_unit, 0)
        * COALESCE(NULLIF(item.value->>'weight', '')::NUMERIC, 1) ELSE p.price END)
        * (item.value->>'quantity')::NUMERIC
        - COALESCE(NULLIF(item.value->>'discount', '')::NUMERIC, 0))
      INTO v_after_manual
      FROM jsonb_array_elements(NEW.items) item
      JOIN public.products p ON p.id = (item.value #>> '{product,id}')::UUID AND p.business_id = v_business_id;
    v_taxable_base := CASE WHEN v_after_manual > 0 THEN
      v_taxable_after_manual * (NEW.subtotal - NEW.discount_amount) / v_after_manual ELSE 0 END;
    IF round(NEW.tax_amount, 2) <> round(v_taxable_base * v_tax_rate / 100, 2)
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
