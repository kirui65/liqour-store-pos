-- Preserve cashier-to-cashier privacy while allowing privileged oversight.
DROP POLICY IF EXISTS "Users can read their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can insert their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can update their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can delete their own sales tabs" ON public.sales_tabs;

CREATE POLICY "Users can read their own sales tabs" ON public.sales_tabs
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

CREATE POLICY "Users can insert their own sales tabs" ON public.sales_tabs
    FOR INSERT WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update their own sales tabs" ON public.sales_tabs
    FOR UPDATE
    USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    )
    WITH CHECK (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );

CREATE POLICY "Users can delete their own sales tabs" ON public.sales_tabs
    FOR DELETE USING (
        user_id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager')
    );
