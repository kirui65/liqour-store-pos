-- Let a disabled user read only their own inactive marker so the client can sign out cleanly.
DROP POLICY IF EXISTS "Users can read their own profile or managers can read profiles" ON public.users;
CREATE POLICY "Users can read their own profile or managers can read profiles" ON public.users
    FOR SELECT USING (
        id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );
