-- Attribute cashier draft sales to an immutable Auth user ID, not editable metadata or names.
DROP POLICY IF EXISTS "Sales are viewable by owner and managers" ON public.sales;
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
            AND cashier_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Authenticated users can create permitted sales" ON public.sales;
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
                AND cashier_id = auth.uid()
            )
        )
    );
