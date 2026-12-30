-- Allow business staff (admin, manager, cashier) to delete draft sales when
-- converting a draft sale to a completed sale in TransactionsManager.
DROP POLICY IF EXISTS "Business staff delete draft sales" ON public.sales;
CREATE POLICY "Business staff delete draft sales"
ON public.sales
FOR DELETE
USING (
  status = 'draft'
  AND public.has_business_role(business_id, ARRAY['admin', 'manager', 'cashier'])
);
