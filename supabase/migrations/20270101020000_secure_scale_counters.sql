BEGIN;

CREATE FUNCTION public.valid_scale_settings(p_settings JSONB) RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  RETURN COALESCE(
    jsonb_typeof(p_settings) = 'object' AND octet_length(p_settings::TEXT) <= 2048
    AND (SELECT count(*) = 13 AND bool_and(key = ANY(ARRAY['transport','baudRate','dataBits','stopBits','parity','protocol','unit','net','timeoutSeconds','bridgeUrl','serviceUuid','characteristicUuid','bleFraming'])) FROM jsonb_object_keys(p_settings) key)
    AND p_settings->>'transport' IN ('serial','bluetooth-serial','bluetooth-ble','ethernet')
    AND p_settings->'baudRate' IN ('1200','2400','4800','9600','19200','38400','57600','115200')
    AND p_settings->'dataBits' IN ('7','8') AND p_settings->'stopBits' IN ('1','2')
    AND p_settings->>'parity' IN ('none','even','odd')
    AND p_settings->>'protocol' IN ('status-ascii','plain-ascii')
    AND p_settings->>'unit' IN ('kg','g','lb','oz') AND jsonb_typeof(p_settings->'net') = 'boolean'
    AND jsonb_typeof(p_settings->'timeoutSeconds') = 'number' AND (p_settings->>'timeoutSeconds')::NUMERIC BETWEEN 2 AND 60
    AND jsonb_typeof(p_settings->'bridgeUrl') = 'string'
    AND p_settings->>'bridgeUrl' ~ '^http://127\.0\.0\.1:[0-9]{1,5}$'
    AND split_part(p_settings->>'bridgeUrl', ':', 3)::INTEGER BETWEEN 1024 AND 65535
    AND jsonb_typeof(p_settings->'serviceUuid') = 'string' AND length(p_settings->>'serviceUuid') <= 128
    AND jsonb_typeof(p_settings->'characteristicUuid') = 'string' AND length(p_settings->>'characteristicUuid') <= 128
    AND p_settings->>'bleFraming' IN ('delimited','notification')
    AND (p_settings->>'transport' <> 'bluetooth-ble' OR (
      p_settings->>'serviceUuid' ~* '^([0-9a-f]{4}|[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
      AND p_settings->>'characteristicUuid' ~* '^([0-9a-f]{4}|[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
    )), false);
EXCEPTION WHEN OTHERS THEN RETURN false;
END;
$$;

CREATE TABLE public.scale_counters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id),
  counter_name TEXT NOT NULL CHECK (length(btrim(counter_name)) BETWEEN 1 AND 80),
  model_key TEXT NOT NULL CHECK (model_key IN ('custom','adler-tma30')),
  model_name TEXT NOT NULL CHECK (length(btrim(model_name)) BETWEEN 1 AND 120),
  settings JSONB NOT NULL CHECK (public.valid_scale_settings(settings)),
  enabled BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.users(id),
  installation_check JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(business_id, id)
);
CREATE UNIQUE INDEX scale_counters_unique_name ON public.scale_counters(business_id, lower(btrim(counter_name)));
CREATE TABLE public.scale_counter_audit (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id),
  counter_id UUID NOT NULL REFERENCES public.scale_counters(id),
  actor_id UUID NOT NULL REFERENCES public.users(id),
  action TEXT NOT NULL CHECK (action IN ('created','updated','installation_checked')),
  version INTEGER NOT NULL,
  details JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX scale_counter_audit_business ON public.scale_counter_audit(business_id, counter_id, created_at DESC);
CREATE TABLE public.scale_counter_leases (
  counter_id UUID PRIMARY KEY REFERENCES public.scale_counters(id),
  business_id UUID NOT NULL REFERENCES public.businesses(id),
  user_id UUID NOT NULL REFERENCES public.users(id),
  token UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.scale_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_counter_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_counter_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scale_counters, public.scale_counter_audit, public.scale_counter_leases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.scale_counters, public.scale_counter_audit TO authenticated;
CREATE POLICY scale_counters_read ON public.scale_counters FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['manager','admin','cashier']));
CREATE POLICY scale_counter_audit_read ON public.scale_counter_audit FOR SELECT TO authenticated
  USING (public.has_business_role(business_id, ARRAY['manager','admin']));

