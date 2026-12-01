-- Keep one root platform owner, remove older platform-owner auth accounts when
-- they have no audit history, and revoke any old account tied to business data.
BEGIN;

DO $$
DECLARE
    v_root_id UUID;
BEGIN
    SELECT id
      INTO v_root_id
      FROM auth.users
     WHERE lower(email) = 'pkor2003@gmail.com'
     LIMIT 1;

    IF v_root_id IS NULL THEN
        RAISE EXCEPTION 'Create the auth account for pkor2003@gmail.com before applying the platform-owner access migration.';
    END IF;

    CREATE TEMP TABLE platform_owner_cleanup_ids (
        id UUID PRIMARY KEY,
        has_restricted_history BOOLEAN NOT NULL
    ) ON COMMIT DROP;

    INSERT INTO platform_owner_cleanup_ids (id, has_restricted_history)
    SELECT u.id,
           EXISTS (SELECT 1 FROM public.cashier_shifts s WHERE s.user_id = u.id)
        OR EXISTS (SELECT 1 FROM public.shift_cash_movements m WHERE m.user_id = u.id)
        OR EXISTS (SELECT 1 FROM public.stock_incidents i WHERE i.reported_by = u.id)
        OR EXISTS (SELECT 1 FROM public.business_documents d WHERE d.created_by = u.id)
        OR EXISTS (SELECT 1 FROM public.spotchecks s WHERE s.cashier_id = u.id)
        OR EXISTS (SELECT 1 FROM public.spotcheck_reset_history h WHERE h.reset_by = u.id)
      FROM public.users u
     WHERE u.is_platform_owner = true AND u.id <> v_root_id;

    DELETE FROM public.business_memberships
     WHERE user_id IN (SELECT id FROM platform_owner_cleanup_ids);

    UPDATE public.users u
       SET active = false,
           is_platform_owner = false
      FROM platform_owner_cleanup_ids c
     WHERE c.id = u.id AND c.has_restricted_history = true;

    DELETE FROM auth.users
     WHERE id IN (
        SELECT id FROM platform_owner_cleanup_ids WHERE has_restricted_history = false
     );

    INSERT INTO public.users (id, username, name, email, phone, role, permissions, active, is_platform_owner)
    SELECT id,
           'pkor2003_owner_' || left(replace(id::text, '-', ''), 8),
           COALESCE(NULLIF(raw_user_meta_data ->> 'name', ''), 'Platform Owner'),
           lower(email),
           NULL,
           'admin',
           '{}',
           true,
           true
      FROM auth.users
     WHERE id = v_root_id
    ON CONFLICT (id) DO UPDATE
        SET email = EXCLUDED.email,
            role = 'admin',
            active = true,
            is_platform_owner = true;

    UPDATE public.business_memberships
       SET active = false
     WHERE user_id = v_root_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_root_platform_owner_email_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF lower(OLD.email) = 'pkor2003@gmail.com'
       AND lower(NEW.email) IS DISTINCT FROM 'pkor2003@gmail.com' THEN
        RAISE EXCEPTION 'The root platform owner email cannot be changed.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_root_platform_owner_email_change ON auth.users;
CREATE TRIGGER prevent_root_platform_owner_email_change
BEFORE UPDATE OF email ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.prevent_root_platform_owner_email_change();
REVOKE ALL ON FUNCTION public.prevent_root_platform_owner_email_change() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.platform_owner_otp_rate_limits (
    email TEXT PRIMARY KEY,
    window_started_at TIMESTAMPTZ NOT NULL,
    last_sent_at TIMESTAMPTZ NOT NULL,
    request_count INTEGER NOT NULL CHECK (request_count BETWEEN 1 AND 5)
);

ALTER TABLE public.platform_owner_otp_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_owner_otp_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_owner_otp_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_platform_owner_login_otp_limit(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_email TEXT := lower(btrim(p_email));
    v_limit public.platform_owner_otp_rate_limits%ROWTYPE;
    v_inserted INTEGER;
BEGIN
    INSERT INTO public.platform_owner_otp_rate_limits (email, window_started_at, last_sent_at, request_count)
    VALUES (v_email, now(), now(), 1)
    ON CONFLICT (email) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted = 1 THEN
        RETURN true;
    END IF;

    SELECT *
      INTO v_limit
      FROM public.platform_owner_otp_rate_limits
     WHERE email = v_email
     FOR UPDATE;

    IF v_limit.last_sent_at > now() - interval '1 minute' THEN
        RETURN false;
    END IF;

    IF v_limit.window_started_at <= now() - interval '1 hour' THEN
        UPDATE public.platform_owner_otp_rate_limits
           SET window_started_at = now(), last_sent_at = now(), request_count = 1
         WHERE email = v_email;
        RETURN true;
    END IF;

    IF v_limit.request_count >= 5 THEN
        RETURN false;
    END IF;

    UPDATE public.platform_owner_otp_rate_limits
       SET last_sent_at = now(), request_count = request_count + 1
     WHERE email = v_email;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_platform_owner_login_otp_limit(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_platform_owner_login_otp_limit(TEXT) TO service_role;

COMMIT;
