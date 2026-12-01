-- Platform ownership is global and must never grant an implicit business POS role.
BEGIN;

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
      JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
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
      JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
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
          JOIN public.businesses b ON b.id = m.business_id AND b.status = 'active'
         WHERE m.user_id = auth.uid()
           AND m.business_id = p_business_id
           AND m.active = true
           AND m.role = ANY(p_roles)
    );
$$;

CREATE OR REPLACE FUNCTION public.deactivate_platform_owner_memberships()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.is_platform_owner THEN
        UPDATE public.business_memberships
           SET active = false, updated_at = now()
         WHERE user_id = NEW.id AND active = true;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_deactivate_platform_owner_memberships ON public.users;
CREATE TRIGGER users_deactivate_platform_owner_memberships
AFTER UPDATE OF is_platform_owner ON public.users
FOR EACH ROW
WHEN (NEW.is_platform_owner = true)
EXECUTE FUNCTION public.deactivate_platform_owner_memberships();

CREATE OR REPLACE FUNCTION public.prevent_platform_owner_business_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.active AND EXISTS (
        SELECT 1 FROM public.users
         WHERE id = NEW.user_id AND is_platform_owner = true
    ) THEN
        RAISE EXCEPTION 'Platform owners cannot hold active business memberships.';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS memberships_reject_platform_owner ON public.business_memberships;
CREATE TRIGGER memberships_reject_platform_owner
BEFORE INSERT OR UPDATE OF user_id, active ON public.business_memberships
FOR EACH ROW
EXECUTE FUNCTION public.prevent_platform_owner_business_membership();

-- Convert already-designated platform owners to a global account with no live POS membership.
UPDATE public.business_memberships m
   SET active = false, updated_at = now()
  FROM public.users u
 WHERE u.id = m.user_id
   AND u.is_platform_owner = true
   AND m.active = true;

REVOKE ALL ON FUNCTION public.deactivate_platform_owner_memberships() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_platform_owner_business_membership() FROM PUBLIC, anon, authenticated;

COMMIT;
