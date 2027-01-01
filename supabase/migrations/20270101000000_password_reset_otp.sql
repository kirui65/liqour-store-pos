CREATE TABLE public.password_reset_challenges (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX password_reset_challenges_user_id_idx
  ON public.password_reset_challenges(user_id);

ALTER TABLE public.password_reset_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.password_reset_challenges TO service_role;

CREATE FUNCTION public.consume_password_reset_challenge(
  p_challenge_id UUID,
  p_user_id UUID,
  p_code_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_challenge public.password_reset_challenges%ROWTYPE;
  v_valid BOOLEAN;
BEGIN
  SELECT * INTO v_challenge
  FROM public.password_reset_challenges
  WHERE id = p_challenge_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_challenge.consumed_at IS NOT NULL
    OR v_challenge.expires_at <= now()
    OR v_challenge.attempts >= 5 THEN
    RETURN FALSE;
  END IF;

  v_valid := v_challenge.code_hash = p_code_hash;
  UPDATE public.password_reset_challenges
  SET attempts = attempts + 1,
      consumed_at = CASE WHEN v_valid THEN now() ELSE NULL END
  WHERE id = p_challenge_id;

  RETURN v_valid;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_password_reset_challenge(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_password_reset_challenge(UUID, UUID, TEXT) TO service_role;
