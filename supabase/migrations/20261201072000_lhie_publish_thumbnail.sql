DROP FUNCTION IF EXISTS public.lhie_publish_product(
  uuid, text, text, bigint, bigint, text, bigint, uuid, uuid, boolean, text
);

CREATE OR REPLACE FUNCTION public.lhie_publish_product(
  _actor_id uuid,
  _lhie_product_id text,
  _name text,
  _selling_price bigint,
  _max_cost_idr bigint,
  _margin_mode text DEFAULT 'percent',
  _margin_value bigint DEFAULT 0,
  _category_id uuid DEFAULT NULL,
  _existing_product_id uuid DEFAULT NULL,
  _publish_now boolean DEFAULT true,
  _short_description text DEFAULT NULL,
  _thumbnail_url text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  v_name text := btrim(COALESCE(_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_thumb_trimmed text := btrim(COALESCE(_thumbnail_url, ''));
  v_target_id uuid;
  v_slug text;
  v_base_slug text;
  v_created boolean := false;
  v_avail boolean := false;
  v_checked timestamptz := NULL;
  v_status text := CASE WHEN COALESCE(_publish_now, true) THEN 'published' ELSE 'draft' END;
  v_cache lhie_private.catalog_cache;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _lhie_product_id IS NULL OR _lhie_product_id !~ '^[1-9][0-9]{0,39}$' THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF length(v_name) < 3 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_NAME';
  END IF;
  IF _selling_price IS NULL OR _selling_price <= 0 OR _selling_price > 1000000000
    OR _max_cost_idr IS NULL OR _max_cost_idr <= 0 OR _max_cost_idr > _selling_price THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF _margin_mode IS NULL OR _margin_mode NOT IN ('percent', 'fixed', 'custom')
    OR _margin_value IS NULL OR _margin_value < 0 THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;
  IF _thumbnail_url IS NOT NULL AND v_thumb_trimmed <> ''
    AND (length(v_thumb_trimmed) > 500 OR v_thumb_trimmed !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
  END IF;

  SELECT m.product_id
    INTO v_target_id
    FROM lhie_private.product_mapping m
    WHERE m.lhie_product_id = _lhie_product_id;

  IF _existing_product_id IS NOT NULL THEN
    IF v_target_id IS NOT NULL AND v_target_id <> _existing_product_id THEN
      RAISE EXCEPTION 'SUPPLIER_SKU_ALREADY_MAPPED';
    END IF;
    v_target_id := _existing_product_id;
  END IF;

  IF v_target_id IS NOT NULL THEN
    IF NOT COALESCE(public.has_permission(actor, 'products.update'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    UPDATE public.digital_products
      SET name = v_name,
          category_id = COALESCE(_category_id, category_id),
          short_description = COALESCE(v_short, short_description),
          thumbnail_url = CASE
            WHEN _thumbnail_url IS NULL THEN thumbnail_url
            WHEN v_thumb_trimmed = '' THEN NULL
            ELSE v_thumb_trimmed
          END,
          price = _selling_price,
          discount_price = NULL,
          status = v_status,
          updated_at = now()
      WHERE id = v_target_id
        AND deleted_at IS NULL
        AND store_id IS NULL
        AND delivery_mode = 'code'
      RETURNING slug INTO v_slug;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
    END IF;
  ELSE
    IF NOT COALESCE(public.has_permission(actor, 'products.create'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    v_base_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    IF v_base_slug = '' THEN v_base_slug := 'produk-lhie'; END IF;
    v_base_slug := left(v_base_slug, 70);
    v_slug := v_base_slug;
    IF EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug) THEN
      v_slug := left(v_base_slug, 55) || '-' || left(_lhie_product_id, 18);
    END IF;
    IF EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug) THEN
      v_slug := left(v_base_slug, 55) || '-' || substr(gen_random_uuid()::text, 1, 8);
    END IF;

    INSERT INTO public.digital_products (
      name, slug, category_id, short_description, thumbnail_url, price, discount_price,
      currency, status, delivery_mode, code_kind, available_stock,
      store_id, moderation_status, download_limit, validity_days
    )
    VALUES (
      v_name,
      v_slug,
      _category_id,
      COALESCE(v_short, 'Produk digital otomatis terhubung ke supplier resmi.'),
      NULLIF(v_thumb_trimmed, ''),
      _selling_price,
      NULL,
      'IDR',
      v_status,
      'code',
      'code',
      0,
      NULL,
      'approved',
      GREATEST(1, public.setting_int('download_limit_default', 5)::integer),
      GREATEST(1, public.setting_int('download_validity_days', 365)::integer)
    )
    RETURNING id INTO v_target_id;
    v_created := true;
  END IF;

  SELECT * INTO v_cache FROM lhie_private.catalog_cache WHERE lhie_product_id = _lhie_product_id;
  IF FOUND THEN
    v_avail := v_cache.is_available
      AND v_cache.quantity_available
      AND COALESCE(v_cache.stock_available, 1) > 0
      AND v_cache.idr_eligible
      AND v_cache.idr_total IS NOT NULL
      AND v_cache.idr_total > 0
      AND v_cache.idr_total <= _max_cost_idr;
    v_checked := v_cache.fetched_at;
  END IF;

  INSERT INTO lhie_private.product_mapping AS m (
    product_id, lhie_product_id, max_cost_idr, available, checked_at,
    active, margin_mode, margin_value, auto_created, updated_at
  )
  VALUES (
    v_target_id, _lhie_product_id, _max_cost_idr, v_avail, v_checked,
    true, _margin_mode, _margin_value, v_created, now()
  )
  ON CONFLICT (product_id) DO UPDATE SET
    lhie_product_id = excluded.lhie_product_id,
    max_cost_idr = excluded.max_cost_idr,
    available = CASE
      WHEN m.lhie_product_id = excluded.lhie_product_id AND v_checked IS NOT NULL THEN v_avail
      ELSE false
    END,
    checked_at = CASE
      WHEN m.lhie_product_id = excluded.lhie_product_id AND v_checked IS NOT NULL THEN v_checked
      ELSE NULL
    END,
    active = true,
    margin_mode = excluded.margin_mode,
    margin_value = excluded.margin_value,
    auto_created = m.auto_created OR v_created,
    updated_at = now();

  PERFORM lhie_private.audit_admin(
    actor,
    'supplier.lhie.product_publish',
    'digital_product',
    v_target_id,
    jsonb_build_object(
      'lhie_product_id', _lhie_product_id,
      'selling_price', _selling_price,
      'max_cost_idr', _max_cost_idr,
      'margin_mode', _margin_mode,
      'margin_value', _margin_value,
      'has_thumbnail', NULLIF(v_thumb_trimmed, '') IS NOT NULL,
      'created', v_created,
      'status', v_status
    )
  );

  RETURN jsonb_build_object(
    'product_id', v_target_id,
    'slug', v_slug,
    'name', v_name,
    'selling_price', _selling_price,
    'max_cost_idr', _max_cost_idr,
    'available', v_avail,
    'created', v_created
  );
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_stale_mapping(_product_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'product_id', m.product_id,
    'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text
  )
  FROM lhie_private.product_mapping m
  JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id
  CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id
    AND m.active
    AND NOT c.paused
    AND c.enabled
    AND c.api_key_enc IS NOT NULL
    AND p.status = 'published'
    AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved'
    AND p.delivery_mode = 'code'
    AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
    AND (m.checked_at IS NULL OR m.checked_at < now() - interval '4 minutes');
$$;

CREATE OR REPLACE FUNCTION public.lhie_admin_state(_actor_id uuid, _order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  RETURN jsonb_build_object(
    'paused', (SELECT paused FROM lhie_private.control WHERE singleton),
    'enabled', (SELECT enabled FROM lhie_private.control WHERE singleton),
    'has_key', (SELECT api_key_enc IS NOT NULL FROM lhie_private.control WHERE singleton),
    'key_updated_at', (SELECT api_key_updated_at FROM lhie_private.control WHERE singleton),
    'generation', (SELECT generation FROM lhie_private.control WHERE singleton),
    'admin_fee', GREATEST(0, public.setting_int('admin_fee', 0)),
    'mapping', (SELECT jsonb_build_object(
      'product_id', m.product_id,
      'lhie_product_id', m.lhie_product_id,
      'max_cost_idr', m.max_cost_idr::text,
      'name', p.name,
      'slug', p.slug,
      'available', COALESCE(m.active AND m.available AND m.checked_at > now() - interval '5 minutes', false),
      'checked_at', m.checked_at
    ) FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id
      ORDER BY m.active DESC, m.updated_at DESC LIMIT 1),
    'mappings', (SELECT COALESCE(jsonb_agg(to_jsonb(mp)), '[]'::jsonb) FROM (
      SELECT
        m.product_id,
        m.lhie_product_id,
        m.max_cost_idr::text AS max_cost_idr,
        m.active,
        m.margin_mode,
        m.margin_value::text AS margin_value,
        m.auto_created,
        p.name,
        p.slug,
        p.status AS product_status,
        p.category_id,
        p.thumbnail_url,
        LEAST(p.price, COALESCE(p.discount_price, p.price))::text AS selling_price,
        cc.idr_total::text AS current_cost_idr,
        cc.stock_available AS supplier_stock,
        COALESCE(m.active AND m.available AND m.checked_at > now() - interval '5 minutes', false) AS available,
        m.checked_at,
        (SELECT count(*)::int FROM lhie_private.jobs j
          JOIN public.order_items oi ON oi.id = j.order_item_id
          WHERE oi.product_id = m.product_id AND j.state <> 'ready') AS active_jobs
      FROM lhie_private.product_mapping m
      JOIN public.digital_products p ON p.id = m.product_id
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = m.lhie_product_id
      ORDER BY m.active DESC, m.updated_at DESC, p.name ASC
    ) mp),
    'catalog', (SELECT COALESCE(jsonb_agg(to_jsonb(cat)), '[]'::jsonb) FROM (
      SELECT
        c.lhie_product_id,
        c.name,
        c.plan_label,
        c.stock_available,
        c.is_available,
        c.quantity_available,
        c.idr_eligible,
        c.idr_total::text AS idr_total,
        c.usd_total,
        c.fetched_at,
        m.product_id AS mapped_product_id,
        p.slug AS mapped_slug,
        p.name AS mapped_name,
        p.status AS mapped_status,
        p.thumbnail_url AS mapped_thumbnail_url,
        LEAST(p.price, COALESCE(p.discount_price, p.price))::text AS mapped_selling_price,
        m.max_cost_idr::text AS mapped_max_cost_idr,
        m.active AS mapped_active,
        m.margin_mode AS mapped_margin_mode,
        m.margin_value::text AS mapped_margin_value
      FROM lhie_private.catalog_cache c
      LEFT JOIN lhie_private.product_mapping m ON m.lhie_product_id = c.lhie_product_id
      LEFT JOIN public.digital_products p ON p.id = m.product_id
      ORDER BY c.is_available DESC, c.idr_total ASC NULLS LAST, c.name ASC
    ) cat),
    'categories', (SELECT COALESCE(jsonb_agg(to_jsonb(ct)), '[]'::jsonb) FROM (
      SELECT id, name, slug FROM public.categories
      WHERE kind = 'product' AND deleted_at IS NULL AND is_active = true
      ORDER BY sort_order ASC, name ASC
    ) ct),
    'platform_products', (SELECT COALESCE(jsonb_agg(to_jsonb(pp)), '[]'::jsonb) FROM (
      SELECT id, name, slug, LEAST(price, COALESCE(discount_price, price))::text AS selling_price,
        status, category_id, thumbnail_url
      FROM public.digital_products p
      WHERE p.store_id IS NULL AND p.delivery_mode = 'code' AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM lhie_private.product_mapping m WHERE m.product_id = p.id)
      ORDER BY p.updated_at DESC
      LIMIT 50
    ) pp),
    'metrics', (SELECT jsonb_build_object(
      'total_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::int,
      'ready_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready'), 0)::int,
      'pending_orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing')), 0)::int,
      'review_orders', COALESCE(count(*) FILTER (WHERE j.state = 'review'), 0)::int,
      'gross_revenue_idr', COALESCE(SUM(i.total) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state <> 'review'), 0)::text,
      'approved_cost_idr', COALESCE(SUM(COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('approved', 'processing', 'ready')), 0)::text,
      'realized_profit_idr', COALESCE(SUM(i.total - j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready' AND j.approved_amount IS NOT NULL), 0)::text,
      'projected_profit_idr', COALESCE(SUM(i.total - COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing', 'ready')), 0)::text
    )
    FROM lhie_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN public.order_items i ON i.id = j.order_item_id),
    'jobs', (SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM (
      SELECT j.order_id, o.order_number, i.name_snapshot AS name, j.state, j.lhie_product_id,
        LEAST(j.max_cost_idr, o.subtotal)::text AS max_cost_idr,
        i.total::text AS item_total,
        o.subtotal::text AS order_subtotal,
        j.approved_amount::text AS approved_amount,
        j.supplier_invoice, j.dispatched_at, j.reason
      FROM lhie_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      JOIN public.order_items i ON i.id = j.order_item_id
      WHERE (_order_id IS NULL OR j.order_id = _order_id)
        AND j.state IN ('awaiting_approval', 'approved', 'processing', 'review')
      ORDER BY j.state <> 'awaiting_approval', j.order_id
      LIMIT 30
    ) q)
  );
END; $$;

REVOKE ALL ON FUNCTION
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text,text),
  public.lhie_stale_mapping(uuid),
  public.lhie_admin_state(uuid,uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text,text),
  public.lhie_stale_mapping(uuid),
  public.lhie_admin_state(uuid,uuid)
TO service_role;
