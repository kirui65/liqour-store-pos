-- Limit cashier sales history to sales recorded on the cashier's own shifts.
-- Managers and admins retain store-wide visibility and management access.

DROP POLICY IF EXISTS "Sales are viewable by authenticated users" ON public.sales;
DROP POLICY IF EXISTS "Sales are editable by authenticated users" ON public.sales;
DROP POLICY IF EXISTS "Sales are viewable by owner and managers" ON public.sales;
DROP POLICY IF EXISTS "Authenticated users can create permitted sales" ON public.sales;
DROP POLICY IF EXISTS "Managers can update sales" ON public.sales;
DROP POLICY IF EXISTS "Managers can delete sales" ON public.sales;

CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON public.sales (shift_id);

CREATE POLICY "Sales are viewable by owner and managers" ON public.sales
    FOR SELECT USING (
        public.current_user_role() IN ('admin', 'manager')
        OR EXISTS (
            SELECT 1
            FROM public.cashier_shifts sh
            WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid()
        )
        OR (
            shift_id IS NULL
            AND COALESCE(notes, '') LIKE 'DRAFT_SALE%'
            AND EXISTS (
                SELECT 1 FROM public.users u
                WHERE u.id = auth.uid()
                  AND (
                      sales.cashier = u.name
                      OR sales.cashier = u.email
                      OR sales.cashier = auth.jwt() -> 'user_metadata' ->> 'full_name'
                  )
            )
        )
    );

CREATE POLICY "Authenticated users can create permitted sales" ON public.sales
    FOR INSERT WITH CHECK (
        auth.uid() IS NOT NULL
        AND (
            public.current_user_role() IN ('admin', 'manager')
            OR (
                shift_id IS NOT NULL
                AND EXISTS (
                    SELECT 1 FROM public.cashier_shifts sh
                    WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid()
                )
            )
            OR (
                shift_id IS NULL
                AND COALESCE(notes, '') LIKE 'DRAFT_SALE%'
                AND EXISTS (
                    SELECT 1 FROM public.users u
                    WHERE u.id = auth.uid()
                      AND (
                          sales.cashier = u.name
                          OR sales.cashier = u.email
                          OR sales.cashier = auth.jwt() -> 'user_metadata' ->> 'full_name'
                      )
                )
            )
        )
    );

CREATE POLICY "Managers can update sales" ON public.sales
    FOR UPDATE USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Managers can delete sales" ON public.sales
    FOR DELETE USING (public.current_user_role() IN ('admin', 'manager'));
