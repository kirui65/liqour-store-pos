-- Run only against a test database, after every tracked migration.
-- Every fixture and payment is rolled back, including on a failed assertion.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;

CREATE FUNCTION pg_temp.check_ok(p_ok BOOLEAN, p_label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END;
$$;

CREATE FUNCTION pg_temp.expect_error(p_sql TEXT, p_pattern TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE v_failed BOOLEAN := false;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM !~* p_pattern THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Expected rejection: %', p_sql; END IF;
END;
$$;

INSERT INTO auth.users(id, email, raw_user_meta_data)
SELECT ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       'verify-' || n || '@example.invalid', jsonb_build_object('username', 'verify_' || n, 'name', 'Verify ' || n)
FROM generate_series(1, 5) n;
UPDATE public.users SET active = true, role = CASE right(id::text, 1) WHEN '1' THEN 'manager' WHEN '2' THEN 'admin' WHEN '5' THEN 'manager' ELSE 'cashier' END
WHERE id::text LIKE '10000000-%';

INSERT INTO public.businesses(id, name, slug, billing_exempt)
VALUES ('20000000-0000-4000-8000-000000000001', 'Verify A', 'verify-a', false),
       ('20000000-0000-4000-8000-000000000002', 'Verify B', 'verify-b', true),
       ('20000000-0000-4000-8000-000000000003', 'Verify unpaid', 'verify-unpaid', false),
       ('20000000-0000-4000-8000-000000000004', 'Verify exempt', 'verify-exempt', true);
INSERT INTO public.business_memberships(business_id, user_id, role)
SELECT CASE WHEN right(id::text, 1) = '5' THEN '20000000-0000-4000-8000-000000000002' ELSE '20000000-0000-4000-8000-000000000001' END::uuid, id, role
FROM public.users WHERE id::text LIKE '10000000-%';
INSERT INTO public.app_settings(business_id, store_name, tax_rate)
SELECT id, name, 0 FROM public.businesses WHERE slug LIKE 'verify-%';

-- Exercise the service RPC with the same role used by the Edge Function.
SET LOCAL ROLE service_role;
SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'onboarding_and_monthly', 'cash', NULL, NULL, '40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001') IS NOT NULL AS combined_recorded;
SELECT pg_temp.check_ok((SELECT count(*) = 2 AND sum(amount_kes) = 4200 AND bool_and(mpesa_receipt IS NULL AND payment_method = 'cash' AND recorded_by = '00000000-0000-4000-8000-000000000001') FROM public.business_billing_payments WHERE manual_request_id = '40000000-0000-4000-8000-000000000001'), 'Combined cash payment has two audited fee rows totaling KSh 4,200');
CREATE TEMP TABLE original_expiry AS SELECT subscription_expires_at AS expiry FROM public.businesses WHERE slug = 'verify-a';
SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'onboarding_and_monthly', 'cash', '', '', '40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001') IS NOT NULL AS retry_recorded;
SELECT pg_temp.check_ok((SELECT count(*) = 2 FROM public.business_billing_payments WHERE manual_request_id = '40000000-0000-4000-8000-000000000001') AND (SELECT subscription_expires_at = (SELECT expiry FROM original_expiry) FROM public.businesses WHERE slug = 'verify-a'), 'Retry neither duplicates payment nor extends subscription');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000002', 'onboarding_and_monthly', 'cash', NULL, NULL, '40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001')$q$, 'different details');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'onboarding', 'cash', NULL, NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'already settled');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000003', 'monthly', 'cash', NULL, NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'onboarding fee before');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000003', 'onboarding', 'cash', NULL, NULL, gen_random_uuid(), '10000000-0000-4000-8000-000000000001')$q$, 'Only an active platform owner');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'bank', '', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'valid payment reference');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'other', 'OTHER123', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'Describe the payment method');
SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'bank', ' bank123 ', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001') IS NOT NULL AS bank_recorded;
SELECT pg_temp.check_ok((SELECT subscription_expires_at = (SELECT expiry + interval '1 month' FROM original_expiry) FROM public.businesses WHERE slug = 'verify-a'), 'Renewal extends the existing subscription by one month');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000002', 'monthly', 'bank', 'BANK123', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'already recorded');
SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000004', 'monthly', 'other', 'OTHER123', 'Cheque received', gen_random_uuid(), '00000000-0000-4000-8000-000000000001') IS NOT NULL AS other_recorded;
SELECT pg_temp.check_ok((SELECT NOT billing_exempt AND onboarding_fee_waived_at IS NOT NULL AND subscription_expires_at > now() FROM public.businesses WHERE slug = 'verify-exempt'), 'Grandfathered business keeps its onboarding waiver when paying monthly');
SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000003', 'onboarding', 'mpesa', ' verify123 ', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001') IS NOT NULL AS direct_mpesa_recorded;
SELECT pg_temp.check_ok((SELECT onboarding_fee_paid_at IS NOT NULL AND subscription_expires_at IS NULL FROM public.businesses WHERE slug = 'verify-unpaid'), 'Onboarding alone does not enable subscription access');
SELECT pg_temp.expect_error($q$SELECT public.record_business_payment('20000000-0000-4000-8000-000000000002', 'onboarding', 'VERIFY123', '00000000-0000-4000-8000-000000000001', NULL)$q$, 'duplicate key|already recorded');
SELECT public.record_business_payment('20000000-0000-4000-8000-000000000002', 'monthly', 'LEGACY123', '00000000-0000-4000-8000-000000000001', NULL) IS NOT NULL AS legacy_recorded;
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'mpesa', 'LEGACY123', NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'already recorded');
RESET ROLE;

