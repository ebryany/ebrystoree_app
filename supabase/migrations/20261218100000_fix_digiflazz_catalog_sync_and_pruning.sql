-- ============================================================================
-- FIX SINKRONISASI KATALOG DIGIFLAZZ, PRUNING SKU BASI & KONSISTENSI /terasppob
--
-- Akar masalah yang diselesaikan:
-- 1. `digiflazz_save_catalog_snapshot` sebelumnya hanya melakukan UPSERT tanpa
--    menghapus SKU yang sudah hilang/dihapus dari respons `/v1/price-list`
--    Digiflazz, sehingga SKU lama (termasuk yang dulu gangguan) menumpuk di
--    `catalog_cache` dan tetap tayang di `/terasppob`.
-- 2. SKU yang dinonaktifkan pemilik di panel Buyer Digiflazz
--    (`buyer_product_status = false`) tetap `active = true` di `sku_offerings`
--    dan tampil sebagai "Gangguan" di `/terasppob`.
-- 3. Perubahan `category`, `brand`, dan nama produk standar dari Digiflazz
--    tidak ikut diperbarui di `sku_offerings`.
-- 4. Metrik kesiapan di `digiflazz_admin_state` belum menyamakan syarat stok &
--    batas `max_cost_idr` dengan `digiflazz_public_catalog`.
-- ============================================================================

