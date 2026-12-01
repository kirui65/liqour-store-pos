-- Limit visible staff profiles and memberships to each role's business scope.
BEGIN;

DROP POLICY IF EXISTS "Users can read their own business membership" ON public.business_memberships;
CREATE POLICY "Users can read permitted business memberships" ON public.business_memberships
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.is_platform_owner()
        OR (
            business_id = public.current_business_id()
            AND (
                (public.current_user_role() = 'manager' AND role IN ('admin', 'cashier'))
                OR (public.current_user_role() = 'admin' AND role = 'cashier')
            )
        )
    );

DROP POLICY IF EXISTS "Users can read own or same-business profiles" ON public.users;
CREATE POLICY "Users can read permitted staff profiles" ON public.users
    FOR SELECT USING (
        id = auth.uid()
        OR public.is_platform_owner()
        OR (
            is_platform_owner IS NOT TRUE
            AND EXISTS (
                SELECT 1
                  FROM public.business_memberships m
                 WHERE m.user_id = users.id
                   AND m.business_id = public.current_business_id()
                   AND (
                       (public.current_user_role() = 'manager' AND m.role IN ('admin', 'cashier'))
                       OR (public.current_user_role() = 'admin' AND m.role = 'cashier')
                   )
            )
        )
    );

COMMIT;
