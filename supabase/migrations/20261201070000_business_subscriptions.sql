BEGIN;

-- Existing businesses are grandfathered so billing never interrupts current users.
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS billing_exempt BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS onboarding_fee_paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_fee_waived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ;

UPDATE public.businesses SET billing_exempt = true;

CREATE TABLE IF NOT EXISTS public.business_billing_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  fee_type TEXT NOT NULL CHECK (fee_type IN ('onboarding', 'monthly')),
  amount_kes INTEGER NOT NULL CHECK (
    (fee_type = 'onboarding' AND amount_kes = 2500)
    OR (fee_type = 'monthly' AND amount_kes = 1700)
  ),
  mpesa_receipt TEXT NOT NULL UNIQUE,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS business_billing_payments_business_paid_idx
  ON public.business_billing_payments(business_id, paid_at DESC);

ALTER TABLE public.business_billing_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_billing_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.business_billing_payments TO authenticated;
GRANT ALL ON public.business_billing_payments TO service_role;

DROP POLICY IF EXISTS "Platform owners can read billing payments" ON public.business_billing_payments;
CREATE POLICY "Platform owners can read billing payments" ON public.business_billing_payments
  FOR SELECT USING (public.is_platform_owner());

CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS UUID
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT m.business_id
  FROM public.business_memberships m
  JOIN public.users u ON u.id = m.user_id AND u.active = true
  JOIN public.businesses b ON b.id = m.business_id
    AND b.status = 'active'
    AND (
      b.billing_exempt
      OR (
        (b.onboarding_fee_paid_at IS NOT NULL OR b.onboarding_fee_waived_at IS NOT NULL)
        AND b.subscription_expires_at > now()
      )
    )
  WHERE m.user_id = auth.uid()
    AND m.active = true
    AND NOT public.is_platform_owner()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT m.role
  FROM public.business_memberships m
  JOIN public.users u ON u.id = m.user_id AND u.active = true
  JOIN public.businesses b ON b.id = m.business_id
    AND b.status = 'active'
    AND (
      b.billing_exempt
      OR (
        (b.onboarding_fee_paid_at IS NOT NULL OR b.onboarding_fee_waived_at IS NOT NULL)
        AND b.subscription_expires_at > now()
      )
    )
  WHERE m.user_id = auth.uid()
    AND m.active = true
    AND NOT public.is_platform_owner()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_business_role(p_business_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT public.is_platform_owner()
    AND EXISTS (
      SELECT 1
      FROM public.business_memberships m
      JOIN public.users u ON u.id = m.user_id AND u.active = true
      JOIN public.businesses b ON b.id = m.business_id
        AND b.status = 'active'
        AND (
          b.billing_exempt
          OR (
            (b.onboarding_fee_paid_at IS NOT NULL OR b.onboarding_fee_waived_at IS NOT NULL)
            AND b.subscription_expires_at > now()
          )
        )
      WHERE m.user_id = auth.uid()
        AND m.business_id = p_business_id
        AND m.active = true
        AND m.role = ANY(p_roles)
    );
$$;

-- Active members may read their business's billing status after service access ends.
CREATE OR REPLACE FUNCTION public.is_active_business_member(p_business_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT public.is_platform_owner()
    AND EXISTS (
      SELECT 1
      FROM public.business_memberships m
      JOIN public.users u ON u.id = m.user_id AND u.active = true
      WHERE m.user_id = auth.uid()
        AND m.business_id = p_business_id
        AND m.active = true
    );
$$;

DROP POLICY IF EXISTS "Business members and platform owners can read businesses" ON public.businesses;
CREATE POLICY "Members and platform owners can read business billing status" ON public.businesses
  FOR SELECT USING (public.is_platform_owner() OR public.is_active_business_member(id));

REVOKE ALL ON FUNCTION public.current_business_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_business_role(UUID, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_business_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_business_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_business_role(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_business_member(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_business_payment(
  p_business_id UUID,
  p_fee_type TEXT,
  p_mpesa_receipt TEXT,
  p_recorded_by UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_business public.businesses%ROWTYPE;
  v_amount INTEGER;
  v_receipt TEXT := upper(btrim(p_mpesa_receipt));
  v_subscription_expiry TIMESTAMPTZ;
  v_result JSONB;
BEGIN
  IF p_fee_type IS NULL OR p_fee_type NOT IN ('onboarding', 'monthly') THEN
    RAISE EXCEPTION 'Choose an onboarding or monthly payment';
  END IF;
  IF v_receipt IS NULL OR v_receipt !~ '^[A-Z0-9]{6,20}$' THEN
    RAISE EXCEPTION 'Enter a valid M-Pesa receipt code';
  END IF;

  SELECT * INTO v_business
  FROM public.businesses
  WHERE id = p_business_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  IF p_fee_type = 'onboarding' THEN
    IF v_business.onboarding_fee_paid_at IS NOT NULL OR v_business.onboarding_fee_waived_at IS NOT NULL THEN
      RAISE EXCEPTION 'The onboarding fee is already settled';
    END IF;
    v_amount := 2500;
  ELSE
    IF NOT v_business.billing_exempt
      AND v_business.onboarding_fee_paid_at IS NULL
      AND v_business.onboarding_fee_waived_at IS NULL THEN
      RAISE EXCEPTION 'Record the onboarding fee before the monthly subscription';
    END IF;
    v_amount := 1700;
  END IF;

  INSERT INTO public.business_billing_payments (
    business_id, fee_type, amount_kes, mpesa_receipt, recorded_by, note
  ) VALUES (
    p_business_id, p_fee_type, v_amount, v_receipt, p_recorded_by, NULLIF(btrim(p_note), '')
  );

  IF p_fee_type = 'onboarding' THEN
    v_subscription_expiry := v_business.subscription_expires_at;
    IF v_subscription_expiry IS NULL AND EXISTS (
      SELECT 1 FROM public.business_billing_payments
      WHERE business_id = p_business_id AND fee_type = 'monthly'
    ) THEN
      v_subscription_expiry := now() + interval '1 month';
    END IF;

    UPDATE public.businesses
    SET billing_exempt = false,
        onboarding_fee_paid_at = now(),
        subscription_expires_at = v_subscription_expiry,
        updated_at = now()
    WHERE id = p_business_id;
  ELSE
    -- Paying a monthly fee on a grandfathered business waives its one-time setup fee.
    v_subscription_expiry := greatest(COALESCE(v_business.subscription_expires_at, now()), now()) + interval '1 month';

    UPDATE public.businesses
    SET billing_exempt = false,
        onboarding_fee_waived_at = CASE
          WHEN v_business.billing_exempt THEN COALESCE(v_business.onboarding_fee_waived_at, now())
          ELSE v_business.onboarding_fee_waived_at
        END,
        subscription_expires_at = v_subscription_expiry,
        updated_at = now()
    WHERE id = p_business_id;
  END IF;

  SELECT to_jsonb(b) INTO v_result
  FROM public.businesses b
  WHERE b.id = p_business_id;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.record_business_payment(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_business_payment(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

COMMIT;
