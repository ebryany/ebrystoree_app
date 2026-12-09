-- ============================================================================
-- WA COMMERCE (CS VISUAL PRE-PAYMENT + GUEST CHECKOUT QRIS) & AUTO-STRUK IG
--
-- Prinsip Security by Design & Supabase Postgres Best Practices:
--   1. Konfigurasi berada di skema privat `wa_private` (REVOKE ALL dari
--      PUBLIC/anon/authenticated, akses hanya via RPC service_role).
--   2. Semua fitur default OFF (fail-closed) hingga diaktifkan admin
--      berizin `settings.manage`.
--   3. Guest checkout memakai `create_wa_guest_digital_order` (service_role
--      only) dengan validasi harga/stok/reseller/fee/lock idempoten identik
--      `create_digital_order` dan tanpa mengotori `auth.users`.
--   4. Seluruh RLS menggunakan `(SELECT auth.uid())`, index komposit siap
--      untuk pola query dashboard, dan nol penyimpanan plaintext kode/akun.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS wa_private;
REVOKE ALL ON SCHEMA wa_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA wa_private TO service_role;

-- ---------------------------------------------------------------------------
-- 1. Konfigurasi Privat WA Commerce & Auto-Struk Instagram (Singleton)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS wa_private.commerce_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  cs_session_name text NOT NULL DEFAULT 'ebrystore-cs'
    CHECK (cs_session_name ~ '^[a-zA-Z0-9-]{3,50}$'),
  cs_session_id text,
  webhook_id text,
  webhook_url text,
  send_product_preview_images boolean NOT NULL DEFAULT true,
  allow_wa_digital_checkout boolean NOT NULL DEFAULT true,
  allow_wa_service_guidance boolean NOT NULL DEFAULT true,
  debounce_ms integer NOT NULL DEFAULT 4000 CHECK (debounce_ms BETWEEN 1500 AND 15000),
  human_takeover_mute_minutes integer NOT NULL DEFAULT 30 CHECK (human_takeover_mute_minutes BETWEEN 5 AND 240),
  max_replies_per_hour integer NOT NULL DEFAULT 20 CHECK (max_replies_per_hour BETWEEN 3 AND 60),
  brand_notes text NOT NULL DEFAULT '',
  -- Auto-Struk Social Proof -> Instagram (via Composio MCP)
  social_receipt_enabled boolean NOT NULL DEFAULT false,
  social_receipt_mode text NOT NULL DEFAULT 'auto_story'
    CHECK (social_receipt_mode IN ('auto_story', 'approval_queue')),
  social_receipt_format text NOT NULL DEFAULT 'story_9_16'
    CHECK (social_receipt_format IN ('story_9_16', 'feed_4_5')),
  social_receipt_daily_limit integer NOT NULL DEFAULT 6 CHECK (social_receipt_daily_limit BETWEEN 1 AND 15),
  social_receipt_min_interval_minutes integer NOT NULL DEFAULT 45 CHECK (social_receipt_min_interval_minutes BETWEEN 15 AND 360),
  social_receipt_exclude_academic boolean NOT NULL DEFAULT true,
  social_receipt_also_save_testimonial boolean NOT NULL DEFAULT false,
  composio_instagram_account_id text,
  composio_instagram_username text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

INSERT INTO wa_private.commerce_config (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

REVOKE ALL ON TABLE wa_private.commerce_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE wa_private.commerce_config TO service_role;

CREATE OR REPLACE FUNCTION public.wa_read_commerce_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'enabled', enabled,
    'cs_session_name', cs_session_name,
    'cs_session_id', cs_session_id,
    'webhook_id', webhook_id,
    'webhook_url', webhook_url,
    'send_product_preview_images', send_product_preview_images,
    'allow_wa_digital_checkout', allow_wa_digital_checkout,
    'allow_wa_service_guidance', allow_wa_service_guidance,
    'debounce_ms', debounce_ms,
    'human_takeover_mute_minutes', human_takeover_mute_minutes,
    'max_replies_per_hour', max_replies_per_hour,
    'brand_notes', brand_notes,
    'social_receipt_enabled', social_receipt_enabled,
    'social_receipt_mode', social_receipt_mode,
    'social_receipt_format', social_receipt_format,
    'social_receipt_daily_limit', social_receipt_daily_limit,
    'social_receipt_min_interval_minutes', social_receipt_min_interval_minutes,
    'social_receipt_exclude_academic', social_receipt_exclude_academic,
    'social_receipt_also_save_testimonial', social_receipt_also_save_testimonial,
    'composio_instagram_account_id', composio_instagram_account_id,
    'composio_instagram_username', composio_instagram_username,
    'updated_at', updated_at
  )
  FROM wa_private.commerce_config
  WHERE singleton = true;
