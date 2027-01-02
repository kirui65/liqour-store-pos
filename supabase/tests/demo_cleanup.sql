BEGIN;

CREATE FUNCTION pg_temp.check_demo(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END;
$$;
CREATE FUNCTION pg_temp.demo_error(p_sql TEXT, p_state TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION 'FAIL: % (%, %)', p_label, SQLSTATE, SQLERRM; END IF;
    RAISE NOTICE 'PASS: %', p_label;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL: % (request unexpectedly succeeded)', p_label;
END;
$$;

INSERT INTO auth.users(id, email, raw_user_meta_data)
SELECT ('13000000-0000-4000-8000-' || lpad(staff_number::TEXT, 12, '0'))::UUID,
  'demo-test-' || staff_number || '@example.invalid',
  jsonb_build_object('username', 'demo_test_' || staff_number, 'name', 'Demo staff ' || staff_number)
FROM generate_series(1, 4) staff_number;
UPDATE public.users SET active = true, role = 'cashier' WHERE id::TEXT LIKE '13000000-%';
INSERT INTO public.businesses(id, name, slug, billing_exempt) VALUES
  ('23000000-0000-4000-8000-000000000001', 'Demo test shop', 'demo-test-shop', true),
  ('23000000-0000-4000-8000-000000000002', 'Live test shop', 'demo-live-shop', true);
INSERT INTO public.business_memberships(business_id, user_id, role)
SELECT CASE WHEN id = '13000000-0000-4000-8000-000000000004' THEN '23000000-0000-4000-8000-000000000002' ELSE '23000000-0000-4000-8000-000000000001' END::UUID, id, role
FROM public.users WHERE id::TEXT LIKE '13000000-%';
INSERT INTO public.products(id, business_id, name, sku, category, price, stock) VALUES
  ('33000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Demo product', 'DEMO-TEST', 'General', 100, 10),
  ('33000000-0000-4000-8000-000000000002', '23000000-0000-4000-8000-000000000002', 'Live product', 'DEMO-LIVE', 'General', 100, 10);
INSERT INTO public.customers(id, business_id, name) VALUES ('43000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Demo customer');
INSERT INTO public.cashier_shifts(id, business_id, user_id, cashier_name) VALUES ('53000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'Demo staff 1');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '13000000-0000-4000-8000-000000000001', true);
INSERT INTO public.sales(business_id, invoice_number, cashier_id, shift_id, customer_id, payment_method, items, subtotal, total)
VALUES ('23000000-0000-4000-8000-000000000001', 'DEMO-CLEANUP-SALE', '13000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', '43000000-0000-4000-8000-000000000001', 'cash', '[{"product":{"id":"33000000-0000-4000-8000-000000000001"},"quantity":1}]', 100, 100);
INSERT INTO public.stock_incidents(product_id, reason, quantity) VALUES ('33000000-0000-4000-8000-000000000001', 'damaged', 1);
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'mark_demo')$q$, '42501', 'Cashiers cannot mark a business as demo');
SELECT pg_temp.demo_error($q$UPDATE public.users SET is_demo = true WHERE id = '13000000-0000-4000-8000-000000000001'$q$, '42501', 'Staff cannot bypass demo permissions with a direct profile update');
SELECT pg_temp.demo_error($q$DELETE FROM public.users WHERE id = '13000000-0000-4000-8000-000000000002'$q$, '42501', 'Direct profile deletion is denied');
SELECT pg_temp.check_demo((SELECT count(*) = 0 FROM public.demo_management_audit), 'Staff cannot read the platform demo audit');

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'delete', 'Demo test shop')$q$, '23514', 'Even an owner cannot delete a live business');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'delete', 'Demo staff 2')$q$, '23514', 'Even an owner cannot delete a live account');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('account', '00000000-0000-4000-8000-000000000001', 'mark_demo')$q$, '42501', 'Platform owner accounts cannot become demos');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity(NULL, '13000000-0000-4000-8000-000000000002', 'mark_demo')$q$, '22023', 'Invalid demo entity kinds are rejected');
SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'mark_demo');
SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'mark_live');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'delete', 'Demo staff 2')$q$, '23514', 'Returning to live restores deletion protection');
SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'mark_demo');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'delete', 'wrong name')$q$, '22023', 'Deletion requires an exact typed name');
SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000002', 'delete', 'Demo staff 2');
SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000001', 'mark_demo');
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('account', '13000000-0000-4000-8000-000000000001', 'delete', 'Demo staff 1')$q$, '23503', 'Standalone account deletion preserves business history');
SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'mark_demo');
SELECT pg_temp.check_demo((SELECT count(*) = 1 FROM public.demo_management_audit WHERE action = 'delete'), 'Demo deletion retains its platform audit entry');
RESET ROLE;
SELECT pg_temp.check_demo(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '13000000-0000-4000-8000-000000000002') AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = '13000000-0000-4000-8000-000000000002') AND NOT EXISTS (SELECT 1 FROM public.business_memberships WHERE user_id = '13000000-0000-4000-8000-000000000002'), 'Unused demo account deletion removes Auth, profile, and membership together');
SELECT pg_temp.check_demo(EXISTS (SELECT 1 FROM auth.users WHERE id = '13000000-0000-4000-8000-000000000001') AND EXISTS (SELECT 1 FROM public.sales WHERE invoice_number = 'DEMO-CLEANUP-SALE'), 'A blocked account deletion leaves both sign-in and sale untouched');

