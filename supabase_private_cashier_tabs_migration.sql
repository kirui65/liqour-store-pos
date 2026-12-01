-- Keep unfinished sales tabs private to their owner.
-- Cashiers see only their own tabs. Admins and managers can oversee all tabs.

ALTER TABLE public.sales_tabs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Cashiers can view shared sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Cashiers can manage shared sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can view their own sales tabs" ON public.sales_tabs;
DROP POLICY IF EXISTS "Users can manage their own sales tabs" ON public.sales_tabs;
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
