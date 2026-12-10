-- ============================================================================
-- DIGIFLAZZ FASE 2: ETALASE /terasppob, CHECKOUT ATOMIK, DISPATCH & STRUK SN
--
-- Prinsip keamanan & kompatibilitas Baseline 1/2:
-- 1. Tidak mengubah `settle_gateway_payment`, `apply_credit_to_order`, atau
--    constraint `orders_order_type_check` (zero-regression Baseline 1).
-- 2. Katalog publik (`digiflazz_public_catalog`) hanya mengekspor harga jual
--    dan metadata publik; modal (`price_idr`), `max_cost_idr`, dan nama seller
--    TIDAK PERNAH dikirim ke browser.
-- 3. `digiflazz_create_ppob_order` & `digiflazz_claim_job_for_dispatch`
--    eksklusif `service_role`, ber-advisory lock, idempoten, dan memeriksa
--    jendela cut-off WIB serta kelayakan harga di server/database.
-- 4. `digiflazz_get_buyer_order_job` menegakkan kepemilikan `orders.user_id`
--    (anti-IDOR) dan hanya mengembalikan field aman pembeli (SN, tujuan, status).
-- ============================================================================

-- Helper internal: cek apakah waktu sekarang (WIB / Asia/Jakarta) masuk cut-off SKU
CREATE OR REPLACE FUNCTION digiflazz_private.is_in_wib_cutoff(
  _start_cut_off text,
  _end_cut_off text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_start_min integer;
  v_end_min integer;
  v_now_wib timestamp;
  v_now_min integer;
BEGIN
  IF _start_cut_off IS NULL OR _end_cut_off IS NULL THEN
    RETURN false;
  END IF;
  IF trim(_start_cut_off) !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
    OR trim(_end_cut_off) !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
  THEN
    RETURN false;
  END IF;

  v_start_min := split_part(trim(_start_cut_off), ':', 1)::integer * 60
               + split_part(trim(_start_cut_off), ':', 2)::integer;
  v_end_min := split_part(trim(_end_cut_off), ':', 1)::integer * 60
             + split_part(trim(_end_cut_off), ':', 2)::integer;

  IF v_start_min = v_end_min THEN
    RETURN false;
  END IF;

  v_now_wib := now() AT TIME ZONE 'Asia/Jakarta';
  v_now_min := extract(hour FROM v_now_wib)::integer * 60
             + extract(minute FROM v_now_wib)::integer;

  IF v_start_min < v_end_min THEN
    RETURN v_now_min >= v_start_min AND v_now_min < v_end_min;
  END IF;

  RETURN v_now_min >= v_start_min OR v_now_min < v_end_min;
END;
$$;
REVOKE ALL ON FUNCTION digiflazz_private.is_in_wib_cutoff(text, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 1: Katalog publik /terasppob (read-only, tanpa bocoran modal / max_cost)
-- ----------------------------------------------------------------------------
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
  WHERE off.active = true;

  RETURN jsonb_build_object(
    'service_active', COALESCE(c.enabled AND NOT c.paused, false),
    'storefront_path', COALESCE(c.storefront_path, '/terasppob'),
    'items', v_items
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_public_catalog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.digiflazz_public_catalog() TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- RPC 2: Buat pesanan PPOB atomik (/terasppob -> orders + payments + job queued)
-- ----------------------------------------------------------------------------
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

  -- Serialisasi checkout per user + idempotency key
  PERFORM pg_advisory_xact_lock(720041, hashtext(_user_id::text || ':' || v_clean_idem));

  -- Cek idempotensi pesanan yang sudah dibuat sebelumnya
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
  THEN
    RAISE EXCEPTION 'PPOB_SKU_UNAVAILABLE';
  END IF;

  IF digiflazz_private.is_in_wib_cutoff(cat.start_cut_off, cat.end_cut_off) THEN
    RAISE EXCEPTION 'PPOB_SKU_IN_CUTOFF';
  END IF;

  v_expiry := now() + interval '45 minutes';

  v_meta := jsonb_build_object(
    'ppob', true,
    'supplier', 'digiflazz',
    'buyer_sku_code', off.buyer_sku_code,
    'customer_no', v_clean_target,
    'brand', off.brand,
    'category', off.category,
    'display_name', off.display_name
  );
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
    off.selling_price_idr,
    0,
    off.selling_price_idr,
    off.selling_price_idr,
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
    off.selling_price_idr,
    1,
    off.selling_price_idr,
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
    off.max_cost_idr,
    off.selling_price_idr,
    'queued'
  );

  INSERT INTO public.invoices (
    order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at
  )
  SELECT
    v_order_id,
    jsonb_build_object('name', pr.full_name, 'email', pr.email),
    'IDR',
    off.selling_price_idr,
    0,
    off.selling_price_idr,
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
    off.selling_price_idr,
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
      'total', off.selling_price_idr
    )
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_id', v_payment_id,
    'payment_number', v_payment_number,
    'ref_id', v_ref_id,
    'total', off.selling_price_idr,
    'duplicate', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_create_ppob_order(uuid, text, text, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 3: Klaim job `queued` -> `dispatching` secara atomik pasca-pelunasan
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_claim_job_for_dispatch(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c digiflazz_private.control%ROWTYPE;
  o public.orders%ROWTYPE;
  j digiflazz_private.jobs%ROWTYPE;
BEGIN
  IF _order_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'paid' THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.payments WHERE order_id = o.id AND status = 'paid'
  ) THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.refunds
    WHERE order_id = o.id
      AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing', 'completed')
  ) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO j
  FROM digiflazz_private.jobs
  WHERE order_id = o.id AND state = 'queued'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR SHARE;
  IF NOT FOUND OR NOT c.enabled OR c.paused THEN
    RETURN NULL;
  END IF;

  UPDATE digiflazz_private.jobs
  SET
    state = 'dispatching',
    dispatched_at = COALESCE(dispatched_at, now()),
    updated_at = now()
  WHERE id = j.id
  RETURNING * INTO j;

  RETURN jsonb_build_object(
    'id', j.id,
    'order_id', j.order_id,
    'ref_id', j.ref_id,
    'buyer_sku_code', j.buyer_sku_code,
    'customer_no', j.customer_no,
    'max_cost_idr', j.max_cost_idr::text,
    'selling_price_idr', j.selling_price_idr::text,
    'dispatched_at', j.dispatched_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_claim_job_for_dispatch(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_claim_job_for_dispatch(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 4: Baca progres & SN PPOB khusus pemilik order (anti-IDOR, zero cost leak)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_get_buyer_order_job(
  _order_id uuid,
  _user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  j digiflazz_private.jobs%ROWTYPE;
  v_meta jsonb;
BEGIN
  IF _order_id IS NULL OR _user_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.orders WHERE id = _order_id AND user_id = _user_id
  ) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO j FROM digiflazz_private.jobs WHERE order_id = _order_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT oi.metadata INTO v_meta
  FROM public.order_items oi
  WHERE oi.order_id = _order_id
  ORDER BY oi.id ASC
  LIMIT 1;

  RETURN jsonb_build_object(
    'ref_id', j.ref_id,
    'buyer_sku_code', j.buyer_sku_code,
    'customer_no', j.customer_no,
    'display_name', COALESCE(v_meta->>'display_name', j.buyer_sku_code),
    'brand', COALESCE(v_meta->>'brand', ''),
    'category', COALESCE(v_meta->>'category', ''),
    'customer_label', v_meta->>'customer_label',
    'state', j.state,
    'provider_status', j.provider_status,
    'provider_rc', j.provider_rc,
    'provider_message', j.provider_message,
    'provider_sn', j.provider_sn,
    'dispatched_at', j.dispatched_at,
    'completed_at', j.completed_at,
    'updated_at', j.updated_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_get_buyer_order_job(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_get_buyer_order_job(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 5: Helper internal untuk dispatcher WhatsApp / Struk Gambar
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.digiflazz_get_order_job_internal(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  j digiflazz_private.jobs%ROWTYPE;
  v_meta jsonb;
BEGIN
  IF _order_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO j FROM digiflazz_private.jobs WHERE order_id = _order_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT oi.metadata INTO v_meta
  FROM public.order_items oi
  WHERE oi.order_id = _order_id
  ORDER BY oi.id ASC
  LIMIT 1;

  RETURN jsonb_build_object(
    'order_id', j.order_id,
    'ref_id', j.ref_id,
    'buyer_sku_code', j.buyer_sku_code,
    'customer_no', j.customer_no,
    'display_name', COALESCE(v_meta->>'display_name', j.buyer_sku_code),
    'brand', COALESCE(v_meta->>'brand', ''),
    'category', COALESCE(v_meta->>'category', ''),
    'customer_label', v_meta->>'customer_label',
    'state', j.state,
    'provider_status', j.provider_status,
    'provider_rc', j.provider_rc,
    'provider_sn', j.provider_sn,
    'completed_at', j.completed_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_get_order_job_internal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_get_order_job_internal(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 6: Upgrade `digiflazz_apply_provider_update` agar sukses otomatis
--        menuntaskan order, mengisi `digital_order_receipts.ready_at`, mencatat
--        timeline status, dan mengirim notifikasi SN ke pembeli.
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
  o public.orders%ROWTYPE;
  s digiflazz_private.sandbox_runs%ROWTYPE;
  v_refund jsonb;
  v_next_state text;
  v_backoff interval;
  v_clean_sn text;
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
    RETURN jsonb_build_object('target', 'job', 'id', j.id, 'order_id', j.order_id, 'state', j.state, 'terminal', true);
  END IF;

  SELECT * INTO c FROM digiflazz_private.control WHERE singleton FOR SHARE;

  IF _buyer_last_saldo IS NOT NULL AND _buyer_last_saldo >= 0 THEN
    UPDATE digiflazz_private.control
    SET last_deposit_idr = _buyer_last_saldo, last_deposit_checked_at = now(), updated_at = now()
    WHERE singleton;
  END IF;

  IF _outcome = 'success' THEN
    v_clean_sn := NULLIF(trim(COALESCE(_provider_sn, '')), '');

    UPDATE digiflazz_private.jobs
    SET
      state = 'succeeded',
      provider_status = COALESCE(NULLIF(trim(_provider_status), ''), 'Sukses'),
      provider_rc = COALESCE(_provider_rc, '00'),
      provider_message = _provider_message,
      provider_sn = COALESCE(v_clean_sn, provider_sn),
      actual_cost_idr = COALESCE(_actual_cost_idr, actual_cost_idr),
      buyer_last_saldo = COALESCE(_buyer_last_saldo, buyer_last_saldo),
      last_polled_at = CASE WHEN _source = 'poll' THEN now() ELSE last_polled_at END,
      completed_at = now(),
      reason = NULL,
      updated_at = now()
    WHERE id = j.id;

    -- Selesaikan order & struk digital otomatis sehingga pembeli langsung melihat SN & WA terpicu
    SELECT * INTO o FROM public.orders WHERE id = j.order_id FOR UPDATE;
    IF FOUND AND o.status = 'paid' THEN
      UPDATE public.orders
      SET status = 'completed', completed_at = COALESCE(completed_at, now())
      WHERE id = o.id;

      INSERT INTO public.digital_order_receipts (order_id, ready_at, status, accepted_at)
      VALUES (o.id, now(), 'accepted', now())
      ON CONFLICT (order_id) DO UPDATE SET
        ready_at = COALESCE(public.digital_order_receipts.ready_at, now()),
        status = 'accepted',
        accepted_at = COALESCE(public.digital_order_receipts.accepted_at, now());

      INSERT INTO public.order_status_histories (
        order_id, previous_status, new_status, actor_id, actor_type, public_note
      )
      VALUES (
        o.id,
        'paid',
        'completed',
        NULL,
        'system',
        'Pengisian TerasPPOB ke ' || j.customer_no || ' berhasil.'
          || CASE WHEN v_clean_sn IS NOT NULL THEN ' SN/Token: ' || left(v_clean_sn, 120) ELSE '' END
      );

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        o.user_id,
        'order.completed',
        'Pengisian TerasPPOB berhasil',
        'Pesanan ' || o.order_number || ' ke ' || j.customer_no || ' telah sukses.'
          || CASE WHEN v_clean_sn IS NOT NULL THEN ' SN/Token: ' || left(v_clean_sn, 80) ELSE '' END,
        'order',
        o.id,
        '/dashboard/pesanan/' || o.id::text,
        jsonb_build_object(
          'recipient_role', 'buyer',
          'target_url', '/dashboard/pesanan/' || o.id::text,
          'order_id', o.id
        )
      );
    END IF;

    RETURN jsonb_build_object(
      'target', 'job',
      'id', j.id,
      'order_id', j.order_id,
      'state', 'succeeded',
      'transitioned_to_succeeded', true
    );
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
