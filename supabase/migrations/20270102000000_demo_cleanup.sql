BEGIN;

ALTER TABLE public.businesses ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.users ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE public.demo_management_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  entity_kind TEXT NOT NULL CHECK (entity_kind IN ('business', 'account')),
  entity_id UUID NOT NULL,
  entity_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('mark_demo', 'mark_live', 'delete')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.demo_management_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_management_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.demo_management_audit TO authenticated;
CREATE POLICY demo_audit_owner_read ON public.demo_management_audit
  FOR SELECT TO authenticated USING (public.is_platform_owner());

CREATE FUNCTION public.guard_demo_flag() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_changed BOOLEAN;
BEGIN
  v_changed := CASE WHEN TG_OP = 'INSERT' THEN NEW.is_demo ELSE NEW.is_demo IS DISTINCT FROM OLD.is_demo END;
  IF NOT v_changed THEN RETURN NEW; END IF;
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'Only an active platform owner can change demo status.' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'users' THEN
    IF NEW.is_platform_owner OR NEW.id = auth.uid() OR lower(NEW.email) = 'pkor2003@gmail.com' THEN
      RAISE EXCEPTION 'Platform owners and your own account cannot be demo accounts.' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.is_platform_owner THEN
      RAISE EXCEPTION 'Platform owners cannot be demo accounts.' USING ERRCODE = '42501';
    END IF;
  END IF;
  INSERT INTO public.demo_management_audit(actor_id, entity_kind, entity_id, entity_name, action)
  VALUES (auth.uid(), CASE WHEN TG_TABLE_NAME = 'users' THEN 'account' ELSE 'business' END,
    NEW.id, NEW.name, CASE WHEN NEW.is_demo THEN 'mark_demo' ELSE 'mark_live' END);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_demo_flag() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER businesses_guard_demo BEFORE INSERT OR UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.guard_demo_flag();
CREATE TRIGGER users_guard_demo BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_demo_flag();

REVOKE DELETE ON public.businesses, public.users FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_customer_stats()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_old_eligible BOOLEAN := false;
  v_new_eligible BOOLEAN := false;
  v_customer_id UUID;
