-- ============================================================================
-- DIGIFLAZZ SUPPLIER PULSA & PPOB FOUNDATION (FASE 1)
--
-- Prinsip keamanan & integritas:
-- 1. Skema terisolasi `digiflazz_private` tanpa eksposur PostgREST.
-- 2. Seluruh tabel mengaktifkan RLS dan `REVOKE ALL` dari PUBLIC/anon/authenticated.
-- 3. Kredensial (`dev_key_enc`, `prod_key_enc`, `webhook_secret_enc`) disimpan hanya
--    sebagai ciphertext AES-256-GCM (`v1:...`) dan tidak pernah dikirim ke browser.
-- 4. Perubahan kredensial/mode/username mewajibkan `paused = true` terlebih dahulu.
-- 5. Hard-guard 85 hari (di bawah batas 90 hari Digiflazz) & jeda >= 65 detik
--    pada cek status prabayar untuk mencegah risiko transaksi ganda (double-debit).
-- 6. Auto-refund ke Saldo Ebrystore (`credit_ledger`) bersifat `service_role`-only,
--    idempoten per order, membalik `platform_revenue_ledger`, dan hanya dipicu
--    untuk kegagalan permanen terkonfirmasi (bukan timeout/rc ambigu).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS digiflazz_private;
REVOKE ALL ON SCHEMA digiflazz_private FROM PUBLIC, anon, authenticated;

-- 1. Konfigurasi & kendali tunggal (singleton)
CREATE TABLE IF NOT EXISTS digiflazz_private.control (
  singleton boolean PRIMARY KEY CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  paused boolean NOT NULL DEFAULT true,
  mode text NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  username text,
  dev_key_enc text,
  prod_key_enc text,
  webhook_secret_enc text,
  key_updated_at timestamptz,
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  storefront_path text NOT NULL DEFAULT '/terasppob' CHECK (storefront_path ~ '^/[a-z0-9/_-]+$'),
  auto_refund_on_permanent_fail boolean NOT NULL DEFAULT true,
  auto_reprice_on_sync boolean NOT NULL DEFAULT false,
  default_margin_mode text NOT NULL DEFAULT 'fixed' CHECK (default_margin_mode IN ('percent', 'fixed')),
  default_margin_value numeric(12, 2) NOT NULL DEFAULT 1500 CHECK (default_margin_value >= 0),
  default_round_to integer NOT NULL DEFAULT 100 CHECK (default_round_to IN (1, 100, 500, 1000)),
  cost_buffer_percent numeric(6, 2) NOT NULL DEFAULT 3 CHECK (cost_buffer_percent >= 0 AND cost_buffer_percent <= 100),
  last_deposit_idr bigint,
  last_deposit_checked_at timestamptz,
  last_catalog_synced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO digiflazz_private.control (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- 2. Cache daftar harga Prabayar Digiflazz (rate-limit 1x / 5 menit)
CREATE TABLE IF NOT EXISTS digiflazz_private.catalog_cache (
  buyer_sku_code text PRIMARY KEY CHECK (length(trim(buyer_sku_code)) BETWEEN 1 AND 80),
  product_name text NOT NULL,
  category text NOT NULL,
  brand text NOT NULL,
  type text NOT NULL DEFAULT 'Umum',
  seller_name text,
  price_idr bigint NOT NULL CHECK (price_idr >= 0),
  buyer_product_status boolean NOT NULL DEFAULT false,
  seller_product_status boolean NOT NULL DEFAULT false,
  unlimited_stock boolean NOT NULL DEFAULT false,
  stock integer NOT NULL DEFAULT 0,
  multi boolean NOT NULL DEFAULT false,
  start_cut_off text NOT NULL DEFAULT '',
  end_cut_off text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_catalog_category_brand
  ON digiflazz_private.catalog_cache (category, brand);
CREATE INDEX IF NOT EXISTS idx_digiflazz_catalog_status
  ON digiflazz_private.catalog_cache (buyer_product_status, seller_product_status);

-- 3. Penawaran SKU terkurasi untuk etalase /terasppob
CREATE TABLE IF NOT EXISTS digiflazz_private.sku_offerings (
  buyer_sku_code text PRIMARY KEY REFERENCES digiflazz_private.catalog_cache(buyer_sku_code) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 2 AND 140),
  category text NOT NULL,
  brand text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  margin_mode text NOT NULL DEFAULT 'fixed' CHECK (margin_mode IN ('percent', 'fixed', 'custom')),
  margin_value numeric(12, 2) NOT NULL DEFAULT 1500 CHECK (margin_value >= 0),
  round_to integer NOT NULL DEFAULT 100 CHECK (round_to IN (1, 100, 500, 1000)),
  selling_price_idr bigint NOT NULL CHECK (selling_price_idr > 0),
  max_cost_idr bigint NOT NULL CHECK (max_cost_idr > 0 AND max_cost_idr <= selling_price_idr),
  sort_order integer NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_offerings_active_cat_brand
  ON digiflazz_private.sku_offerings (active, category, brand, sort_order);

-- 4. Antrean & state machine fulfillment transaksi riil
CREATE TABLE IF NOT EXISTS digiflazz_private.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id),
  ref_id text NOT NULL UNIQUE CHECK (length(trim(ref_id)) BETWEEN 6 AND 64),
  buyer_sku_code text NOT NULL,
  customer_no text NOT NULL CHECK (length(trim(customer_no)) BETWEEN 4 AND 64),
  max_cost_idr bigint NOT NULL CHECK (max_cost_idr > 0),
  selling_price_idr bigint NOT NULL CHECK (selling_price_idr > 0),
  actual_cost_idr bigint CHECK (actual_cost_idr IS NULL OR actual_cost_idr >= 0),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN (
    'queued',
    'dispatching',
    'pending',
    'succeeded',
    'failed_refunded',
    'review'
  )),
  provider_status text,
  provider_rc text,
  provider_message text,
  provider_sn text,
  buyer_last_saldo bigint,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  dispatched_at timestamptz,
  last_polled_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_jobs_active_poll
  ON digiflazz_private.jobs (state, next_attempt_at)
  WHERE state IN ('queued', 'pending');
CREATE INDEX IF NOT EXISTS idx_digiflazz_jobs_created_at
  ON digiflazz_private.jobs (created_at DESC);

-- 5. Audit & deduplikasi webhook Digiflazz
CREATE TABLE IF NOT EXISTS digiflazz_private.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dedup_key text NOT NULL UNIQUE,
  event_type text NOT NULL DEFAULT 'unknown',
  ref_id text,
  provider_rc text,
  provider_status text,
  signature_valid boolean NOT NULL,
  payload_hash text NOT NULL,
  payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN (
    'received',
    'processed',
    'ignored',
    'error'
  )),
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_webhook_events_ref_id
  ON digiflazz_private.webhook_events (ref_id);
