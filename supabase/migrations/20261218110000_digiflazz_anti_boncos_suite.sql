-- ============================================================================
-- DIGIFLAZZ ANTI-BONCOS SUITE (6 FITUR PROTEKSI PROFIT & OPERASIONAL)
--
-- 1. Tiered Margin Rules per Kategori & Rentang Nominal (selaras ShopeePay QRIS 0% <= Rp500rb)
-- 2. Hard Profit Floor (`min_profit_idr`) & Smart `max_cost_idr` (`<= sell - min_profit`)
-- 3. Batas Maksimal Modal SKU Aktif Otomatis (`max_auto_sku_cost_idr`, default Rp500.000)
-- 4. Pre-Checkout Deposit Guard + Alert WA Saldo Menipis (`deposit_alert_threshold_idr` / `deposit_critical_floor_idr`)
-- 5. Auto-Sync Cron Flag + Price Spike Circuit Breaker (`price_spike_threshold_percent`)
-- 6. Fallback MDR Guard (`fallback_mdr_customer_bearer`) + Guard `multi: false` & Anti-Double-Order
-- ============================================================================

-- 1. Kolom kebijakan anti-boncos pada `digiflazz_private.control`
ALTER TABLE digiflazz_private.control
  ADD COLUMN IF NOT EXISTS min_profit_idr bigint NOT NULL DEFAULT 200
    CHECK (min_profit_idr >= 0 AND min_profit_idr <= 10000000),
  ADD COLUMN IF NOT EXISTS max_auto_sku_cost_idr bigint NOT NULL DEFAULT 500000
    CHECK (max_auto_sku_cost_idr >= 0 AND max_auto_sku_cost_idr <= 100000000),
  ADD COLUMN IF NOT EXISTS deposit_alert_threshold_idr bigint NOT NULL DEFAULT 300000
    CHECK (deposit_alert_threshold_idr >= 0 AND deposit_alert_threshold_idr <= 1000000000),
  ADD COLUMN IF NOT EXISTS deposit_critical_floor_idr bigint NOT NULL DEFAULT 50000
    CHECK (deposit_critical_floor_idr >= 0 AND deposit_critical_floor_idr <= 1000000000),
  ADD COLUMN IF NOT EXISTS enforce_precheckout_deposit_guard boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS price_spike_threshold_percent numeric(6, 2) NOT NULL DEFAULT 10
    CHECK (price_spike_threshold_percent >= 0 AND price_spike_threshold_percent <= 200),
  ADD COLUMN IF NOT EXISTS enforce_non_multi_guard boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS fallback_mdr_customer_bearer boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_sync_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_deposit_alert_at timestamptz,
  ADD COLUMN IF NOT EXISTS tiered_margin_rules jsonb NOT NULL DEFAULT '[
    {"id":"pulsa_small","label":"Pulsa <= Rp50rb","group":"pulsa","min_cost":0,"max_cost":50000,"margin_mode":"fixed","margin_value":500,"round_to":100},
    {"id":"pulsa_large","label":"Pulsa Rp50rb - Rp500rb","group":"pulsa","min_cost":50001,"max_cost":500000,"margin_mode":"fixed","margin_value":900,"round_to":100},
    {"id":"data_small","label":"Paket Data <= Rp50rb","group":"data","min_cost":0,"max_cost":50000,"margin_mode":"fixed","margin_value":600,"round_to":100},
    {"id":"data_large","label":"Paket Data Rp50rb - Rp500rb","group":"data","min_cost":50001,"max_cost":500000,"margin_mode":"fixed","margin_value":1000,"round_to":100},
    {"id":"pln_all","label":"Token PLN <= Rp500rb","group":"pln","min_cost":0,"max_cost":500000,"margin_mode":"fixed","margin_value":1500,"round_to":100},
    {"id":"ewallet_all","label":"E-Wallet <= Rp500rb","group":"ewallet","min_cost":0,"max_cost":500000,"margin_mode":"fixed","margin_value":900,"round_to":100},
    {"id":"games_std","label":"Top-up Game <= Rp500rb","group":"games","min_cost":0,"max_cost":500000,"margin_mode":"percent","margin_value":2,"round_to":100},
    {"id":"other_std","label":"Lainnya <= Rp500rb","group":"lainnya","min_cost":0,"max_cost":500000,"margin_mode":"fixed","margin_value":800,"round_to":100},
    {"id":"high_ticket","label":"Semua Produk > Rp500rb (MDR Guard)","group":"all","min_cost":500001,"max_cost":100000000,"margin_mode":"percent","margin_value":2.5,"round_to":500}
  ]'::jsonb;

-- 2. Kolom pelacakan Price Spike Circuit Breaker pada `digiflazz_private.catalog_cache`
ALTER TABLE digiflazz_private.catalog_cache
  ADD COLUMN IF NOT EXISTS previous_price_idr bigint,
  ADD COLUMN IF NOT EXISTS price_spike_held_at timestamptz,
  ADD COLUMN IF NOT EXISTS price_spike_pct numeric(6, 2);

CREATE INDEX IF NOT EXISTS idx_digiflazz_jobs_sku_customer_created
  ON digiflazz_private.jobs (buyer_sku_code, customer_no, created_at DESC);

