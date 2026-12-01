-- Remove the broad bootstrap grant and expose only the RPCs used by the app.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;

GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_invoice_number() TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_cashier_shift(UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(UUID) TO authenticated;

GRANT EXECUTE ON FUNCTION public.spotcheck_start() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_get_today() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_submit(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_reconcile_receipt(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_approve_excess(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spotcheck_reset(UUID) TO authenticated;
