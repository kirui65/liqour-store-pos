BEGIN;

ALTER TABLE public.products ADD COLUMN business_details JSONB NOT NULL DEFAULT '{}'::JSONB
  CHECK (jsonb_typeof(business_details) = 'object' AND octet_length(business_details::TEXT) <= 4096);

CREATE OR REPLACE FUNCTION public.save_product(
  p_product JSONB, p_product_id UUID DEFAULT NULL, p_batches JSONB DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_batch JSONB;
  v_batch_id UUID;
  v_saved_batches UUID[] := ARRAY[]::UUID[];
BEGIN
  IF public.current_user_role() NOT IN ('admin', 'manager')
     OR public.current_business_id() IS NULL THEN
    RAISE EXCEPTION 'Only a business admin or manager can save products' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_product) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Product details must be an object';
  END IF;
  IF p_batches IS NOT NULL AND jsonb_typeof(p_batches) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Product batches must be an array';
  END IF;
  IF p_product_id IS NULL THEN
    INSERT INTO public.products(name, sku, category, price)
      VALUES (p_product->>'name', p_product->>'sku', p_product->>'category',
        COALESCE((p_product->>'price')::NUMERIC, 0))
      RETURNING * INTO v_product;
  ELSE
    SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found or unavailable'; END IF;
  END IF;

  SELECT * INTO v_product FROM jsonb_populate_record(v_product,
    (SELECT COALESCE(jsonb_object_agg(key, value), '{}'::JSONB)
      FROM jsonb_each(p_product) WHERE key = ANY(ARRAY['name', 'sku', 'barcode', 'price', 'cost', 'stock', 'min_stock', 'category', 'brand', 'volume_ml', 'abv', 'age_restricted', 'description', 'image', 'taxable', 'active', 'is_weight_based', 'price_per_unit', 'unit', 'track_inventory', 'business_details'])));
  UPDATE public.products SET
    name = v_product.name,
    sku = v_product.sku,
    barcode = v_product.barcode,
    price = v_product.price,
    cost = v_product.cost,
    stock = v_product.stock,
    min_stock = v_product.min_stock,
    category = v_product.category,
    brand = v_product.brand,
    volume_ml = v_product.volume_ml,
    abv = v_product.abv,
    age_restricted = v_product.age_restricted,
    description = v_product.description,
    image = v_product.image,
    taxable = v_product.taxable,
    active = v_product.active,
    is_weight_based = v_product.is_weight_based,
    price_per_unit = v_product.price_per_unit,
    unit = v_product.unit,
    track_inventory = v_product.track_inventory,
    business_details = v_product.business_details,
    updated_at = now()
    WHERE id = v_product.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product could not be saved'; END IF;

  IF p_batches IS NOT NULL THEN
    FOR v_batch IN SELECT value FROM jsonb_array_elements(p_batches) LOOP
      v_batch_id := NULLIF(v_batch->>'id', '')::UUID;
      IF v_batch_id IS NOT NULL THEN
        UPDATE public.product_batches SET
          batch_number = v_batch->>'batch_number',
          manufacturing_date = (v_batch->>'manufacturing_date')::DATE,
          expiry_date = (v_batch->>'expiry_date')::DATE,
          quantity = (v_batch->>'quantity')::NUMERIC,
          cost_price = (v_batch->>'cost_price')::NUMERIC,
          supplier_info = v_batch->>'supplier_info', updated_at = now()
          WHERE id = v_batch_id AND product_id = v_product.id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found for this product'; END IF;
      ELSE
        INSERT INTO public.product_batches(product_id, batch_number, manufacturing_date,
          expiry_date, quantity, cost_price, supplier_info)
        VALUES (v_product.id, v_batch->>'batch_number', (v_batch->>'manufacturing_date')::DATE,
          (v_batch->>'expiry_date')::DATE, (v_batch->>'quantity')::NUMERIC,
          (v_batch->>'cost_price')::NUMERIC, v_batch->>'supplier_info')
        RETURNING id INTO v_batch_id;
      END IF;
      v_saved_batches := array_append(v_saved_batches, v_batch_id);
    END LOOP;
    DELETE FROM public.product_batches WHERE product_id = v_product.id
      AND NOT (id = ANY(v_saved_batches));
  END IF;
  RETURN v_product.id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_product(JSONB, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_product(JSONB, UUID, JSONB) TO authenticated;

COMMIT;