-- 3. Helper klasifikasi grup PPOB di SQL (cerminan `resolvePpobGroup` di TypeScript)
CREATE OR REPLACE FUNCTION digiflazz_private.classify_ppob_group(_category text, _brand text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN lower(COALESCE(_category, '')) LIKE '%pln%' OR lower(COALESCE(_brand, '')) LIKE '%pln%' THEN 'pln'
    WHEN lower(COALESCE(_category, '')) LIKE '%data%'
      OR lower(COALESCE(_category, '')) LIKE '%internet%'
      OR lower(COALESCE(_category, '')) LIKE '%masa aktif%' THEN 'data'
    WHEN lower(COALESCE(_category, '')) LIKE '%pulsa%'
      OR lower(COALESCE(_category, '')) LIKE '%sms%'
      OR lower(COALESCE(_category, '')) LIKE '%telpon%'
      OR lower(COALESCE(_category, '')) LIKE '%telepon%' THEN 'pulsa'
    WHEN lower(COALESCE(_category, '')) LIKE '%e-money%'
      OR lower(COALESCE(_category, '')) LIKE '%emoney%'
      OR lower(COALESCE(_category, '')) LIKE '%wallet%'
      OR lower(COALESCE(_category, '')) LIKE '%uang elektronik%'
      OR lower(COALESCE(_brand, '')) ~ '(dana|ovo|gopay|go-pay|shopeepay|linkaja|isaku|maxim|grab|gojek|e-toll|brizzi|flazz|tapcash)' THEN 'ewallet'
    WHEN lower(COALESCE(_category, '')) LIKE '%game%'
      OR lower(COALESCE(_category, '')) LIKE '%voucher%'
      OR lower(COALESCE(_category, '')) LIKE '%streaming%'
      OR lower(COALESCE(_category, '')) LIKE '%tv%' THEN 'games'
    ELSE 'lainnya'
  END;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.classify_ppob_group(text, text) FROM PUBLIC, anon, authenticated;

-- 4. Helper resolusi aturan margin bertingkat berdasarkan grup & harga modal
CREATE OR REPLACE FUNCTION digiflazz_private.resolve_tiered_rule(
  _rules jsonb,
  _group text,
  _cost_idr bigint
)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT elem
  FROM jsonb_array_elements(COALESCE(_rules, '[]'::jsonb)) WITH ORDINALITY AS t(elem, ord)
  WHERE (
    (elem->>'group') = _group
    OR (elem->>'group') = 'all'
  )
    AND _cost_idr >= COALESCE((elem->>'min_cost')::bigint, 0)
    AND _cost_idr <= COALESCE((elem->>'max_cost')::bigint, 1000000000)
  ORDER BY
    CASE WHEN (elem->>'group') = _group THEN 0 ELSE 1 END ASC,
    ord ASC
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.resolve_tiered_rule(jsonb, text, bigint) FROM PUBLIC, anon, authenticated;

-- 5. Perbarui `digiflazz_read_credentials` agar runtime & gateway adapter bisa baca flag anti-boncos
CREATE OR REPLACE FUNCTION public.digiflazz_read_credentials()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', c.enabled,
    'paused', c.paused,
    'mode', c.mode,
    'username', c.username,
    'dev_key_enc', c.dev_key_enc,
    'prod_key_enc', c.prod_key_enc,
    'webhook_secret_enc', c.webhook_secret_enc,
    'has_dev_key', c.dev_key_enc IS NOT NULL,
    'has_prod_key', c.prod_key_enc IS NOT NULL,
    'has_webhook_secret', c.webhook_secret_enc IS NOT NULL,
    'key_updated_at', c.key_updated_at,
    'generation', c.generation,
    'auto_refund_on_permanent_fail', c.auto_refund_on_permanent_fail,
    'storefront_path', c.storefront_path,
    'last_catalog_synced_at', c.last_catalog_synced_at,
    'last_deposit_idr', c.last_deposit_idr,
    'last_deposit_checked_at', c.last_deposit_checked_at,
    'auto_sync_enabled', c.auto_sync_enabled,
    'fallback_mdr_customer_bearer', c.fallback_mdr_customer_bearer,
    'deposit_alert_threshold_idr', c.deposit_alert_threshold_idr,
    'deposit_critical_floor_idr', c.deposit_critical_floor_idr
  )
  FROM digiflazz_private.control c
  WHERE c.singleton;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_read_credentials() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_read_credentials() TO service_role;

