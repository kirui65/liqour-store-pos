BEGIN;

-- Keep existing M-Pesa checkout usable during rollout. Once a business has a
-- Lipwa connection, every completed M-Pesa sale must carry a confirmed attempt.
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
    IF NOT EXISTS (
      SELECT 1 FROM public.lipwa_connections
       WHERE connection_id = 'business:' || NEW.business_id::TEXT
    ) THEN
      RETURN NEW;
    END IF;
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

COMMIT;
