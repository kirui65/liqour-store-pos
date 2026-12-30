BEGIN;

ALTER TABLE public.business_billing_payments
  ALTER COLUMN mpesa_receipt DROP NOT NULL,
  ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'mpesa'
    CHECK (payment_method IN ('mpesa', 'cash', 'bank', 'other')),
  ADD COLUMN payment_reference TEXT,
  ADD COLUMN manual_request_id UUID,
  ADD COLUMN manual_fee_type TEXT CHECK (manual_fee_type IN ('onboarding', 'monthly', 'onboarding_and_monthly')),
  ADD CONSTRAINT billing_payment_audit_check CHECK (
    (manual_request_id IS NULL AND manual_fee_type IS NULL AND mpesa_receipt IS NOT NULL AND payment_method = 'mpesa')
    OR (manual_request_id IS NOT NULL AND manual_fee_type IS NOT NULL
      AND (payment_method = 'cash' OR NULLIF(btrim(payment_reference), '') IS NOT NULL))
  );

CREATE UNIQUE INDEX billing_manual_request_fee_idx
  ON public.business_billing_payments(manual_request_id, fee_type)
  WHERE manual_request_id IS NOT NULL;
CREATE UNIQUE INDEX billing_manual_reference_fee_idx
  ON public.business_billing_payments(payment_method, upper(btrim(payment_reference)), fee_type)
  WHERE payment_reference IS NOT NULL;
CREATE UNIQUE INDEX billing_mpesa_reference_fee_idx
  ON public.business_billing_payments((COALESCE(mpesa_receipt, upper(btrim(payment_reference)))), fee_type)
  WHERE payment_method = 'mpesa';