CREATE INDEX IF NOT EXISTS idx_digiflazz_webhook_events_received_at
  ON digiflazz_private.webhook_events (received_at DESC);

-- 6. Riwayat uji coba Sandbox dari Dashboard Admin (terpisah dari order produksi)
CREATE TABLE IF NOT EXISTS digiflazz_private.sandbox_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref_id text NOT NULL UNIQUE CHECK (ref_id ~ '^SBX-[A-Za-z0-9_-]{4,56}$'),
  buyer_sku_code text NOT NULL,
  customer_no text NOT NULL,
  max_price_idr bigint,
  status text NOT NULL DEFAULT 'Pending',
  rc text,
  message text,
  sn text,
  price_idr bigint,
  buyer_last_saldo bigint,
  webhook_received_at timestamptz,
  actor_id uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_digiflazz_sandbox_runs_created_at
  ON digiflazz_private.sandbox_runs (created_at DESC);

-- Aktifkan RLS & cabut akses langsung pada seluruh tabel skema privat
ALTER TABLE digiflazz_private.control ENABLE ROW LEVEL SECURITY;
ALTER TABLE digiflazz_private.catalog_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE digiflazz_private.sku_offerings ENABLE ROW LEVEL SECURITY;
ALTER TABLE digiflazz_private.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE digiflazz_private.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE digiflazz_private.sandbox_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA digiflazz_private FROM PUBLIC, anon, authenticated;

-- Helper internal: verifikasi izin ganda admin supplier (`settings.manage` + `payments.verify`)
CREATE OR REPLACE FUNCTION digiflazz_private.assert_supplier_admin(_actor_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _actor_id IS NULL
    OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(_actor_id, 'payments.verify'), false)
  THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.assert_supplier_admin(uuid) FROM PUBLIC, anon, authenticated;

