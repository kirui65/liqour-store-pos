BEGIN;

CREATE FUNCTION pg_temp.check_workflow(p_ok BOOLEAN, p_label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END;
$$;

INSERT INTO auth.users(id, email, raw_user_meta_data)
SELECT ('11000000-0000-4000-8000-' || lpad(staff_number::TEXT, 12, '0'))::UUID,
       'workflow-' || staff_number || '@example.invalid',
       jsonb_build_object('username', 'workflow_' || staff_number, 'name', 'Workflow ' || staff_number)
FROM generate_series(1, 3) staff_number;
UPDATE public.users SET active = true, role = CASE WHEN id = '11000000-0000-4000-8000-000000000002' THEN 'cashier' ELSE 'manager' END
WHERE id::TEXT LIKE '11000000-%';
INSERT INTO public.businesses(id, name, slug, business_type, billing_exempt) VALUES
  ('21000000-0000-4000-8000-000000000001', 'Workflow Cosmetics', 'workflow-cosmetics', 'cosmetics', true),
  ('21000000-0000-4000-8000-000000000002', 'Workflow Veterinary', 'workflow-veterinary', 'veterinary', true);
INSERT INTO public.business_memberships(business_id, user_id, role)
SELECT CASE WHEN id = '11000000-0000-4000-8000-000000000003' THEN '21000000-0000-4000-8000-000000000002' ELSE '21000000-0000-4000-8000-000000000001' END::UUID, id, role
FROM public.users WHERE id::TEXT LIKE '11000000-%';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
CREATE TEMP TABLE workflow_product AS SELECT public.save_product(
  '{"name":"Workflow shade","sku":"WF-SHADE","category":"Makeup","price":300,"cost":100,"stock":24,"age_restricted":false,"business_details":{"shade":"Ruby Red","skinType":"Dry"}}'::JSONB
) AS id;
SELECT pg_temp.check_workflow((SELECT business_details = '{"shade":"Ruby Red","skinType":"Dry"}'::JSONB FROM public.products WHERE id = (SELECT id FROM workflow_product)), 'Business-specific product attributes persist through the catalog RPC');
SELECT public.save_product('{"price":350}'::JSONB, (SELECT id FROM workflow_product));
SELECT pg_temp.check_workflow((SELECT price = 350 AND business_details->>'shade' = 'Ruby Red' FROM public.products WHERE id = (SELECT id FROM workflow_product)), 'Partial price updates preserve business-specific details');

DO $$
BEGIN
  BEGIN
    PERFORM public.save_product('{"price":999,"business_details":[]}'::JSONB, (SELECT id FROM workflow_product));
    RAISE EXCEPTION 'Invalid details were accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;
SELECT pg_temp.check_workflow((SELECT price = 350 AND business_details->>'shade' = 'Ruby Red' FROM public.products WHERE id = (SELECT id FROM workflow_product)), 'Invalid attribute data rolls back the complete product update');

SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.save_product('{"business_details":{"shade":"Forged"}}'::JSONB, (SELECT id FROM workflow_product));
    RAISE EXCEPTION 'Cashier catalog edit was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
SELECT pg_temp.check_workflow((SELECT business_details->>'shade' = 'Ruby Red' FROM public.products WHERE id = (SELECT id FROM workflow_product)), 'Cashiers can read but cannot modify product attributes');

SELECT set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
SELECT pg_temp.check_workflow(NOT EXISTS(SELECT 1 FROM public.products WHERE sku = 'WF-SHADE'), 'Another business cannot read the product attributes');
SELECT public.save_product(
  '{"name":"Workflow feed","sku":"WF-FEED","category":"Animal Feed","price":500,"business_details":{"animalSpecies":"Cattle, Poultry","registrationNumber":"REG-123","storage":"Dry storage"}}'::JSONB
);
SELECT pg_temp.check_workflow((SELECT business_details->>'animalSpecies' = 'Cattle, Poultry' AND business_details->>'registrationNumber' = 'REG-123' FROM public.products WHERE sku = 'WF-FEED'), 'Veterinary attributes are stored within the correct business');

RESET ROLE;
ROLLBACK;