CREATE OR REPLACE FUNCTION public.record_manual_business_payment(
  p_business_id UUID,
  p_fee_type TEXT,
  p_payment_method TEXT,
  p_payment_reference TEXT,
  p_note TEXT,
  p_request_id UUID,
  p_recorded_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_business public.businesses%ROWTYPE;
  v_previous public.business_billing_payments%ROWTYPE;
  v_reference TEXT := NULLIF(upper(btrim(p_payment_reference)), '');
  v_note TEXT := NULLIF(btrim(p_note), '');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users WHERE id = p_recorded_by AND active = true AND is_platform_owner = true
  ) THEN
    RAISE EXCEPTION 'Only an active platform owner can record business payments' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL OR p_business_id IS NULL THEN
    RAISE EXCEPTION 'A business and payment request are required';
  END IF;
  IF p_fee_type IS NULL OR p_fee_type NOT IN ('onboarding', 'monthly', 'onboarding_and_monthly') THEN
    RAISE EXCEPTION 'Choose an onboarding or monthly payment';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'bank', 'mpesa', 'other') THEN
    RAISE EXCEPTION 'Choose a valid payment method';
  END IF;
  IF (p_payment_method <> 'cash' AND v_reference IS NULL) OR length(v_reference) > 100 THEN
    RAISE EXCEPTION 'Enter a valid payment reference of at most 100 characters';
  END IF;
  IF length(v_note) > 500 OR (p_payment_method = 'other' AND v_note IS NULL) THEN
    RAISE EXCEPTION 'Describe the payment method in a note of at most 500 characters';
  END IF;
  IF p_payment_method = 'mpesa' AND v_reference !~ '^[A-Z0-9]{6,20}$' THEN
    RAISE EXCEPTION 'Enter a valid M-Pesa receipt code';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::TEXT, 0));
  SELECT * INTO v_previous FROM public.business_billing_payments WHERE manual_request_id = p_request_id LIMIT 1;
  IF FOUND THEN
    IF v_previous.business_id IS DISTINCT FROM p_business_id
       OR v_previous.manual_fee_type IS DISTINCT FROM p_fee_type
       OR v_previous.payment_method IS DISTINCT FROM p_payment_method
       OR v_previous.payment_reference IS DISTINCT FROM v_reference
       OR v_previous.note IS DISTINCT FROM v_note
       OR v_previous.recorded_by IS DISTINCT FROM p_recorded_by THEN
      RAISE EXCEPTION 'This payment request was already used with different details';
    END IF;
    RETURN (SELECT to_jsonb(b) FROM public.businesses b WHERE id = p_business_id);
  END IF;

  SELECT * INTO v_business FROM public.businesses WHERE id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Business not found'; END IF;
  IF p_fee_type IN ('onboarding', 'onboarding_and_monthly') AND (
    v_business.billing_exempt OR v_business.onboarding_fee_paid_at IS NOT NULL OR v_business.onboarding_fee_waived_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'The onboarding fee is already settled';
  END IF;
  IF p_fee_type = 'monthly' AND NOT v_business.billing_exempt
     AND v_business.onboarding_fee_paid_at IS NULL AND v_business.onboarding_fee_waived_at IS NULL THEN
    RAISE EXCEPTION 'Record the onboarding fee before the monthly subscription';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.lipwa_payment_attempts WHERE business_id = p_business_id
      AND payment_kind = 'billing' AND status = 'pending'
      AND (p_fee_type = 'onboarding_and_monthly' OR fee_type = p_fee_type)
  ) THEN
    RAISE EXCEPTION 'An STK payment is still pending for this fee; resolve it before recording another payment';
  END IF;
  IF v_reference IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.business_billing_payments
    WHERE (payment_method = p_payment_method AND upper(btrim(payment_reference)) = v_reference
      OR p_payment_method = 'mpesa' AND mpesa_receipt = v_reference)
      AND (p_fee_type = 'onboarding_and_monthly' OR fee_type = p_fee_type)
  ) THEN
    RAISE EXCEPTION 'This payment reference is already recorded for this fee';
  END IF;

  INSERT INTO public.business_billing_payments (
    business_id, fee_type, amount_kes, payment_method, payment_reference, manual_request_id, manual_fee_type, recorded_by, note
  )
  SELECT p_business_id, fee_type, amount_kes, p_payment_method, v_reference, p_request_id, p_fee_type, p_recorded_by, v_note
    FROM (VALUES ('onboarding', 2500), ('monthly', 1700)) AS fees(fee_type, amount_kes)
   WHERE p_fee_type = 'onboarding_and_monthly' OR fee_type = p_fee_type;

  UPDATE public.businesses
     SET billing_exempt = false,
         onboarding_fee_paid_at = CASE WHEN p_fee_type IN ('onboarding', 'onboarding_and_monthly')
           THEN now() ELSE onboarding_fee_paid_at END,
         onboarding_fee_waived_at = CASE WHEN v_business.billing_exempt
           THEN COALESCE(onboarding_fee_waived_at, now()) ELSE onboarding_fee_waived_at END,
         subscription_expires_at = CASE WHEN p_fee_type IN ('monthly', 'onboarding_and_monthly')
           THEN greatest(COALESCE(subscription_expires_at, now()), now()) + interval '1 month'
           ELSE subscription_expires_at END,
         updated_at = now()
   WHERE id = p_business_id;
  RETURN (SELECT to_jsonb(b) FROM public.businesses b WHERE id = p_business_id);
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_business_payment(UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_manual_business_payment(UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.snapshot_sale_product_costs()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_set(item.value, '{product}',
    (item.value->'product') || jsonb_build_object('cost', COALESCE(product.cost, 0),
      'isWeightBased', COALESCE(product.is_weight_based, false))) ORDER BY item.position), '[]'::JSONB)
    INTO NEW.items
    FROM jsonb_array_elements(COALESCE(NEW.items, '[]'::JSONB)) WITH ORDINALITY AS item(value, position)
    JOIN public.products product ON product.id = (item.value #>> '{product,id}')::UUID
      AND product.business_id = NEW.business_id;
  SELECT COALESCE(jsonb_agg(jsonb_set(item.value, '{product}',
    (item.value->'product') || jsonb_build_object('cost', COALESCE(product.cost, 0),
      'isWeightBased', COALESCE(product.is_weight_based, false))) ORDER BY item.position), '[]'::JSONB)
    INTO NEW.free_gifts
    FROM jsonb_array_elements(COALESCE(NEW.free_gifts, '[]'::JSONB)) WITH ORDINALITY AS item(value, position)
    JOIN public.products product ON product.id = (item.value #>> '{product,id}')::UUID
      AND product.business_id = NEW.business_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.snapshot_sale_product_costs() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_snapshot_sale_product_costs BEFORE INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_sale_product_costs();

COMMIT;