CREATE FUNCTION public.save_scale_counter(p_details JSONB, p_id UUID DEFAULT NULL, p_version INTEGER DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_business UUID := public.current_business_id();
  v_counter public.scale_counters;
BEGIN
  IF v_business IS NULL OR NOT public.has_business_role(v_business, ARRAY['admin','manager'])
    OR NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = v_business AND business_type = 'butchery') THEN
    RAISE EXCEPTION 'Only an active butchery admin or manager can configure counters' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_details) IS DISTINCT FROM 'object' OR p_details - ARRAY['counterName','modelKey','modelName','settings','enabled'] <> '{}'::JSONB
    OR jsonb_typeof(p_details->'counterName') IS DISTINCT FROM 'string' OR jsonb_typeof(p_details->'modelName') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_details->'enabled') IS DISTINCT FROM 'boolean' OR NOT public.valid_scale_settings(p_details->'settings') THEN
    RAISE EXCEPTION 'Invalid scale configuration';
  END IF;
  IF p_id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_business::TEXT, 718));
    IF (SELECT count(*) FROM public.scale_counters WHERE business_id = v_business) >= 100 THEN RAISE EXCEPTION 'Maximum 100 counters per business'; END IF;
    INSERT INTO public.scale_counters(business_id, counter_name, model_key, model_name, settings, enabled)
    VALUES(v_business, btrim(p_details->>'counterName'), p_details->>'modelKey', btrim(p_details->>'modelName'), p_details->'settings', (p_details->>'enabled')::BOOLEAN) RETURNING * INTO v_counter;
  ELSE
    SELECT * INTO v_counter FROM public.scale_counters WHERE id = p_id AND business_id = v_business FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Counter unavailable' USING ERRCODE = '42501'; END IF;
    IF p_version IS DISTINCT FROM v_counter.version THEN RAISE EXCEPTION 'Counter changed. Reload before saving.' USING ERRCODE = '40001'; END IF;
    UPDATE public.scale_counters SET counter_name = btrim(p_details->>'counterName'), model_key = p_details->>'modelKey', model_name = btrim(p_details->>'modelName'),
      settings = p_details->'settings', enabled = (p_details->>'enabled')::BOOLEAN, version = version + 1, verified_at = NULL, verified_by = NULL, installation_check = NULL, updated_at = now()
      WHERE id = p_id RETURNING * INTO v_counter;
    DELETE FROM public.scale_counter_leases WHERE counter_id = p_id;
  END IF;
  INSERT INTO public.scale_counter_audit(business_id, counter_id, actor_id, action, version, details)
    VALUES(v_business, v_counter.id, auth.uid(), CASE WHEN p_id IS NULL THEN 'created' ELSE 'updated' END, v_counter.version, p_details);
  RETURN to_jsonb(v_counter);
END;
$$;