INSERT INTO public.lipwa_connections(connection_id, api_key_ciphertext, api_key_iv, channel_id, updated_by)
VALUES ('platform', 'test-only', 'test-only', 'test-only', '00000000-0000-4000-8000-000000000001');
INSERT INTO public.lipwa_payment_attempts(business_id, connection_id, payment_kind, fee_type, amount_kes, phone_number, api_ref, initiated_by)
VALUES ('20000000-0000-4000-8000-000000000001', 'platform', 'billing', 'monthly', 1700, '254700000000', 'verify-pending', '00000000-0000-4000-8000-000000000001');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'cash', NULL, NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'STK payment is still pending');
RESET ROLE;

INSERT INTO public.products(id, business_id, name, sku, category, price, cost, stock, is_weight_based, price_per_unit)
VALUES ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Verify item', 'VERIFY-ITEM', 'General', 100, 60, 100, false, NULL),
       ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Verify weight', 'VERIFY-WEIGHT', 'General', 0, 200, 100, true, 350),
       ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'Verify B item', 'VERIFY-B-ITEM', 'General', 100, 80, 100, false, NULL);
INSERT INTO public.discounts(id, business_id, name, type, value, free_gift_products, valid_from, valid_to)
VALUES ('70000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Verify gift', 'free_gift', 0, ARRAY['30000000-0000-4000-8000-000000000002'], now() - interval '1 day', now() + interval '1 day');

-- These checks use authenticated, not a table owner or a BYPASSRLS role.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SELECT pg_temp.check_ok(public.current_business_id() = '20000000-0000-4000-8000-000000000001' AND public.current_user_role() = 'cashier', 'Cashier resolves only their paid business');
SELECT pg_temp.check_ok((SELECT count(*) = 2 FROM public.products) AND NOT EXISTS(SELECT 1 FROM public.products WHERE business_id = '20000000-0000-4000-8000-000000000002'), 'Cashier cannot read another business inventory');
SELECT pg_temp.check_ok((SELECT count(*) = 0 FROM public.business_billing_payments), 'Business staff cannot read platform billing audit rows');
SELECT pg_temp.expect_error($q$SELECT public.record_manual_business_payment('20000000-0000-4000-8000-000000000001', 'monthly', 'cash', NULL, NULL, gen_random_uuid(), '00000000-0000-4000-8000-000000000001')$q$, 'permission denied');
SELECT pg_temp.expect_error($q$INSERT INTO public.products(business_id, name, sku, category, price) VALUES ('20000000-0000-4000-8000-000000000001', 'Cashier forbidden', 'FORBIDDEN', 'General', 10)$q$, 'row-level security');
WITH touched AS (UPDATE public.products SET cost = 1 WHERE id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003') RETURNING id)
SELECT pg_temp.check_ok(count(*) = 0, 'Cashier cannot change own-business or other-business product costs') FROM touched;
RESET ROLE;

-- Create valid sales through the real checkout triggers, with deliberately forged costs.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(business_id, invoice_number, cashier_id, payment_method, items, subtotal, total) VALUES ('20000000-0000-4000-8000-000000000001', 'VERIFY-NO-SHIFT', '10000000-0000-4000-8000-000000000003', 'cash', '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1}]', 100, 100)$q$, 'open shift');
SELECT pg_temp.check_ok((SELECT count(*) = 0 FROM public.sales) AND (SELECT stock = 100 FROM public.products WHERE sku = 'VERIFY-ITEM'), 'Checkout without an open shift saves no sale and changes no stock');
INSERT INTO public.cashier_shifts(id, business_id, user_id, cashier_name)
VALUES ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'Verify cashier');
INSERT INTO public.sales(id, business_id, invoice_number, cashier_id, shift_id, payment_method, items, subtotal, total, applied_discounts, free_gifts)
VALUES ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'VERIFY-SALE', '10000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', 'cash',
 '[{"product":{"id":"30000000-0000-4000-8000-000000000001","cost":0,"isWeightBased":true},"quantity":2},{"product":{"id":"30000000-0000-4000-8000-000000000002","cost":1,"isWeightBased":false},"quantity":1,"weight":0.5}]', 375, 375,
 '[{"discountId":"70000000-0000-4000-8000-000000000001","discountAmount":0}]',
 '[{"product":{"id":"30000000-0000-4000-8000-000000000002","cost":0,"isWeightBased":false},"quantity":1,"weight":0.25}]');