BEGIN
  IF TG_OP = 'DELETE' AND public.is_platform_owner() AND EXISTS (
    SELECT 1 FROM public.businesses WHERE id = OLD.business_id AND is_demo
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    v_old_eligible := OLD.customer_id IS NOT NULL AND OLD.status IN ('completed', 'credit');
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_new_eligible := NEW.customer_id IS NOT NULL AND NEW.status IN ('completed', 'credit');
  END IF;
  IF v_old_eligible THEN
    UPDATE public.customers
      SET total_purchases = GREATEST(0, total_purchases - OLD.total),
          credit_used = GREATEST(0, credit_used - CASE WHEN OLD.status = 'credit' THEN OLD.total ELSE 0 END)
      WHERE id = OLD.customer_id;
  END IF;
  IF v_new_eligible THEN
    UPDATE public.customers
      SET total_purchases = total_purchases + NEW.total,
          credit_used = credit_used + CASE WHEN NEW.status = 'credit' THEN NEW.total ELSE 0 END,
          last_purchase = GREATEST(COALESCE(last_purchase, NEW.created_at), NEW.created_at)
      WHERE id = NEW.customer_id;
  END IF;
  FOR v_customer_id IN
    SELECT DISTINCT customer_id FROM (
      SELECT CASE WHEN v_old_eligible THEN OLD.customer_id END AS customer_id
      UNION ALL
      SELECT CASE WHEN v_new_eligible THEN NEW.customer_id END AS customer_id
    ) affected WHERE customer_id IS NOT NULL
  LOOP
    UPDATE public.customers customer
      SET last_purchase = (
        SELECT MAX(sale.created_at) FROM public.sales sale
        WHERE sale.customer_id = v_customer_id AND sale.status IN ('completed', 'credit')
      )
      WHERE customer.id = v_customer_id
        AND (NOT v_new_eligible OR NEW.customer_id IS DISTINCT FROM v_customer_id
          OR NEW.status NOT IN ('completed', 'credit'));
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.update_customer_stats() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.manage_demo_entity(p_kind TEXT, p_id UUID, p_action TEXT, p_confirmation TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_name TEXT;
  v_demo BOOLEAN;
  v_protected BOOLEAN;
  v_user_ids UUID[];
  v_reference RECORD;
  v_has_history BOOLEAN;
  v_table TEXT;
BEGIN
  PERFORM 1 FROM public.users WHERE id = auth.uid() AND active AND is_platform_owner FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active platform owner can manage demos.' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('business', 'account') OR p_action IS NULL OR p_action NOT IN ('mark_demo', 'mark_live', 'delete') THEN
    RAISE EXCEPTION 'Choose a valid demo entity and action.' USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'business' THEN
    SELECT name, is_demo INTO v_name, v_demo FROM public.businesses WHERE id = p_id FOR UPDATE;
  ELSE
    SELECT name, is_demo, is_platform_owner OR id = auth.uid() OR lower(email) = 'pkor2003@gmail.com'
      INTO v_name, v_demo, v_protected FROM public.users WHERE id = p_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'This business or account no longer exists.' USING ERRCODE = 'P0002'; END IF;
  IF COALESCE(v_protected, false) THEN
    RAISE EXCEPTION 'Platform owners and your own account are protected.' USING ERRCODE = '42501';
  END IF;

  IF p_action <> 'delete' THEN
    IF p_kind = 'business' THEN
      UPDATE public.businesses SET is_demo = (p_action = 'mark_demo') WHERE id = p_id;
    ELSE
      UPDATE public.users SET is_demo = (p_action = 'mark_demo') WHERE id = p_id;
    END IF;
    RETURN;
  END IF;

  IF NOT v_demo THEN RAISE EXCEPTION 'Mark this as a demo before deleting it.' USING ERRCODE = '23514'; END IF;
  IF p_confirmation IS DISTINCT FROM v_name THEN
    RAISE EXCEPTION 'Type the exact name to confirm permanent deletion.' USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'business' THEN
    SELECT array_agg(id) INTO v_user_ids FROM (
      SELECT u.id FROM public.users u JOIN public.business_memberships m ON m.user_id = u.id
      WHERE m.business_id = p_id FOR UPDATE OF u
    ) staff;
    IF EXISTS (SELECT 1 FROM public.users WHERE id = ANY(v_user_ids)
      AND (is_platform_owner OR id = auth.uid() OR lower(email) = 'pkor2003@gmail.com')) THEN
      RAISE EXCEPTION 'This business has a protected platform account attached.' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.lipwa_payment_attempts WHERE business_id = p_id AND status = 'pending') THEN
      RAISE EXCEPTION 'Wait for pending Lipwa payments to finish before deleting this demo business.' USING ERRCODE = '23514';
    END IF;
    FOREACH v_table IN ARRAY ARRAY[
      'scale_counter_leases', 'scale_counter_audit', 'scale_counters',
      'business_documents', 'stock_incidents', 'spotcheck_reset_history', 'spotcheck_items', 'spotchecks',
      'sales_tabs', 'sales', 'business_billing_payments', 'lipwa_payment_attempts', 'lipwa_connections',
      'shift_cash_movements', 'cashier_shifts', 'inventory_movements', 'purchase_order_items',
      'purchase_orders', 'product_batches', 'products', 'discounts', 'customers', 'suppliers',
      'categories', 'app_settings', 'business_memberships'
    ] LOOP
      EXECUTE format('DELETE FROM public.%I WHERE business_id = $1', v_table) USING p_id;
    END LOOP;
    DELETE FROM auth.users WHERE id = ANY(v_user_ids);
    DELETE FROM public.businesses WHERE id = p_id;
  ELSE
    FOR v_reference IN
      SELECT relation.relname AS table_name, attribute.attname AS column_name
      FROM pg_constraint constraint_info
      JOIN pg_class relation ON relation.oid = constraint_info.conrelid
      JOIN pg_namespace namespace_info ON namespace_info.oid = relation.relnamespace
      JOIN pg_attribute attribute ON attribute.attrelid = relation.oid AND attribute.attnum = ANY(constraint_info.conkey)
      WHERE constraint_info.contype = 'f' AND constraint_info.confrelid = 'public.users'::regclass
        AND namespace_info.nspname = 'public'
        AND relation.relname NOT IN ('business_memberships', 'cashier_pins', 'cashier_pin_attempts')
    LOOP
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %I = $1)', v_reference.table_name, v_reference.column_name)
        INTO v_has_history USING p_id;
      IF v_has_history THEN
        RAISE EXCEPTION 'This account has business history. Deactivate it instead, or delete its entire demo business.' USING ERRCODE = '23503';
      END IF;
    END LOOP;
    DELETE FROM public.business_memberships WHERE user_id = p_id;
    DELETE FROM auth.users WHERE id = p_id;
  END IF;
  INSERT INTO public.demo_management_audit(actor_id, entity_kind, entity_id, entity_name, action)
    VALUES (auth.uid(), p_kind, p_id, v_name, 'delete');
EXCEPTION WHEN foreign_key_violation THEN
  RAISE EXCEPTION 'Business history still references this account or business. Deactivate it instead; nothing was deleted.' USING ERRCODE = '23503';
END;
$$;
REVOKE ALL ON FUNCTION public.manage_demo_entity(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_demo_entity(TEXT, UUID, TEXT, TEXT) TO authenticated;

COMMIT;
