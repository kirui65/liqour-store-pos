-- Replace the original payment-method check while leaving historical sale values intact.
ALTER TABLE public.sales
    DROP CONSTRAINT IF EXISTS sales_payment_method_check;

CREATE OR REPLACE FUNCTION public.enforce_accepted_payment_methods()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.payment_method IS NULL OR NEW.payment_method NOT IN ('mpesa', 'cash', 'bank') THEN
        RAISE EXCEPTION 'Payment method must be M-Pesa, cash, or bank';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_accepted_payment_methods() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enforce_accepted_payment_methods ON public.sales;
CREATE TRIGGER enforce_accepted_payment_methods
    BEFORE INSERT OR UPDATE OF payment_method ON public.sales
    FOR EACH ROW EXECUTE FUNCTION public.enforce_accepted_payment_methods();