-- 1. Upgrade `digiflazz_save_catalog_snapshot`:
--    - Deduplikasi SKU incoming (anti ERROR 21000 ON CONFLICT)
--    - Pruning aman SKU yang sudah tidak dikembalikan Digiflazz (guard non-empty)
--    - Sinkronisasi category, brand, dan display_name (bila belum dikustomisasi)
--    - Nonaktifkan otomatis `sku_offerings` bila `buyer_product_status = false`
CREATE OR REPLACE FUNCTION public.digiflazz_save_catalog_snapshot(_actor_id uuid, _items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_sync_ts timestamptz := now();
  v_synced_skus text[];
  v_incoming_count integer := 0;
  v_prev_names jsonb := '{}'::jsonb;
  v_count integer := 0;
  v_pruned_offerings integer := 0;
  v_pruned_catalog integer := 0;
  v_deactivated integer := 0;
  v_repriced integer := 0;
BEGIN
  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  END IF;
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_CATALOG_PAYLOAD';
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;

  SELECT COALESCE(array_agg(DISTINCT trim(item->>'buyer_sku_code')), ARRAY[]::text[])
  INTO v_synced_skus
  FROM jsonb_array_elements(_items) AS item
  WHERE length(trim(COALESCE(item->>'buyer_sku_code', ''))) BETWEEN 1 AND 80;

  v_incoming_count := COALESCE(array_length(v_synced_skus, 1), 0);

  -- Guard anti-wipe: jika payload kosong, jangan menghapus cache yang sudah ada
  IF v_incoming_count = 0 THEN
    RETURN jsonb_build_object(
      'synced_count', 0,
      'repriced_count', 0,
      'pruned_count', 0,
      'pruned_offerings_count', 0,
      'deactivated_count', 0
    );
  END IF;

  SELECT COALESCE(jsonb_object_agg(buyer_sku_code, product_name), '{}'::jsonb)
  INTO v_prev_names
  FROM digiflazz_private.catalog_cache;

  INSERT INTO digiflazz_private.catalog_cache (
    buyer_sku_code,
    product_name,
    category,
    brand,
    type,
    seller_name,
    price_idr,
    buyer_product_status,
    seller_product_status,
    unlimited_stock,
    stock,
    multi,
    start_cut_off,
    end_cut_off,
    description,
    fetched_at
  )
  SELECT DISTINCT ON (trim(item->>'buyer_sku_code'))
    trim(item->>'buyer_sku_code'),
    COALESCE(NULLIF(trim(item->>'product_name'), ''), trim(item->>'buyer_sku_code')),
    COALESCE(NULLIF(trim(item->>'category'), ''), 'Lainnya'),
    COALESCE(NULLIF(trim(item->>'brand'), ''), 'Umum'),
    COALESCE(NULLIF(trim(item->>'type'), ''), 'Umum'),
    NULLIF(trim(COALESCE(item->>'seller_name', '')), ''),
    GREATEST(0, COALESCE((item->>'price_idr')::bigint, 0)),
    COALESCE((item->>'buyer_product_status')::boolean, false),
    COALESCE((item->>'seller_product_status')::boolean, false),
    COALESCE((item->>'unlimited_stock')::boolean, false),
    GREATEST(0, COALESCE((item->>'stock')::integer, 0)),
    COALESCE((item->>'multi')::boolean, false),
    COALESCE(trim(item->>'start_cut_off'), ''),
    COALESCE(trim(item->>'end_cut_off'), ''),
    COALESCE(item->>'description', ''),
    v_sync_ts
  FROM jsonb_array_elements(_items) AS item
  WHERE length(trim(COALESCE(item->>'buyer_sku_code', ''))) BETWEEN 1 AND 80
  ORDER BY trim(item->>'buyer_sku_code')
  ON CONFLICT (buyer_sku_code) DO UPDATE SET
    product_name = EXCLUDED.product_name,
    category = EXCLUDED.category,
    brand = EXCLUDED.brand,
    type = EXCLUDED.type,
    seller_name = EXCLUDED.seller_name,
    price_idr = EXCLUDED.price_idr,
    buyer_product_status = EXCLUDED.buyer_product_status,
    seller_product_status = EXCLUDED.seller_product_status,
    unlimited_stock = EXCLUDED.unlimited_stock,
    stock = EXCLUDED.stock,
    multi = EXCLUDED.multi,
    start_cut_off = EXCLUDED.start_cut_off,
    end_cut_off = EXCLUDED.end_cut_off,
    description = EXCLUDED.description,
    fetched_at = EXCLUDED.fetched_at;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- Bersihkan SKU lama yang sudah tidak ada di daftar harga Digiflazz terbaru
  -- (hapus sku_offerings dulu karena FK catalog_cache memakai ON DELETE RESTRICT)
  DELETE FROM digiflazz_private.sku_offerings o
  WHERE NOT (o.buyer_sku_code = ANY(v_synced_skus));
  GET DIAGNOSTICS v_pruned_offerings = ROW_COUNT;

  DELETE FROM digiflazz_private.catalog_cache cat
  WHERE NOT (cat.buyer_sku_code = ANY(v_synced_skus));
  GET DIAGNOSTICS v_pruned_catalog = ROW_COUNT;

  -- Nonaktifkan otomatis SKU yang dimatikan pemilik di panel Buyer Digiflazz
  UPDATE digiflazz_private.sku_offerings o
  SET active = false, updated_at = v_sync_ts
  FROM digiflazz_private.catalog_cache cat
  WHERE cat.buyer_sku_code = o.buyer_sku_code
    AND o.active = true
    AND NOT cat.buyer_product_status;
  GET DIAGNOSTICS v_deactivated = ROW_COUNT;

  -- Sinkronkan kategori, brand, dan nama tampil standar (jika belum dikustomisasi admin)
  UPDATE digiflazz_private.sku_offerings o
  SET
    category = cat.category,
    brand = cat.brand,
    display_name = CASE
      WHEN o.display_name = COALESCE(v_prev_names->>o.buyer_sku_code, '')
        AND length(trim(cat.product_name)) BETWEEN 2 AND 140
      THEN cat.product_name
      ELSE o.display_name
    END,
    updated_at = v_sync_ts
  FROM digiflazz_private.catalog_cache cat
  WHERE cat.buyer_sku_code = o.buyer_sku_code
    AND (
      o.category IS DISTINCT FROM cat.category
      OR o.brand IS DISTINCT FROM cat.brand
      OR (
        o.display_name = COALESCE(v_prev_names->>o.buyer_sku_code, '')
        AND length(trim(cat.product_name)) BETWEEN 2 AND 140
        AND o.display_name IS DISTINCT FROM cat.product_name
      )
    );

  IF c.auto_reprice_on_sync THEN
    WITH calc AS (
      SELECT
        o.buyer_sku_code,
        cat.price_idr AS cost_idr,
        CASE o.margin_mode
          WHEN 'fixed' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric + o.margin_value, o.round_to)
          WHEN 'percent' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric * (1 + o.margin_value / 100.0), o.round_to)
          ELSE o.selling_price_idr
        END AS next_sell,
        round(cat.price_idr::numeric * (1 + c.cost_buffer_percent / 100.0))::bigint AS next_buf
      FROM digiflazz_private.sku_offerings o
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = o.buyer_sku_code
      WHERE o.margin_mode IN ('fixed', 'percent')
        AND cat.price_idr > 0
    )
    UPDATE digiflazz_private.sku_offerings o
    SET
      selling_price_idr = GREATEST(calc.cost_idr, calc.next_sell),
      max_cost_idr = LEAST(GREATEST(calc.cost_idr, calc.next_sell), GREATEST(calc.cost_idr, calc.next_buf)),
      updated_at = v_sync_ts
    FROM calc
    WHERE o.buyer_sku_code = calc.buyer_sku_code
      AND (o.selling_price_idr IS DISTINCT FROM GREATEST(calc.cost_idr, calc.next_sell)
        OR o.max_cost_idr IS DISTINCT FROM LEAST(GREATEST(calc.cost_idr, calc.next_sell), GREATEST(calc.cost_idr, calc.next_buf)));
    GET DIAGNOSTICS v_repriced = ROW_COUNT;
  END IF;

  UPDATE digiflazz_private.control
  SET last_catalog_synced_at = v_sync_ts, updated_at = v_sync_ts
  WHERE singleton;

  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.audit_admin(
      _actor_id,
      'supplier.digiflazz.sync_catalog',
      'digiflazz_catalog',
      NULL,
      jsonb_build_object(
        'synced_count', v_count,
        'repriced_count', v_repriced,
        'pruned_count', v_pruned_catalog,
        'pruned_offerings_count', v_pruned_offerings,
        'deactivated_count', v_deactivated
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'synced_count', v_count,
    'repriced_count', v_repriced,
    'pruned_count', v_pruned_catalog,
    'pruned_offerings_count', v_pruned_offerings,
    'deactivated_count', v_deactivated
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) TO service_role;

-- 2. Upgrade `digiflazz_bulk_apply_pricing`:
--    - Ikut sinkronkan category & brand saat conflict
--    - Saat `_activate = true`, jangan aktifkan SKU yang `buyer_product_status = false`
CREATE OR REPLACE FUNCTION public.digiflazz_bulk_apply_pricing(
  _actor_id uuid,
  _sku_codes text[],
  _margin_mode text,
  _margin_value numeric,
  _round_to integer,
  _cost_buffer_percent numeric,
  _activate boolean DEFAULT true
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_affected integer := 0;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  IF _sku_codes IS NULL OR array_length(_sku_codes, 1) IS NULL THEN
    RETURN 0;
  END IF;
  IF _margin_mode NOT IN ('percent', 'fixed') OR _round_to NOT IN (1, 100, 500, 1000) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;

  WITH target AS (
    SELECT
      cat.buyer_sku_code,
      cat.product_name,
      cat.category,
      cat.brand,
      cat.price_idr,
      cat.buyer_product_status,
      CASE _margin_mode
        WHEN 'fixed' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric + GREATEST(0, _margin_value), _round_to)
        ELSE digiflazz_private.round_up_idr(cat.price_idr::numeric * (1 + GREATEST(0, _margin_value) / 100.0), _round_to)
      END AS sell_idr,
      round(cat.price_idr::numeric * (1 + GREATEST(0, LEAST(100, _cost_buffer_percent)) / 100.0))::bigint AS buf_idr
    FROM digiflazz_private.catalog_cache cat
    WHERE cat.buyer_sku_code = ANY(_sku_codes)
      AND cat.price_idr > 0
  )
  INSERT INTO digiflazz_private.sku_offerings (
    buyer_sku_code, display_name, category, brand, active,
    margin_mode, margin_value, round_to, selling_price_idr, max_cost_idr,
    updated_by, updated_at
  )
  SELECT
    t.buyer_sku_code,
    t.product_name,
    t.category,
    t.brand,
    CASE WHEN COALESCE(_activate, true) THEN t.buyer_product_status ELSE false END,
    _margin_mode,
    GREATEST(0, _margin_value),
    _round_to,
    GREATEST(t.price_idr, t.sell_idr),
    LEAST(GREATEST(t.price_idr, t.sell_idr), GREATEST(t.price_idr, t.buf_idr)),
    _actor_id,
    now()
  FROM target t
  ON CONFLICT (buyer_sku_code) DO UPDATE SET
    category = EXCLUDED.category,
    brand = EXCLUDED.brand,
    active = EXCLUDED.active,
    margin_mode = EXCLUDED.margin_mode,
    margin_value = EXCLUDED.margin_value,
    round_to = EXCLUDED.round_to,
    selling_price_idr = EXCLUDED.selling_price_idr,
    max_cost_idr = EXCLUDED.max_cost_idr,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  GET DIAGNOSTICS v_affected = ROW_COUNT;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    'supplier.digiflazz.bulk_apply_pricing',
    'digiflazz_offering',
    NULL,
    jsonb_build_object(
      'affected', v_affected,
      'margin_mode', _margin_mode,
      'margin_value', _margin_value,
      'round_to', _round_to,
      'activate', COALESCE(_activate, true)
    )
  );
  RETURN v_affected;
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_bulk_apply_pricing(uuid, text[], text, numeric, integer, numeric, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_bulk_apply_pricing(uuid, text[], text, numeric, integer, numeric, boolean) TO service_role;

-- 3. Samakan definisi `catalog_available` dan `offerings.provider_available` di `digiflazz_admin_state`
--    agar konsisten 1:1 dengan etalase `/terasppob`
CREATE OR REPLACE FUNCTION public.digiflazz_admin_state(_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_catalog jsonb;
  v_offerings jsonb;
  v_jobs jsonb;
  v_webhooks jsonb;
  v_sandbox jsonb;
  v_metrics jsonb;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'buyer_sku_code', cat.buyer_sku_code,
      'product_name', cat.product_name,
      'category', cat.category,
      'brand', cat.brand,
      'type', cat.type,
      'seller_name', cat.seller_name,
      'price_idr', cat.price_idr::text,
      'buyer_product_status', cat.buyer_product_status,
      'seller_product_status', cat.seller_product_status,
      'unlimited_stock', cat.unlimited_stock,
      'stock', cat.stock,
      'multi', cat.multi,
      'start_cut_off', cat.start_cut_off,
      'end_cut_off', cat.end_cut_off,
      'description', cat.description,
      'fetched_at', cat.fetched_at,
      'offering_active', off.active,
      'offering_display_name', off.display_name,
      'offering_margin_mode', off.margin_mode,
      'offering_margin_value', off.margin_value::text,
      'offering_round_to', off.round_to,
      'offering_selling_price_idr', off.selling_price_idr::text,
      'offering_max_cost_idr', off.max_cost_idr::text,
      'offering_sort_order', off.sort_order
    ) ORDER BY cat.category, cat.brand, cat.price_idr, cat.buyer_sku_code
  ), '[]'::jsonb)
  INTO v_catalog
  FROM digiflazz_private.catalog_cache cat
  LEFT JOIN digiflazz_private.sku_offerings off
    ON off.buyer_sku_code = cat.buyer_sku_code;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'display_name', off.display_name,
      'category', off.category,
      'brand', off.brand,
      'active', off.active,
      'margin_mode', off.margin_mode,
      'margin_value', off.margin_value::text,
      'round_to', off.round_to,
      'selling_price_idr', off.selling_price_idr::text,
      'max_cost_idr', off.max_cost_idr::text,
      'sort_order', off.sort_order,
      'current_cost_idr', cat.price_idr::text,
      'provider_available', (
        cat.buyer_product_status
        AND cat.seller_product_status
        AND (cat.unlimited_stock OR cat.stock > 0)
        AND cat.price_idr > 0
        AND cat.price_idr <= off.max_cost_idr
      ),
      'updated_at', off.updated_at
    ) ORDER BY off.sort_order, off.category, off.brand, off.selling_price_idr
  ), '[]'::jsonb)
  INTO v_offerings
  FROM digiflazz_private.sku_offerings off
  JOIN digiflazz_private.catalog_cache cat
    ON cat.buyer_sku_code = off.buyer_sku_code;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', j.id,
      'order_id', j.order_id,
      'order_number', o.order_number,
      'ref_id', j.ref_id,
      'buyer_sku_code', j.buyer_sku_code,
      'customer_no', j.customer_no,
      'max_cost_idr', j.max_cost_idr::text,
      'selling_price_idr', j.selling_price_idr::text,
      'actual_cost_idr', j.actual_cost_idr::text,
      'state', j.state,
      'provider_status', j.provider_status,
      'provider_rc', j.provider_rc,
      'provider_message', j.provider_message,
      'provider_sn', j.provider_sn,
      'buyer_last_saldo', j.buyer_last_saldo::text,
      'retry_count', j.retry_count,
      'dispatched_at', j.dispatched_at,
      'last_polled_at', j.last_polled_at,
      'next_attempt_at', j.next_attempt_at,
      'completed_at', j.completed_at,
      'reason', j.reason,
      'created_at', j.created_at
    ) ORDER BY j.created_at DESC
  ), '[]'::jsonb)
  INTO v_jobs
  FROM (
    SELECT * FROM digiflazz_private.jobs ORDER BY created_at DESC LIMIT 100
  ) j
  LEFT JOIN public.orders o ON o.id = j.order_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', w.id,
      'event_type', w.event_type,
      'ref_id', w.ref_id,
      'provider_rc', w.provider_rc,
      'provider_status', w.provider_status,
      'signature_valid', w.signature_valid,
      'processing_status', w.processing_status,
      'error_message', w.error_message,
      'payload_summary', w.payload_summary,
      'received_at', w.received_at
    ) ORDER BY w.received_at DESC
  ), '[]'::jsonb)
  INTO v_webhooks
  FROM (
    SELECT * FROM digiflazz_private.webhook_events ORDER BY received_at DESC LIMIT 60
  ) w;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'ref_id', s.ref_id,
      'buyer_sku_code', s.buyer_sku_code,
      'customer_no', s.customer_no,
      'max_price_idr', s.max_price_idr::text,
      'status', s.status,
      'rc', s.rc,
      'message', s.message,
      'sn', s.sn,
      'price_idr', s.price_idr::text,
      'buyer_last_saldo', s.buyer_last_saldo::text,
      'webhook_received_at', s.webhook_received_at,
      'created_at', s.created_at
    ) ORDER BY s.created_at DESC
  ), '[]'::jsonb)
  INTO v_sandbox
  FROM (
    SELECT * FROM digiflazz_private.sandbox_runs ORDER BY created_at DESC LIMIT 30
  ) s;

  SELECT jsonb_build_object(
    'catalog_total', (SELECT count(*)::integer FROM digiflazz_private.catalog_cache),
    'catalog_available', (
      SELECT count(*)::integer
      FROM digiflazz_private.catalog_cache
      WHERE buyer_product_status
        AND seller_product_status
        AND (unlimited_stock OR stock > 0)
        AND price_idr > 0
    ),
    'offerings_total', (SELECT count(*)::integer FROM digiflazz_private.sku_offerings),
    'offerings_active', (
      SELECT count(*)::integer
      FROM digiflazz_private.sku_offerings off
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
      WHERE off.active AND cat.buyer_product_status
    ),
    'jobs_total', (SELECT count(*)::integer FROM digiflazz_private.jobs),
    'jobs_succeeded', (SELECT count(*)::integer FROM digiflazz_private.jobs WHERE state = 'succeeded'),
    'jobs_pending', (SELECT count(*)::integer FROM digiflazz_private.jobs WHERE state IN ('queued', 'dispatching', 'pending')),
    'jobs_review', (SELECT count(*)::integer FROM digiflazz_private.jobs WHERE state = 'review'),
    'jobs_refunded', (SELECT count(*)::integer FROM digiflazz_private.jobs WHERE state = 'failed_refunded'),
    'gross_revenue_idr', COALESCE((SELECT sum(selling_price_idr) FROM digiflazz_private.jobs WHERE state = 'succeeded'), 0)::text,
    'actual_cost_idr', COALESCE((SELECT sum(COALESCE(actual_cost_idr, max_cost_idr)) FROM digiflazz_private.jobs WHERE state = 'succeeded'), 0)::text,
    'realized_profit_idr', COALESCE((SELECT sum(selling_price_idr - COALESCE(actual_cost_idr, max_cost_idr)) FROM digiflazz_private.jobs WHERE state = 'succeeded'), 0)::text,
    'webhooks_24h', (SELECT count(*)::integer FROM digiflazz_private.webhook_events WHERE received_at >= now() - interval '24 hours'),
    'webhooks_invalid_24h', (SELECT count(*)::integer FROM digiflazz_private.webhook_events WHERE received_at >= now() - interval '24 hours' AND NOT signature_valid)
  ) INTO v_metrics;

  RETURN jsonb_build_object(
    'control', jsonb_build_object(
      'enabled', c.enabled,
      'paused', c.paused,
      'mode', c.mode,
      'username', c.username,
      'has_dev_key', c.dev_key_enc IS NOT NULL,
      'has_prod_key', c.prod_key_enc IS NOT NULL,
      'has_webhook_secret', c.webhook_secret_enc IS NOT NULL,
      'key_updated_at', c.key_updated_at,
      'generation', c.generation,
      'storefront_path', c.storefront_path,
      'auto_refund_on_permanent_fail', c.auto_refund_on_permanent_fail,
      'auto_reprice_on_sync', c.auto_reprice_on_sync,
      'default_margin_mode', c.default_margin_mode,
      'default_margin_value', c.default_margin_value::text,
      'default_round_to', c.default_round_to,
      'cost_buffer_percent', c.cost_buffer_percent::text,
      'last_deposit_idr', c.last_deposit_idr::text,
      'last_deposit_checked_at', c.last_deposit_checked_at,
      'last_catalog_synced_at', c.last_catalog_synced_at,
      'updated_at', c.updated_at
    ),
    'metrics', v_metrics,
    'catalog', v_catalog,
    'offerings', v_offerings,
    'jobs', v_jobs,
    'webhooks', v_webhooks,
    'sandbox_runs', v_sandbox
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_admin_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_admin_state(uuid) TO service_role;

-- 4. Defense-in-depth pada etalase publik & buyer `/terasppob`:
--    SKU yang dimatikan pemilik di Digiflazz (`buyer_product_status = false`) tidak
--    ditayangkan di etalase publik. Tetap 0 kebocoran harga modal / max_cost / seller_name.
CREATE OR REPLACE FUNCTION public.digiflazz_public_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_items jsonb;
BEGIN
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'display_name', off.display_name,
      'category', off.category,
      'brand', off.brand,
      'type', cat.type,
      'selling_price_idr', off.selling_price_idr::text,
      'provider_ready', (
        cat.buyer_product_status
        AND cat.seller_product_status
        AND (cat.unlimited_stock OR cat.stock > 0)
        AND cat.price_idr > 0
        AND cat.price_idr <= off.max_cost_idr
      ),
      'in_cutoff', digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off),
      'start_cut_off', cat.start_cut_off,
      'end_cut_off', cat.end_cut_off,
      'multi', cat.multi,
      'description', left(COALESCE(cat.description, ''), 240),
      'sort_order', off.sort_order
    ) ORDER BY off.sort_order ASC, off.category ASC, off.brand ASC, off.selling_price_idr ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM digiflazz_private.sku_offerings off
  JOIN digiflazz_private.catalog_cache cat
    ON cat.buyer_sku_code = off.buyer_sku_code
  WHERE off.active = true
    AND cat.buyer_product_status = true;

  RETURN jsonb_build_object(
    'service_active', COALESCE(c.enabled AND NOT c.paused, false),
    'storefront_path', COALESCE(c.storefront_path, '/terasppob'),
    'items', v_items
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_public_catalog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digiflazz_public_catalog() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.digiflazz_catalog_for_user(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  r digiflazz_private.resellers%ROWTYPE;
  v_is_reseller boolean := false;
  v_today_wib_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta');
  v_today_spend bigint := 0;
  v_items jsonb;
BEGIN
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

  IF _user_id IS NOT NULL THEN
    SELECT * INTO r
    FROM digiflazz_private.resellers
    WHERE user_id = _user_id AND enabled = true;
    v_is_reseller := FOUND;

    IF v_is_reseller THEN
      SELECT COALESCE(SUM(j.selling_price_idr), 0)::bigint
      INTO v_today_spend
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE o.user_id = _user_id
        AND j.created_at >= v_today_wib_start
        AND j.state <> 'failed_refunded';
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'display_name', off.display_name,
      'category', off.category,
      'brand', off.brand,
      'type', cat.type,
      'selling_price_idr', (
        CASE WHEN v_is_reseller THEN
          digiflazz_private.compute_reseller_price(
            off.selling_price_idr, cat.price_idr, r.discount_mode, r.discount_value
          )
        ELSE off.selling_price_idr END
      )::text,
      'retail_price_idr', off.selling_price_idr::text,
      'provider_ready', (
        cat.buyer_product_status
        AND cat.seller_product_status
        AND (cat.unlimited_stock OR cat.stock > 0)
        AND cat.price_idr > 0
        AND cat.price_idr <= off.max_cost_idr
      ),
      'in_cutoff', digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off),
      'start_cut_off', cat.start_cut_off,
      'end_cut_off', cat.end_cut_off,
      'multi', cat.multi,
      'description', left(COALESCE(cat.description, ''), 240),
      'sort_order', off.sort_order
    ) ORDER BY off.sort_order ASC, off.category ASC, off.brand ASC, off.selling_price_idr ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM digiflazz_private.sku_offerings off
  JOIN digiflazz_private.catalog_cache cat
    ON cat.buyer_sku_code = off.buyer_sku_code
  WHERE off.active = true
    AND cat.buyer_product_status = true;

  RETURN jsonb_build_object(
    'service_active', COALESCE(c.enabled AND NOT c.paused, false),
    'storefront_path', COALESCE(c.storefront_path, '/terasppob'),
    'reseller', CASE WHEN v_is_reseller THEN jsonb_build_object(
      'enabled', true,
      'tier', r.tier,
      'daily_limit_idr', r.daily_limit_idr::text,
      'today_spend_idr', v_today_spend::text
    ) ELSE NULL END,
    'items', v_items
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_catalog_for_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_catalog_for_user(uuid) TO service_role;

-- 5. Pembersihan satu kali (idempoten) untuk SKU basi dari snapshot lama (> 10 menit
--    lebih tua dari sinkronisasi terakhir) serta offering yang sudah dimatikan di Buyer Digiflazz.
--    Tidak menyentuh tabel orders, jobs, payments, maupun credit_ledger.
DO $$
DECLARE
  v_latest timestamptz;
BEGIN
  SELECT max(fetched_at) INTO v_latest FROM digiflazz_private.catalog_cache;
  IF v_latest IS NOT NULL THEN
    DELETE FROM digiflazz_private.sku_offerings o
    USING digiflazz_private.catalog_cache cat
    WHERE cat.buyer_sku_code = o.buyer_sku_code
      AND cat.fetched_at < v_latest - interval '10 minutes';

    DELETE FROM digiflazz_private.catalog_cache
    WHERE fetched_at < v_latest - interval '10 minutes';

    UPDATE digiflazz_private.sku_offerings o
    SET active = false, updated_at = now()
    FROM digiflazz_private.catalog_cache cat
    WHERE cat.buyer_sku_code = o.buyer_sku_code
      AND o.active = true
      AND NOT cat.buyer_product_status;
  END IF;
END $$;
