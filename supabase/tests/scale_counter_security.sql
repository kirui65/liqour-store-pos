BEGIN;
CREATE FUNCTION pg_temp.check_scale(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END;
$$;
INSERT INTO auth.users(id, email, raw_user_meta_data)
SELECT ('12000000-0000-4000-8000-' || lpad(staff_number::TEXT, 12, '0'))::UUID, 'scale-' || staff_number || '@example.invalid',
  jsonb_build_object('username', 'scale_' || staff_number, 'name', 'Scale ' || staff_number) FROM generate_series(1, 5) staff_number;
UPDATE public.users SET active = true, role = CASE WHEN id IN ('12000000-0000-4000-8000-000000000002','12000000-0000-4000-8000-000000000004') THEN 'cashier' ELSE 'manager' END WHERE id::TEXT LIKE '12000000-%';
INSERT INTO public.businesses(id, name, slug, business_type, billing_exempt) VALUES
  ('22000000-0000-4000-8000-000000000001', 'Scale Butchery A', 'scale-butchery-a', 'butchery', true),
  ('22000000-0000-4000-8000-000000000002', 'Scale Butchery B', 'scale-butchery-b', 'butchery', true),
  ('22000000-0000-4000-8000-000000000003', 'Scale Retail', 'scale-retail', 'retail', true);
INSERT INTO public.business_memberships(business_id, user_id, role)
SELECT CASE WHEN id = '12000000-0000-4000-8000-000000000003' THEN '22000000-0000-4000-8000-000000000002' WHEN id = '12000000-0000-4000-8000-000000000005' THEN '22000000-0000-4000-8000-000000000003' ELSE '22000000-0000-4000-8000-000000000001' END::UUID, id, role
FROM public.users WHERE id::TEXT LIKE '12000000-%';
CREATE TEMP TABLE scale_fixture(details JSONB, counter JSONB, installation JSONB);
INSERT INTO scale_fixture(details, installation) VALUES (
  jsonb_build_object('counterName','Main counter','modelKey','custom','modelName','Example manufacturer','enabled',true,'settings',
    jsonb_build_object('transport','serial','baudRate',9600,'dataBits',8,'stopBits',1,'parity','none','protocol','status-ascii','unit','kg','net',false,'timeoutSeconds',5,'bridgeUrl','http://127.0.0.1:17860','serviceUuid','','characteristicUuid','','bleFraming','delimited')),
  jsonb_build_object('zeroChecked',true,'tareChecked',true,'disconnectChecked',true,'displayChecked',true,'referenceKg',1,'measuredKg',1.002,'toleranceKg',0.005)
);
GRANT SELECT, UPDATE ON scale_fixture TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000001', true);
UPDATE scale_fixture SET counter = public.save_scale_counter(details);
SELECT pg_temp.check_scale((SELECT counter->>'business_id' = '22000000-0000-4000-8000-000000000001' AND counter->'verified_at' = 'null'::JSONB FROM scale_fixture), 'Counter creation derives the tenant and requires installation checks');
SELECT pg_temp.check_scale((SELECT count(*) = 1 FROM public.scale_counter_audit), 'Configuration changes create an audit entry');
DO $$ BEGIN
  BEGIN PERFORM public.save_scale_counter((SELECT details || jsonb_build_object('business_id','22000000-0000-4000-8000-000000000002') FROM scale_fixture)); RAISE EXCEPTION 'Tenant spoofing accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'Tenant spoofing accepted' THEN RAISE; END IF; END;
  BEGIN PERFORM public.save_scale_counter((SELECT jsonb_set(details, '{settings,bridgeUrl}', to_jsonb('https://untrusted.example'::TEXT)) FROM scale_fixture)); RAISE EXCEPTION 'Remote connector accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'Remote connector accepted' THEN RAISE; END IF; END;
  BEGIN PERFORM public.save_scale_counter((SELECT jsonb_set(details, '{settings,pairingToken}', to_jsonb('secret'::TEXT)) FROM scale_fixture)); RAISE EXCEPTION 'Secret storage accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'Secret storage accepted' THEN RAISE; END IF; END;
  BEGIN UPDATE public.scale_counters SET verified_at = now(); RAISE EXCEPTION 'Direct approval accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.scale_counter_audit; RAISE EXCEPTION 'Audit deletion accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Tenant spoofing, remote connector URLs, profile secrets, direct edits and audit deletion are denied');
SELECT pg_temp.check_scale(public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 1, '42000000-0000-4000-8000-000000000001'), 'Manager leases an unapproved counter for diagnostics');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000002', true);
SELECT pg_temp.check_scale((SELECT count(*) = 1 FROM public.scale_counters), 'Cashier reads own-business counter configuration');
SELECT pg_temp.check_scale((SELECT count(*) = 0 FROM public.scale_counter_audit), 'Cashier cannot read manager audit history');
SELECT pg_temp.check_scale(NOT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 1, '42000000-0000-4000-8000-000000000002'), 'Cashier cannot lease an unapproved counter');
DO $$ BEGIN
  BEGIN PERFORM public.save_scale_counter((SELECT details FROM scale_fixture)); RAISE EXCEPTION 'Cashier configuration accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.check_scale_installation((SELECT (counter->>'id')::UUID FROM scale_fixture), 1, '{}'); RAISE EXCEPTION 'Cashier approval accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM * FROM public.scale_counter_leases; RAISE EXCEPTION 'Lease tokens exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Cashier cannot configure, approve or read lease tokens');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000003', true);