-- Helper internal: catat audit log admin
CREATE OR REPLACE FUNCTION digiflazz_private.audit_admin(
  _actor_id uuid,
  _action text,
  _entity text,
  _entity_id uuid,
  _after jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (
    _actor_id,
    (SELECT string_agg(role::text, ',' ORDER BY role::text) FROM public.user_roles WHERE user_id = _actor_id),
    _action,
    _entity,
    _entity_id,
    _after
  );
$$;
REVOKE ALL ON FUNCTION digiflazz_private.audit_admin(uuid, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Helper internal: pembulatan harga jual ke atas
CREATE OR REPLACE FUNCTION digiflazz_private.round_up_idr(_value numeric, _step integer)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN _value IS NULL OR _value <= 0 THEN 0::bigint
    WHEN _step IS NULL OR _step <= 1 THEN round(_value)::bigint
    ELSE (ceil(_value / _step::numeric) * _step::numeric)::bigint
  END;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.round_up_idr(numeric, integer) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 1: Baca kredensial terenkripsi (khusus server runtime / service_role)
-- ----------------------------------------------------------------------------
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
    'last_catalog_synced_at', c.last_catalog_synced_at
  )
  FROM digiflazz_private.control c
  WHERE c.singleton;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_read_credentials() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_read_credentials() TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 2: Muat status lengkap dashboard Admin `/admin/settings/digiflazz`
-- ----------------------------------------------------------------------------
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
      'provider_available', (cat.buyer_product_status AND cat.seller_product_status),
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
    'catalog_available', (SELECT count(*)::integer FROM digiflazz_private.catalog_cache WHERE buyer_product_status AND seller_product_status),
    'offerings_total', (SELECT count(*)::integer FROM digiflazz_private.sku_offerings),
    'offerings_active', (SELECT count(*)::integer FROM digiflazz_private.sku_offerings WHERE active),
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

-- ----------------------------------------------------------------------------
-- RPC 3: Simpan kredensial / kebijakan koneksi (wajib jeda saat rotasi kunci)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_save_control(
  _actor_id uuid,
  _mode text DEFAULT NULL,
  _username text DEFAULT NULL,
  _dev_key_enc text DEFAULT NULL,
  _prod_key_enc text DEFAULT NULL,
  _webhook_secret_enc text DEFAULT NULL,
  _clear_keys boolean DEFAULT false,
  _enabled boolean DEFAULT NULL,
  _auto_refund_on_permanent_fail boolean DEFAULT NULL,
  _auto_reprice_on_sync boolean DEFAULT NULL,
  _default_margin_mode text DEFAULT NULL,
  _default_margin_value numeric DEFAULT NULL,
  _default_round_to integer DEFAULT NULL,
  _cost_buffer_percent numeric DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_rotating boolean;
  v_next_mode text;
  v_next_username text;
  v_next_dev text;
  v_next_prod text;
  v_next_wh text;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;

  v_rotating := _clear_keys
    OR _dev_key_enc IS NOT NULL
    OR _prod_key_enc IS NOT NULL
    OR _webhook_secret_enc IS NOT NULL
    OR (_mode IS NOT NULL AND _mode IS DISTINCT FROM c.mode)
    OR (_username IS NOT NULL AND trim(_username) IS DISTINCT FROM COALESCE(c.username, ''));

  IF v_rotating AND NOT c.paused THEN
    RAISE EXCEPTION 'SUPPLIER_PAUSE_REQUIRED';
  END IF;

  IF _mode IS NOT NULL AND _mode NOT IN ('sandbox', 'production') THEN
    RAISE EXCEPTION 'INVALID_MODE';
  END IF;
  IF _dev_key_enc IS NOT NULL AND _dev_key_enc !~ '^v1:' THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_CREDENTIALS';
  END IF;
  IF _prod_key_enc IS NOT NULL AND _prod_key_enc !~ '^v1:' THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_CREDENTIALS';
  END IF;
  IF _webhook_secret_enc IS NOT NULL AND _webhook_secret_enc !~ '^v1:' THEN
    RAISE EXCEPTION 'INVALID_SUPPLIER_CREDENTIALS';
  END IF;
  IF _default_margin_mode IS NOT NULL AND _default_margin_mode NOT IN ('percent', 'fixed') THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;
  IF _default_round_to IS NOT NULL AND _default_round_to NOT IN (1, 100, 500, 1000) THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;

  v_next_mode := COALESCE(_mode, c.mode);
  v_next_username := CASE
    WHEN _clear_keys THEN NULL
    WHEN _username IS NOT NULL THEN NULLIF(trim(_username), '')
    ELSE c.username
  END;
  v_next_dev := CASE WHEN _clear_keys THEN NULL ELSE COALESCE(_dev_key_enc, c.dev_key_enc) END;
  v_next_prod := CASE WHEN _clear_keys THEN NULL ELSE COALESCE(_prod_key_enc, c.prod_key_enc) END;
  v_next_wh := CASE WHEN _clear_keys THEN NULL ELSE COALESCE(_webhook_secret_enc, c.webhook_secret_enc) END;

  IF COALESCE(_enabled, false) THEN
    IF v_next_username IS NULL THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
    IF v_next_mode = 'sandbox' AND v_next_dev IS NULL THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
    IF v_next_mode = 'production' AND v_next_prod IS NULL THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
  END IF;

  UPDATE digiflazz_private.control
  SET
    mode = v_next_mode,
    username = v_next_username,
    dev_key_enc = v_next_dev,
    prod_key_enc = v_next_prod,
    webhook_secret_enc = v_next_wh,
    enabled = CASE WHEN _clear_keys THEN false ELSE COALESCE(_enabled, c.enabled) END,
    key_updated_at = CASE WHEN v_rotating THEN now() ELSE c.key_updated_at END,
    generation = CASE WHEN v_rotating THEN gen_random_uuid() ELSE c.generation END,
    auto_refund_on_permanent_fail = COALESCE(_auto_refund_on_permanent_fail, c.auto_refund_on_permanent_fail),
    auto_reprice_on_sync = COALESCE(_auto_reprice_on_sync, c.auto_reprice_on_sync),
    default_margin_mode = COALESCE(_default_margin_mode, c.default_margin_mode),
    default_margin_value = COALESCE(_default_margin_value, c.default_margin_value),
    default_round_to = COALESCE(_default_round_to, c.default_round_to),
    cost_buffer_percent = COALESCE(_cost_buffer_percent, c.cost_buffer_percent),
    updated_at = now()
  WHERE singleton;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    CASE WHEN _clear_keys THEN 'supplier.digiflazz.clear_keys'
         WHEN v_rotating THEN 'supplier.digiflazz.save_credentials'
         ELSE 'supplier.digiflazz.save_policy' END,
    'digiflazz_control',
    NULL,
    jsonb_build_object(
      'mode', v_next_mode,
      'enabled', CASE WHEN _clear_keys THEN false ELSE COALESCE(_enabled, c.enabled) END,
      'has_username', v_next_username IS NOT NULL,
      'has_dev_key', v_next_dev IS NOT NULL,
      'has_prod_key', v_next_prod IS NOT NULL,
      'has_webhook_secret', v_next_wh IS NOT NULL,
      'auto_refund_on_permanent_fail', COALESCE(_auto_refund_on_permanent_fail, c.auto_refund_on_permanent_fail),
      'auto_reprice_on_sync', COALESCE(_auto_reprice_on_sync, c.auto_reprice_on_sync)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_save_control(uuid, text, text, text, text, text, boolean, boolean, boolean, boolean, text, numeric, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_save_control(uuid, text, text, text, text, text, boolean, boolean, boolean, boolean, text, numeric, integer, numeric) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 4: Jeda / Lanjutkan transaksi Digiflazz (emergency kill-switch)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_set_paused(_actor_id uuid, _paused boolean)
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

  IF NOT _paused THEN
    IF NOT c.enabled OR c.username IS NULL THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
    IF (c.mode = 'sandbox' AND c.dev_key_enc IS NULL)
      OR (c.mode = 'production' AND c.prod_key_enc IS NULL)
    THEN
      RAISE EXCEPTION 'SUPPLIER_KEY_REQUIRED';
    END IF;
  END IF;

  UPDATE digiflazz_private.control
  SET paused = _paused, updated_at = now()
  WHERE singleton;

  PERFORM digiflazz_private.audit_admin(
    _actor_id,
    CASE WHEN _paused THEN 'supplier.digiflazz.pause' ELSE 'supplier.digiflazz.resume' END,
    'digiflazz_control',
    NULL,
    jsonb_build_object('paused', _paused, 'mode', c.mode)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_set_paused(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_set_paused(uuid, boolean) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 5: Catat hasil cek saldo deposit Digiflazz
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_record_deposit(_actor_id uuid, _deposit_idr bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  END IF;
  IF _deposit_idr IS NULL OR _deposit_idr < 0 THEN
    RAISE EXCEPTION 'INVALID_DEPOSIT';
  END IF;

  UPDATE digiflazz_private.control
  SET
    last_deposit_idr = _deposit_idr,
    last_deposit_checked_at = now(),
    updated_at = now()
  WHERE singleton;
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_record_deposit(uuid, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_record_deposit(uuid, bigint) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 6: Simpan snapshot katalog price-list Prabayar (termasuk opsi auto-reprice)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_save_catalog_snapshot(_actor_id uuid, _items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  v_count integer := 0;
  v_repriced integer := 0;
BEGIN
  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  END IF;
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_CATALOG_PAYLOAD';
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR UPDATE;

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
  SELECT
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
    now()
  FROM jsonb_array_elements(_items) AS item
  WHERE length(trim(COALESCE(item->>'buyer_sku_code', ''))) BETWEEN 1 AND 80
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
      updated_at = now()
    FROM calc
    WHERE o.buyer_sku_code = calc.buyer_sku_code
      AND (o.selling_price_idr IS DISTINCT FROM GREATEST(calc.cost_idr, calc.next_sell)
        OR o.max_cost_idr IS DISTINCT FROM LEAST(GREATEST(calc.cost_idr, calc.next_sell), GREATEST(calc.cost_idr, calc.next_buf)));
    GET DIAGNOSTICS v_repriced = ROW_COUNT;
  END IF;

  UPDATE digiflazz_private.control
  SET last_catalog_synced_at = now(), updated_at = now()
  WHERE singleton;

  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.audit_admin(
      _actor_id,
      'supplier.digiflazz.sync_catalog',
      'digiflazz_catalog',
      NULL,
      jsonb_build_object('synced_count', v_count, 'repriced_count', v_repriced)
    );
  END IF;

  RETURN jsonb_build_object('synced_count', v_count, 'repriced_count', v_repriced);
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_save_catalog_snapshot(uuid, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 7: Kurasi SKU untuk etalase /terasppob (satuan & massal)
-- ----------------------------------------------------------------------------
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
  cat digiflazz_private.catalog_cache%ROWTYPE;
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);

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

  IF _margin_mode NOT IN ('percent', 'fixed', 'custom')
    OR _round_to NOT IN (1, 100, 500, 1000)
  THEN
    RAISE EXCEPTION 'INVALID_POLICY';
  END IF;

  INSERT INTO digiflazz_private.sku_offerings (
    buyer_sku_code,
    display_name,
    category,
    brand,
    active,
    margin_mode,
    margin_value,
    round_to,
    selling_price_idr,
    max_cost_idr,
    sort_order,
    updated_by,
    updated_at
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
    COALESCE(_activate, true),
    _margin_mode,
    GREATEST(0, _margin_value),
    _round_to,
    GREATEST(t.price_idr, t.sell_idr),
    LEAST(GREATEST(t.price_idr, t.sell_idr), GREATEST(t.price_idr, t.buf_idr)),
    _actor_id,
    now()
  FROM target t
  ON CONFLICT (buyer_sku_code) DO UPDATE SET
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

-- ----------------------------------------------------------------------------
-- RPC 8: Catat uji coba Sandbox (`SBX-...`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_record_sandbox_run(
  _actor_id uuid,
  _ref_id text,
  _buyer_sku_code text,
  _customer_no text,
  _max_price_idr bigint,
  _status text,
  _rc text,
  _message text,
  _sn text,
  _price_idr bigint,
  _buyer_last_saldo bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF _actor_id IS NOT NULL THEN
    PERFORM digiflazz_private.assert_supplier_admin(_actor_id);
  END IF;

  INSERT INTO digiflazz_private.sandbox_runs (
    ref_id, buyer_sku_code, customer_no, max_price_idr,
    status, rc, message, sn, price_idr, buyer_last_saldo, actor_id
  )
  VALUES (
    trim(_ref_id), trim(_buyer_sku_code), trim(_customer_no), _max_price_idr,
    COALESCE(NULLIF(trim(_status), ''), 'Pending'), _rc, _message, NULLIF(trim(COALESCE(_sn, '')), ''),
    _price_idr, _buyer_last_saldo, _actor_id
  )
  ON CONFLICT (ref_id) DO UPDATE SET
    status = EXCLUDED.status,
    rc = COALESCE(EXCLUDED.rc, digiflazz_private.sandbox_runs.rc),
    message = COALESCE(EXCLUDED.message, digiflazz_private.sandbox_runs.message),
    sn = COALESCE(EXCLUDED.sn, digiflazz_private.sandbox_runs.sn),
    price_idr = COALESCE(EXCLUDED.price_idr, digiflazz_private.sandbox_runs.price_idr),
    buyer_last_saldo = COALESCE(EXCLUDED.buyer_last_saldo, digiflazz_private.sandbox_runs.buyer_last_saldo),
    updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_record_sandbox_run(uuid, text, text, text, bigint, text, text, text, text, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_record_sandbox_run(uuid, text, text, text, bigint, text, text, text, text, bigint, bigint) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 9: Catat webhook Digiflazz secara idempoten
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_record_webhook_event(
  _dedup_key text,
  _event_type text,
  _ref_id text,
  _provider_rc text,
  _provider_status text,
  _signature_valid boolean,
  _payload_hash text,
  _payload_summary jsonb,
  _processing_status text DEFAULT 'received',
  _error_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO digiflazz_private.webhook_events (
    dedup_key, event_type, ref_id, provider_rc, provider_status,
    signature_valid, payload_hash, payload_summary, processing_status, error_message
  )
  VALUES (
    _dedup_key, COALESCE(NULLIF(trim(_event_type), ''), 'unknown'), NULLIF(trim(COALESCE(_ref_id, '')), ''),
    _provider_rc, _provider_status, _signature_valid, _payload_hash,
    COALESCE(_payload_summary, '{}'::jsonb), _processing_status, _error_message
  )
  ON CONFLICT (dedup_key) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('inserted', false, 'duplicate', true);
  END IF;
  RETURN jsonb_build_object('inserted', true, 'duplicate', false, 'id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_record_webhook_event(text, text, text, text, text, boolean, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_record_webhook_event(text, text, text, text, text, boolean, text, jsonb, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 10: Auto-refund idempoten ke Saldo Ebrystore (khusus gagal permanen)
-- Mengikuti pola atomik public._service_refund_to_balance tanpa melemahkan dual-control manual.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_auto_refund_order(
  _order_id uuid,
  _reason text,
  _actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.orders%ROWTYPE;
  v_pay_id uuid;
  v_refund public.refunds%ROWTYPE;
  v_idempotency_key text;
  v_clean_reason text;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  v_idempotency_key := 'digiflazz_auto_refund:' || o.id::text;
  IF EXISTS (SELECT 1 FROM public.credit_ledger WHERE idempotency_key = v_idempotency_key) THEN
    RETURN jsonb_build_object('status', 'already_refunded', 'order_id', o.id);
  END IF;

  IF o.status NOT IN ('paid', 'completed') OR o.total <= 0 THEN
    RETURN jsonb_build_object('status', 'skipped_state', 'order_status', o.status);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.refunds
    WHERE order_id = o.id
      AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing', 'completed')
  ) THEN
    RETURN jsonb_build_object('status', 'refund_exists', 'order_id', o.id);
  END IF;

  v_clean_reason := COALESCE(NULLIF(trim(_reason), ''), 'Transaksi Digiflazz gagal permanen.');

  SELECT id INTO v_pay_id
  FROM public.payments
  WHERE order_id = o.id AND status = 'paid'
  ORDER BY paid_at DESC NULLS LAST
  LIMIT 1;

  INSERT INTO public.refunds (
    order_id, payment_id, customer_id, amount, reason, status,
    reviewed_by, reviewed_at, decision_note, processing_reference, processed_at
  )
  VALUES (
    o.id, v_pay_id, o.user_id, o.total, v_clean_reason, 'completed',
    _actor_id, now(), 'Auto-refund transaksi Pulsa/PPOB gagal permanen',
    'SALDO:' || o.order_number, now()
  )
  RETURNING * INTO v_refund;

  INSERT INTO public.credit_ledger (
    user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key
  )
  VALUES (
    o.user_id, 'credit', v_refund.amount, 'refund', v_refund.id, v_refund.refund_number,
    'Saldo dari refund otomatis PPOB ' || v_refund.refund_number, _actor_id, v_idempotency_key
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  IF v_pay_id IS NOT NULL THEN
    UPDATE public.payments SET status = 'refunded' WHERE id = v_pay_id;
  END IF;
  UPDATE public.invoices SET status = 'refunded' WHERE order_id = o.id;
  UPDATE public.orders
  SET
    status = 'refunded',
    cancelled_at = COALESCE(cancelled_at, now()),
    cancellation_reason = COALESCE(cancellation_reason, v_clean_reason)
  WHERE id = o.id;

  IF COALESCE(o.admin_fee, 0) > 0 THEN
    INSERT INTO public.platform_revenue_ledger (
      source_type, source_id, order_id, amount, reference, note, idempotency_key, created_by
    )
    VALUES (
      'adjustment', v_refund.id, o.id, -o.admin_fee,
      'REFUND:' || v_refund.refund_number,
      'Reversal biaya layanan akibat refund otomatis PPOB ' || o.order_number,
      'rev:digiflazz_admin_fee:' || o.id::text,
      _actor_id
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    o.id, o.status, 'refunded', _actor_id, 'system',
    v_clean_reason || ' Dana dikembalikan penuh ke Saldo Ebrystore.'
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    o.user_id,
    'credit_received',
    'Dana transaksi PPOB dikembalikan ke saldo',
    'Pesanan ' || o.order_number || ' gagal diproses provider (' || v_clean_reason || '). Dana telah dikembalikan penuh ke Saldo Ebrystore Anda.',
    'order',
    o.id,
    '/dashboard/saldo',
    jsonb_build_object('target_url', '/dashboard/saldo', 'order_id', o.id, 'refund_id', v_refund.id)
  );

  INSERT INTO public.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason
  )
  VALUES (
    _actor_id,
    CASE WHEN _actor_id IS NULL THEN 'system' ELSE 'admin' END,
    'supplier.digiflazz.auto_refund',
    'order',
    o.id,
    jsonb_build_object('status', o.status),
    jsonb_build_object('status', 'refunded', 'refund_id', v_refund.id, 'amount', o.total),
    v_clean_reason
  );

  RETURN jsonb_build_object('status', 'refunded', 'refund_id', v_refund.id, 'amount', o.total);
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_auto_refund_order(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_auto_refund_order(uuid, text, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 11: Terapkan pembaruan status dari Digiflazz (Webhook atau Reconcile)
-- Menangani `sandbox_runs` (`SBX-...`) dan `jobs` produksi secara atomik.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_apply_provider_update(
  _ref_id text,
  _outcome text,
  _provider_status text,
  _provider_rc text,
  _provider_message text,
  _provider_sn text,
  _actual_cost_idr bigint,
  _buyer_last_saldo bigint,
  _source text DEFAULT 'webhook'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  j digiflazz_private.jobs%ROWTYPE;
  s digiflazz_private.sandbox_runs%ROWTYPE;
  v_refund jsonb;
  v_next_state text;
  v_backoff interval;
BEGIN
  IF _outcome NOT IN ('success', 'pending', 'permanent_fail', 'ambiguous_review', 'rate_limited') THEN
    RAISE EXCEPTION 'INVALID_OUTCOME';
  END IF;

  -- Jalur 1: Cocokkan uji coba Sandbox terlebih dahulu (`SBX-...`)
  SELECT * INTO s FROM digiflazz_private.sandbox_runs WHERE ref_id = trim(_ref_id) FOR UPDATE;
  IF FOUND THEN
    UPDATE digiflazz_private.sandbox_runs
    SET
      status = COALESCE(NULLIF(trim(_provider_status), ''), s.status),
      rc = COALESCE(_provider_rc, s.rc),
      message = COALESCE(_provider_message, s.message),
      sn = COALESCE(NULLIF(trim(COALESCE(_provider_sn, '')), ''), s.sn),
      price_idr = COALESCE(_actual_cost_idr, s.price_idr),
      buyer_last_saldo = COALESCE(_buyer_last_saldo, s.buyer_last_saldo),
      webhook_received_at = CASE WHEN _source = 'webhook' THEN now() ELSE s.webhook_received_at END,
      updated_at = now()
    WHERE id = s.id;

    RETURN jsonb_build_object('target', 'sandbox', 'id', s.id, 'outcome', _outcome);
  END IF;

  -- Jalur 2: Transaksi produksi pada `digiflazz_private.jobs`
  SELECT * INTO j FROM digiflazz_private.jobs WHERE ref_id = trim(_ref_id) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('target', 'none', 'ignored', true);
  END IF;

  -- Jangan menimpa state terminal (`succeeded` atau `failed_refunded`)
  IF j.state IN ('succeeded', 'failed_refunded') THEN
    RETURN jsonb_build_object('target', 'job', 'id', j.id, 'state', j.state, 'terminal', true);
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR SHARE;

  IF _buyer_last_saldo IS NOT NULL AND _buyer_last_saldo >= 0 THEN
    UPDATE digiflazz_private.control
    SET last_deposit_idr = _buyer_last_saldo, last_deposit_checked_at = now(), updated_at = now()
    WHERE singleton;
  END IF;

  IF _outcome = 'success' THEN
    UPDATE digiflazz_private.jobs
    SET
      state = 'succeeded',
      provider_status = COALESCE(NULLIF(trim(_provider_status), ''), 'Sukses'),
      provider_rc = COALESCE(_provider_rc, '00'),
      provider_message = _provider_message,
      provider_sn = NULLIF(trim(COALESCE(_provider_sn, '')), ''),
      actual_cost_idr = COALESCE(_actual_cost_idr, actual_cost_idr),
      buyer_last_saldo = COALESCE(_buyer_last_saldo, buyer_last_saldo),
      last_polled_at = CASE WHEN _source = 'poll' THEN now() ELSE last_polled_at END,
      completed_at = now(),
      reason = NULL,
      updated_at = now()
    WHERE id = j.id;

    RETURN jsonb_build_object('target', 'job', 'id', j.id, 'order_id', j.order_id, 'state', 'succeeded');
  END IF;

  IF _outcome = 'pending' OR _outcome = 'rate_limited' THEN
    v_backoff := CASE
      WHEN j.retry_count < 2 THEN interval '65 seconds'
      WHEN j.retry_count < 5 THEN interval '2 minutes'
      WHEN j.retry_count < 10 THEN interval '5 minutes'
      ELSE interval '10 minutes'
    END;

    UPDATE digiflazz_private.jobs
    SET
      state = 'pending',
      provider_status = COALESCE(NULLIF(trim(_provider_status), ''), 'Pending'),
      provider_rc = COALESCE(_provider_rc, provider_rc),
      provider_message = COALESCE(_provider_message, provider_message),
      buyer_last_saldo = COALESCE(_buyer_last_saldo, buyer_last_saldo),
      retry_count = CASE WHEN _source = 'poll' THEN retry_count + 1 ELSE retry_count END,
      last_polled_at = CASE WHEN _source = 'poll' THEN now() ELSE last_polled_at END,
      next_attempt_at = now() + v_backoff,
      updated_at = now()
    WHERE id = j.id;

    RETURN jsonb_build_object('target', 'job', 'id', j.id, 'order_id', j.order_id, 'state', 'pending');
  END IF;

  IF _outcome = 'permanent_fail' THEN
    IF c.auto_refund_on_permanent_fail THEN
      v_refund := public.digiflazz_auto_refund_order(
        j.order_id,
        'Digiflazz RC ' || COALESCE(_provider_rc, 'gagal') || ': ' || COALESCE(_provider_message, 'Gagal permanen'),
        NULL
      );
      v_next_state := CASE
        WHEN (v_refund->>'status') IN ('refunded', 'already_refunded') THEN 'failed_refunded'
        ELSE 'review'
      END;
    ELSE
      v_next_state := 'review';
    END IF;

    UPDATE digiflazz_private.jobs
    SET
      state = v_next_state,
      provider_status = COALESCE(NULLIF(trim(_provider_status), ''), 'Gagal'),
      provider_rc = _provider_rc,
      provider_message = _provider_message,
      buyer_last_saldo = COALESCE(_buyer_last_saldo, buyer_last_saldo),
      last_polled_at = CASE WHEN _source = 'poll' THEN now() ELSE last_polled_at END,
      completed_at = CASE WHEN v_next_state = 'failed_refunded' THEN now() ELSE completed_at END,
      reason = CASE WHEN v_next_state = 'failed_refunded' THEN 'permanent_fail_auto_refunded' ELSE 'permanent_fail_manual_review' END,
      updated_at = now()
    WHERE id = j.id;

    RETURN jsonb_build_object('target', 'job', 'id', j.id, 'order_id', j.order_id, 'state', v_next_state, 'refund', v_refund);
  END IF;

  -- Ambiguous / gangguan konfigurasi (rc 01, 44, 45, 99, dll): DILARANG auto-refund!
  UPDATE digiflazz_private.jobs
  SET
    state = 'review',
    provider_status = COALESCE(NULLIF(trim(_provider_status), ''), provider_status),
    provider_rc = COALESCE(_provider_rc, provider_rc),
    provider_message = COALESCE(_provider_message, provider_message),
    buyer_last_saldo = COALESCE(_buyer_last_saldo, buyer_last_saldo),
    last_polled_at = CASE WHEN _source = 'poll' THEN now() ELSE last_polled_at END,
    reason = 'ambiguous_rc_' || COALESCE(_provider_rc, 'unknown'),
    updated_at = now()
  WHERE id = j.id;

  RETURN jsonb_build_object('target', 'job', 'id', j.id, 'order_id', j.order_id, 'state', 'review');
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_apply_provider_update(text, text, text, text, text, text, bigint, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_apply_provider_update(text, text, text, text, text, text, bigint, bigint, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 12: Daftar job pending yang aman di-reconcile (HARD-GUARD < 85 hari & >= 65 dtk)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_list_pending_for_reconcile(_limit integer DEFAULT 10)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_safe_limit integer := GREATEST(1, LEAST(COALESCE(_limit, 10), 25));
  v_expired_escalated integer := 0;
  v_items jsonb;
BEGIN
  -- Eskalasi paksa job berumur >= 85 hari ke `review` agar TIDAK PERNAH dipanggil ulang ke Digiflazz!
  UPDATE digiflazz_private.jobs
  SET
    state = 'review',
    reason = 'age_85d_guard_reached',
    updated_at = now()
  WHERE state = 'pending'
    AND dispatched_at IS NOT NULL
    AND dispatched_at < now() - interval '85 days';
  GET DIAGNOSTICS v_expired_escalated = ROW_COUNT;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', j.id,
      'order_id', j.order_id,
      'ref_id', j.ref_id,
      'buyer_sku_code', j.buyer_sku_code,
      'customer_no', j.customer_no,
      'max_cost_idr', j.max_cost_idr::text,
      'dispatched_at', j.dispatched_at,
      'last_polled_at', j.last_polled_at,
      'retry_count', j.retry_count
    )
  ), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT *
    FROM digiflazz_private.jobs
    WHERE state = 'pending'
      AND dispatched_at IS NOT NULL
      AND dispatched_at >= now() - interval '85 days'
      AND next_attempt_at <= now()
      AND (last_polled_at IS NULL OR last_polled_at <= now() - interval '65 seconds')
    ORDER BY next_attempt_at ASC
    LIMIT v_safe_limit
  ) j;

  RETURN jsonb_build_object(
    'escalated_overdue', v_expired_escalated,
    'items', v_items
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_list_pending_for_reconcile(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_list_pending_for_reconcile(integer) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 13: Aksi admin pada job `review` (refund manual ke saldo / tandai selesai manual)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_admin_job_action(
  _actor_id uuid,
  _job_id uuid,
  _action text,
  _note text DEFAULT NULL,
  _manual_sn text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  j digiflazz_private.jobs%ROWTYPE;
  v_refund jsonb;
  v_clean_note text := COALESCE(NULLIF(trim(_note), ''), 'Tindakan admin pada antrean Digiflazz');
BEGIN
  PERFORM digiflazz_private.assert_supplier_admin(_actor_id);

  SELECT * INTO j FROM digiflazz_private.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF _action = 'refund_to_balance' THEN
    IF j.state NOT IN ('review', 'pending') THEN
      RAISE EXCEPTION 'INVALID_STATE';
    END IF;
    v_refund := public.digiflazz_auto_refund_order(j.order_id, v_clean_note, _actor_id);
    IF (v_refund->>'status') NOT IN ('refunded', 'already_refunded') THEN
      RAISE EXCEPTION 'INVALID_STATE';
    END IF;
    UPDATE digiflazz_private.jobs
    SET
      state = 'failed_refunded',
      completed_at = now(),
      reason = 'admin_refunded:' || left(v_clean_note, 120),
      updated_at = now()
    WHERE id = j.id;

    PERFORM digiflazz_private.audit_admin(
      _actor_id,
      'supplier.digiflazz.job_refund',
      'digiflazz_job',
      j.id,
      jsonb_build_object('order_id', j.order_id, 'ref_id', j.ref_id, 'note', v_clean_note)
    );
    RETURN jsonb_build_object('ok', true, 'state', 'failed_refunded', 'refund', v_refund);
  END IF;

  IF _action = 'mark_succeeded' THEN
    IF j.state <> 'review' THEN
      RAISE EXCEPTION 'INVALID_STATE';
    END IF;
    IF length(trim(COALESCE(_manual_sn, ''))) < 3 THEN
      RAISE EXCEPTION 'SN_REQUIRED';
    END IF;
    UPDATE digiflazz_private.jobs
    SET
      state = 'succeeded',
      provider_status = 'Sukses',
      provider_sn = trim(_manual_sn),
      completed_at = now(),
      reason = 'admin_verified_manual:' || left(v_clean_note, 120),
      updated_at = now()
    WHERE id = j.id;

    PERFORM digiflazz_private.audit_admin(
      _actor_id,
      'supplier.digiflazz.job_mark_succeeded',
      'digiflazz_job',
      j.id,
      jsonb_build_object('order_id', j.order_id, 'ref_id', j.ref_id, 'note', v_clean_note)
    );
    RETURN jsonb_build_object('ok', true, 'state', 'succeeded');
  END IF;

  RAISE EXCEPTION 'INVALID_ACTION';
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_admin_job_action(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_admin_job_action(uuid, uuid, text, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 14: Perbarui status pemrosesan webhook event (received -> processed/ignored/error)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_finish_webhook_event(
  _event_id uuid,
  _processing_status text,
  _error_message text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF _processing_status NOT IN ('processed', 'ignored', 'error') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  UPDATE digiflazz_private.webhook_events
  SET
    processing_status = _processing_status,
    error_message = CASE WHEN _error_message IS NULL THEN NULL ELSE left(_error_message, 300) END
  WHERE id = _event_id;
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_finish_webhook_event(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_finish_webhook_event(uuid, text, text) TO service_role;