-- 6. RPC simpan kebijakan Anti-Boncos & Tiered Pricing Rules
CREATE OR REPLACE FUNCTION public.digiflazz_save_anti_boncos_policy(
  _actor_id uuid,
  _min_profit_idr bigint DEFAULT NULL,
  _max_auto_sku_cost_idr bigint DEFAULT NULL,
  _deposit_alert_threshold_idr bigint DEFAULT NULL,
  _deposit_critical_floor_idr bigint DEFAULT NULL,
  _enforce_precheckout_deposit_guard boolean DEFAULT NULL,
  _price_spike_threshold_percent numeric DEFAULT NULL,
  _enforce_non_multi_guard boolean DEFAULT NULL,
  _fallback_mdr_customer_bearer boolean DEFAULT NULL,
  _auto_sync_enabled boolean DEFAULT NULL,
  _auto_reprice_on_sync boolean DEFAULT NULL,
  _cost_buffer_percent numeric DEFAULT NULL,
  _tiered_margin_rules jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;

  IF _min_profit_idr IS NOT NULL AND (_min_profit_idr < 0 OR _min_profit_idr > 10000000) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;
  IF _max_auto_sku_cost_idr IS NOT NULL AND (_max_auto_sku_cost_idr < 0 OR _max_auto_sku_cost_idr > 100000000) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;
  IF _price_spike_threshold_percent IS NOT NULL AND (_price_spike_threshold_percent < 0 OR _price_spike_threshold_percent > 200) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;
  IF _cost_buffer_percent IS NOT NULL AND (_cost_buffer_percent < 0 OR _cost_buffer_percent > 50) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;
  IF _tiered_margin_rules IS NOT NULL AND jsonb_typeof(_tiered_margin_rules) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;

  UPDATE digiflazz_private.control
  SET
    min_profit_idr = COALESCE(_min_profit_idr, c.min_profit_idr),
    max_auto_sku_cost_idr = COALESCE(_max_auto_sku_cost_idr, c.max_auto_sku_cost_idr),
    deposit_alert_threshold_idr = COALESCE(_deposit_alert_threshold_idr, c.deposit_alert_threshold_idr),
    deposit_critical_floor_idr = COALESCE(_deposit_critical_floor_idr, c.deposit_critical_floor_idr),
    enforce_precheckout_deposit_guard = COALESCE(_enforce_precheckout_deposit_guard, c.enforce_precheckout_deposit_guard),
    price_spike_threshold_percent = COALESCE(_price_spike_threshold_percent, c.price_spike_threshold_percent),
    enforce_non_multi_guard = COALESCE(_enforce_non_multi_guard, c.enforce_non_multi_guard),
    fallback_mdr_customer_bearer = COALESCE(_fallback_mdr_customer_bearer, c.fallback_mdr_customer_bearer),
    auto_sync_enabled = COALESCE(_auto_sync_enabled, c.auto_sync_enabled),
    auto_reprice_on_sync = COALESCE(_auto_reprice_on_sync, c.auto_reprice_on_sync),
    cost_buffer_percent = COALESCE(_cost_buffer_percent, c.cost_buffer_percent),
    tiered_margin_rules = COALESCE(_tiered_margin_rules, c.tiered_margin_rules),
    updated_at = now()
  WHERE singleton;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    'supplier.digiflazz.save_anti_boncos_policy',
    'digiflazz_control',
    NULL,
    jsonb_build_object(
      'min_profit_idr', COALESCE(_min_profit_idr, c.min_profit_idr),
      'max_auto_sku_cost_idr', COALESCE(_max_auto_sku_cost_idr, c.max_auto_sku_cost_idr),
      'deposit_alert_threshold_idr', COALESCE(_deposit_alert_threshold_idr, c.deposit_alert_threshold_idr),
      'deposit_critical_floor_idr', COALESCE(_deposit_critical_floor_idr, c.deposit_critical_floor_idr),
      'price_spike_threshold_percent', COALESCE(_price_spike_threshold_percent, c.price_spike_threshold_percent),
      'auto_sync_enabled', COALESCE(_auto_sync_enabled, c.auto_sync_enabled),
      'fallback_mdr_customer_bearer', COALESCE(_fallback_mdr_customer_bearer, c.fallback_mdr_customer_bearer)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_save_anti_boncos_policy(uuid, bigint, bigint, bigint, bigint, boolean, numeric, boolean, boolean, boolean, boolean, numeric, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_save_anti_boncos_policy(uuid, bigint, bigint, bigint, bigint, boolean, numeric, boolean, boolean, boolean, boolean, numeric, jsonb) TO service_role;

-- 7. RPC terapkan Tiered Margin Rules Anti-Boncos ke seluruh katalog dalam 1 klik
CREATE OR REPLACE FUNCTION public.digiflazz_apply_tiered_pricing(
  _actor_id uuid,
  _include_unpublished boolean DEFAULT false,
  _deactivate_over_cap boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_updated integer := 0;
  v_deactivated_cap integer := 0;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;

  WITH base AS (
    SELECT
      cat.buyer_sku_code,
      cat.product_name,
      cat.category,
      cat.brand,
      cat.price_idr,
      cat.buyer_product_status,
      cat.seller_product_status,
      cat.unlimited_stock,
      cat.stock,
      off.buyer_sku_code IS NOT NULL AS has_offering,
      COALESCE(off.active, false) AS prev_active,
      COALESCE(off.display_name, cat.product_name) AS keep_name,
      COALESCE(off.sort_order, 0) AS keep_sort,
      digiflazz_private.resolve_tiered_rule(
        c.tiered_margin_rules,
        digiflazz_private.classify_ppob_group(cat.category, cat.brand),
        cat.price_idr
      ) AS rule
    FROM digiflazz_private.catalog_cache cat
    LEFT JOIN digiflazz_private.sku_offerings off
      ON off.buyer_sku_code = cat.buyer_sku_code
    WHERE cat.price_idr > 0
      AND (
        off.buyer_sku_code IS NOT NULL
        OR (
          _include_unpublished
          AND cat.buyer_product_status
          AND cat.seller_product_status
          AND (cat.unlimited_stock OR cat.stock > 0)
          AND (c.max_auto_sku_cost_idr = 0 OR cat.price_idr <= c.max_auto_sku_cost_idr)
        )
      )
  ),
  computed AS (
    SELECT
      b.buyer_sku_code,
      b.keep_name,
      b.category,
      b.brand,
      b.price_idr,
      b.keep_sort,
      COALESCE(NULLIF(b.rule->>'margin_mode', ''), c.default_margin_mode) AS r_mode,
      GREATEST(0, COALESCE((b.rule->>'margin_value')::numeric, c.default_margin_value)) AS r_val,
      CASE
        WHEN COALESCE((b.rule->>'round_to')::integer, c.default_round_to) IN (1, 100, 500, 1000)
        THEN COALESCE((b.rule->>'round_to')::integer, c.default_round_to)
        ELSE 100
      END AS r_round,
      CASE
        WHEN NOT b.buyer_product_status THEN false
        WHEN _deactivate_over_cap AND c.max_auto_sku_cost_idr > 0 AND b.price_idr > c.max_auto_sku_cost_idr THEN false
        WHEN NOT b.has_offering AND _include_unpublished THEN true
        ELSE b.prev_active
      END AS next_active
    FROM base b
  ),
  priced AS (
    SELECT
      cm.*,
      GREATEST(
        digiflazz_private.round_up_idr(cm.price_idr::numeric + c.min_profit_idr::numeric, cm.r_round),
        CASE cm.r_mode
          WHEN 'percent' THEN digiflazz_private.round_up_idr(cm.price_idr::numeric * (1 + cm.r_val / 100.0), cm.r_round)
          ELSE digiflazz_private.round_up_idr(cm.price_idr::numeric + cm.r_val, cm.r_round)
        END
      ) AS next_sell,
      round(cm.price_idr::numeric * (1 + GREATEST(0, LEAST(50, c.cost_buffer_percent)) / 100.0))::bigint AS raw_buf
    FROM computed cm
  )
  INSERT INTO digiflazz_private.sku_offerings (
    buyer_sku_code, display_name, category, brand, active,
    margin_mode, margin_value, round_to, selling_price_idr, max_cost_idr,
    sort_order, updated_by, updated_at
  )
  SELECT
    p.buyer_sku_code,
    p.keep_name,
    p.category,
    p.brand,
    p.next_active,
    p.r_mode,
    p.r_val,
    p.r_round,
    p.next_sell,
    LEAST(GREATEST(p.price_idr, p.next_sell - c.min_profit_idr), GREATEST(p.price_idr, p.raw_buf)),
    p.keep_sort,
    _actor_id,
    now()
  FROM priced p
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

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF _deactivate_over_cap AND c.max_auto_sku_cost_idr > 0 THEN
    SELECT count(*)::integer INTO v_deactivated_cap
    FROM digiflazz_private.sku_offerings off
    JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
    WHERE NOT off.active AND cat.price_idr > c.max_auto_sku_cost_idr;
  END IF;

  -- Rilis status price spike pada SKU yang baru saja dikonfirmasi harganya oleh admin
  UPDATE digiflazz_private.catalog_cache
  SET price_spike_held_at = NULL, price_spike_pct = NULL, previous_price_idr = price_idr
  WHERE price_spike_held_at IS NOT NULL;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    'supplier.digiflazz.apply_tiered_pricing',
    'digiflazz_offering',
    NULL,
    jsonb_build_object(
      'updated_count', v_updated,
      'include_unpublished', _include_unpublished,
      'deactivate_over_cap', _deactivate_over_cap,
      'over_cap_inactive', v_deactivated_cap
    )
  );

  RETURN jsonb_build_object(
    'updated_count', v_updated,
    'over_cap_inactive', v_deactivated_cap
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_apply_tiered_pricing(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_apply_tiered_pricing(uuid, boolean, boolean) TO service_role;

-- 8. RPC lepas tahanan Price Spike (1 SKU atau semua)
CREATE OR REPLACE FUNCTION public.digiflazz_release_price_spike(
  _actor_id uuid,
  _buyer_sku_code text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_released integer := 0;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);

  UPDATE digiflazz_private.catalog_cache
  SET
    price_spike_held_at = NULL,
    price_spike_pct = NULL,
    previous_price_idr = price_idr
  WHERE price_spike_held_at IS NOT NULL
    AND (_buyer_sku_code IS NULL OR buyer_sku_code = trim(_buyer_sku_code));

  GET DIAGNOSTICS v_released = ROW_COUNT;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    'supplier.digiflazz.release_price_spike',
    'digiflazz_catalog',
    NULL,
    jsonb_build_object('buyer_sku_code', _buyer_sku_code, 'released_count', v_released)
  );

  RETURN v_released;
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_release_price_spike(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_release_price_spike(uuid, text) TO service_role;

-- 9. RPC atomik cek & catat cooldown Alert WA Saldo Menipis (maks 1x per 120 menit)
CREATE OR REPLACE FUNCTION public.digiflazz_check_and_mark_deposit_alert(
  _cooldown_minutes integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_cooldown interval := make_interval(mins => GREATEST(10, LEAST(1440, COALESCE(_cooldown_minutes, 120))));
BEGIN
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;
  IF NOT FOUND OR NOT c.enabled OR c.last_deposit_idr IS NULL THEN
    RETURN jsonb_build_object('should_alert', false);
  END IF;

  IF c.deposit_alert_threshold_idr <= 0 OR c.last_deposit_idr >= c.deposit_alert_threshold_idr THEN
    RETURN jsonb_build_object(
      'should_alert', false,
      'deposit_idr', c.last_deposit_idr,
      'threshold_idr', c.deposit_alert_threshold_idr
    );
  END IF;

  IF c.last_deposit_alert_at IS NOT NULL AND c.last_deposit_alert_at > now() - v_cooldown THEN
    RETURN jsonb_build_object(
      'should_alert', false,
      'throttled', true,
      'deposit_idr', c.last_deposit_idr,
      'threshold_idr', c.deposit_alert_threshold_idr
    );
  END IF;

  UPDATE digiflazz_private.control
  SET last_deposit_alert_at = now(), updated_at = now()
  WHERE singleton;

  RETURN jsonb_build_object(
    'should_alert', true,
    'deposit_idr', c.last_deposit_idr,
    'threshold_idr', c.deposit_alert_threshold_idr,
    'critical_floor_idr', c.deposit_critical_floor_idr,
    'is_critical', (c.last_deposit_idr < c.deposit_critical_floor_idr)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_check_and_mark_deposit_alert(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_check_and_mark_deposit_alert(integer) TO service_role;

-- 10. Upgrade `digiflazz_save_catalog_snapshot`:
--     - Price Spike Circuit Breaker (>= price_spike_threshold_percent)
--     - Hard Profit Floor (`min_profit_idr`) & Smart `max_cost_idr` pada auto-reprice
--     - Pruning SKU lama + auto-deactivate buyer_product_status = false + sync category/brand/name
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
  v_spike_held integer := 0;
  v_spike_skus jsonb := '[]'::jsonb;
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

  IF v_incoming_count = 0 THEN
    RETURN jsonb_build_object(
      'synced_count', 0,
      'repriced_count', 0,
      'pruned_count', 0,
      'pruned_offerings_count', 0,
      'deactivated_count', 0,
      'spike_held_count', 0,
      'spike_skus', '[]'::jsonb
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
    previous_price_idr,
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
    previous_price_idr = CASE
      WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
      THEN COALESCE(digiflazz_private.catalog_cache.previous_price_idr, digiflazz_private.catalog_cache.price_idr)
      ELSE digiflazz_private.catalog_cache.price_idr
    END,
    price_spike_held_at = CASE
      WHEN c.price_spike_threshold_percent > 0
        AND COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 0
        ) > 0
        AND EXCLUDED.price_idr > COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 0
        )
        AND (
          (EXCLUDED.price_idr - COALESCE(
            CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
              THEN digiflazz_private.catalog_cache.previous_price_idr
              ELSE digiflazz_private.catalog_cache.price_idr
            END, 0
          ))::numeric * 100.0
          / COALESCE(
            CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
              THEN digiflazz_private.catalog_cache.previous_price_idr
              ELSE digiflazz_private.catalog_cache.price_idr
            END, 1
          )::numeric
        ) >= c.price_spike_threshold_percent
      THEN COALESCE(digiflazz_private.catalog_cache.price_spike_held_at, v_sync_ts)
      ELSE NULL
    END,
    price_spike_pct = CASE
      WHEN c.price_spike_threshold_percent > 0
        AND COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 0
        ) > 0
        AND EXCLUDED.price_idr > COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 0
        )
        AND (
          (EXCLUDED.price_idr - COALESCE(
            CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
              THEN digiflazz_private.catalog_cache.previous_price_idr
              ELSE digiflazz_private.catalog_cache.price_idr
            END, 0
          ))::numeric * 100.0
          / COALESCE(
            CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
              THEN digiflazz_private.catalog_cache.previous_price_idr
              ELSE digiflazz_private.catalog_cache.price_idr
            END, 1
          )::numeric
        ) >= c.price_spike_threshold_percent
      THEN round(
        (EXCLUDED.price_idr - COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 0
        ))::numeric * 100.0
        / COALESCE(
          CASE WHEN digiflazz_private.catalog_cache.price_spike_held_at IS NOT NULL
            THEN digiflazz_private.catalog_cache.previous_price_idr
            ELSE digiflazz_private.catalog_cache.price_idr
          END, 1
        )::numeric,
        2
      )
      ELSE NULL
    END,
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

  DELETE FROM digiflazz_private.sku_offerings o
  WHERE NOT (o.buyer_sku_code = ANY(v_synced_skus));
  GET DIAGNOSTICS v_pruned_offerings = ROW_COUNT;

  DELETE FROM digiflazz_private.catalog_cache cat
  WHERE NOT (cat.buyer_sku_code = ANY(v_synced_skus));
  GET DIAGNOSTICS v_pruned_catalog = ROW_COUNT;

  UPDATE digiflazz_private.sku_offerings o
  SET active = false, updated_at = v_sync_ts
  FROM digiflazz_private.catalog_cache cat
  WHERE cat.buyer_sku_code = o.buyer_sku_code
    AND o.active = true
    AND NOT cat.buyer_product_status;
  GET DIAGNOSTICS v_deactivated = ROW_COUNT;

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
        GREATEST(
          digiflazz_private.round_up_idr(cat.price_idr::numeric + c.min_profit_idr::numeric, o.round_to),
          CASE o.margin_mode
            WHEN 'fixed' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric + o.margin_value, o.round_to)
            WHEN 'percent' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric * (1 + o.margin_value / 100.0), o.round_to)
            ELSE o.selling_price_idr
          END
        ) AS next_sell,
        round(cat.price_idr::numeric * (1 + GREATEST(0, LEAST(50, c.cost_buffer_percent)) / 100.0))::bigint AS next_buf
      FROM digiflazz_private.sku_offerings o
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = o.buyer_sku_code
      WHERE o.margin_mode IN ('fixed', 'percent')
        AND cat.price_idr > 0
        AND cat.price_spike_held_at IS NULL
    )
    UPDATE digiflazz_private.sku_offerings o
    SET
      selling_price_idr = GREATEST(calc.cost_idr, calc.next_sell),
      max_cost_idr = LEAST(
        GREATEST(calc.cost_idr, calc.next_sell - c.min_profit_idr),
        GREATEST(calc.cost_idr, calc.next_buf)
      ),
      updated_at = v_sync_ts
    FROM calc
    WHERE o.buyer_sku_code = calc.buyer_sku_code
      AND (
        o.selling_price_idr IS DISTINCT FROM GREATEST(calc.cost_idr, calc.next_sell)
        OR o.max_cost_idr IS DISTINCT FROM LEAST(
          GREATEST(calc.cost_idr, calc.next_sell - c.min_profit_idr),
          GREATEST(calc.cost_idr, calc.next_buf)
        )
      );
    GET DIAGNOSTICS v_repriced = ROW_COUNT;
  END IF;

  SELECT
    count(*)::integer,
    COALESCE(jsonb_agg(jsonb_build_object(
      'sku', t.buyer_sku_code,
      'name', t.product_name,
      'prev', t.previous_price_idr,
      'curr', t.price_idr,
      'pct', t.price_spike_pct
    )), '[]'::jsonb)
  INTO v_spike_held, v_spike_skus
  FROM (
    SELECT buyer_sku_code, product_name, previous_price_idr, price_idr, price_spike_pct
    FROM digiflazz_private.catalog_cache
    WHERE price_spike_held_at = v_sync_ts
    ORDER BY price_spike_pct DESC NULLS LAST
    LIMIT 10
  ) t;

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
        'deactivated_count', v_deactivated,
        'spike_held_count', v_spike_held
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'synced_count', v_count,
    'repriced_count', v_repriced,
    'pruned_count', v_pruned_catalog,
    'pruned_offerings_count', v_pruned_offerings,
    'deactivated_count', v_deactivated,
    'spike_held_count', v_spike_held,
    'spike_skus', v_spike_skus
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) TO service_role;