INSERT INTO public.lipwa_connections(connection_id, api_key_ciphertext, api_key_iv, channel_id, updated_by)
VALUES ('platform', 'test-only', 'test-only', 'test-only', '00000000-0000-4000-8000-000000000001');
INSERT INTO public.lipwa_payment_attempts(business_id, connection_id, payment_kind, fee_type, amount_kes, phone_number, api_ref, initiated_by)
VALUES ('23000000-0000-4000-8000-000000000001', 'platform', 'billing', 'monthly', 1700, '254700000000', 'demo-cleanup-pending', '00000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'delete', 'Demo test shop')$q$, '23514', 'Pending external payments prevent demo business deletion');
RESET ROLE;
UPDATE public.lipwa_payment_attempts SET status = 'failed' WHERE api_ref = 'demo-cleanup-pending';
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO public.app_settings(business_id, store_name) VALUES ('23000000-0000-4000-8000-000000000001', 'Demo test shop');
INSERT INTO public.categories(business_id, name) VALUES ('23000000-0000-4000-8000-000000000001', 'Demo category');
INSERT INTO public.suppliers(id, business_id, name) VALUES ('63000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Demo supplier');
INSERT INTO public.purchase_orders(id, business_id, supplier_id, created_by) VALUES ('73000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', '63000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001');
INSERT INTO public.purchase_order_items(business_id, purchase_order_id, product_id, quantity, unit_cost, line_total) VALUES ('23000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 1, 50, 50);
INSERT INTO public.inventory_movements(business_id, product_id, purchase_order_id, movement_type, quantity_delta, created_by) VALUES ('23000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000001', 'purchase_receipt', 1, '13000000-0000-4000-8000-000000000001');
INSERT INTO public.product_batches(business_id, product_id, batch_number, quantity) VALUES ('23000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 'DEMO-BATCH', 1);
INSERT INTO public.shift_cash_movements(business_id, shift_id, user_id, movement_type, amount, reason) VALUES ('23000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'in', 100, 'Demo float');
INSERT INTO public.sales_tabs(business_id, user_id, name, selected_customer_id) VALUES ('23000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'Demo tab', '43000000-0000-4000-8000-000000000001');
INSERT INTO public.business_documents(business_id, document_type, document_number, customer_id, customer_name, line_items, subtotal, total, created_by) VALUES ('23000000-0000-4000-8000-000000000001', 'quotation', 'DEMO-QUOTE', '43000000-0000-4000-8000-000000000001', 'Demo customer', '[{"product_id":"33000000-0000-4000-8000-000000000001","quantity":1,"unit_price":100}]', 100, 100, '13000000-0000-4000-8000-000000000001');
INSERT INTO public.spotchecks(id, business_id, cashier_id, cashier_name, business_date) VALUES ('83000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'Demo staff 1', CURRENT_DATE);
INSERT INTO public.spotcheck_items(business_id, spotcheck_id, product_id, product_name, sku, category, expected_quantity) VALUES ('23000000-0000-4000-8000-000000000001', '83000000-0000-4000-8000-000000000001', '33000000-0000-4000-8000-000000000001', 'Demo product', 'DEMO-TEST', 'General', 9);
INSERT INTO public.spotcheck_reset_history(business_id, spotcheck_id, reset_by, previous_status, previous_attempts) VALUES ('23000000-0000-4000-8000-000000000001', '83000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'counting', 0);
INSERT INTO public.scale_counters(id, business_id, counter_name, model_key, model_name, settings, verified_by) VALUES ('93000000-0000-4000-8000-000000000001', '23000000-0000-4000-8000-000000000001', 'Demo counter', 'custom', 'Demo scale', '{"transport":"serial","baudRate":9600,"dataBits":8,"stopBits":1,"parity":"none","protocol":"status-ascii","unit":"kg","net":false,"timeoutSeconds":5,"bridgeUrl":"http://127.0.0.1:17860","serviceUuid":"","characteristicUuid":"","bleFraming":"delimited"}', '13000000-0000-4000-8000-000000000001');
INSERT INTO public.scale_counter_audit(business_id, counter_id, actor_id, action, version, details) VALUES ('23000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', 'created', 1, '{}');
INSERT INTO public.scale_counter_leases(business_id, counter_id, user_id, token, expires_at) VALUES ('23000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', '13000000-0000-4000-8000-000000000001', gen_random_uuid(), now() + interval '1 minute');
INSERT INTO public.business_billing_payments(business_id, fee_type, amount_kes, mpesa_receipt, recorded_by) VALUES ('23000000-0000-4000-8000-000000000001', 'monthly', 1700, 'DEMO-RECEIPT', '00000000-0000-4000-8000-000000000001');
UPDATE public.businesses SET status = 'suspended' WHERE id = '23000000-0000-4000-8000-000000000001';
CREATE TABLE public.demo_cleanup_reference_probe(user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT);
INSERT INTO public.demo_cleanup_reference_probe VALUES ('13000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'delete', 'Demo test shop')$q$, '23503', 'An unexpected external reference rolls back the complete demo cleanup');
RESET ROLE;
SELECT pg_temp.check_demo(EXISTS (SELECT 1 FROM public.sales WHERE invoice_number = 'DEMO-CLEANUP-SALE') AND EXISTS (SELECT 1 FROM public.scale_counters WHERE counter_name = 'Demo counter') AND EXISTS (SELECT 1 FROM public.business_memberships WHERE user_id = '13000000-0000-4000-8000-000000000001') AND EXISTS (SELECT 1 FROM auth.users WHERE id = '13000000-0000-4000-8000-000000000001'), 'Failed cleanup restores operational data, scale audits, memberships, and Auth accounts');
DROP TABLE public.demo_cleanup_reference_probe;
SET LOCAL ROLE authenticated;
SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000001', 'delete', 'Demo test shop');
SELECT pg_temp.check_demo((SELECT count(*) = 2 FROM public.demo_management_audit WHERE action = 'delete'), 'Deleted demos retain their audit trail');
SELECT pg_temp.demo_error($q$DELETE FROM public.demo_management_audit$q$, '42501', 'Demo audit cannot be deleted by the owner browser');
RESET ROLE;
SELECT pg_temp.check_demo(NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = '23000000-0000-4000-8000-000000000001') AND NOT EXISTS (SELECT 1 FROM public.sales WHERE invoice_number = 'DEMO-CLEANUP-SALE') AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id::TEXT LIKE '13000000-%' AND id <> '13000000-0000-4000-8000-000000000004'), 'Suspended demo cleanup removes its sales, customers, staff, and Auth accounts');
SELECT pg_temp.check_demo(EXISTS (SELECT 1 FROM public.businesses WHERE id = '23000000-0000-4000-8000-000000000002') AND EXISTS (SELECT 1 FROM public.products WHERE sku = 'DEMO-LIVE') AND EXISTS (SELECT 1 FROM auth.users WHERE id = '13000000-0000-4000-8000-000000000004'), 'Other businesses, inventory, and sign-ins survive demo cleanup');
SELECT pg_temp.check_demo(EXISTS (SELECT 1 FROM public.lipwa_connections WHERE connection_id = 'platform'), 'Shared platform payment credentials are never removed');
DO $$
DECLARE
  v_table TEXT;
  v_remaining BOOLEAN;
BEGIN
  FOR v_table IN SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'business_id'
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE business_id = $1)', v_table)
      INTO v_remaining USING '23000000-0000-4000-8000-000000000001'::UUID;
    IF v_remaining THEN RAISE EXCEPTION 'FAIL: demo rows remain in %', v_table; END IF;
  END LOOP;
  RAISE NOTICE 'PASS: No tenant data remains across any business-scoped table';
END;
$$;

SET LOCAL ROLE anon;
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000002', 'mark_demo')$q$, '42501', 'Anonymous demo management is denied');
RESET ROLE;
UPDATE public.users SET active = false WHERE id = '00000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.demo_error($q$SELECT public.manage_demo_entity('business', '23000000-0000-4000-8000-000000000002', 'mark_demo')$q$, '42501', 'Inactive platform owners cannot manage demos');
RESET ROLE;
ROLLBACK;
