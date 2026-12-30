-- Production smoke check: only new, randomly identified fixtures are used.
-- All payment and business rows are rolled back. No provider is contacted.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL plpgsql.check_asserts = on;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '{}', true);

DO $$
DECLARE
  v_owner UUID;
  v_business UUID := gen_random_uuid();
  v_request UUID := gen_random_uuid();
  v_reference TEXT := 'VERIFY' || upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
  v_expiry TIMESTAMPTZ;
  v_failed BOOLEAN;
BEGIN
  SELECT id INTO STRICT v_owner FROM public.users WHERE active AND is_platform_owner;
  ASSERT NOT has_function_privilege('anon', 'public.record_manual_business_payment(uuid,text,text,text,text,uuid,uuid)', 'EXECUTE'), 'Anonymous RPC access must be denied';
  ASSERT NOT has_function_privilege('authenticated', 'public.record_manual_business_payment(uuid,text,text,text,text,uuid,uuid)', 'EXECUTE'), 'Browser RPC access must be denied';
  ASSERT has_function_privilege('service_role', 'public.record_manual_business_payment(uuid,text,text,text,text,uuid,uuid)', 'EXECUTE'), 'Service RPC access must be allowed';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.sales'::regclass AND tgname = 'zz_snapshot_sale_product_costs' AND NOT tgisinternal AND tgenabled = 'O'), 'Trusted sale cost trigger must be enabled';

  INSERT INTO public.businesses(id, name, slug)
  VALUES (v_business, 'Rollback-only billing verification', 'billing-verification-' || v_business::text);
  SET LOCAL ROLE service_role;
  PERFORM public.record_manual_business_payment(v_business, 'onboarding_and_monthly', 'cash', NULL, 'Rollback-only verification', v_request, v_owner);
  ASSERT (SELECT count(*) = 2 AND sum(amount_kes) = 4200 AND bool_and(recorded_by = v_owner AND payment_method = 'cash' AND mpesa_receipt IS NULL) FROM public.business_billing_payments WHERE manual_request_id = v_request), 'Cash payment must have two audited rows totaling KSh 4,200';
  SELECT subscription_expires_at INTO v_expiry FROM public.businesses WHERE id = v_business;
  ASSERT v_expiry > now(), 'Combined payment must activate subscription';
  PERFORM public.record_manual_business_payment(v_business, 'onboarding_and_monthly', 'cash', NULL, 'Rollback-only verification', v_request, v_owner);
  ASSERT (SELECT count(*) = 2 FROM public.business_billing_payments WHERE manual_request_id = v_request), 'Retry must not duplicate payment rows';
  ASSERT (SELECT subscription_expires_at = v_expiry FROM public.businesses WHERE id = v_business), 'Retry must not extend subscription';

  v_failed := false;
  BEGIN
    PERFORM public.record_manual_business_payment(v_business, 'monthly', 'bank', v_reference, NULL, v_request, v_owner);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%different details%' THEN RAISE; END IF;
    v_failed := true;
  END;
  ASSERT v_failed, 'Changed details on the same request must be rejected';
  PERFORM public.record_manual_business_payment(v_business, 'monthly', 'bank', v_reference, NULL, gen_random_uuid(), v_owner);
  ASSERT (SELECT subscription_expires_at = v_expiry + interval '1 month' FROM public.businesses WHERE id = v_business), 'Bank renewal must extend exactly one month';
  PERFORM public.record_manual_business_payment(v_business, 'monthly', 'mpesa', v_reference, NULL, gen_random_uuid(), v_owner);
  PERFORM public.record_manual_business_payment(v_business, 'monthly', 'other', v_reference, 'Rollback-only cheque verification', gen_random_uuid(), v_owner);
  ASSERT (SELECT count(*) = 5 AND count(DISTINCT payment_method) = 4 FROM public.business_billing_payments WHERE business_id = v_business), 'All four manual payment methods must be supported';

  v_failed := false;
  BEGIN
    PERFORM public.record_manual_business_payment(v_business, 'monthly', 'mpesa', v_reference, NULL, gen_random_uuid(), v_owner);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%already recorded%' THEN RAISE; END IF;
    v_failed := true;
  END;
  ASSERT v_failed, 'Duplicate receipt must be rejected';

  v_failed := false;
  BEGIN
    PERFORM public.record_manual_business_payment(v_business, 'monthly', 'cash', NULL, NULL, gen_random_uuid(), gen_random_uuid());
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  ASSERT v_failed, 'Unauthorised recorder must be rejected';
  RESET ROLE;
END;
$$;

ROLLBACK;
