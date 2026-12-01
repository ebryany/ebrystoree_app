DROP FUNCTION IF EXISTS public.lhie_record_availability(
  uuid, text, bigint, boolean, timestamptz
);

CREATE OR REPLACE FUNCTION public.lhie_record_availability(
  _product_id uuid,
  _lhie_product_id text,
  _max_cost_idr bigint,
  _available boolean,
  _checked_at timestamptz,
  _stock_available integer DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE lhie_private.product_mapping
    SET available = _available,
        checked_at = _checked_at,
        updated_at = now()
    WHERE product_id = _product_id
      AND lhie_product_id = _lhie_product_id
      AND max_cost_idr = _max_cost_idr
      AND (checked_at IS NULL OR checked_at < _checked_at);

  IF _stock_available IS NOT NULL THEN
    UPDATE lhie_private.catalog_cache
      SET stock_available = GREATEST(0, _stock_available),
          fetched_at = _checked_at
      WHERE lhie_product_id = _lhie_product_id
        AND fetched_at < _checked_at;
  END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_product_stock(_product_id uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN COALESCE(public.lhie_product_available(_product_id), false) THEN cc.stock_available
    ELSE NULL
  END
  FROM lhie_private.product_mapping m
  JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = m.lhie_product_id
  WHERE m.product_id = _product_id;
$$;

REVOKE ALL ON FUNCTION public.lhie_record_availability(uuid,text,bigint,boolean,timestamptz,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_record_availability(uuid,text,bigint,boolean,timestamptz,integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.lhie_product_stock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_product_stock(uuid) TO anon, authenticated, service_role;