SELECT pg_temp.check_ok((SELECT items #>> '{0,product,cost}' = '60.00' AND items #>> '{0,product,isWeightBased}' = 'false' AND items #>> '{1,product,cost}' = '200.00' AND items #>> '{1,product,isWeightBased}' = 'true' FROM public.sales WHERE invoice_number = 'VERIFY-SALE'), 'Database replaces forged buying prices and weight flags with trusted product values in original order');
SELECT pg_temp.check_ok((SELECT free_gifts #>> '{0,product,cost}' = '200.00' AND free_gifts #>> '{0,product,isWeightBased}' = 'true' FROM public.sales WHERE invoice_number = 'VERIFY-SALE'), 'Free gifts also snapshot trusted costs and weight flags');
SELECT pg_temp.check_ok((SELECT stock = 98 FROM public.products WHERE sku = 'VERIFY-ITEM') AND (SELECT stock = 99.25 FROM public.products WHERE sku = 'VERIFY-WEIGHT'), 'Checkout deducts ordinary units and fractional weight including free gifts correctly');
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(business_id, invoice_number, cashier_id, shift_id, payment_method, items, subtotal, total) VALUES ('20000000-0000-4000-8000-000000000001', 'VERIFY-OVERSOLD', '10000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', 'cash', '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1},{"product":{"id":"30000000-0000-4000-8000-000000000002"},"quantity":1,"weight":1000}]', 350100, 350100)$q$, 'Insufficient stock');
SELECT pg_temp.check_ok((SELECT count(*) = 1 FROM public.sales) AND (SELECT stock = 98 FROM public.products WHERE sku = 'VERIFY-ITEM') AND (SELECT stock = 99.25 FROM public.products WHERE sku = 'VERIFY-WEIGHT'), 'Insufficient stock rolls back the entire sale and every product deduction');
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(business_id, invoice_number, cashier_id, shift_id, payment_method, items, subtotal, total) VALUES ('20000000-0000-4000-8000-000000000001', 'VERIFY-CROSS-TENANT', '10000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', 'cash', '[{"product":{"id":"30000000-0000-4000-8000-000000000003"},"quantity":1}]', 100, 100)$q$, 'unavailable product|belong to this business');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
SELECT pg_temp.check_ok((SELECT count(*) = 0 FROM public.sales), 'Second cashier cannot read first cashier sales');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.check_ok((SELECT count(*) = 1 FROM public.sales) AND (SELECT count(*) = 2 FROM public.products), 'Manager sees their business sales and inventory');
UPDATE public.products SET cost = 75 WHERE sku = 'VERIFY-ITEM';
SELECT pg_temp.check_ok((SELECT items #>> '{0,product,cost}' = '60.00' FROM public.sales WHERE invoice_number = 'VERIFY-SALE'), 'Later inventory cost changes preserve historical sale costs');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
SELECT pg_temp.check_ok((SELECT count(*) = 1 FROM public.sales) AND (SELECT stock = 98 FROM public.products WHERE sku = 'VERIFY-ITEM'), 'Business admin sees the cashier sale and reduced stock');
INSERT INTO public.products(business_id, name, sku, category, price, cost) VALUES ('20000000-0000-4000-8000-000000000001', 'Admin product', 'VERIFY-ADMIN', 'General', 50, 30);
SELECT pg_temp.check_ok((SELECT count(*) = 3 FROM public.products), 'Business admin can add products');
SELECT pg_temp.expect_error($q$INSERT INTO public.products(business_id, name, sku, category, price) VALUES ('20000000-0000-4000-8000-000000000002', 'Cross tenant', 'VERIFY-CROSS', 'General', 50)$q$, 'different business|row-level security');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
SELECT pg_temp.check_ok((SELECT count(*) = 1 FROM public.products) AND (SELECT count(*) = 0 FROM public.sales) AND (SELECT count(*) = 0 FROM public.business_billing_payments), 'Second business manager cannot see first business inventory, sales, or platform payments');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.check_ok(public.current_business_id() IS NULL AND (SELECT count(*) = 0 FROM public.products) AND (SELECT count(*) = 0 FROM public.sales) AND (SELECT count(*) > 0 FROM public.business_billing_payments), 'Platform owner sees billing and cannot read business sales or inventory');
-- Atomic catalog editing: no partial product writes or lost batch references.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
DO $$
DECLARE v_id UUID; v_batch_id UUID;
BEGIN
  v_id := public.save_product('{"name":"Atomic product","sku":"VERIFY-ATOMIC","category":"General","price":100,"cost":20,"track_inventory":false,"taxable":false}', NULL,
    '[{"batch_number":"LOT-A","quantity":5,"cost_price":20}]');
  SELECT id INTO v_batch_id FROM public.product_batches WHERE product_id = v_id;
  PERFORM pg_temp.check_ok((SELECT track_inventory = false FROM public.products WHERE id = v_id)
    AND v_batch_id IS NOT NULL, 'Product and batch are saved together');
  PERFORM public.save_product('{"name":"Atomic edit","barcode":null}', v_id,
    jsonb_build_array(jsonb_build_object('id', v_batch_id, 'batch_number', 'LOT-A', 'quantity', 6, 'cost_price', 22)));
  PERFORM pg_temp.check_ok((SELECT id = v_batch_id AND quantity = 6 FROM public.product_batches WHERE product_id = v_id), 'Batch edits retain IDs used by stock incidents');
  PERFORM pg_temp.expect_error(format('SELECT public.save_product(%L, %L, %L)',
    '{"name":"Must roll back","price":999}', v_id,
    '[{"batch_number":"LOT-B","quantity":-1,"cost_price":20}]'), 'check constraint');
  PERFORM pg_temp.check_ok((SELECT name = 'Atomic edit' AND price = 100 FROM public.products WHERE id = v_id)
    AND (SELECT id = v_batch_id AND quantity = 6 FROM public.product_batches WHERE product_id = v_id), 'Failed batch edits preserve the product and original batches');
  PERFORM pg_temp.expect_error($q$SELECT public.save_product('{"name":"Failed create","sku":"VERIFY-FAILED","category":"General","price":100}', NULL,
    '[{"batch_number":"BAD","quantity":-1,"cost_price":20}]')$q$, 'check constraint');
  PERFORM pg_temp.check_ok((SELECT count(*) = 0 FROM public.products WHERE sku = 'VERIFY-FAILED'), 'Failed batch creation leaves no orphan product');
  PERFORM pg_temp.expect_error(format('SELECT public.save_product(%L, %L, %L)',
    '{}', '30000000-0000-4000-8000-000000000001',
    jsonb_build_array(jsonb_build_object('id', v_batch_id, 'batch_number', 'LOT-A', 'quantity', 1, 'cost_price', 1))), 'Batch not found');
END;
$$;
SELECT pg_temp.expect_error($q$SELECT public.save_product('{"price":1}', '30000000-0000-4000-8000-000000000003')$q$, 'not found|unavailable');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SELECT pg_temp.expect_error($q$SELECT public.save_product('{"price":1}', '30000000-0000-4000-8000-000000000001')$q$, 'Only a business admin or manager');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

UPDATE public.app_settings SET tax_rate = 16 WHERE business_id = public.current_business_id();
INSERT INTO public.cashier_shifts(id, user_id, cashier_name)
VALUES ('50000000-0000-4000-8000-000000000002', auth.uid(), 'Manager');
INSERT INTO public.discounts(id, name, type, value, min_amount, valid_from, valid_to)
VALUES ('70000000-0000-4000-8000-000000000002', 'Verify minimum', 'fixed', 18, 180, now() - interval '1 day', now() + interval '1 day'),
       ('70000000-0000-4000-8000-000000000003', 'Verify tier', 'fixed', 10, 0, now() - interval '1 day', now() + interval '1 day');
UPDATE public.discounts SET conditions = '[{"type":"customer_tier","value":"VIP"}]' WHERE id = '70000000-0000-4000-8000-000000000003';
DO $$
DECLARE v_exempt UUID; v_sale public.sales%ROWTYPE; v_items JSONB; v_rules JSONB;
BEGIN
  SELECT id INTO v_exempt FROM public.products WHERE sku = 'VERIFY-ATOMIC';
  v_items := jsonb_build_array(
    jsonb_build_object('product', jsonb_build_object('id', '30000000-0000-4000-8000-000000000001'), 'quantity', 1, 'discount', 20),
    jsonb_build_object('product', jsonb_build_object('id', v_exempt), 'quantity', 1));
  v_rules := '[{"discountId":"70000000-0000-4000-8000-000000000002","discountAmount":18}]';
  INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, discount_amount, tax_amount, total, applied_discounts)
    VALUES ('VERIFY-TAX', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash', v_items, 200, 38, 11.52, 173.52, v_rules) RETURNING * INTO v_sale;
  PERFORM pg_temp.check_ok(v_sale.tax_amount = 11.52 AND v_sale.total = 173.52, 'Tax exempts non-taxable products and allocates order discounts after line discounts');
  INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, total)
    VALUES ('VERIFY-EXEMPT', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash',
      jsonb_build_array(jsonb_build_object('product', jsonb_build_object('id', v_exempt), 'quantity', 1)), 100, 100);
  PERFORM pg_temp.check_ok((SELECT tax_amount = 0 FROM public.sales WHERE invoice_number = 'VERIFY-EXEMPT'), 'Entirely tax-exempt sales have zero tax');
END;
$$;
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, discount_amount, tax_amount, total, applied_discounts)
  VALUES ('VERIFY-MINIMUM', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash',
  '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1}]', 100, 18, 13.12, 95.12,
  '[{"discountId":"70000000-0000-4000-8000-000000000002","discountAmount":18}]')$q$, 'minimum amount');
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, discount_amount, tax_amount, total, applied_discounts)
  VALUES ('VERIFY-TIER', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash',
  '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1}]', 100, 10, 14.4, 104.4,
  '[{"discountId":"70000000-0000-4000-8000-000000000003","discountAmount":10}]')$q$, 'does not meet');
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, discount_amount, tax_amount, total, applied_discounts)
  VALUES ('VERIFY-DUPLICATE-DISCOUNT', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash',
  '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":2}]', 200, 36, 26.24, 190.24,
  '[{"discountId":"70000000-0000-4000-8000-000000000002","discountAmount":18},{"discountId":"70000000-0000-4000-8000-000000000002","discountAmount":18}]')$q$, 'more than once');
