BEGIN;

-- Lipwa credentials are encrypted by Edge Functions and are never selectable by
-- browser clients. One connection is used for platform billing; every business
-- can have its own key and receiving channel.
CREATE TABLE IF NOT EXISTS public.lipwa_connections (
  connection_id TEXT PRIMARY KEY,
  business_id UUID UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  api_key_ciphertext TEXT NOT NULL,
  api_key_iv TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  updated_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT lipwa_connections_scope_check CHECK (
    (connection_id = 'platform' AND business_id IS NULL)
    OR (connection_id <> 'platform' AND business_id IS NOT NULL)
  )
);

ALTER TABLE public.lipwa_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lipwa_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.lipwa_connections TO service_role;

CREATE TABLE IF NOT EXISTS public.lipwa_payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  connection_id TEXT NOT NULL REFERENCES public.lipwa_connections(connection_id) ON DELETE RESTRICT,
  payment_kind TEXT NOT NULL CHECK (payment_kind IN ('pos', 'billing')),
  fee_type TEXT CHECK (fee_type IN ('onboarding', 'monthly')),
  amount_kes INTEGER NOT NULL CHECK (amount_kes > 0),
  phone_number TEXT NOT NULL,
  api_ref TEXT NOT NULL UNIQUE,
  merchant_request_id TEXT,
  checkout_request_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  mpesa_receipt TEXT,
  initiated_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  CONSTRAINT lipwa_attempt_kind_fee_check CHECK (
    (payment_kind = 'pos' AND fee_type IS NULL)
    OR (payment_kind = 'billing' AND fee_type IS NOT NULL
      AND ((fee_type = 'onboarding' AND amount_kes = 2500)
        OR (fee_type = 'monthly' AND amount_kes = 1700)))
  )
);

