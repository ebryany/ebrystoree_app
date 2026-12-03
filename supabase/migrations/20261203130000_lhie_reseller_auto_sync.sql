-- ============================================================================
-- RESELLER OTOMATIS: BUKA MASSAL (1 KLIK) & AUTO-SYNC KATALOG SUPPLIER
--
-- Menambahkan kemampuan admin untuk:
--   1. Membuka seluruh produk supplier IDR yang memenuhi syarat ke
--      lhie_private.reseller_catalog dalam 1 klik dengan aturan buffer modal,
--      margin platform, dan margin minimum seller yang dapat diatur.
--   2. Menyalakan mode auto-masuk (reseller_auto_sync) pada lhie_private.control
--      agar setiap sinkronisasi katalog supplier (manual maupun cron) otomatis
--      menambahkan SKU baru yang tersedia ke katalog reseller tanpa menimpa
--      produk yang sudah dikustomisasi atau ditutup manual oleh admin.
--   3. Menjamin sanitasi nama white-label (menghapus penyebutan supplier) pada
--      entri yang dibuat massal/otomatis.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Konfigurasi auto-sync katalog reseller pada lhie_private.control
-- ---------------------------------------------------------------------------
ALTER TABLE lhie_private.control
  ADD COLUMN IF NOT EXISTS reseller_auto_sync boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reseller_buffer_bps integer NOT NULL DEFAULT 500,
  ADD COLUMN IF NOT EXISTS reseller_markup_bps integer NOT NULL DEFAULT 1500,
  ADD COLUMN IF NOT EXISTS reseller_min_margin_bps integer,
  ADD COLUMN IF NOT EXISTS reseller_default_category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_reseller_buffer_bps_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_reseller_buffer_bps_chk
      CHECK (reseller_buffer_bps BETWEEN 0 AND 10000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_reseller_markup_bps_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_reseller_markup_bps_chk
      CHECK (reseller_markup_bps BETWEEN 0 AND 50000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'lhie_control_reseller_min_margin_bps_chk'
      AND conrelid = 'lhie_private.control'::regclass
  ) THEN
    ALTER TABLE lhie_private.control
      ADD CONSTRAINT lhie_control_reseller_min_margin_bps_chk
      CHECK (reseller_min_margin_bps IS NULL OR reseller_min_margin_bps BETWEEN 0 AND 50000);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2) Helper sanitasi nama white-label & sinkronisasi massal internal
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION lhie_private.sanitize_reseller_name(
  _raw text,
  _plan text,
  _sku text
) RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_clean text;
  v_plan text;
  v_full text;
BEGIN
  v_clean := btrim(regexp_replace(
    regexp_replace(COALESCE(_raw, ''), 'lhie\s*(store)?', '', 'gi'),
    '\s+',
    ' ',
    'g'
  ));
  v_clean := btrim(v_clean, ' -:/|');
  v_plan := btrim(regexp_replace(
    regexp_replace(COALESCE(_plan, ''), 'lhie\s*(store)?', '', 'gi'),
    '\s+',
    ' ',
    'g'
  ));

  IF length(v_clean) < 3 THEN
    v_clean := 'Produk Digital #' || left(COALESCE(_sku, '0'), 20);
  END IF;

  IF length(v_plan) > 0 AND position(lower(v_plan) IN lower(v_clean)) = 0 THEN
    v_full := v_clean || ' - ' || v_plan;
  ELSE
    v_full := v_clean;
  END IF;

  RETURN left(btrim(v_full), 120);
END;
$$;