SELECT pg_temp.expect_error($q$INSERT INTO public.sales(invoice_number, cashier_id, shift_id, payment_method, items, subtotal, discount_amount, tax_amount, total)
  VALUES ('VERIFY-NEGATIVE-LINE-DISCOUNT', auth.uid(), '50000000-0000-4000-8000-000000000002', 'cash',
  '[{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1,"discount":-10},{"product":{"id":"30000000-0000-4000-8000-000000000001"},"quantity":1,"discount":20}]', 200, 10, 30.4, 220.4)$q$, 'item discount');
SELECT pg_temp.check_ok(true, 'Discount validation enforces minimum spend, customer tier, one use per rule, and valid line discounts');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE public.businesses SET subscription_expires_at = now() - interval '1 day' WHERE slug = 'verify-a';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.check_ok(public.current_business_id() IS NULL AND (SELECT count(*) = 0 FROM public.products) AND (SELECT count(*) = 1 FROM public.businesses), 'Expired subscription blocks POS data but allows own billing status');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE public.businesses SET status = 'suspended' WHERE slug = 'verify-b';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
SELECT pg_temp.check_ok(public.current_business_id() IS NULL AND (SELECT count(*) = 0 FROM public.products), 'Suspended business cannot access POS data');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE public.businesses SET status = 'active' WHERE slug = 'verify-b';
UPDATE public.users SET active = false WHERE id = '10000000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
SELECT pg_temp.check_ok(public.current_business_id() IS NULL AND (SELECT count(*) = 0 FROM public.products), 'Inactive staff cannot read POS data');
RESET ROLE;
ROLLBACK;