CREATE INDEX IF NOT EXISTS lipwa_attempts_business_created_idx
  ON public.lipwa_payment_attempts(business_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS lipwa_attempts_one_pending_billing_fee_idx
  ON public.lipwa_payment_attempts(business_id, fee_type)
  WHERE payment_kind = 'billing' AND status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS lipwa_attempts_one_pending_pos_per_cashier_idx
  ON public.lipwa_payment_attempts(business_id, initiated_by)
  WHERE payment_kind = 'pos' AND status = 'pending';

ALTER TABLE public.lipwa_payment_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lipwa_payment_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.lipwa_payment_attempts TO service_role;

ALTER TABLE public.business_billing_payments
  ADD COLUMN IF NOT EXISTS lipwa_payment_attempt_id UUID UNIQUE
    REFERENCES public.lipwa_payment_attempts(id) ON DELETE RESTRICT;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS lipwa_payment_attempt_id UUID UNIQUE
    REFERENCES public.lipwa_payment_attempts(id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.complete_lipwa_payment(
  p_attempt_id UUID,
  p_provider_status TEXT,
  p_amount_kes INTEGER DEFAULT NULL,
  p_mpesa_receipt TEXT DEFAULT NULL,
  p_checkout_request_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_attempt public.lipwa_payment_attempts%ROWTYPE;
  v_status TEXT := lower(COALESCE(p_provider_status, ''));
  v_receipt TEXT := upper(btrim(COALESCE(p_mpesa_receipt, '')));
BEGIN
  SELECT * INTO v_attempt
    FROM public.lipwa_payment_attempts
   WHERE id = p_attempt_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lipwa payment attempt not found';
  END IF;

  IF v_attempt.status = 'succeeded' THEN
    RETURN jsonb_build_object('status', 'succeeded', 'already_completed', true);
  END IF;

  IF v_status IN ('payment.failed', 'failed', 'payment.cancelled', 'cancelled', 'payment.timeout', 'timeout') THEN
    UPDATE public.lipwa_payment_attempts
       SET status = 'failed',
           checkout_request_id = COALESCE(NULLIF(p_checkout_request_id, ''), checkout_request_id)
     WHERE id = p_attempt_id;
    RETURN jsonb_build_object('status', 'failed');
  END IF;

  IF v_status NOT IN ('payment.success', 'success', 'completed') THEN
    RETURN jsonb_build_object('status', 'pending');
  END IF;
  IF p_amount_kes IS DISTINCT FROM v_attempt.amount_kes THEN
    RAISE EXCEPTION 'Lipwa confirmed an amount that does not match the payment request';
  END IF;
  IF v_receipt !~ '^[A-Z0-9]{6,20}$' THEN
    RAISE EXCEPTION 'Lipwa did not return a valid M-Pesa receipt';
  END IF;

  UPDATE public.lipwa_payment_attempts
     SET status = 'succeeded',
         mpesa_receipt = v_receipt,
         checkout_request_id = COALESCE(NULLIF(p_checkout_request_id, ''), checkout_request_id),
         completed_at = now()
   WHERE id = p_attempt_id;

  IF v_attempt.payment_kind = 'billing' THEN
    PERFORM public.record_business_payment(
      v_attempt.business_id,
      v_attempt.fee_type,
      v_receipt,
      v_attempt.initiated_by,
      'Lipwa STK payment'
    );
    UPDATE public.business_billing_payments
       SET lipwa_payment_attempt_id = p_attempt_id
     WHERE mpesa_receipt = v_receipt;
  END IF;

  RETURN jsonb_build_object(
    'status', 'succeeded',
    'payment_kind', v_attempt.payment_kind,
    'business_id', v_attempt.business_id,
    'mpesa_receipt', v_receipt
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_lipwa_payment(UUID, TEXT, INTEGER, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_lipwa_payment(UUID, TEXT, INTEGER, TEXT, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.consume_lipwa_pos_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_attempt public.lipwa_payment_attempts%ROWTYPE;
BEGIN
  IF NEW.payment_method <> 'mpesa' OR NEW.status <> 'completed' THEN
    IF NEW.lipwa_payment_attempt_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only completed M-Pesa sales may use a Lipwa payment';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.lipwa_payment_attempt_id IS NULL THEN
    RAISE EXCEPTION 'Confirm the M-Pesa payment through Lipwa before saving the sale';
  END IF;

  SELECT * INTO v_attempt
    FROM public.lipwa_payment_attempts
   WHERE id = NEW.lipwa_payment_attempt_id
   FOR UPDATE;

  IF NOT FOUND
     OR v_attempt.payment_kind <> 'pos'
     OR v_attempt.status <> 'succeeded'
     OR v_attempt.business_id IS DISTINCT FROM NEW.business_id
     OR v_attempt.initiated_by IS DISTINCT FROM auth.uid()
     OR v_attempt.amount_kes <> round(NEW.total)::INTEGER
     OR v_attempt.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This Lipwa payment cannot be used for this sale';
  END IF;

  UPDATE public.lipwa_payment_attempts
     SET consumed_at = now()
   WHERE id = NEW.lipwa_payment_attempt_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_lipwa_pos_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS consume_lipwa_pos_payment ON public.sales;
CREATE TRIGGER consume_lipwa_pos_payment
  AFTER INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.consume_lipwa_pos_payment();

CREATE OR REPLACE FUNCTION public.prevent_lipwa_sale_payment_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.payment_method = 'mpesa'
     AND NEW.status = 'completed'
     AND OLD.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'M-Pesa draft sales cannot be completed without a new Lipwa-confirmed payment';
  END IF;
  IF NEW.payment_method = 'mpesa' AND OLD.payment_method IS DISTINCT FROM 'mpesa' THEN
    RAISE EXCEPTION 'M-Pesa sale payments must be confirmed through Lipwa when the sale is created';
  END IF;
  IF NEW.lipwa_payment_attempt_id IS DISTINCT FROM OLD.lipwa_payment_attempt_id THEN
    RAISE EXCEPTION 'A sale payment reference cannot be changed after creation';
  END IF;
  IF OLD.payment_method = 'mpesa' AND NEW.payment_method IS DISTINCT FROM 'mpesa' THEN
    RAISE EXCEPTION 'A confirmed M-Pesa payment method cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_lipwa_sale_payment_changes() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prevent_lipwa_sale_payment_changes ON public.sales;
CREATE TRIGGER prevent_lipwa_sale_payment_changes
  BEFORE UPDATE OF status, payment_method, lipwa_payment_attempt_id ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.prevent_lipwa_sale_payment_changes();

COMMIT;