CREATE OR REPLACE FUNCTION lhie_private.reseller_bulk_sync_internal(
  _actor_id uuid,
  _buffer_bps integer,
  _markup_bps integer,
  _min_margin_bps integer DEFAULT NULL,
  _default_category_id uuid DEFAULT NULL,
  _only_available boolean DEFAULT true,
  _update_existing_prices boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inserted integer := 0;
  v_updated integer := 0;
  v_eligible integer := 0;
  v_category uuid := _default_category_id;
  v_row record;
  v_max_cost bigint;
  v_reseller_cost bigint;
  v_min_price bigint;
  v_name text;
  v_rc_id uuid;
BEGIN
  IF _buffer_bps IS NULL OR _buffer_bps < 0 OR _buffer_bps > 10000
    OR _markup_bps IS NULL OR _markup_bps < 0 OR _markup_bps > 50000
    OR (_min_margin_bps IS NOT NULL AND (_min_margin_bps < 0 OR _min_margin_bps > 50000)) THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;

  IF v_category IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
     WHERE c.id = v_category AND c.kind = 'product' AND c.deleted_at IS NULL AND c.is_active
  ) THEN
    v_category := NULL;
  END IF;

  FOR v_row IN
    SELECT
      cc.lhie_product_id,
      cc.name,
      cc.plan_label,
      cc.idr_total,
      cc.is_available,
      cc.quantity_available,
      cc.stock_available,
      cc.idr_eligible,
      cc.fetched_at,
      rc.id AS existing_id
    FROM lhie_private.catalog_cache cc
    LEFT JOIN lhie_private.reseller_catalog rc ON rc.lhie_product_id = cc.lhie_product_id
    WHERE cc.idr_eligible
      AND cc.idr_total IS NOT NULL
      AND cc.idr_total > 0
      AND (
        NOT COALESCE(_only_available, true)
        OR (cc.is_available AND cc.quantity_available AND COALESCE(cc.stock_available, 1) > 0)
      )
    ORDER BY cc.lhie_product_id
  LOOP
    v_eligible := v_eligible + 1;

    IF v_row.existing_id IS NOT NULL AND NOT COALESCE(_update_existing_prices, false) THEN
      CONTINUE;
    END IF;

    v_max_cost := LEAST(
      1000000000::bigint,
      GREATEST(
        v_row.idr_total,
        (CEIL(((v_row.idr_total::numeric * (10000 + _buffer_bps)) / 10000.0) / 100.0)::bigint * 100)
      )
    );
    v_reseller_cost := LEAST(
      1000000000::bigint,
      GREATEST(
        v_max_cost,
        (CEIL(((v_max_cost::numeric * (10000 + _markup_bps)) / 10000.0) / 500.0)::bigint * 500)
      )
    );
    IF _min_margin_bps IS NOT NULL THEN
      v_min_price := LEAST(
        1000000000::bigint,
        GREATEST(
          v_reseller_cost,
          (CEIL(((v_reseller_cost::numeric * (10000 + _min_margin_bps)) / 10000.0) / 500.0)::bigint * 500)
        )
      );
    ELSE
      v_min_price := NULL;
    END IF;

    IF v_row.existing_id IS NULL THEN
      v_name := lhie_private.sanitize_reseller_name(v_row.name, v_row.plan_label, v_row.lhie_product_id);
      INSERT INTO lhie_private.reseller_catalog (
        lhie_product_id, enabled, default_name, default_category_id,
        max_supplier_cost_idr, reseller_cost_idr, min_selling_price_idr,
        created_by, updated_by
      )
      VALUES (
        v_row.lhie_product_id, true, v_name, v_category,
        v_max_cost, v_reseller_cost, v_min_price,
        _actor_id, _actor_id
      )
      ON CONFLICT (lhie_product_id) DO NOTHING
      RETURNING id INTO v_rc_id;

      IF v_rc_id IS NOT NULL THEN
        v_inserted := v_inserted + 1;
      END IF;
    ELSE
      UPDATE lhie_private.reseller_catalog
         SET max_supplier_cost_idr = v_max_cost,
             reseller_cost_idr = v_reseller_cost,
             min_selling_price_idr = v_min_price,
             updated_by = COALESCE(_actor_id, updated_by),
             updated_at = now()
       WHERE id = v_row.existing_id
         AND (
           max_supplier_cost_idr IS DISTINCT FROM v_max_cost
           OR reseller_cost_idr IS DISTINCT FROM v_reseller_cost
           OR min_selling_price_idr IS DISTINCT FROM v_min_price
         );

      IF FOUND THEN
        v_updated := v_updated + 1;
        UPDATE lhie_private.product_mapping m
           SET max_cost_idr = v_max_cost,
               available = (
                 v_row.is_available
                 AND v_row.quantity_available
                 AND COALESCE(v_row.stock_available, 1) > 0
                 AND v_row.idr_eligible
                 AND v_row.idr_total IS NOT NULL
                 AND v_row.idr_total > 0
                 AND v_row.idr_total <= v_max_cost
               ),
               checked_at = v_row.fetched_at,
               updated_at = now()
         WHERE m.reseller_catalog_id = v_row.existing_id
           AND m.max_cost_idr IS DISTINCT FROM v_max_cost;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', v_inserted,
    'updated', v_updated,
    'eligible', v_eligible
  );
END;
$$;

REVOKE ALL ON FUNCTION
  lhie_private.sanitize_reseller_name(text,text,text),
  lhie_private.reseller_bulk_sync_internal(uuid,integer,integer,integer,uuid,boolean,boolean)
FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Admin RPC: Buka massal (1 klik) & Pengaturan Auto-Sync Katalog Reseller
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_reseller_bulk_open(
  _actor_id uuid,
  _buffer_bps integer DEFAULT 500,
  _markup_bps integer DEFAULT 1500,
  _min_margin_bps integer DEFAULT NULL,
  _default_category_id uuid DEFAULT NULL,
  _only_available boolean DEFAULT true,
  _update_existing_prices boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_result := lhie_private.reseller_bulk_sync_internal(
    _actor_id,
    _buffer_bps,
    _markup_bps,
    _min_margin_bps,
    _default_category_id,
    COALESCE(_only_available, true),
    COALESCE(_update_existing_prices, false)
  );

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'supplier.lhie.reseller_bulk_open',
    'reseller_catalog',
    NULL,
    v_result || jsonb_build_object(
      'buffer_bps', _buffer_bps,
      'markup_bps', _markup_bps,
      'min_margin_bps', _min_margin_bps,
      'only_available', COALESCE(_only_available, true),
      'update_existing_prices', COALESCE(_update_existing_prices, false)
    )
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.lhie_reseller_set_auto_sync(
  _actor_id uuid,
  _enabled boolean,
  _buffer_bps integer DEFAULT 500,
  _markup_bps integer DEFAULT 1500,
  _min_margin_bps integer DEFAULT NULL,
  _default_category_id uuid DEFAULT NULL,
  _sync_now boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_category uuid := _default_category_id;
  v_sync jsonb := jsonb_build_object('inserted', 0, 'updated', 0, 'eligible', 0);
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF _enabled IS NULL
    OR _buffer_bps IS NULL OR _buffer_bps < 0 OR _buffer_bps > 10000
    OR _markup_bps IS NULL OR _markup_bps < 0 OR _markup_bps > 50000
    OR (_min_margin_bps IS NOT NULL AND (_min_margin_bps < 0 OR _min_margin_bps > 50000)) THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;

  IF v_category IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
     WHERE c.id = v_category AND c.kind = 'product' AND c.deleted_at IS NULL AND c.is_active
  ) THEN
    RAISE EXCEPTION 'INVALID_RESELLER_CONFIG';
  END IF;

  UPDATE lhie_private.control
     SET reseller_auto_sync = _enabled,
         reseller_buffer_bps = _buffer_bps,
         reseller_markup_bps = _markup_bps,
         reseller_min_margin_bps = _min_margin_bps,
         reseller_default_category_id = v_category
   WHERE singleton;

  IF _enabled AND COALESCE(_sync_now, false) THEN
    v_sync := lhie_private.reseller_bulk_sync_internal(
      _actor_id,
      _buffer_bps,
      _markup_bps,
      _min_margin_bps,
      v_category,
      true,
      false
    );
  END IF;

  PERFORM lhie_private.audit_admin(
    _actor_id,
    'supplier.lhie.reseller_auto_sync',
    'supplier',
    NULL,
    jsonb_build_object(
      'enabled', _enabled,
      'buffer_bps', _buffer_bps,
      'markup_bps', _markup_bps,
      'min_margin_bps', _min_margin_bps,
      'default_category_id', v_category,
      'sync_now', COALESCE(_sync_now, false),
      'inserted', (v_sync->>'inserted')::int
    )
  );

  RETURN jsonb_build_object(
    'enabled', _enabled,
    'buffer_bps', _buffer_bps,
    'markup_bps', _markup_bps,
    'min_margin_bps', _min_margin_bps,
    'default_category_id', v_category,
    'inserted', (v_sync->>'inserted')::int
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.lhie_reseller_bulk_open(uuid,integer,integer,integer,uuid,boolean,boolean),
  public.lhie_reseller_set_auto_sync(uuid,boolean,integer,integer,integer,uuid,boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.lhie_reseller_bulk_open(uuid,integer,integer,integer,uuid,boolean,boolean),
  public.lhie_reseller_set_auto_sync(uuid,boolean,integer,integer,integer,uuid,boolean)
TO service_role;

-- ---------------------------------------------------------------------------
-- 4) Hook auto-masuk saat sinkron katalog supplier (lhie_save_catalog_snapshot)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_save_catalog_snapshot(
  _actor_id uuid DEFAULT NULL,
  _items jsonb DEFAULT '[]'::jsonb,
  _replace boolean DEFAULT true
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_count integer := 0;
  v_ctrl lhie_private.control;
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

  -- Jika mode auto-masuk reseller aktif, SKU baru yang tersedia otomatis dibuka
  -- di lhie_private.reseller_catalog tanpa menimpa pengaturan item yang sudah ada.
  SELECT * INTO v_ctrl FROM lhie_private.control WHERE singleton;
  IF FOUND AND v_ctrl.reseller_auto_sync THEN
    PERFORM lhie_private.reseller_bulk_sync_internal(
      _actor_id,
      v_ctrl.reseller_buffer_bps,
      v_ctrl.reseller_markup_bps,
      v_ctrl.reseller_min_margin_bps,
      v_ctrl.reseller_default_category_id,
      true,
      false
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
END;
$$;

REVOKE ALL ON FUNCTION public.lhie_save_catalog_snapshot(uuid,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_save_catalog_snapshot(uuid,jsonb,boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 5) Sertakan konfigurasi auto_sync pada lhie_reseller_admin_state
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lhie_reseller_admin_state(_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN jsonb_build_object(
    'items', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.configured DESC, x.supplier_available DESC, x.supplier_name ASC), '[]'::jsonb) FROM (
      SELECT
        ids.lhie_product_id,
        COALESCE(cc.name, rc.default_name) AS supplier_name,
        cc.plan_label,
        cc.stock_available,
        cc.idr_total::text AS supplier_cost_idr,
        COALESCE(cc.is_available AND cc.quantity_available AND COALESCE(cc.stock_available, 1) > 0
          AND cc.idr_eligible AND cc.idr_total IS NOT NULL, false) AS supplier_available,
        (cc.lhie_product_id IS NOT NULL) AS in_supplier_catalog,
        (rc.id IS NOT NULL) AS configured,
        rc.id AS catalog_id,
        COALESCE(rc.enabled, false) AS enabled,
        rc.default_name,
        rc.default_short_description,
        rc.default_description,
        rc.default_category_id,
        rc.default_thumbnail_url,
        rc.max_supplier_cost_idr::text AS max_supplier_cost_idr,
        rc.reseller_cost_idr::text AS reseller_cost_idr,
        rc.min_selling_price_idr::text AS min_selling_price_idr,
        rc.updated_at,
        COALESCE((SELECT count(*)::int FROM lhie_private.product_mapping m
          JOIN public.digital_products p ON p.id = m.product_id
          WHERE m.reseller_catalog_id = rc.id AND p.deleted_at IS NULL), 0) AS reseller_products
      FROM (
        SELECT lhie_product_id FROM lhie_private.catalog_cache
        UNION
        SELECT lhie_product_id FROM lhie_private.reseller_catalog
      ) ids
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = ids.lhie_product_id
      LEFT JOIN lhie_private.reseller_catalog rc ON rc.lhie_product_id = ids.lhie_product_id
    ) x),
    'stores', (SELECT COALESCE(jsonb_agg(to_jsonb(st) ORDER BY st.name), '[]'::jsonb) FROM (
      SELECT s.id, s.name, s.slug, s.status, s.reseller_enabled_at,
        (SELECT count(*)::int FROM public.digital_products p
          WHERE p.store_id = s.id AND p.reseller_catalog_id IS NOT NULL AND p.deleted_at IS NULL) AS reseller_products
      FROM public.stores s
      WHERE s.reseller_enabled
    ) st),
    'metrics', (SELECT jsonb_build_object(
      'orders', COALESCE(count(*) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::int,
      'gross_sales_idr', COALESCE(SUM(i.total) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text,
      'platform_revenue_idr', COALESCE(SUM(LEAST(i.total, j.reseller_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text,
      'supplier_cost_idr', COALESCE(SUM(j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready'), 0)::text,
      'seller_profit_idr', COALESCE(SUM(i.total - LEAST(i.total, j.reseller_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed')), 0)::text
    )
    FROM lhie_private.jobs j
    JOIN public.orders o ON o.id = j.order_id
    JOIN public.order_items i ON i.id = j.order_item_id
    WHERE j.reseller_cost_idr IS NOT NULL),
    'categories', (SELECT COALESCE(jsonb_agg(to_jsonb(ct)), '[]'::jsonb) FROM (
      SELECT id, name, slug FROM public.categories
      WHERE kind = 'product' AND deleted_at IS NULL AND is_active = true
      ORDER BY sort_order ASC, name ASC
    ) ct),
    'auto_sync', (SELECT jsonb_build_object(
      'enabled', c.reseller_auto_sync,
      'buffer_bps', c.reseller_buffer_bps,
      'markup_bps', c.reseller_markup_bps,
      'min_margin_bps', c.reseller_min_margin_bps,
      'default_category_id', c.reseller_default_category_id
    ) FROM lhie_private.control c WHERE c.singleton)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lhie_reseller_admin_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_reseller_admin_state(uuid) TO service_role;

-- ============================================================================
-- Rollback (manual):
--   DROP FUNCTION public.lhie_reseller_bulk_open(uuid,integer,integer,integer,uuid,boolean,boolean),
--     public.lhie_reseller_set_auto_sync(uuid,boolean,integer,integer,integer,uuid,boolean),
--     lhie_private.reseller_bulk_sync_internal(uuid,integer,integer,integer,uuid,boolean,boolean),
--     lhie_private.sanitize_reseller_name(text,text,text);
--   Terapkan ulang definisi public.lhie_save_catalog_snapshot dari 20261201070000
--   dan public.lhie_reseller_admin_state dari 20261203120000.
--   Kolom reseller_* pada lhie_private.control bersifat aditif.
-- ============================================================================
