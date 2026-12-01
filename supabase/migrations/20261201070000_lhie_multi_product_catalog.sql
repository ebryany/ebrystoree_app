CREATE TABLE IF NOT EXISTS lhie_private.catalog_cache (
  lhie_product_id text PRIMARY KEY CHECK (lhie_product_id ~ '^[1-9][0-9]{0,39}$'),
  name text NOT NULL,
  plan_label text,
  stock_available integer,
  is_available boolean NOT NULL DEFAULT false,
  quantity_available boolean NOT NULL DEFAULT false,
  idr_eligible boolean NOT NULL DEFAULT false,
  idr_total bigint,
  usd_total text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lhie_private.catalog_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE lhie_private.catalog_cache FROM PUBLIC, anon, authenticated;

ALTER TABLE lhie_private.product_mapping
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS margin_mode text NOT NULL DEFAULT 'percent',
  ADD COLUMN IF NOT EXISTS margin_value bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_created boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_mapping_margin_mode_chk'
      AND conrelid = 'lhie_private.product_mapping'::regclass
  ) THEN
    ALTER TABLE lhie_private.product_mapping
      ADD CONSTRAINT lhie_mapping_margin_mode_chk CHECK (margin_mode IN ('percent', 'fixed', 'custom'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_mapping_margin_value_chk'
      AND conrelid = 'lhie_private.product_mapping'::regclass
  ) THEN
    ALTER TABLE lhie_private.product_mapping
      ADD CONSTRAINT lhie_mapping_margin_value_chk CHECK (margin_value >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS lhie_product_mapping_lhie_sku_uidx
  ON lhie_private.product_mapping (lhie_product_id);

CREATE OR REPLACE FUNCTION public.lhie_product_available(_product_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(m.active AND m.available AND m.checked_at > now() - interval '5 minutes' AND NOT c.paused
    AND c.enabled AND c.api_key_enc IS NOT NULL
    AND p.delivery_mode = 'code' AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
    AND m.max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price)) AND lhie_private.slot_open(p.id), false)
  FROM lhie_private.product_mapping m JOIN public.digital_products p ON p.id = m.product_id
  LEFT JOIN public.stores s ON s.id = p.store_id CROSS JOIN lhie_private.control c
  WHERE m.product_id = _product_id AND p.status = 'published' AND p.deleted_at IS NULL
    AND p.moderation_status = 'approved';
$$;
REVOKE ALL ON FUNCTION public.lhie_product_available(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lhie_product_available(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lhie_next_work() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order uuid;
  v_mapping jsonb;
  v_mappings jsonb;
BEGIN
  UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'local_access_hold'
    WHERE order_id IN (SELECT j.order_id FROM lhie_private.jobs j
      WHERE j.state IN ('awaiting_approval','approved','processing')
        AND (j.lease IS NULL OR j.next_attempt_at <= clock_timestamp())
        AND (NOT lhie_private.is_paid(j.order_id) OR NOT lhie_private.entitlement_active(j.order_id, j.order_item_id))
      ORDER BY j.next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED);
  UPDATE lhie_private.jobs SET state = CASE WHEN supplier_order_id IS NOT NULL THEN 'processing' ELSE 'awaiting_approval' END,
    quoted_amount = NULL, quoted_at = NULL, next_attempt_at = clock_timestamp(), reason = NULL
    WHERE order_id IN (SELECT j.order_id FROM lhie_private.jobs j
      WHERE j.state = 'review' AND j.reason = 'local_access_hold'
        AND (j.supplier_order_id IS NOT NULL OR j.dispatched_at IS NULL)
        AND lhie_private.is_paid(j.order_id) AND lhie_private.entitlement_active(j.order_id, j.order_item_id)
      ORDER BY j.next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED);
  SELECT j.order_id INTO v_order FROM lhie_private.jobs j CROSS JOIN lhie_private.control c
    WHERE (j.state = 'processing' OR (j.state = 'approved' AND NOT c.paused))
      AND j.next_attempt_at <= clock_timestamp()
    ORDER BY j.next_attempt_at, j.order_id LIMIT 1;
  SELECT jsonb_build_object('product_id', m.product_id, 'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text) INTO v_mapping
    FROM lhie_private.product_mapping m
    WHERE m.active
    ORDER BY m.checked_at NULLS FIRST, m.product_id LIMIT 1;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', m.product_id,
    'lhie_product_id', m.lhie_product_id,
    'max_cost_idr', m.max_cost_idr::text
  )), '[]'::jsonb) INTO v_mappings
  FROM (
    SELECT m.product_id, m.lhie_product_id, m.max_cost_idr
    FROM lhie_private.product_mapping m
    WHERE m.active
    ORDER BY m.checked_at NULLS FIRST, m.product_id
    LIMIT 100
  ) m;
  RETURN jsonb_build_object('order_id', v_order, 'mapping', v_mapping, 'mappings', v_mappings);
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_save_catalog_snapshot(
  _actor_id uuid DEFAULT NULL,
  _items jsonb DEFAULT '[]'::jsonb,
  _replace boolean DEFAULT true
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := now();
  v_count integer := 0;
BEGIN
  IF _actor_id IS NOT NULL THEN
    IF NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
      OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_CATALOG_PAYLOAD';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _lhie_sync_items (
    lhie_product_id text PRIMARY KEY,
    name text NOT NULL,
    plan_label text,
    stock_available integer,
    is_available boolean NOT NULL,
    quantity_available boolean NOT NULL,
    idr_eligible boolean NOT NULL,
    idr_total bigint,
    usd_total text
  ) ON COMMIT DROP;
  TRUNCATE _lhie_sync_items;

  INSERT INTO _lhie_sync_items (
    lhie_product_id, name, plan_label, stock_available,
    is_available, quantity_available, idr_eligible, idr_total, usd_total
  )
  SELECT
    r.lhie_product_id,
    r.name,
    r.plan_label,
    r.stock_available,
    r.is_available,
    r.quantity_available,
    r.idr_eligible,
    CASE WHEN r.idr_total ~ '^[1-9][0-9]{0,18}$' THEN r.idr_total::bigint ELSE NULL END,
    r.usd_total
  FROM jsonb_to_recordset(_items) AS r(
    lhie_product_id text,
    name text,
    plan_label text,
    stock_available integer,
    is_available boolean,
    quantity_available boolean,
    idr_eligible boolean,
    idr_total text,
    usd_total text
  )
  WHERE r.lhie_product_id ~ '^[1-9][0-9]{0,39}$'
    AND length(btrim(COALESCE(r.name, ''))) > 0
  ON CONFLICT (lhie_product_id) DO UPDATE SET
    name = excluded.name,
    plan_label = excluded.plan_label,
    stock_available = excluded.stock_available,
    is_available = excluded.is_available,
    quantity_available = excluded.quantity_available,
    idr_eligible = excluded.idr_eligible,
    idr_total = excluded.idr_total,
    usd_total = excluded.usd_total;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF _replace THEN
    DELETE FROM lhie_private.catalog_cache c
      WHERE NOT EXISTS (SELECT 1 FROM _lhie_sync_items s WHERE s.lhie_product_id = c.lhie_product_id);
  END IF;

  INSERT INTO lhie_private.catalog_cache AS c (
    lhie_product_id, name, plan_label, stock_available,
    is_available, quantity_available, idr_eligible, idr_total, usd_total, fetched_at
  )
  SELECT
    lhie_product_id, name, plan_label, stock_available,
    is_available, quantity_available, idr_eligible, idr_total, usd_total, v_now
  FROM _lhie_sync_items
  ON CONFLICT (lhie_product_id) DO UPDATE SET
    name = excluded.name,
    plan_label = excluded.plan_label,
    stock_available = excluded.stock_available,
    is_available = excluded.is_available,
    quantity_available = excluded.quantity_available,
    idr_eligible = excluded.idr_eligible,
    idr_total = excluded.idr_total,
    usd_total = excluded.usd_total,
    fetched_at = v_now;

  UPDATE lhie_private.product_mapping AS m
    SET available = (
          s.is_available
          AND s.quantity_available
          AND COALESCE(s.stock_available, 1) > 0
          AND s.idr_eligible
          AND s.idr_total IS NOT NULL
          AND s.idr_total > 0
          AND s.idr_total <= m.max_cost_idr
        ),
        checked_at = v_now,
        updated_at = v_now
    FROM _lhie_sync_items s
    WHERE m.lhie_product_id = s.lhie_product_id;

  IF _replace THEN
    UPDATE lhie_private.product_mapping AS m
      SET available = false,
          checked_at = v_now,
          updated_at = v_now
      WHERE NOT EXISTS (
        SELECT 1 FROM _lhie_sync_items s WHERE s.lhie_product_id = m.lhie_product_id
      );
  END IF;

  IF _actor_id IS NOT NULL THEN
    PERFORM lhie_private.audit_admin(
      _actor_id,
      'supplier.lhie.catalog_sync',
      'supplier',
      NULL,
      jsonb_build_object('count', v_count, 'replace', _replace)
    );
  END IF;

  RETURN v_count;
END; $$;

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
  _short_description text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  v_name text := btrim(COALESCE(_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_target_id uuid;
  v_slug text;
  v_base_slug text;
  v_created boolean := false;
  v_existing_auto boolean := false;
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

  SELECT m.product_id, m.auto_created
    INTO v_target_id, v_existing_auto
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
      name, slug, category_id, short_description, price, discount_price,
      currency, status, delivery_mode, code_kind, available_stock,
      store_id, moderation_status, download_limit, validity_days
    )
    VALUES (
      v_name,
      v_slug,
      _category_id,
      COALESCE(v_short, 'Produk digital otomatis terhubung ke supplier resmi.'),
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

CREATE OR REPLACE FUNCTION public.lhie_toggle_mapping(
  _actor_id uuid,
  _product_id uuid,
  _active boolean DEFAULT NULL,
  _remove boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  v_auto boolean := false;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF COALESCE(_remove, false) THEN
    IF EXISTS (
      SELECT 1 FROM lhie_private.jobs j
      JOIN public.order_items i ON i.id = j.order_item_id
      WHERE i.product_id = _product_id AND j.state <> 'ready'
    ) THEN
      RAISE EXCEPTION 'SUPPLIER_ACTIVE_JOBS_EXIST';
    END IF;
    DELETE FROM lhie_private.product_mapping WHERE product_id = _product_id RETURNING auto_created INTO v_auto;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING'; END IF;
    IF COALESCE(v_auto, false) THEN
      UPDATE public.digital_products
        SET status = 'draft', updated_at = now()
        WHERE id = _product_id AND store_id IS NULL;
    END IF;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping_remove',
      'digital_product',
      _product_id,
      jsonb_build_object('drafted', COALESCE(v_auto, false))
    );
    RETURN;
  END IF;

  IF _active IS NOT NULL THEN
    UPDATE lhie_private.product_mapping
      SET active = _active, updated_at = now()
      WHERE product_id = _product_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING'; END IF;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping_toggle',
      'digital_product',
      _product_id,
      jsonb_build_object('active', _active)
    );
    RETURN;
  END IF;

  RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
END; $$;

CREATE OR REPLACE FUNCTION public.lhie_admin_config(
  _actor_id uuid,
  _paused boolean DEFAULT NULL,
  _product_id uuid DEFAULT NULL,
  _lhie_product_id text DEFAULT NULL,
  _max_cost_idr bigint DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := _actor_id;
  c lhie_private.control;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO c FROM lhie_private.control WHERE singleton FOR UPDATE;

  IF _paused IS NOT NULL THEN
    IF NOT _paused AND (NOT c.enabled OR c.api_key_enc IS NULL) THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
    IF NOT _paused AND NOT EXISTS (
      SELECT 1 FROM lhie_private.product_mapping
      WHERE active AND available AND checked_at > now() - interval '5 minutes'
    ) THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;
    UPDATE lhie_private.control
      SET paused = _paused,
          generation = gen_random_uuid()
      WHERE singleton AND paused <> _paused;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.pause',
      'supplier',
      NULL,
      jsonb_build_object('paused', _paused)
    );
  ELSE
    IF _max_cost_idr IS NULL OR _max_cost_idr <= 0 OR NOT EXISTS (
      SELECT 1 FROM public.digital_products p LEFT JOIN public.stores s ON s.id = p.store_id
      WHERE p.id = _product_id AND p.delivery_mode = 'code' AND p.deleted_at IS NULL
        AND (p.store_id IS NULL OR s.is_platform AND s.status <> 'suspended')
        AND _max_cost_idr <= LEAST(p.price, COALESCE(p.discount_price, p.price))
    ) THEN
      RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
    END IF;
    IF NOT c.paused THEN RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED'; END IF;
    INSERT INTO lhie_private.product_mapping AS m (product_id, lhie_product_id, max_cost_idr)
      VALUES (_product_id, _lhie_product_id, _max_cost_idr)
      ON CONFLICT (product_id) DO UPDATE SET lhie_product_id = excluded.lhie_product_id,
        max_cost_idr = excluded.max_cost_idr, available = false, checked_at = NULL, active = true, updated_at = now();
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping',
      'digital_product',
      _product_id,
      jsonb_build_object('lhie_product_id', _lhie_product_id, 'max_cost_idr', _max_cost_idr)
    );
  END IF;
END; $$;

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
      SELECT id, name, slug, LEAST(price, COALESCE(discount_price, price))::text AS selling_price, status, category_id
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

REVOKE ALL ON FUNCTION public.lhie_save_catalog_snapshot(uuid,jsonb,boolean),
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text),
  public.lhie_toggle_mapping(uuid,uuid,boolean,boolean),
  public.lhie_admin_config(uuid,boolean,uuid,text,bigint),
  public.lhie_admin_state(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_save_catalog_snapshot(uuid,jsonb,boolean),
  public.lhie_publish_product(uuid,text,text,bigint,bigint,text,bigint,uuid,uuid,boolean,text),
  public.lhie_toggle_mapping(uuid,uuid,boolean,boolean),
  public.lhie_admin_config(uuid,boolean,uuid,text,bigint),
  public.lhie_admin_state(uuid,uuid) TO service_role;
