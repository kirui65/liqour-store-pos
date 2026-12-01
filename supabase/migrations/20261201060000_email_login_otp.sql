CREATE TABLE IF NOT EXISTS public.login_otp_challenges (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_otp_challenges_user_id_idx
  ON public.login_otp_challenges(user_id, created_at DESC);

ALTER TABLE public.login_otp_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_otp_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.login_otp_challenges TO service_role;

CREATE OR REPLACE FUNCTION public.verify_login_otp_challenge(
  p_challenge_id UUID,
  p_user_id UUID,
  p_code_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_challenge public.login_otp_challenges%ROWTYPE;
  v_valid BOOLEAN;
BEGIN
  SELECT * INTO v_challenge
  FROM public.login_otp_challenges
  WHERE id = p_challenge_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_challenge.verified_at IS NOT NULL
    OR v_challenge.expires_at <= now()
    OR v_challenge.attempts >= 5 THEN
    RETURN FALSE;
  END IF;

  v_valid := v_challenge.code_hash = p_code_hash;
  UPDATE public.login_otp_challenges
  SET attempts = attempts + 1,
      verified_at = CASE WHEN v_valid THEN now() ELSE NULL END
  WHERE id = p_challenge_id;

  RETURN v_valid;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_login_otp_challenge(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_login_otp_challenge(UUID, UUID, TEXT) TO service_role;