-- 11. Upgrade `digiflazz_upsert_offering` & `digiflazz_bulk_apply_pricing` dengan Hard Profit Floor & Cap Nominal
CREATE OR REPLACE FUNCTION public.digiflazz_upsert_offering(
  _actor_id uuid,
  _buyer_sku_code text,
  _display_name text,
  _active boolean,
  _margin_mode text,
  _margin_value numeric,
  _round_to integer,
  _selling_price_idr bigint,
  _max_cost_idr bigint,
  _sort_order integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  cat digiflazz_private.catalog_cache%ROWTYPE;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

  SELECT * INTO cat FROM digiflazz_private.catalog_cache WHERE buyer_sku_code = trim(_buyer_sku_code);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SKU_NOT_FOUND';
  END IF;

  IF _selling_price_idr IS NULL OR _selling_price_idr <= 0
    OR _max_cost_idr IS NULL OR _max_cost_idr <= 0
    OR _max_cost_idr > _selling_price_idr
  THEN
    RAISE EXCEPTION 'INVALID_OFFERING_PRICE';
  END IF;

  IF COALESCE(_active, false) AND cat.price_idr > 0 AND (_selling_price_idr - cat.price_idr) < c.min_profit_idr THEN
    RAISE EXCEPTION 'BELOW_MIN_PROFIT';
  END IF;

  IF _margin_mode NOT IN ('percent', 'fixed', 'custom')
    OR _round_to NOT IN (1, 100, 500, 1000)
  THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;

  INSERT INTO digiflazz_private.sku_offerings (
    buyer_sku_code, display_name, category, brand, active,
    margin_mode, margin_value, round_to, selling_price_idr, max_cost_idr,
    sort_order, updated_by, updated_at
  )
  VALUES (
    cat.buyer_sku_code,
    COALESCE(NULLIF(trim(_display_name), ''), cat.product_name),
    cat.category,
    cat.brand,
    COALESCE(_active, false),
    _margin_mode,
    GREATEST(0, COALESCE(_margin_value, 0)),
    _round_to,
    _selling_price_idr,
    _max_cost_idr,
    COALESCE(_sort_order, 0),
    _actor_id,
    now()
  )
  ON CONFLICT (buyer_sku_code) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    category = EXCLUDED.category,
    brand = EXCLUDED.brand,
    active = EXCLUDED.active,
    margin_mode = EXCLUDED.margin_mode,
    margin_value = EXCLUDED.margin_value,
    round_to = EXCLUDED.round_to,
    selling_price_idr = EXCLUDED.selling_price_idr,
    max_cost_idr = EXCLUDED.max_cost_idr,
    sort_order = EXCLUDED.sort_order,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  -- Jika admin secara eksplisit menyetel harga SKU yang sempat kena price spike, lepaskan tahanannya
  IF cat.price_spike_held_at IS NOT NULL THEN
    UPDATE digiflazz_private.catalog_cache
    SET price_spike_held_at = NULL, price_spike_pct = NULL, previous_price_idr = price_idr
    WHERE buyer_sku_code = cat.buyer_sku_code;
  END IF;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    'supplier.digiflazz.upsert_offering',
    'digiflazz_offering',
    NULL,
    jsonb_build_object(
      'buyer_sku_code', cat.buyer_sku_code,
      'active', COALESCE(_active, false),
      'selling_price_idr', _selling_price_idr,
      'max_cost_idr', _max_cost_idr
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_upsert_offering(uuid, text, text, boolean, text, numeric, integer, bigint, bigint, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_upsert_offering(uuid, text, text, boolean, text, numeric, integer, bigint, bigint, integer) TO service_role;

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
  c digiflazz_private.control%ROWTYPE;
  v_affected integer := 0;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton;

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
      GREATEST(
        digiflazz_private.round_up_idr(cat.price_idr::numeric + c.min_profit_idr::numeric, _round_to),
        CASE _margin_mode
          WHEN 'fixed' THEN digiflazz_private.round_up_idr(cat.price_idr::numeric + GREATEST(0, _margin_value), _round_to)
          ELSE digiflazz_private.round_up_idr(cat.price_idr::numeric * (1 + GREATEST(0, _margin_value) / 100.0), _round_to)
        END
      ) AS sell_idr,
      round(cat.price_idr::numeric * (1 + GREATEST(0, LEAST(50, _cost_buffer_percent)) / 100.0))::bigint AS buf_idr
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
    CASE
      WHEN NOT COALESCE(_activate, true) THEN false
      WHEN NOT t.buyer_product_status THEN false
      WHEN c.max_auto_sku_cost_idr > 0 AND t.price_idr > c.max_auto_sku_cost_idr THEN false
      ELSE true
    END,
    _margin_mode,
    GREATEST(0, _margin_value),
    _round_to,
    GREATEST(t.price_idr, t.sell_idr),
    LEAST(
      GREATEST(t.price_idr, t.sell_idr - c.min_profit_idr),
      GREATEST(t.price_idr, t.buf_idr)
    ),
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

-- 12. Upgrade `digiflazz_admin_state` (ekspor kebijakan anti-boncos + metrik risiko profit + kolom price spike)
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
      'previous_price_idr', cat.previous_price_idr::text,
      'price_spike_held_at', cat.price_spike_held_at,
      'price_spike_pct', cat.price_spike_pct::text,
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
        AND cat.price_spike_held_at IS NULL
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
        AND price_spike_held_at IS NULL
    ),
    'offerings_total', (SELECT count(*)::integer FROM digiflazz_private.sku_offerings),
    'offerings_active', (
      SELECT count(*)::integer
      FROM digiflazz_private.sku_offerings off
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
      WHERE off.active AND cat.buyer_product_status
    ),
    'skus_below_min_profit', (
      SELECT count(*)::integer
      FROM digiflazz_private.sku_offerings off
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
      WHERE off.active AND cat.buyer_product_status AND (off.selling_price_idr - cat.price_idr) < c.min_profit_idr
    ),
    'skus_price_spike_held', (
      SELECT count(*)::integer
      FROM digiflazz_private.catalog_cache
      WHERE price_spike_held_at IS NOT NULL
    ),
    'skus_over_max_cost_cap', (
      SELECT count(*)::integer
      FROM digiflazz_private.sku_offerings off
      JOIN digiflazz_private.catalog_cache cat ON cat.buyer_sku_code = off.buyer_sku_code
      WHERE off.active AND c.max_auto_sku_cost_idr > 0 AND cat.price_idr > c.max_auto_sku_cost_idr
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
      'min_profit_idr', c.min_profit_idr::text,
      'max_auto_sku_cost_idr', c.max_auto_sku_cost_idr::text,
      'deposit_alert_threshold_idr', c.deposit_alert_threshold_idr::text,
      'deposit_critical_floor_idr', c.deposit_critical_floor_idr::text,
      'enforce_precheckout_deposit_guard', c.enforce_precheckout_deposit_guard,
      'price_spike_threshold_percent', c.price_spike_threshold_percent::text,
      'enforce_non_multi_guard', c.enforce_non_multi_guard,
      'fallback_mdr_customer_bearer', c.fallback_mdr_customer_bearer,
      'auto_sync_enabled', c.auto_sync_enabled,
      'last_deposit_alert_at', c.last_deposit_alert_at,
      'tiered_margin_rules', c.tiered_margin_rules,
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

-- 13. Upgrade `digiflazz_public_catalog` & `digiflazz_catalog_for_user`:
--     - Ikut menghormati Price Spike Hold dan Pre-Checkout Deposit Guard
--     - Tetap 0 kebocoran `price_idr` / `max_cost_idr` / `seller_name`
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
        AND cat.price_spike_held_at IS NULL
        AND (
          NOT c.enforce_precheckout_deposit_guard
          OR c.last_deposit_idr IS NULL
          OR (c.last_deposit_idr >= c.deposit_critical_floor_idr AND c.last_deposit_idr >= cat.price_idr)
        )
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
        AND cat.price_spike_held_at IS NULL
        AND (
          NOT c.enforce_precheckout_deposit_guard
          OR c.last_deposit_idr IS NULL
          OR (c.last_deposit_idr >= c.deposit_critical_floor_idr AND c.last_deposit_idr >= cat.price_idr)
        )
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

-- 14. Upgrade `digiflazz_create_ppob_order`:
--     - Price Spike Hold guard (`PPOB_PRICE_SPIKE_HOLD`)
--     - Pre-Checkout Deposit Guard (`PPOB_LOW_DEPOSIT`)
--     - Guard `multi: false` & Anti-Double-Order 2 menit (`PPOB_DUPLICATE_NON_MULTI` / `PPOB_COOLDOWN_DUPLICATE`)
CREATE OR REPLACE FUNCTION public.digiflazz_create_ppob_order(
  _user_id uuid,
  _buyer_sku_code text,
  _customer_no text,
  _idempotency_key text,
  _customer_label text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  off digiflazz_private.sku_offerings%ROWTYPE;
  cat digiflazz_private.catalog_cache%ROWTYPE;
  res digiflazz_private.resellers%ROWTYPE;
  v_is_reseller boolean := false;
  v_final_price bigint;
  v_reseller_discount bigint := 0;
  v_today_wib_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta');
  v_today_spend bigint := 0;
  v_clean_sku text := trim(COALESCE(_buyer_sku_code, ''));
  v_clean_target text := trim(COALESCE(_customer_no, ''));
  v_clean_idem text := trim(COALESCE(_idempotency_key, ''));
  v_clean_label text := NULLIF(left(trim(COALESCE(_customer_label, '')), 120), '');
  v_existing_pay record;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_payment_number text;
  v_ref_id text;
  v_expiry timestamptz;
  v_meta jsonb;
  v_checkout_enabled boolean;
BEGIN
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED';
  END IF;
  IF NOT COALESCE(public.has_permission(_user_id, 'orders.create'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF length(v_clean_idem) < 8 OR length(v_clean_idem) > 64 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;
  IF length(v_clean_sku) < 1 OR length(v_clean_sku) > 80 THEN
    RAISE EXCEPTION 'SKU_NOT_FOUND';
  END IF;
  IF length(v_clean_target) < 5 OR length(v_clean_target) > 64 OR v_clean_target ~ '\s' THEN
    RAISE EXCEPTION 'INVALID_TARGET_NUMBER';
  END IF;

  SELECT COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true)
  INTO v_checkout_enabled;
  IF NOT v_checkout_enabled THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  PERFORM pg_advisory_xact_lock(720041, hashtext(_user_id::text || ':' || v_clean_idem));

  SELECT p.id AS payment_id, p.payment_number, o.id AS order_id, o.order_number, o.total
  INTO v_existing_pay
  FROM public.payments p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.user_id = _user_id
    AND p.idempotency_key = v_clean_idem
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'order_id', v_existing_pay.order_id,
      'order_number', v_existing_pay.order_number,
      'payment_id', v_existing_pay.payment_id,
      'payment_number', v_existing_pay.payment_number,
      'total', v_existing_pay.total,
      'duplicate', true
    );
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR SHARE;
  IF NOT FOUND OR NOT c.enabled OR c.paused THEN
    RAISE EXCEPTION 'PPOB_SERVICE_PAUSED';
  END IF;

  SELECT * INTO off
  FROM digiflazz_private.sku_offerings
  WHERE buyer_sku_code = v_clean_sku AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PPOB_SKU_UNAVAILABLE';
  END IF;

  SELECT * INTO cat
  FROM digiflazz_private.catalog_cache
  WHERE buyer_sku_code = off.buyer_sku_code;
  IF NOT FOUND
    OR NOT cat.buyer_product_status
    OR NOT cat.seller_product_status
    OR (NOT cat.unlimited_stock AND cat.stock <= 0)
    OR cat.price_idr <= 0
    OR cat.price_idr > off.max_cost_idr
    OR off.selling_price_idr < cat.price_idr
  THEN
    RAISE EXCEPTION 'PPOB_SKU_UNAVAILABLE';
  END IF;

  IF cat.price_spike_held_at IS NOT NULL THEN
    RAISE EXCEPTION 'PPOB_PRICE_SPIKE_HOLD';
  END IF;

  IF digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off) THEN
    RAISE EXCEPTION 'PPOB_SKU_IN_CUTOFF';
  END IF;

  -- Pre-Checkout Deposit Guard: cegah terima bayar saat deposit Digiflazz di bawah modal / batas kritis
  IF c.enforce_precheckout_deposit_guard AND c.last_deposit_idr IS NOT NULL THEN
    IF c.last_deposit_idr < c.deposit_critical_floor_idr OR c.last_deposit_idr < cat.price_idr THEN
      RAISE EXCEPTION 'PPOB_LOW_DEPOSIT';
    END IF;
  END IF;

  -- Guard Anti-Double-Order (2 menit) & Guard `multi = false` (1x/hari WIB per nomor + SKU)
  IF c.enforce_non_multi_guard THEN
    PERFORM pg_advisory_xact_lock(720053, hashtext(off.buyer_sku_code || ':' || v_clean_target));

    IF EXISTS (
      SELECT 1
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE o.user_id = _user_id
        AND j.buyer_sku_code = off.buyer_sku_code
        AND j.customer_no = v_clean_target
        AND j.created_at >= now() - interval '2 minutes'
        AND o.status NOT IN ('cancelled', 'expired', 'refunded')
        AND j.state <> 'failed_refunded'
    ) THEN
      RAISE EXCEPTION 'PPOB_COOLDOWN_DUPLICATE';
    END IF;

    IF NOT cat.multi AND EXISTS (
      SELECT 1
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE j.buyer_sku_code = off.buyer_sku_code
        AND j.customer_no = v_clean_target
        AND j.created_at >= v_today_wib_start
        AND o.status IN ('paid', 'completed')
        AND j.state IN ('queued', 'dispatching', 'pending', 'succeeded')
    ) THEN
      RAISE EXCEPTION 'PPOB_DUPLICATE_NON_MULTI';
    END IF;
  END IF;

  -- Hitung harga akhir (Reseller Digiflazz aktif mendapat harga khusus >= modal)
  v_final_price := off.selling_price_idr;
  SELECT * INTO res
  FROM digiflazz_private.resellers
  WHERE user_id = _user_id AND enabled = true
  FOR SHARE;

  IF FOUND THEN
    v_is_reseller := true;
    v_final_price := digiflazz_private.compute_reseller_price(
      off.selling_price_idr,
      cat.price_idr,
      res.discount_mode,
      res.discount_value
    );
    v_reseller_discount := GREATEST(0, off.selling_price_idr - v_final_price);

    IF res.daily_limit_idr > 0 THEN
      PERFORM pg_advisory_xact_lock(720049, hashtext(_user_id::text));
      SELECT COALESCE(SUM(j.selling_price_idr), 0)::bigint
      INTO v_today_spend
      FROM digiflazz_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      WHERE o.user_id = _user_id
        AND j.created_at >= v_today_wib_start
        AND j.state <> 'failed_refunded';

      IF v_today_spend + v_final_price > res.daily_limit_idr THEN
        RAISE EXCEPTION 'PPOB_RESELLER_DAILY_LIMIT';
      END IF;
    END IF;
  END IF;

  v_expiry := now() + interval '45 minutes';

  v_meta := jsonb_build_object(
    'ppob', true,
    'supplier', 'digiflazz',
    'buyer_sku_code', off.buyer_sku_code,
    'customer_no', v_clean_target,
    'brand', off.brand,
    'category', off.category,
    'display_name', off.display_name,
    'retail_price_idr', off.selling_price_idr::text
  );
  IF v_is_reseller THEN
    v_meta := v_meta || jsonb_build_object(
      'reseller_applied', true,
      'reseller_tier', res.tier,
      'reseller_discount_idr', v_reseller_discount::text
    );
  END IF;
  IF v_clean_label IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('customer_label', v_clean_label);
  END IF;

  INSERT INTO public.orders (
    user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at
  )
  VALUES (
    _user_id,
    'digital_product',
    'awaiting_payment',
    v_final_price,
    0,
    v_final_price,
    v_final_price,
    'TerasPPOB: ' || off.display_name || ' (' || v_clean_target || ')',
    v_expiry
  )
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (
    order_id, item_type, product_id, store_id, store_name_snapshot,
    name_snapshot, sku_snapshot, unit_price, quantity, total, metadata
  )
  VALUES (
    v_order_id,
    'digital_product',
    NULL,
    NULL,
    'TerasPPOB',
    off.display_name || ' (' || v_clean_target || ')',
    off.buyer_sku_code,
    v_final_price,
    1,
    v_final_price,
    v_meta
  );

  v_ref_id := 'DFZ-' || upper(replace(left(v_order_id::text, 13), '-', '')) || '-' || to_char(now(), 'YYMMDDHH24MISS');

  INSERT INTO digiflazz_private.jobs (
    order_id, ref_id, buyer_sku_code, customer_no,
    max_cost_idr, selling_price_idr, state
  )
  VALUES (
    v_order_id,
    v_ref_id,
    off.buyer_sku_code,
    v_clean_target,
    LEAST(off.max_cost_idr, v_final_price),
    v_final_price,
    'queued'
  );

  INSERT INTO public.invoices (
    order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at
  )
  SELECT
    v_order_id,
    jsonb_build_object('name', pr.full_name, 'email', pr.email),
    'IDR',
    v_final_price,
    0,
    v_final_price,
    'issued',
    v_expiry
  FROM public.profiles pr
  WHERE pr.id = _user_id;

  INSERT INTO public.payments (
    order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at
  )
  VALUES (
    v_order_id,
    _user_id,
    'manual',
    'dana',
    'waiting_payment',
    v_final_price,
    v_clean_idem,
    v_expiry
  )
  RETURNING id, payment_number INTO v_payment_id, v_payment_number;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    v_order_id, NULL, 'awaiting_payment', _user_id, 'customer',
    'Pesanan TerasPPOB dibuat untuk ' || v_clean_target || ', menunggu pembayaran.'
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    _user_id,
    'order.created',
    'Pesanan TerasPPOB dibuat',
    'Pesanan ' || v_order_number || ' (' || off.display_name || ' ke ' || v_clean_target || ') menunggu pembayaran.',
    'order',
    v_order_id,
    '/dashboard/pesanan/' || v_order_id::text,
    jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order_id::text)
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, after_json
  )
  VALUES (
    _user_id,
    'customer',
    'order.create_ppob',
    'order',
    v_order_id,
    jsonb_build_object(
      'buyer_sku_code', off.buyer_sku_code,
      'ref_id', v_ref_id,
      'total', v_final_price,
      'reseller_applied', v_is_reseller,
      'reseller_discount_idr', v_reseller_discount
    )
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'payment_number', v_payment_number,
    'ref_id', v_ref_id,
    'total', v_final_price,
    'reseller_applied', v_is_reseller,
    'duplicate', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) TO service_role;

-- 15. Perbaiki kebijakan default yang sebelumnya Rp0 & buffer 0% -> pasang buffer 1% aman
--     (tidak menimpa harga jual SKU yang sudah ada secara diam-diam; admin dapat klik
--     "Terapkan Rule Anti-Boncos" di Tab Proteksi kapan pun siap)
UPDATE digiflazz_private.control
SET
  cost_buffer_percent = CASE WHEN cost_buffer_percent = 0 THEN 1 ELSE cost_buffer_percent END,
  default_margin_value = CASE WHEN default_margin_mode = 'fixed' AND default_margin_value = 0 THEN 500 ELSE default_margin_value END,
  updated_at = now()
WHERE singleton;