SELECT pg_temp.check_scale(NOT EXISTS(SELECT FROM public.scale_counters), 'Another butchery cannot read counter profiles');
DO $$ BEGIN
  BEGIN PERFORM public.save_scale_counter((SELECT details FROM scale_fixture), (SELECT (counter->>'id')::UUID FROM scale_fixture), 1); RAISE EXCEPTION 'Cross-tenant edit accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 1, '42000000-0000-4000-8000-000000000003'); RAISE EXCEPTION 'Cross-tenant lease accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Cross-business edits and leases are denied');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  BEGIN PERFORM public.check_scale_installation((SELECT (counter->>'id')::UUID FROM scale_fixture), 1, (SELECT installation || jsonb_build_object('measuredKg',2) FROM scale_fixture)); RAISE EXCEPTION 'Wrong reference accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'Wrong reference accepted' THEN RAISE; END IF; END;
END; $$;
UPDATE scale_fixture SET counter = public.check_scale_installation((counter->>'id')::UUID, 1, installation);
SELECT pg_temp.check_scale((SELECT counter->>'verified_at' IS NOT NULL AND (counter->>'version')::INTEGER = 2 FROM scale_fixture), 'Passing installation check records approval and advances revision');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000002', true);
SELECT pg_temp.check_scale(public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000002'), 'Cashier can acquire an approved counter');
SELECT pg_temp.check_scale(public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000002'), 'Current lease holder can renew');
SELECT pg_temp.check_scale(NOT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000004'), 'A second browser cannot acquire the active counter');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000004', true);
SELECT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000004', true);
SELECT pg_temp.check_scale(NOT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000004'), 'Another cashier cannot release or take over the active lease');
RESET ROLE;
UPDATE public.scale_counter_leases SET expires_at = now() - interval '1 second';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_scale(public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000004'), 'Expired counter leases can be recovered');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000001', true);
UPDATE scale_fixture SET counter = public.save_scale_counter(details, (counter->>'id')::UUID, 2);
SELECT pg_temp.check_scale((SELECT counter->'verified_at' = 'null'::JSONB AND (counter->>'version')::INTEGER = 3 FROM scale_fixture), 'Settings changes clear approval and advance revision');
SELECT pg_temp.check_scale(NOT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 2, '42000000-0000-4000-8000-000000000004'), 'Old configuration cannot renew authorisation');
DO $$ BEGIN
  BEGIN PERFORM public.save_scale_counter((SELECT details FROM scale_fixture), (SELECT (counter->>'id')::UUID FROM scale_fixture), 2); RAISE EXCEPTION 'Stale revision accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Optimistic concurrency rejects stale manager edits');
UPDATE scale_fixture SET counter = public.save_scale_counter(details || jsonb_build_object('enabled',false), (counter->>'id')::UUID, 3);
SELECT pg_temp.check_scale(NOT public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 4, '42000000-0000-4000-8000-000000000001'), 'Even managers cannot connect a disabled counter');
RESET ROLE;
UPDATE public.businesses SET status = 'suspended' WHERE id = '22000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_scale(NOT EXISTS(SELECT FROM public.scale_counters), 'Suspended businesses lose counter-profile access');
DO $$ BEGIN
  BEGIN PERFORM public.lease_scale_counter((SELECT (counter->>'id')::UUID FROM scale_fixture), 4, '42000000-0000-4000-8000-000000000001'); RAISE EXCEPTION 'Suspended lease accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Suspended businesses cannot renew a counter lease');
RESET ROLE;
UPDATE public.businesses SET status = 'active' WHERE id = '22000000-0000-4000-8000-000000000001';
UPDATE public.users SET active = false WHERE id = '12000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_scale(NOT EXISTS(SELECT FROM public.scale_counters), 'Inactive users lose counter-profile access');
SELECT set_config('request.jwt.claim.sub', '12000000-0000-4000-8000-000000000005', true);
DO $$ BEGIN
  BEGIN PERFORM public.save_scale_counter((SELECT details FROM scale_fixture)); RAISE EXCEPTION 'Retail configuration accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Other business types cannot create butchery counter configurations');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
SELECT pg_temp.check_scale(NOT EXISTS(SELECT FROM public.scale_counters) AND NOT EXISTS(SELECT FROM public.scale_counter_audit), 'Platform owner has no tenant hardware data access');
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN PERFORM * FROM public.scale_counters; RAISE EXCEPTION 'Anonymous read accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.save_scale_counter('{}'); RAISE EXCEPTION 'Anonymous RPC accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
SELECT pg_temp.check_scale(true, 'Anonymous users cannot read counters or invoke configuration RPCs');
RESET ROLE;
ROLLBACK;
