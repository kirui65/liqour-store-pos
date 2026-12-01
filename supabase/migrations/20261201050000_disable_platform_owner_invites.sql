-- Enforce the single root platform-owner account at the database boundary.
BEGIN;

UPDATE public.users
   SET active = false,
       is_platform_owner = false
 WHERE is_platform_owner = true
   AND COALESCE(lower(email), '') <> 'pkor2003@gmail.com';

CREATE OR REPLACE FUNCTION public.enforce_root_platform_owner_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.is_platform_owner = true
       AND COALESCE(lower(NEW.email), '') <> 'pkor2003@gmail.com' THEN
        RAISE EXCEPTION 'Only pkor2003@gmail.com may be a platform owner.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_root_platform_owner_only ON public.users;
CREATE TRIGGER enforce_root_platform_owner_only
BEFORE INSERT OR UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.enforce_root_platform_owner_only();

REVOKE ALL ON FUNCTION public.enforce_root_platform_owner_only() FROM PUBLIC, anon, authenticated;

COMMIT;