$$;

CREATE OR REPLACE FUNCTION public.wa_save_commerce_config(
  _actor_id uuid,
  _enabled boolean DEFAULT NULL,
  _cs_session_name text DEFAULT NULL,
  _cs_session_id text DEFAULT NULL,
  _clear_cs_session_id boolean DEFAULT false,
  _webhook_id text DEFAULT NULL,
  _clear_webhook boolean DEFAULT false,
  _webhook_url text DEFAULT NULL,
  _send_product_preview_images boolean DEFAULT NULL,
  _allow_wa_digital_checkout boolean DEFAULT NULL,
  _allow_wa_service_guidance boolean DEFAULT NULL,
  _debounce_ms integer DEFAULT NULL,
  _human_takeover_mute_minutes integer DEFAULT NULL,
  _max_replies_per_hour integer DEFAULT NULL,
  _brand_notes text DEFAULT NULL,
  _social_receipt_enabled boolean DEFAULT NULL,
  _social_receipt_mode text DEFAULT NULL,
  _social_receipt_format text DEFAULT NULL,
  _social_receipt_daily_limit integer DEFAULT NULL,
  _social_receipt_min_interval_minutes integer DEFAULT NULL,
  _social_receipt_exclude_academic boolean DEFAULT NULL,
  _social_receipt_also_save_testimonial boolean DEFAULT NULL,
  _composio_instagram_account_id text DEFAULT NULL,
  _composio_instagram_username text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  cur wa_private.commerce_config;
BEGIN
  IF _actor_id IS NULL OR NOT COALESCE(public.has_permission(_actor_id, 'settings.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO cur FROM wa_private.commerce_config WHERE singleton = true FOR UPDATE;

  UPDATE wa_private.commerce_config
  SET
    enabled = COALESCE(_enabled, cur.enabled),
    cs_session_name = COALESCE(NULLIF(trim(_cs_session_name), ''), cur.cs_session_name),
    cs_session_id = CASE
      WHEN COALESCE(_clear_cs_session_id, false) THEN NULL
      WHEN _cs_session_id IS NOT NULL THEN NULLIF(trim(_cs_session_id), '')
      ELSE cur.cs_session_id
    END,
    webhook_id = CASE
      WHEN COALESCE(_clear_webhook, false) THEN NULL
      WHEN _webhook_id IS NOT NULL THEN NULLIF(trim(_webhook_id), '')
      ELSE cur.webhook_id
    END,
    webhook_url = CASE
      WHEN COALESCE(_clear_webhook, false) THEN NULL
      WHEN _webhook_url IS NOT NULL THEN NULLIF(trim(_webhook_url), '')
      ELSE cur.webhook_url
    END,
    send_product_preview_images = COALESCE(_send_product_preview_images, cur.send_product_preview_images),
    allow_wa_digital_checkout = COALESCE(_allow_wa_digital_checkout, cur.allow_wa_digital_checkout),
    allow_wa_service_guidance = COALESCE(_allow_wa_service_guidance, cur.allow_wa_service_guidance),
    debounce_ms = COALESCE(_debounce_ms, cur.debounce_ms),
    human_takeover_mute_minutes = COALESCE(_human_takeover_mute_minutes, cur.human_takeover_mute_minutes),
    max_replies_per_hour = COALESCE(_max_replies_per_hour, cur.max_replies_per_hour),
    brand_notes = CASE WHEN _brand_notes IS NOT NULL THEN left(trim(_brand_notes), 1500) ELSE cur.brand_notes END,
    social_receipt_enabled = COALESCE(_social_receipt_enabled, cur.social_receipt_enabled),
    social_receipt_mode = COALESCE(NULLIF(trim(_social_receipt_mode), ''), cur.social_receipt_mode),
    social_receipt_format = COALESCE(NULLIF(trim(_social_receipt_format), ''), cur.social_receipt_format),
    social_receipt_daily_limit = COALESCE(_social_receipt_daily_limit, cur.social_receipt_daily_limit),
    social_receipt_min_interval_minutes = COALESCE(_social_receipt_min_interval_minutes, cur.social_receipt_min_interval_minutes),
    social_receipt_exclude_academic = COALESCE(_social_receipt_exclude_academic, cur.social_receipt_exclude_academic),
    social_receipt_also_save_testimonial = COALESCE(_social_receipt_also_save_testimonial, cur.social_receipt_also_save_testimonial),
    composio_instagram_account_id = CASE
      WHEN _composio_instagram_account_id IS NOT NULL THEN NULLIF(trim(_composio_instagram_account_id), '')
      ELSE cur.composio_instagram_account_id
    END,
    composio_instagram_username = CASE
      WHEN _composio_instagram_username IS NOT NULL THEN NULLIF(trim(_composio_instagram_username), '')
      ELSE cur.composio_instagram_username
    END,
    updated_at = now(),
    updated_by = _actor_id
  WHERE singleton = true;

  RETURN public.wa_read_commerce_config();
END;
$$;

REVOKE ALL ON FUNCTION public.wa_read_commerce_config() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_read_commerce_config() TO service_role;

REVOKE ALL ON FUNCTION public.wa_save_commerce_config(
  uuid, boolean, text, text, boolean, text, boolean, text,
  boolean, boolean, boolean, integer, integer, integer, text,
  boolean, text, text, integer, integer, boolean, boolean, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_save_commerce_config(
  uuid, boolean, text, text, boolean, text, boolean, text,
  boolean, boolean, boolean, integer, integer, integer, text,
  boolean, text, text, integer, integer, boolean, boolean, text, text
) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Sesi, Pesan & Order WA Commerce (Zone B Terisolasi, Anti-Ban & Anti-IDOR)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wa_cs_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id text NOT NULL UNIQUE,
  phone_digits text NOT NULL,
  phone_masked text NOT NULL,
  push_name text,
  linked_user_id uuid,
  mode text NOT NULL DEFAULT 'ai_active'
    CHECK (mode IN ('ai_active', 'human_handover', 'muted', 'blocked_loop')),
  muted_until timestamptz,
  escalation_reason text,
  active_product_id uuid REFERENCES public.digital_products(id) ON DELETE SET NULL,
  active_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  hourly_reply_count integer NOT NULL DEFAULT 0 CHECK (hourly_reply_count >= 0),
  hourly_window_start timestamptz NOT NULL DEFAULT now(),
  repeat_inbound_hash text,
  repeat_inbound_count integer NOT NULL DEFAULT 0 CHECK (repeat_inbound_count >= 0),
  last_message_preview text,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_cs_sessions_mode_last
  ON public.wa_cs_sessions (mode, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_cs_sessions_phone
  ON public.wa_cs_sessions (phone_digits);

REVOKE ALL ON TABLE public.wa_cs_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_cs_sessions TO authenticated;
GRANT ALL ON TABLE public.wa_cs_sessions TO service_role;

ALTER TABLE public.wa_cs_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_cs_sessions_staff_select ON public.wa_cs_sessions;
CREATE POLICY wa_cs_sessions_staff_select
  ON public.wa_cs_sessions
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.view')
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

DROP TRIGGER IF EXISTS wa_cs_sessions_set_updated_at ON public.wa_cs_sessions;
CREATE TRIGGER wa_cs_sessions_set_updated_at
  BEFORE UPDATE ON public.wa_cs_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.wa_cs_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.wa_cs_sessions(id) ON DELETE CASCADE,
  wa_message_id text UNIQUE,
  idempotency_key text UNIQUE,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  sender_kind text NOT NULL CHECK (sender_kind IN ('buyer', 'ai', 'human_admin', 'system')),
  message_type text NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'image', 'album', 'qris', 'system')),
  body_redacted text NOT NULL DEFAULT '',
  tool_summary_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  tokens_used integer NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  cost_microusd integer NOT NULL DEFAULT 0 CHECK (cost_microusd >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_cs_messages_session_created
  ON public.wa_cs_messages (session_id, created_at DESC);

REVOKE ALL ON TABLE public.wa_cs_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_cs_messages TO authenticated;
GRANT ALL ON TABLE public.wa_cs_messages TO service_role;

ALTER TABLE public.wa_cs_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_cs_messages_staff_select ON public.wa_cs_messages;
CREATE POLICY wa_cs_messages_staff_select
  ON public.wa_cs_messages
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.view')
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

CREATE TABLE IF NOT EXISTS public.wa_cs_orders (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.wa_cs_sessions(id) ON DELETE SET NULL,
  chat_id text NOT NULL,
  phone_digits text NOT NULL,
  guest_name text,
  guest_user_id uuid NOT NULL,
  is_guest boolean NOT NULL DEFAULT true,
  cs_session_name text NOT NULL DEFAULT 'ebrystore-cs',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_cs_orders_phone_created
  ON public.wa_cs_orders (phone_digits, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_cs_orders_session
  ON public.wa_cs_orders (session_id);

REVOKE ALL ON TABLE public.wa_cs_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_cs_orders TO authenticated;
GRANT ALL ON TABLE public.wa_cs_orders TO service_role;

ALTER TABLE public.wa_cs_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_cs_orders_staff_select ON public.wa_cs_orders;
CREATE POLICY wa_cs_orders_staff_select
  ON public.wa_cs_orders
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.view')
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

-- ---------------------------------------------------------------------------
-- 3. Antrean & Riwayat Auto-Struk Social Proof -> Instagram (Idempoten, Zero PII)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wa_social_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  order_number_masked text NOT NULL,
  buyer_label_masked text NOT NULL,
  product_title_public text NOT NULL,
  channel_label text NOT NULL DEFAULT 'Ebrystore',
  format text NOT NULL DEFAULT 'story_9_16'
    CHECK (format IN ('story_9_16', 'feed_4_5')),
  storage_path text NOT NULL,
  public_image_url text NOT NULL,
  caption text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'queued', 'published', 'rejected', 'skipped_quota', 'skipped_policy', 'failed')),
  ig_media_id text,
  ig_permalink text,
  error text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_social_receipts_status_created
  ON public.wa_social_receipts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_social_receipts_published
  ON public.wa_social_receipts (published_at DESC)
  WHERE status = 'published';

REVOKE ALL ON TABLE public.wa_social_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_social_receipts TO authenticated;
GRANT ALL ON TABLE public.wa_social_receipts TO service_role;

ALTER TABLE public.wa_social_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_social_receipts_staff_select ON public.wa_social_receipts;
CREATE POLICY wa_social_receipts_staff_select
  ON public.wa_social_receipts
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.view')
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
  );

DROP TRIGGER IF EXISTS wa_social_receipts_set_updated_at ON public.wa_social_receipts;
CREATE TRIGGER wa_social_receipts_set_updated_at
  BEFORE UPDATE ON public.wa_social_receipts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. RPC Guest Checkout Digital via WhatsApp (service_role only, 100% Parity)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_wa_guest_digital_order(
  _buyer_user_id uuid,
  _is_guest boolean,
  _session_id uuid,
  _chat_id text,
  _guest_phone text,
  _guest_name text,
  _cs_session_name text,
  _product_id uuid,
  _quantity integer,
  _idempotency_key text,
  _customer_note text DEFAULT NULL::text,
  _variant_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_p record;
  v_qty integer;
  v_unit bigint;
  v_subtotal bigint;
  v_min_sub bigint;
  v_fee bigint;
  v_total bigint;
  v_order_id uuid;
  v_order_number text;
  v_payment_id uuid;
  v_item_id uuid;
  v_expiry timestamptz;
  v_existing_order uuid;
  v_existing_payment uuid;
  v_store public.stores;
  v_variant record;
  v_variant_id uuid;
  v_variant_name text;
  v_item_name text;
  v_meta jsonb;
  v_supplier lhie_private.product_mapping;
  v_pending_qty bigint := 0;
  v_lhie_mins integer;
  v_reseller_cost bigint;
  v_clean_phone text;
  v_clean_name text;
  v_invoice_snapshot jsonb;
BEGIN
  IF _buyer_user_id IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  v_clean_phone := regexp_replace(COALESCE(_guest_phone, ''), '[^0-9]', '', 'g');
  IF length(v_clean_phone) < 9 OR length(v_clean_phone) > 16 THEN
    RAISE EXCEPTION 'INVALID_GUEST_PHONE';
  END IF;
  v_clean_name := COALESCE(NULLIF(left(trim(COALESCE(_guest_name, '')), 80), ''), 'Pembeli WhatsApp');

  PERFORM pg_advisory_xact_lock(710004, hashtext(_idempotency_key));

  SELECT o.id, p.id, o.order_number
    INTO v_existing_order, v_existing_payment, v_order_number
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
   WHERE p.idempotency_key = _idempotency_key
     AND o.user_id = _buyer_user_id
   LIMIT 1;

  IF v_existing_order IS NOT NULL THEN
    RETURN jsonb_build_object(
      'order_id', v_existing_order,
      'payment_id', v_existing_payment,
      'order_number', v_order_number,
      'duplicate', true
    );
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_digital_products'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'FEATURE_DISABLED';
  END IF;

  SELECT * INTO v_p
    FROM public.digital_products
   WHERE id = _product_id
     AND status = 'published'
     AND deleted_at IS NULL
     AND moderation_status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;

  IF v_p.store_id IS NOT NULL THEN
    SELECT * INTO v_store FROM public.stores WHERE id = v_p.store_id;
    IF NOT FOUND OR v_store.status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'STORE_SUSPENDED';
    END IF;
    IF NOT COALESCE(_is_guest, true) AND v_store.owner_id = _buyer_user_id THEN
      RAISE EXCEPTION 'SELF_PURCHASE_DENIED';
    END IF;
  END IF;

  PERFORM 1 FROM lhie_private.control WHERE singleton FOR SHARE;
  SELECT * INTO v_supplier FROM lhie_private.product_mapping WHERE product_id = v_p.id FOR UPDATE;
  v_qty := GREATEST(1, LEAST(COALESCE(_quantity, 1), 10));

  IF v_supplier.product_id IS NOT NULL THEN
    IF v_p.delivery_mode IS DISTINCT FROM 'code'
       OR (v_p.store_id IS NOT NULL
           AND NOT COALESCE(v_store.is_platform, false)
           AND v_supplier.ownership_kind IS DISTINCT FROM 'reseller')
       OR (v_supplier.ownership_kind = 'reseller'
           AND (v_p.store_id IS NULL OR v_supplier.store_id IS DISTINCT FROM v_p.store_id))
    THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE';
    END IF;
    IF COALESCE(_quantity, 1) <> 1 THEN RAISE EXCEPTION 'INVALID_SUPPLIER_QUANTITY'; END IF;
    IF NOT COALESCE(public.lhie_product_available(v_p.id), false) THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;

    -- Anti-pending per nomor WA pembeli (tidak memblokir guest lain)
    IF EXISTS (
      SELECT 1
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        LEFT JOIN public.wa_cs_orders wco ON wco.order_id = o.id
       WHERE oi.product_id = v_p.id
         AND (o.user_id = _buyer_user_id OR wco.phone_digits = v_clean_phone)
         AND o.status IN ('awaiting_payment', 'payment_under_review')
         AND (o.status = 'payment_under_review' OR o.expired_at IS NULL OR o.expired_at > now())
    ) THEN
      RAISE EXCEPTION 'USER_ORDER_PENDING';
    END IF;
  ELSIF COALESCE(v_p.delivery_mode, 'shared') IN ('unique', 'code') THEN
    v_qty := 1;
    SELECT * INTO v_p
      FROM public.digital_products
     WHERE id = _product_id
       AND status = 'published'
       AND deleted_at IS NULL
       AND moderation_status = 'approved'
       FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;

    SELECT COALESCE(SUM(oi.quantity), 0) INTO v_pending_qty
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
     WHERE oi.product_id = v_p.id
       AND oi.item_type = 'digital_product'
       AND o.status IN ('awaiting_payment', 'payment_under_review')
       AND (o.status = 'payment_under_review' OR o.expired_at IS NULL OR o.expired_at > now());

    IF (COALESCE(v_p.available_stock, 0) - v_pending_qty) < 1 THEN
      RAISE EXCEPTION 'OUT_OF_STOCK';
    END IF;
  END IF;

  IF _variant_id IS NOT NULL THEN
    IF COALESCE(v_p.delivery_mode, 'shared') <> 'shared' THEN
      RAISE EXCEPTION 'VARIANT_UNAVAILABLE';
    END IF;
    SELECT id, name, price, discount_price INTO v_variant
      FROM public.product_variants
     WHERE id = _variant_id AND product_id = v_p.id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    v_unit := CASE
      WHEN v_variant.discount_price IS NOT NULL AND v_variant.discount_price < v_variant.price
        THEN v_variant.discount_price
      ELSE v_variant.price
    END;
    v_variant_id := v_variant.id;
    v_variant_name := v_variant.name;
    v_item_name := v_p.name || ' - ' || v_variant.name;
  ELSE
    IF COALESCE(v_p.delivery_mode, 'shared') = 'shared' AND EXISTS (
      SELECT 1 FROM public.product_variants WHERE product_id = v_p.id AND is_active
    ) THEN
      RAISE EXCEPTION 'VARIANT_REQUIRED';
    END IF;
    v_unit := CASE
      WHEN v_p.discount_price IS NOT NULL AND v_p.discount_price < v_p.price
        THEN v_p.discount_price
      ELSE v_p.price
    END;
    v_item_name := v_p.name;
  END IF;

  IF v_supplier.product_id IS NOT NULL AND v_supplier.ownership_kind = 'reseller' THEN
    SELECT rc.reseller_cost_idr INTO v_reseller_cost
      FROM lhie_private.reseller_catalog rc
     WHERE rc.id = v_supplier.reseller_catalog_id AND rc.enabled;
    IF v_reseller_cost IS NULL OR v_reseller_cost > v_unit THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;
  END IF;

  v_subtotal := v_unit * v_qty;
  v_min_sub := GREATEST(public.setting_int('marketplace_min_order_subtotal', 0), 0);
  IF v_min_sub > 0 AND v_subtotal < v_min_sub THEN
    RAISE EXCEPTION 'ORDER_BELOW_MINIMUM';
  END IF;

  v_fee := public.compute_buyer_service_fee(v_subtotal);
  v_total := v_subtotal + v_fee;

  IF v_supplier.product_id IS NOT NULL THEN
    v_lhie_mins := LEAST(
      GREATEST(public.setting_int('order_expiry_hours', 24)::int * 60, 15),
      GREATEST(public.setting_int('lhie_order_expiry_minutes', 15)::int, 5)
    );
    v_expiry := now() + make_interval(mins => v_lhie_mins);
  ELSE
    v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;
  END IF;

  v_meta := jsonb_build_object(
    'version', v_p.version,
    'download_limit', v_p.download_limit,
    'validity_days', v_p.validity_days,
    'delivery_mode', COALESCE(v_p.delivery_mode, 'shared'),
    'checkout_channel', CASE WHEN COALESCE(_is_guest, true) THEN 'whatsapp_guest' ELSE 'whatsapp_member' END
  );
  IF v_variant_id IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('variant_id', v_variant_id, 'variant_name', v_variant_name);
  END IF;

  INSERT INTO public.orders
    (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES
    (_buyer_user_id, 'digital_product', 'awaiting_payment', v_subtotal, v_fee, v_total, v_total,
     NULLIF(left(trim(COALESCE(_customer_note, '')), 500), ''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items
    (order_id, item_type, product_id, store_id, store_name_snapshot, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES
    (v_order_id, 'digital_product', v_p.id, v_p.store_id,
     (SELECT name FROM public.stores WHERE id = v_p.store_id),
     v_item_name, v_p.slug, v_unit, v_qty, v_subtotal, v_meta)
  RETURNING id INTO v_item_id;

  IF v_supplier.product_id IS NOT NULL THEN
    INSERT INTO lhie_private.jobs
      (order_id, order_item_id, lhie_product_id, max_cost_idr, reseller_store_id, reseller_cost_idr)
    VALUES
      (v_order_id, v_item_id, v_supplier.lhie_product_id, v_supplier.max_cost_idr,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_p.store_id END,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_reseller_cost END);
  END IF;

  SELECT jsonb_build_object('name', COALESCE(pr.full_name, v_clean_name), 'email', pr.email, 'channel', 'whatsapp_member')
    INTO v_invoice_snapshot
    FROM public.profiles pr
   WHERE pr.id = _buyer_user_id;

  IF v_invoice_snapshot IS NULL THEN
    v_invoice_snapshot := jsonb_build_object(
      'name', v_clean_name,
      'channel', 'whatsapp_guest'
    );
  END IF;

  INSERT INTO public.invoices
    (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  VALUES
    (v_order_id, v_invoice_snapshot, 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry);

  INSERT INTO public.payments
    (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES
    (v_order_id, _buyer_user_id, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry)
  RETURNING id INTO v_payment_id;

  INSERT INTO public.wa_cs_orders
    (order_id, session_id, chat_id, phone_digits, guest_name, guest_user_id, is_guest, cs_session_name)
  VALUES
    (v_order_id, _session_id, trim(_chat_id), v_clean_phone, v_clean_name, _buyer_user_id,
     COALESCE(_is_guest, true), COALESCE(NULLIF(trim(_cs_session_name), ''), 'ebrystore-cs'));

  INSERT INTO public.order_status_histories
    (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES
    (v_order_id, NULL, 'awaiting_payment', _buyer_user_id, 'customer',
     'Pesanan dibuat via WhatsApp Commerce, menunggu pembayaran.');

  IF NOT COALESCE(_is_guest, true) THEN
    INSERT INTO public.notifications
      (recipient_id, type, title, message, related_type, related_id)
    VALUES
      (_buyer_user_id, 'order.created', 'Pesanan dibuat via WhatsApp',
       'Pesanan ' || v_order_number || ' menunggu pembayaran QRIS.', 'order', v_order_id);
  END IF;

  INSERT INTO public.audit_logs
    (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES
    (_buyer_user_id, CASE WHEN COALESCE(_is_guest, true) THEN 'wa_guest' ELSE 'customer' END,
     'order.create.wa_commerce', 'order', v_order_id,
     jsonb_build_object(
       'total', v_total,
       'product_id', v_p.id,
       'quantity', v_qty,
       'store_id', v_p.store_id,
       'variant_id', v_variant_id,
       'is_guest', COALESCE(_is_guest, true)
     ));

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'payment_id', v_payment_id,
    'order_number', v_order_number,
    'total', v_total,
    'expired_at', v_expiry,
    'item_name', v_item_name,
    'duplicate', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_wa_guest_digital_order(
  uuid, boolean, uuid, text, text, text, text, uuid, integer, text, text, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_wa_guest_digital_order(
  uuid, boolean, uuid, text, text, text, text, uuid, integer, text, text, uuid
) TO service_role;
