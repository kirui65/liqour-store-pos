BEGIN;

CREATE FUNCTION pg_temp.check_reset(p_ok BOOLEAN, p_label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END;
$$;

INSERT INTO public.password_reset_challenges(id, user_id, code_hash, expires_at)
SELECT ('90000000-0000-4000-8000-' || lpad(challenge_number::text, 12, '0'))::uuid,
       '00000000-0000-4000-8000-000000000001',
       'test-code-hash',
       CASE WHEN challenge_number = 3 THEN now() - interval '1 second' ELSE now() + interval '10 minutes' END
FROM generate_series(1, 4) challenge_number;

SELECT pg_temp.check_reset(
  NOT has_table_privilege('anon', 'public.password_reset_challenges', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.password_reset_challenges', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.password_reset_challenges', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.password_reset_challenges', 'UPDATE')
  AND NOT has_function_privilege('anon', 'public.consume_password_reset_challenge(uuid,uuid,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.consume_password_reset_challenge(uuid,uuid,text)', 'EXECUTE'),
  'Reset codes and verification are inaccessible to browser database roles'
);

SET LOCAL ROLE service_role;
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'wrong-hash'
) = false, 'A wrong reset code is rejected');
SELECT pg_temp.check_reset(
  (SELECT attempts = 1 AND consumed_at IS NULL FROM public.password_reset_challenges WHERE id = '90000000-0000-4000-8000-000000000001'),
  'A failed verification consumes one attempt'
);
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'test-code-hash'
) = true, 'A correct unexpired reset code is accepted');
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'test-code-hash'
) = false, 'A consumed reset code cannot be reused');

DO $$
BEGIN
  FOR attempt_number IN 1..5 LOOP
    PERFORM public.consume_password_reset_challenge(
      '90000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'wrong-hash'
    );
  END LOOP;
END;
$$;
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'test-code-hash'
) = false AND (SELECT attempts = 5 FROM public.password_reset_challenges WHERE id = '90000000-0000-4000-8000-000000000002'),
  'Five wrong attempts lock the code even when the next code is correct'
);
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'test-code-hash'
) = false, 'Expired reset codes are rejected');
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', 'test-code-hash'
) = false AND (SELECT attempts = 0 FROM public.password_reset_challenges WHERE id = '90000000-0000-4000-8000-000000000004'),
  'A reset code is bound to its original account'
);
SELECT pg_temp.check_reset(public.consume_password_reset_challenge(
  '90000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'test-code-hash'
) = false, 'Unknown challenges are rejected');

SELECT pg_temp.check_reset(public.consume_platform_owner_login_otp_limit('password-reset:reset-check@example.com'), 'The first password reset email is allowed');
SELECT pg_temp.check_reset(NOT public.consume_platform_owner_login_otp_limit('password-reset:reset-check@example.com'), 'Immediate password reset resends are throttled');
SELECT pg_temp.check_reset(public.consume_platform_owner_login_otp_limit('reset-check@example.com'), 'Password reset delivery limits do not block sign-in verification');

RESET ROLE;
ROLLBACK;