CREATE FUNCTION public.check_scale_installation(p_id UUID, p_version INTEGER, p_check JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_business UUID := public.current_business_id();
  v_counter public.scale_counters;
  v_reference NUMERIC; v_measured NUMERIC; v_tolerance NUMERIC;
BEGIN
  IF v_business IS NULL OR NOT public.has_business_role(v_business, ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Only business managers can approve an installation' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_counter FROM public.scale_counters WHERE id = p_id AND business_id = v_business AND enabled FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Counter unavailable' USING ERRCODE = '42501'; END IF;
  IF p_version IS DISTINCT FROM v_counter.version THEN RAISE EXCEPTION 'Counter changed. Reload before checking.' USING ERRCODE = '40001'; END IF;
  IF jsonb_typeof(p_check) IS DISTINCT FROM 'object' OR p_check - ARRAY['zeroChecked','tareChecked','disconnectChecked','displayChecked','referenceKg','measuredKg','toleranceKg'] <> '{}'::JSONB
    OR p_check->'zeroChecked' IS DISTINCT FROM 'true'::JSONB OR p_check->'tareChecked' IS DISTINCT FROM 'true'::JSONB
    OR p_check->'disconnectChecked' IS DISTINCT FROM 'true'::JSONB OR p_check->'displayChecked' IS DISTINCT FROM 'true'::JSONB
    OR jsonb_typeof(p_check->'referenceKg') IS DISTINCT FROM 'number' OR jsonb_typeof(p_check->'measuredKg') IS DISTINCT FROM 'number'
    OR jsonb_typeof(p_check->'toleranceKg') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Complete every installation check'; END IF;
  v_reference := (p_check->>'referenceKg')::NUMERIC; v_measured := (p_check->>'measuredKg')::NUMERIC; v_tolerance := (p_check->>'toleranceKg')::NUMERIC;
  IF v_reference NOT BETWEEN 0.001 AND 1000000 OR v_measured NOT BETWEEN 0.001 AND 1000000 OR v_tolerance NOT BETWEEN 0 AND 0.1
    OR v_tolerance > v_reference * 0.01 OR abs(v_reference - v_measured) > v_tolerance THEN RAISE EXCEPTION 'Reference weight check failed. Check units, scale and tolerance.'; END IF;
  UPDATE public.scale_counters SET verified_at = now(), verified_by = auth.uid(), installation_check = p_check, version = version + 1, updated_at = now() WHERE id = p_id RETURNING * INTO v_counter;
  DELETE FROM public.scale_counter_leases WHERE counter_id = p_id;
  INSERT INTO public.scale_counter_audit(business_id, counter_id, actor_id, action, version, details) VALUES(v_business, p_id, auth.uid(), 'installation_checked', v_counter.version, p_check);
  RETURN to_jsonb(v_counter);
END;
$$;

CREATE FUNCTION public.lease_scale_counter(p_id UUID, p_version INTEGER, p_token UUID, p_release BOOLEAN DEFAULT false) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_counter public.scale_counters; v_updated INTEGER;
BEGIN
  IF p_token IS NULL OR NOT public.has_business_role(public.current_business_id(), ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Scale access denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_counter FROM public.scale_counters WHERE id = p_id AND business_id = public.current_business_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Counter unavailable' USING ERRCODE = '42501'; END IF;
  IF p_release THEN
    DELETE FROM public.scale_counter_leases WHERE counter_id = p_id AND user_id = auth.uid() AND token = p_token;
    RETURN true;
  END IF;
  IF NOT v_counter.enabled OR v_counter.version IS DISTINCT FROM p_version
    OR (v_counter.verified_at IS NULL AND NOT public.has_business_role(v_counter.business_id, ARRAY['admin','manager'])) THEN RETURN false; END IF;
  INSERT INTO public.scale_counter_leases(counter_id, business_id, user_id, token, expires_at)
    VALUES(p_id, v_counter.business_id, auth.uid(), p_token, clock_timestamp() + interval '45 seconds')
  ON CONFLICT (counter_id) DO UPDATE SET user_id = EXCLUDED.user_id, token = EXCLUDED.token, expires_at = EXCLUDED.expires_at
    WHERE public.scale_counter_leases.expires_at <= clock_timestamp() OR (public.scale_counter_leases.user_id = auth.uid() AND public.scale_counter_leases.token = p_token);
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.valid_scale_settings(JSONB), public.save_scale_counter(JSONB, UUID, INTEGER), public.check_scale_installation(UUID, INTEGER, JSONB), public.lease_scale_counter(UUID, INTEGER, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_scale_counter(JSONB, UUID, INTEGER), public.check_scale_installation(UUID, INTEGER, JSONB), public.lease_scale_counter(UUID, INTEGER, UUID, BOOLEAN) TO authenticated;

COMMIT;
