-- Perbaikan integritas logika bisnis, saldo, escrow, stok, dan PO.

ALTER TABLE public.marketplace_service_orders
  ADD COLUMN IF NOT EXISTS complaint_opened_at timestamptz;

CREATE OR REPLACE FUNCTION public.apply_credit_to_order(_order_id uuid, _max_credit bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.orders;
  v_balance bigint;
  v_use bigint;
  v_key text;
  v_existing public.credit_ledger;
  v_due bigint;
  v_payment_id uuid;
  v_settled jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL OR o.user_id <> auth.uid() THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF o.credit_used > 0 THEN
    RETURN jsonb_build_object(
      'credit_used', o.credit_used,
      'amount_due', o.amount_due,
      'duplicate', true,
      'settled', o.status IN ('paid', 'completed')
    );
  END IF;

  IF o.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF o.expired_at IS NOT NULL AND o.expired_at <= now() THEN RAISE EXCEPTION 'PAYMENT_EXPIRED'; END IF;

  -- Lock payable row before debiting saldo so settlement can never silently skip.
  SELECT id INTO v_payment_id
    FROM public.payments
   WHERE order_id = o.id
     AND status IN ('waiting_payment', 'pending', 'draft', 'rejected')
   ORDER BY created_at
   LIMIT 1
   FOR UPDATE;

  IF v_payment_id IS NULL THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  -- Serialize per-user balance reads across concurrent orders (H-3).
  PERFORM pg_advisory_xact_lock(710003, hashtext(o.user_id::text));

  v_balance := public.get_credit_balance(o.user_id);
  v_use := LEAST(COALESCE(_max_credit, v_balance), v_balance, o.total);
  IF v_use <= 0 THEN
    RETURN jsonb_build_object('credit_used', 0, 'amount_due', o.total, 'duplicate', false, 'settled', false);
  END IF;

  v_key := 'order:' || o.id::text;
  SELECT * INTO v_existing FROM public.credit_ledger WHERE idempotency_key = v_key;
  IF v_existing.id IS NULL THEN
    INSERT INTO public.credit_ledger
      (user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key)
    VALUES
      (o.user_id, 'debit', v_use, 'adjustment', o.id, o.order_number,
       'Pemakaian saldo untuk pesanan ' || o.order_number, auth.uid(), v_key);
  END IF;

  v_due := o.total - v_use;

  UPDATE public.orders
     SET credit_used = v_use,
         amount_due = v_due
   WHERE id = o.id;

  -- Reset rejected state and clear stale gateway QR built for the old full total.
  UPDATE public.payments
     SET expected_amount = v_due,
         status = CASE WHEN status = 'rejected' THEN 'waiting_payment' ELSE status END,
         qr_reference = NULL,
         payment_url = NULL,
         external_transaction_id = NULL
   WHERE id = v_payment_id;

  IF v_due = 0 THEN
    v_settled := public.settle_gateway_payment(
      v_payment_id, 'credit', 'SALDO:' || o.order_number, 0, 'credit'
    );
    IF (v_settled->>'payment_status') <> 'paid' THEN
      RAISE EXCEPTION 'CREDIT_SETTLE_FAILED';
    END IF;
  END IF;

  PERFORM public.write_audit_log(
    'order.credit_apply',
    'order',
    o.id,
    NULL,
    jsonb_build_object('credit_used', v_use, 'amount_due', v_due, 'settled_with_credit', v_due = 0),
    'Pemakaian saldo Ebrystore',
    NULL,
    NULL
  );

  RETURN jsonb_build_object(
    'credit_used', v_use,
    'amount_due', v_due,
    'duplicate', false,
    'settled', v_due = 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_credit_to_order(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_credit_to_order(uuid, bigint) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.settle_gateway_payment(
  _payment_id uuid,
  _provider text,
  _provider_ref text,
  _paid_amount bigint,
  _method text DEFAULT 'qris'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_new_order text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_overpay bigint := 0;
BEGIN
  SELECT order_id INTO v_order_id FROM public.payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Always lock orders before payments to match cancel/expire/refund lock order.
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_pay.status = 'paid' THEN
    RETURN jsonb_build_object('payment_status', 'paid', 'already_settled', true);
  END IF;

  IF v_pay.status NOT IN ('waiting_payment', 'pending', 'processing', 'waiting_verification') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF v_order.status NOT IN ('awaiting_payment', 'payment_under_review') THEN
    RAISE EXCEPTION 'ORDER_NOT_PAYABLE';
  END IF;

  IF _paid_amount IS NULL OR _paid_amount < v_pay.expected_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  IF _paid_amount > v_pay.expected_amount AND COALESCE(_provider, '') <> 'credit' THEN
    v_overpay := _paid_amount - v_pay.expected_amount;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.service_order_details
     WHERE order_id = v_order.id AND academic_category_id IS NOT NULL
  ) INTO v_is_academic;

  UPDATE public.payments
     SET status = 'paid',
         provider = COALESCE(_provider, provider),
         method = COALESCE(_method, method),
         paid_amount = _paid_amount,
         paid_at = now(),
         external_transaction_id = COALESCE(_provider_ref, external_transaction_id)
   WHERE id = _payment_id;

  IF v_overpay > 0 THEN
    INSERT INTO public.credit_ledger
      (user_id, direction, amount, source_type, source_id, reference, note, idempotency_key)
    VALUES
      (v_order.user_id, 'credit', v_overpay, 'reversal', _payment_id, v_order.order_number,
       'Pengembalian kelebihan bayar pesanan ' || v_order.order_number,
       'overpay:payment:' || _payment_id::text)
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_order.user_id,
      'credit_received',
      'Kelebihan bayar masuk ke saldo',
      'Kelebihan pembayaran pesanan ' || v_order.order_number || ' telah dikembalikan ke saldo Ebrystore Anda.',
      'order',
      v_order.id
    );
  END IF;

  UPDATE public.invoices SET status = 'paid', paid_at = now() WHERE order_id = v_order.id;

  INSERT INTO public.digital_entitlements
    (user_id, order_item_id, order_id, product_id, file_version, download_limit, valid_until)
  SELECT v_order.user_id, oi.id, v_order.id, oi.product_id, dp.version,
         COALESCE(dp.download_limit, 5), now() + (COALESCE(dp.validity_days, 365) || ' days')::interval
    FROM public.order_items oi
    JOIN public.digital_products dp ON dp.id = oi.product_id
   WHERE oi.order_id = v_order.id AND oi.item_type = 'digital_product'
  ON CONFLICT (order_item_id) DO NOTHING;

  v_missing := public.assign_unique_files_for_order(v_order.id);

  IF v_order.order_type = 'marketplace_service' THEN
    v_new_order := 'paid';
    UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
    PERFORM public.activate_paid_marketplace_service(v_order.id);
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    SELECT s.owner_id, 'order.paid', 'Pembayaran jasa diterima',
           'Pesanan jasa ' || v_order.order_number || ' telah lunas. Setujui requirements pembeli sebelum mulai bekerja.',
           'order', v_order.id
      FROM public.marketplace_service_orders m
      JOIN public.stores s ON s.id = m.store_id
     WHERE m.order_id = v_order.id;
  ELSIF v_order.order_type = 'digital_product' THEN
    v_new_order := 'paid';
    INSERT INTO public.digital_order_receipts(order_id) VALUES (v_order.id) ON CONFLICT (order_id) DO NOTHING;
    UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_order.user_id,
      'order.paid',
      CASE WHEN v_missing > 0 THEN 'Pembayaran diterima' ELSE 'Akses produk disiapkan' END,
      CASE WHEN v_missing > 0
           THEN 'Pembayaran order ' || v_order.order_number || ' diterima. Berkas sedang disiapkan tim kami.'
           ELSE 'Pembayaran order ' || v_order.order_number || ' diterima. Periksa produk di pustaka Anda, lalu konfirmasikan penerimaan pada detail pesanan.' END,
      'order',
      v_order.id
    );
  ELSIF v_is_academic THEN
    v_new_order := 'academic_review';
    UPDATE public.orders SET status = 'academic_review', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('academic_scope_review', 'order', v_order.id, 'Periksa kebutuhan akademik ' || v_order.order_number,
            'Pesanan akademik sudah lunas dan menunggu pemeriksaan kebutuhan sebelum penugasan.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (v_order.user_id, 'academic.payment_verified', 'Pembayaran diterima',
            'Kebutuhan tugas pada pesanan ' || v_order.order_number || ' sedang diperiksa oleh tim.',
            'order', v_order.id);
  ELSE
    v_new_order := 'waiting_assignment';
    UPDATE public.orders SET status = 'waiting_assignment', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
            'Order jasa sudah lunas dan menunggu penugasan operator.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (v_order.user_id, 'order.paid', 'Pembayaran diterima',
            'Order ' || v_order.order_number || ' menunggu penugasan operator.', 'order', v_order.id);
  END IF;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order.id, v_order.status, v_new_order, NULL, 'system', 'Pembayaran otomatis diterima melalui gateway.');

  UPDATE public.admin_tasks
     SET status = 'completed', completed_at = now(), note = 'Dibayar otomatis via gateway'
   WHERE task_type = 'verify_payment' AND source_type = 'payment' AND source_id = _payment_id
     AND status IN ('open', 'in_progress', 'blocked');

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason)
  VALUES (
    NULL,
    'system',
    'payment.gateway_settled',
    'payment',
    _payment_id,
    jsonb_build_object('status', v_pay.status),
    jsonb_build_object(
      'status', 'paid',
      'provider', _provider,
      'reference', _provider_ref,
      'paid_amount', _paid_amount,
      'overpay_credited', v_overpay
    ),
    'Konfirmasi gateway pembayaran'
  );

  RETURN jsonb_build_object(
    'payment_status', 'paid',
    'order_status', v_new_order,
    'stock_missing', v_missing,
    'overpay_credited', v_overpay,
    'already_settled', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_own_order(_order_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order record;
  v_reversal_key text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_order.status NOT IN ('awaiting_payment', 'draft') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  IF COALESCE(v_order.credit_used, 0) > 0 THEN
    v_reversal_key := 'reverse:order:' || _order_id::text;
    INSERT INTO public.credit_ledger
      (user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key)
    VALUES
      (v_user, 'credit', v_order.credit_used, 'reversal', _order_id, v_order.order_number,
       'Pengembalian saldo karena pembatalan pesanan ' || v_order.order_number, v_user, v_reversal_key)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  UPDATE public.orders
     SET status = 'cancelled', cancelled_at = now(), cancellation_reason = _reason
   WHERE id = _order_id;

  UPDATE public.payments
     SET status = 'cancelled', qr_reference = NULL, payment_url = NULL
   WHERE order_id = _order_id AND status IN ('draft', 'pending', 'waiting_payment', 'rejected');

  UPDATE public.invoices SET status = 'cancelled' WHERE order_id = _order_id AND status <> 'paid';

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (_order_id, v_order.status, 'cancelled', v_user, 'customer', COALESCE(_reason, 'Dibatalkan pelanggan.'));

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'order.cancelled', 'Pesanan dibatalkan',
          'Pesanan ' || v_order.order_number || ' dibatalkan.', 'order', _order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json, reason)
  VALUES (v_user, 'customer', 'order.cancel', 'order', _order_id,
          jsonb_build_object('status', 'cancelled', 'credit_reversed', COALESCE(v_order.credit_used, 0)), _reason);

  RETURN jsonb_build_object('status', 'cancelled', 'credit_reversed', COALESCE(v_order.credit_used, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_own_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_own_order(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.job_expire_orders()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_count integer := 0;
  v_start timestamptz := now();
  v_reversal_key text;
BEGIN
  FOR r IN
    SELECT id, order_number, user_id, status, COALESCE(credit_used, 0) AS credit_used
      FROM public.orders
     WHERE status IN ('draft', 'awaiting_payment')
       AND expired_at IS NOT NULL
       AND expired_at < now()
     LIMIT 200
     FOR UPDATE SKIP LOCKED
  LOOP
    IF r.credit_used > 0 THEN
      v_reversal_key := 'reverse:order:' || r.id::text;
      INSERT INTO public.credit_ledger
        (user_id, direction, amount, source_type, source_id, reference, note, idempotency_key)
      VALUES
        (r.user_id, 'credit', r.credit_used, 'reversal', r.id, r.order_number,
         'Pengembalian saldo karena pesanan kedaluwarsa ' || r.order_number, v_reversal_key)
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    UPDATE public.orders
       SET status = 'cancelled',
           cancelled_at = now(),
           cancellation_reason = COALESCE(cancellation_reason, 'Kedaluwarsa otomatis: batas waktu pembayaran terlewati.')
     WHERE id = r.id;

    UPDATE public.payments
       SET status = 'expired', failed_at = now(), qr_reference = NULL, payment_url = NULL
     WHERE order_id = r.id AND status IN ('draft', 'pending', 'waiting_payment', 'rejected');

    UPDATE public.invoices SET status = 'cancelled' WHERE order_id = r.id AND status <> 'paid';

    UPDATE public.admin_tasks SET status = 'cancelled', note = 'Order kedaluwarsa otomatis'
     WHERE source_type = 'order' AND source_id = r.id AND status IN ('open', 'in_progress', 'blocked');

    INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_type, public_note)
    VALUES (r.id, r.status, 'cancelled', 'system',
            'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran.');

    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (r.user_id, 'order.expired', 'Pesanan kedaluwarsa',
            'Pesanan ' || r.order_number || ' dibatalkan otomatis karena belum dibayar sampai batas waktu.',
            'order', r.id);

    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, detail, started_at, finished_at)
  VALUES ('expire_orders', 'success', v_count, jsonb_build_object('expired_orders', v_count), v_start, now());

  RETURN jsonb_build_object('job', 'expire_orders', 'affected', v_count);
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, error_message, started_at, finished_at)
  VALUES ('expire_orders', 'error', v_count, SQLERRM, v_start, now());
  RETURN jsonb_build_object('job', 'expire_orders', 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.job_expire_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_expire_orders() TO service_role;

CREATE OR REPLACE FUNCTION public.switch_payment_to_manual(_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_order record;
  v_pay record;
  v_limit bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT order_id INTO v_order_id FROM public.payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE;
  IF NOT FOUND OR v_pay.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_order.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_pay.status NOT IN ('waiting_payment', 'pending', 'rejected') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF (v_pay.expired_at IS NOT NULL AND v_pay.expired_at <= now())
     OR (v_order.expired_at IS NOT NULL AND v_order.expired_at <= now())
  THEN
    RAISE EXCEPTION 'PAYMENT_EXPIRED';
  END IF;

  IF COALESCE((SELECT value FROM public.system_settings WHERE key = 'manual_payment_active'), 'true'::jsonb) = 'false'::jsonb
     OR COALESCE((SELECT value FROM public.system_settings WHERE key = 'feature_manual_payment'), 'true'::jsonb) = 'false'::jsonb
     OR lower(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_method'), 'dana')) <> 'dana'
     OR length(btrim(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_number'), ''))) = 0
     OR length(btrim(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_holder'), ''))) = 0
  THEN
    RAISE EXCEPTION 'MANUAL_PAYMENT_UNAVAILABLE';
  END IF;

  v_limit := public.setting_int('proof_reupload_limit', 3);
  IF v_pay.reupload_count > v_limit THEN RAISE EXCEPTION 'REUPLOAD_LIMIT_REACHED'; END IF;

  IF v_pay.provider = 'manual' AND v_pay.method = 'dana' THEN
    RETURN jsonb_build_object('ok', true, 'changed', false);
  END IF;

  UPDATE public.payments
     SET provider = 'manual',
         method = 'dana',
         status = CASE WHEN status = 'pending' THEN 'waiting_payment' ELSE status END,
         qr_reference = NULL,
         payment_url = NULL,
         external_transaction_id = NULL
   WHERE id = _payment_id;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json)
  VALUES (
    v_user,
    'customer',
    'payment.switch_manual',
    'payment',
    _payment_id,
    jsonb_build_object('provider', v_pay.provider, 'method', v_pay.method),
    jsonb_build_object('provider', 'manual', 'method', 'dana')
  );

  RETURN jsonb_build_object('ok', true, 'changed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.switch_payment_to_manual(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_payment_to_manual(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fulfill_waiting_stock_orders(_product_id uuid DEFAULT NULL::uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e record;
  v_code uuid;
  v_done integer := 0;
BEGIN
  FOR e IN
    SELECT de.id, de.user_id, de.order_id, p.name, o.order_number
      FROM public.digital_entitlements de
      JOIN public.digital_products p ON p.id = de.product_id
      JOIN public.orders o ON o.id = de.order_id
     WHERE COALESCE(p.delivery_mode, 'shared') = 'code'
       AND de.revoked_at IS NULL
       AND (_product_id IS NULL OR de.product_id = _product_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.product_stock_codes c WHERE c.assigned_entitlement_id = de.id
       )
     ORDER BY de.created_at
  LOOP
    v_code := public.claim_stock_code(e.id);
    IF v_code IS NOT NULL THEN
      v_done := v_done + 1;
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (e.user_id, 'order.delivered', 'Akun ' || e.name || ' siap',
              'Link aktivasi untuk pesanan ' || e.order_number || ' sudah tersedia di halaman pesanan Anda.',
              'order', e.order_id);
      UPDATE public.admin_tasks
         SET status = 'completed', completed_at = now()
       WHERE task_type = 'stock_shortage' AND source_type = 'order' AND source_id = e.order_id
         AND status IN ('open', 'in_progress', 'blocked');
    END IF;
  END LOOP;
  RETURN v_done;
END;
$$;

REVOKE ALL ON FUNCTION public.fulfill_waiting_stock_orders(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_waiting_stock_orders(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.open_service_complaint(
  _order_id uuid,
  _reason text,
  _delivery_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_mso public.marketplace_service_orders%ROWTYPE;
  v_window bigint;
  v_delivered_at timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 10 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = _order_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND OR v_order.order_type <> 'marketplace_service' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO v_mso FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_mso.complaint_open THEN RAISE EXCEPTION 'COMPLAINT_ACTIVE'; END IF;
  IF v_mso.accepted_delivery_id IS NOT NULL THEN RAISE EXCEPTION 'ALREADY_ACCEPTED'; END IF;
  IF v_order.status <> 'paid' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  v_window := public.setting_int('marketplace_complaint_window_hours', 0);
  IF v_window > 0 AND v_mso.work_state = 'delivered' AND v_mso.latest_delivery_id IS NOT NULL THEN
    SELECT created_at INTO v_delivered_at FROM public.marketplace_service_deliveries
     WHERE id = v_mso.latest_delivery_id;
    IF v_delivered_at IS NOT NULL AND now() > v_delivered_at + make_interval(hours => v_window::int) THEN
      RAISE EXCEPTION 'COMPLAINT_WINDOW_EXPIRED';
    END IF;
  END IF;

  IF _delivery_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.marketplace_service_deliveries
     WHERE id = _delivery_id AND order_id = _order_id
  ) THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  UPDATE public.marketplace_service_orders
     SET complaint_open = true,
         complaint_opened_at = now(),
         prior_work_state = CASE WHEN work_state = 'complaint_open' THEN prior_work_state ELSE work_state END,
         prior_order_status = v_order.status,
         updated_at = now()
   WHERE order_id = _order_id;

  INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, delivery_id, payload)
  VALUES (_order_id, 'complaint_opened', v_user, 'buyer', _delivery_id, jsonb_build_object('reason', btrim(_reason)));

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES ('review_service_complaint', 'order', _order_id,
          'Tinjau komplain jasa ' || v_order.order_number, btrim(_reason), 'high')
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
  SELECT s.owner_id, 'service.complaint_opened', 'Komplain pembeli',
         'Pembeli mengajukan komplain pesanan ' || v_order.order_number || '. Admin akan meninjau; pencairan ditahan.',
         'order', _order_id
    FROM public.stores s WHERE s.id = v_mso.store_id;

  RETURN jsonb_build_object('status', 'complaint_open');
END;
$$;

REVOKE ALL ON FUNCTION public.open_service_complaint(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_service_complaint(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_mso_lifecycle_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hours int := public.setting_int('marketplace_auto_release_hours', 72)::int;
  v_paused interval;
BEGIN
  IF NEW.work_state IS DISTINCT FROM OLD.work_state THEN
    NEW.reminder_count := 0;
    NEW.review_due_at := CASE WHEN NEW.work_state = 'delivered'
      THEN now() + make_interval(hours => v_hours) END;
    IF NEW.work_state NOT IN ('in_progress', 'revision_requested') THEN
      NEW.extension_requested_days := NULL;
      NEW.extension_reason := NULL;
      NEW.extension_requested_at := NULL;
    END IF;
  END IF;

  IF OLD.complaint_open AND NOT NEW.complaint_open THEN
    -- Shift deadlines by the complaint review duration so resuming never causes instant expiry.
    v_paused := GREATEST(now() - COALESCE(OLD.complaint_opened_at, now()), interval '0 seconds');
    NEW.complaint_opened_at := NULL;
    IF NEW.work_state = 'delivered' THEN
      NEW.reminder_count := 0;
      NEW.review_due_at := now() + make_interval(hours => v_hours);
    ELSIF NEW.work_state = 'in_progress' AND NEW.due_at IS NOT NULL THEN
      NEW.reminder_count := 0;
      NEW.due_at := GREATEST(NEW.due_at + v_paused, now() + interval '24 hours');
    ELSIF NEW.work_state = 'awaiting_requirements' AND NEW.seller_response_due_at IS NOT NULL THEN
      NEW.reminder_count := 0;
      NEW.seller_response_due_at := GREATEST(NEW.seller_response_due_at + v_paused, now() + interval '12 hours');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_mso_lifecycle_timestamps() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_mso_lifecycle_timestamps() TO service_role;

CREATE OR REPLACE FUNCTION public.process_refund(_refund_id uuid, _reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.refunds;
  o public.orders;
  v_order_id uuid;
  v_paid bigint;
  v_credit jsonb;
  v_store_count integer;
  v_single_store uuid;
  v_has_sale boolean := false;
  v_debit bigint;
  v_seller_gross bigint;
  v_fee_bps bigint;
  v_fee bigint;
  s record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'refunds.process') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _reference IS NULL OR length(btrim(_reference)) < 3 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT order_id INTO v_order_id FROM public.refunds WHERE id = _refund_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO o FROM public.orders WHERE id = v_order_id FOR UPDATE;
  SELECT * INTO r FROM public.refunds WHERE id = _refund_id AND order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF r.customer_id = auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
  IF r.status = 'completed' THEN RETURN jsonb_build_object('status', 'completed', 'duplicate', true); END IF;
  IF r.status NOT IN ('approved', 'processing') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  SELECT count(DISTINCT store_id), min(store_id::text)::uuid
    INTO v_store_count, v_single_store
    FROM public.order_items
   WHERE order_id = o.id AND store_id IS NOT NULL;

  IF v_store_count > 1 THEN
    RAISE EXCEPTION 'REFUND_ALLOCATION_REQUIRED';
  END IF;

  UPDATE public.refunds
     SET status = 'completed', processing_reference = _reference, processed_at = now()
   WHERE id = r.id;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
    FROM public.refunds
   WHERE order_id = o.id AND status = 'completed';

  UPDATE public.payments
     SET status = CASE WHEN v_paid >= o.total THEN 'refunded' ELSE 'partially_refunded' END
   WHERE id = r.payment_id;

  UPDATE public.orders SET status = 'refunded' WHERE id = o.id;
  UPDATE public.marketplace_service_orders
     SET complaint_open = false, work_state = 'refunded', updated_at = now()
   WHERE order_id = o.id;

  INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (o.id, o.status, 'refunded', auth.uid(), 'finance', 'Dana refund telah dikirim');

  UPDATE public.digital_entitlements
     SET revoked_at = now()
   WHERE order_id = o.id AND revoked_at IS NULL;

  FOR s IN
    SELECT store_id,
           SUM(
             CASE
               WHEN direction = 'credit' AND source_type = 'sale' THEN amount
               WHEN direction = 'debit' AND source_type IN ('refund', 'reversal') THEN -amount
               ELSE 0
             END
           )::bigint AS remaining
      FROM public.seller_ledger
     WHERE order_id = o.id
     GROUP BY store_id
  LOOP
    v_has_sale := true;
    IF s.remaining > 0 THEN
      IF r.amount >= o.total THEN
        v_debit := s.remaining;
      ELSE
        v_debit := LEAST(s.remaining, GREATEST(1, (s.remaining * r.amount) / GREATEST(o.total, 1)));
      END IF;
      INSERT INTO public.seller_ledger (
        store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
        order_id, reference, note, created_by, idempotency_key
      )
      VALUES (
        s.store_id, 'debit', v_debit, v_debit, 0, 'refund', r.id,
        o.id, 'REFUND:' || r.refund_number, 'Debit refund ' || r.refund_number,
        auth.uid(), 'refund:' || r.id::text || ':' || s.store_id::text
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END LOOP;

  -- Partial refund on unreleased marketplace service releases the non-refunded portion to seller.
  IF NOT v_has_sale AND v_single_store IS NOT NULL AND o.order_type = 'marketplace_service' AND r.amount < o.total THEN
    v_seller_gross := GREATEST(0, o.subtotal - r.amount);
    IF v_seller_gross > 0 THEN
      v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
      v_fee := LEAST((v_seller_gross * v_fee_bps) / 10000, v_seller_gross - 1);
      INSERT INTO public.seller_ledger (
        store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
        order_id, reference, note, created_by, idempotency_key
      )
      VALUES (
        v_single_store, 'credit', v_seller_gross - v_fee, v_seller_gross, v_fee, 'sale', r.id,
        o.id, 'ORDER:' || o.id::text, 'Bagian pendapatan pasca refund parsial ' || r.refund_number,
        auth.uid(), 'sale:' || o.id::text || ':' || v_single_store::text
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

  v_credit := public.credit_refund_to_balance(r.id);

  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
  VALUES (
    r.customer_id,
    'refund_completed',
    'Refund selesai',
    'Dana refund untuk ' || r.refund_number || ' telah dikirim.',
    'refund',
    r.id
  );

  PERFORM public.write_audit_log(
    'refund.process',
    'refund',
    r.id,
    to_jsonb(r),
    jsonb_build_object('status', 'completed', 'credit', v_credit),
    _reference,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('status', 'completed', 'credit', v_credit, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.process_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_refund(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.request_refund(_order_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order record;
  v_pay record;
  v_id uuid;
  v_window bigint;
  v_refund_amount bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF COALESCE((SELECT value FROM public.system_settings WHERE key = 'feature_refund'), 'true'::jsonb) = 'false'::jsonb THEN
    RAISE EXCEPTION 'FEATURE_DISABLED';
  END IF;
  IF _reason IS NULL OR length(trim(_reason)) < 10 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.marketplace_service_orders
     WHERE order_id = _order_id AND accepted_delivery_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'SERVICE_POST_ACCEPTANCE_REFUND_UNAVAILABLE';
  END IF;

  IF v_order.order_type = 'marketplace_service' THEN
    RAISE EXCEPTION 'USE_SERVICE_COMPLAINT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.digital_order_receipts
     WHERE order_id = _order_id AND status = 'accepted'
  ) THEN
    RAISE EXCEPTION 'DIGITAL_POST_ACCEPTANCE_REFUND_UNAVAILABLE';
  END IF;

  IF v_order.status NOT IN ('paid', 'waiting_assignment', 'assigned', 'queued', 'in_progress', 'waiting_customer_review', 'completed') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.refunds
     WHERE order_id = _order_id
       AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
  ) THEN
    RAISE EXCEPTION 'REFUND_ACTIVE';
  END IF;

  v_window := public.setting_int('refund_window_days', 7);
  IF v_order.paid_at IS NULL OR v_order.paid_at < now() - (v_window || ' days')::interval THEN
    RAISE EXCEPTION 'REFUND_WINDOW_CLOSED';
  END IF;

  SELECT * INTO v_pay
    FROM public.payments
   WHERE order_id = _order_id AND status = 'paid'
   ORDER BY paid_at DESC
   LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;

  v_refund_amount := LEAST(
    v_order.total,
    GREATEST(COALESCE(v_pay.paid_amount, 0) + COALESCE(v_order.credit_used, 0), 0)
  );
  IF v_refund_amount <= 0 THEN RAISE EXCEPTION 'INVALID_REFUND_AMOUNT'; END IF;

  INSERT INTO public.refunds (order_id, payment_id, customer_id, amount, reason)
  VALUES (_order_id, v_pay.id, v_user, v_refund_amount, btrim(_reason))
  RETURNING id INTO v_id;

  UPDATE public.orders SET status = 'refund_requested' WHERE id = _order_id;
  UPDATE public.payments SET status = 'refund_requested' WHERE id = v_pay.id;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (_order_id, v_order.status, 'refund_requested', v_user, 'customer', 'Pengajuan refund dikirim.');

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES ('review_refund', 'refund', v_id, 'Review refund order ' || v_order.order_number, btrim(_reason), 'high')
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

  PERFORM public.notify_payment_staff(
    'refund.requested',
    'Permintaan refund baru',
    'Order ' || v_order.order_number || ' mengajukan refund.',
    v_pay.id
  );

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json, reason)
  VALUES (
    v_user,
    'customer',
    'refund.request',
    'refund',
    v_id,
    jsonb_build_object('amount', v_refund_amount, 'paid_amount', v_pay.paid_amount, 'credit_used', v_order.credit_used),
    btrim(_reason)
  );

  RETURN jsonb_build_object('refund_id', v_id, 'amount', v_refund_amount);
END;
$$;

REVOKE ALL ON FUNCTION public.request_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_refund(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.job_auto_confirm_digital_receipts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_start timestamptz := now();
  v_hours int := GREATEST(public.setting_int('digital_auto_confirm_hours', 72)::int, 24);
  v_count int := 0;
  v_failed int := 0;
  v_ready boolean;
BEGIN
  FOR r IN
    SELECT o.id, o.order_number, o.user_id
      FROM public.orders o
      JOIN public.digital_order_receipts dr ON dr.order_id = o.id
     WHERE o.order_type = 'digital_product'
       AND o.status = 'paid'
       AND dr.status = 'pending'
       AND o.paid_at IS NOT NULL
       AND o.paid_at <= now() - make_interval(hours => v_hours)
       AND EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = o.id AND p.status = 'paid')
       AND NOT EXISTS (
         SELECT 1 FROM public.refunds rf
          WHERE rf.order_id = o.id
            AND rf.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
       )
     LIMIT 100
     FOR UPDATE OF o, dr SKIP LOCKED
  LOOP
    BEGIN
      SELECT count(*) > 0 AND bool_and(i.ready) INTO v_ready
        FROM public.digital_receipt_items(r.id) i;
      IF v_ready IS NOT TRUE THEN CONTINUE; END IF;

      UPDATE public.digital_order_receipts
         SET status = 'accepted', accepted_by = r.user_id, accepted_at = now()
       WHERE order_id = r.id AND status = 'pending';

      UPDATE public.orders
         SET status = 'completed', completed_at = now()
       WHERE id = r.id AND status = 'paid';

      INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_type, public_note)
      VALUES (r.id, 'paid', 'completed', 'system',
              'Penerimaan produk digital dikonfirmasi otomatis setelah batas waktu tinjau berakhir.');

      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (r.user_id, 'order.receipt_auto_accepted', 'Pesanan selesai otomatis',
              'Pesanan ' || r.order_number || ' telah selesai otomatis karena tidak ada kendala selama masa tinjau.',
              'order', r.id);

      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      SELECT DISTINCT s.owner_id, 'seller.earnings_released', 'Dana penjualan dilepas',
             'Pendapatan pesanan ' || r.order_number || ' telah masuk ke saldo toko Anda.',
             'order', r.id
        FROM public.order_items oi
        JOIN public.stores s ON s.id = oi.store_id
       WHERE oi.order_id = r.id
         AND oi.store_id IS NOT NULL
         AND s.owner_id IS NOT NULL
         AND NOT COALESCE(s.is_platform, false);

      INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json)
      VALUES (NULL, 'system', 'order.receipt_auto_accepted', 'order', r.id,
              jsonb_build_object('status', 'paid'),
              jsonb_build_object('status', 'completed', 'auto_confirm_hours', v_hours));

      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;

  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, detail, started_at, finished_at)
  VALUES ('auto_confirm_digital_receipts', 'success', v_count,
          jsonb_build_object('confirmed', v_count, 'failed', v_failed), v_start, now());

  RETURN jsonb_build_object('job', 'auto_confirm_digital_receipts', 'confirmed', v_count, 'failed', v_failed);
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, error_message, started_at, finished_at)
  VALUES ('auto_confirm_digital_receipts', 'error', v_count, SQLERRM, v_start, now());
  RETURN jsonb_build_object('job', 'auto_confirm_digital_receipts', 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.job_auto_confirm_digital_receipts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_auto_confirm_digital_receipts() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'auto_confirm_digital_receipts') THEN
      PERFORM cron.schedule(
        'auto_confirm_digital_receipts',
        '*/30 * * * *',
        'SELECT public.job_auto_confirm_digital_receipts()'
      );
    END IF;
  END IF;
END;
$$;

-- Unpaid checkout must not lock out paying customers on Lhie SKUs.
CREATE OR REPLACE FUNCTION lhie_private.slot_open(_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM lhie_private.jobs j
      JOIN public.order_items i ON i.id = j.order_item_id
      JOIN public.orders o ON o.id = j.order_id
     WHERE i.product_id = _product_id
       AND j.state <> 'ready'
       AND o.status NOT IN ('draft', 'awaiting_payment', 'cancelled', 'expired', 'refunded')
  );
$$;

CREATE OR REPLACE FUNCTION public.create_digital_order(
  _product_id uuid,
  _quantity integer,
  _idempotency_key text,
  _customer_note text DEFAULT NULL::text,
  _variant_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_p record;
  v_qty integer;
  v_unit bigint;
  v_subtotal bigint;
  v_fee bigint;
  v_total bigint;
  v_order_id uuid;
  v_order_number text;
  v_item_id uuid;
  v_expiry timestamptz;
  v_existing uuid;
  v_store public.stores;
  v_variant record;
  v_variant_id uuid;
  v_variant_name text;
  v_item_name text;
  v_meta jsonb;
  v_supplier lhie_private.product_mapping;
  v_pending_qty bigint := 0;
  v_lhie_mins integer;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  SELECT o.id INTO v_existing
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
   WHERE p.idempotency_key = _idempotency_key AND o.user_id = v_user;
  IF v_existing IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_existing;
    RETURN jsonb_build_object('order_id', v_existing, 'order_number', v_order_number, 'duplicate', true);
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  SELECT * INTO v_p
    FROM public.digital_products
   WHERE id = _product_id AND status = 'published' AND deleted_at IS NULL AND moderation_status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;

  IF v_p.store_id IS NOT NULL THEN
    SELECT * INTO v_store FROM public.stores WHERE id = v_p.store_id;
    IF v_store.status = 'suspended' THEN RAISE EXCEPTION 'STORE_SUSPENDED'; END IF;
    IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  END IF;

  PERFORM 1 FROM lhie_private.control WHERE singleton FOR SHARE;
  SELECT * INTO v_supplier FROM lhie_private.product_mapping WHERE product_id = v_p.id FOR UPDATE;
  v_qty := GREATEST(1, LEAST(COALESCE(_quantity, 1), 10));

  IF v_supplier.product_id IS NOT NULL THEN
    IF v_p.delivery_mode IS DISTINCT FROM 'code'
       OR (v_p.store_id IS NOT NULL AND NOT COALESCE(v_store.is_platform, false))
    THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;
    IF COALESCE(_quantity, 1) <> 1 THEN RAISE EXCEPTION 'INVALID_SUPPLIER_QUANTITY'; END IF;
    IF NOT COALESCE(public.lhie_product_available(v_p.id), false) THEN RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE'; END IF;
    IF EXISTS (
      SELECT 1
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
       WHERE o.user_id = v_user
         AND oi.product_id = v_p.id
         AND o.status = 'awaiting_payment'
         AND (o.expired_at IS NULL OR o.expired_at > now())
    ) THEN
      RAISE EXCEPTION 'USER_ORDER_PENDING';
    END IF;
  ELSIF COALESCE(v_p.delivery_mode, 'shared') IN ('unique', 'code') THEN
    v_qty := 1;
    -- Serialize scarce local stock checks so concurrent checkouts cannot oversell.
    SELECT * INTO v_p
      FROM public.digital_products
     WHERE id = _product_id AND status = 'published' AND deleted_at IS NULL AND moderation_status = 'approved'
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
    IF COALESCE(v_p.delivery_mode, 'shared') <> 'shared' THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    SELECT id, name, price, discount_price INTO v_variant
      FROM public.product_variants
     WHERE id = _variant_id AND product_id = v_p.id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'VARIANT_UNAVAILABLE'; END IF;
    v_unit := CASE WHEN v_variant.discount_price IS NOT NULL AND v_variant.discount_price < v_variant.price
      THEN v_variant.discount_price ELSE v_variant.price END;
    v_variant_id := v_variant.id;
    v_variant_name := v_variant.name;
    v_item_name := v_p.name || ' - ' || v_variant.name;
  ELSE
    IF COALESCE(v_p.delivery_mode, 'shared') = 'shared' AND EXISTS (
      SELECT 1 FROM public.product_variants WHERE product_id = v_p.id AND is_active
    ) THEN RAISE EXCEPTION 'VARIANT_REQUIRED'; END IF;
    v_unit := CASE WHEN v_p.discount_price IS NOT NULL AND v_p.discount_price < v_p.price
      THEN v_p.discount_price ELSE v_p.price END;
    v_item_name := v_p.name;
  END IF;

  v_subtotal := v_unit * v_qty;
  v_fee := public.setting_int('admin_fee', 0);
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
    'delivery_mode', COALESCE(v_p.delivery_mode, 'shared')
  );
  IF v_variant_id IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('variant_id', v_variant_id, 'variant_name', v_variant_name);
  END IF;

  INSERT INTO public.orders
    (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES
    (v_user, 'digital_product', 'awaiting_payment', v_subtotal, v_fee, v_total, v_total, NULLIF(_customer_note, ''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items
    (order_id, item_type, product_id, store_id, store_name_snapshot, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES
    (v_order_id, 'digital_product', v_p.id, v_p.store_id, (SELECT name FROM public.stores WHERE id = v_p.store_id),
     v_item_name, v_p.slug, v_unit, v_qty, v_subtotal, v_meta)
  RETURNING id INTO v_item_id;

  IF v_supplier.product_id IS NOT NULL THEN
    INSERT INTO lhie_private.jobs (order_id, order_item_id, lhie_product_id, max_cost_idr)
    VALUES (v_order_id, v_item_id, v_supplier.lhie_product_id, v_supplier.max_cost_idr);
  END IF;

  INSERT INTO public.invoices (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  SELECT v_order_id, jsonb_build_object('name', pr.full_name, 'email', pr.email), 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry
    FROM public.profiles pr WHERE pr.id = v_user;

  INSERT INTO public.payments (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan dibuat, menunggu pembayaran.');

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'order.created', 'Pesanan dibuat',
          'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'order.create', 'order', v_order_id,
          jsonb_build_object('total', v_total, 'product_id', v_p.id, 'quantity', v_qty,
                             'store_id', v_p.store_id, 'variant_id', v_variant_id));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.po_submit_payment_proof(
  _payment_id uuid,
  _file_path text,
  _sender_name text DEFAULT NULL::text,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  _pay public.po_payments;
  _req public.custom_orders;
  v_object record;
  v_size bigint;
  v_mime text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO _pay FROM public.po_payments WHERE id = _payment_id FOR UPDATE;
  IF _pay.id IS NULL OR _pay.user_id <> v_user THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;

  SELECT * INTO _req FROM public.custom_orders WHERE id = _pay.request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF _req.status IN ('cancelled', 'completed') THEN RAISE EXCEPTION 'Permintaan sudah tidak aktif'; END IF;
  IF (_pay.stage = 'dp' AND _req.status <> 'dp_waiting')
     OR (_pay.stage = 'final' AND _req.status <> 'delivered')
  THEN
    RAISE EXCEPTION 'Status permintaan tidak menerima bukti pembayaran';
  END IF;

  IF _pay.status = 'verified' THEN RAISE EXCEPTION 'Pembayaran sudah diverifikasi'; END IF;
  IF _pay.status NOT IN ('pending', 'rejected') THEN
    RAISE EXCEPTION 'Bukti pembayaran sudah dikirim dan menunggu verifikasi';
  END IF;

  IF _file_path IS NULL
     OR NOT (_file_path LIKE v_user::text || '/po-' || _payment_id::text || '-%'
             OR _file_path LIKE v_user::text || '/po-' || _payment_id::text || '/%')
     OR _file_path LIKE '%..%'
     OR _file_path LIKE '%\\%'
     OR _sender_name IS NULL
     OR length(btrim(_sender_name)) NOT BETWEEN 2 AND 100
  THEN
    RAISE EXCEPTION 'INVALID_PROOF';
  END IF;

  SELECT metadata INTO v_object
    FROM storage.objects
   WHERE bucket_id = 'payment-proofs' AND name = _file_path;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PROOF'; END IF;

  v_size := (v_object.metadata ->> 'size')::bigint;
  v_mime := v_object.metadata ->> 'mimetype';
  IF v_size IS NULL OR v_size NOT BETWEEN 1 AND 5242880
     OR v_mime IS NULL OR v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
     OR EXISTS (SELECT 1 FROM public.po_payments WHERE proof_path = _file_path AND id <> _payment_id)
  THEN
    RAISE EXCEPTION 'INVALID_PROOF';
  END IF;

  UPDATE public.po_payments
     SET proof_path = _file_path,
         sender_name = btrim(_sender_name),
         note = _note,
         status = 'submitted',
         reject_reason = NULL
   WHERE id = _payment_id;

  INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
  VALUES (_pay.request_id, v_user, 'system',
          'Bukti pembayaran ' || CASE WHEN _pay.stage = 'dp' THEN 'DP' ELSE 'pelunasan' END || ' dikirim, menunggu verifikasi.',
          true);

  PERFORM public.notify_payment_staff('po_payment_proof', 'Bukti pembayaran PO',
    'Permintaan ' || _req.request_number || ' mengirim bukti ' || _pay.stage || '.', _pay.request_id);

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.po_submit_payment_proof(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.po_submit_payment_proof(uuid, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.po_verify_payment(
  _payment_id uuid,
  _decision text,
  _reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  _pay public.po_payments;
  _req public.custom_orders;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.is_staff(v_user) THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  IF _decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'Keputusan tidak valid'; END IF;

  SELECT * INTO _pay FROM public.po_payments WHERE id = _payment_id FOR UPDATE;
  IF _pay.id IS NULL THEN RAISE EXCEPTION 'Tagihan tidak ditemukan'; END IF;

  SELECT * INTO _req FROM public.custom_orders WHERE id = _pay.request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF _req.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  IF _decision = 'approve' AND _pay.status = 'verified' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'verified', 'duplicate', true);
  END IF;

  IF _pay.status <> 'submitted' THEN
    RAISE EXCEPTION 'Tagihan belum memiliki bukti pembayaran yang menunggu verifikasi';
  END IF;

  IF _req.status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'Permintaan sudah tidak aktif';
  END IF;

  IF (_pay.stage = 'dp' AND _req.status <> 'dp_waiting')
     OR (_pay.stage = 'final' AND _req.status <> 'delivered')
  THEN
    RAISE EXCEPTION 'Status permintaan tidak sesuai tahap pembayaran';
  END IF;

  IF _decision = 'reject' THEN
    UPDATE public.po_payments
       SET status = 'rejected', reject_reason = _reason, verified_by = v_user, verified_at = now()
     WHERE id = _payment_id;

    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_pay.request_id, v_user, 'system',
            'Bukti pembayaran ditolak.' || COALESCE(' Alasan: ' || _reason, ''), true);

    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'Pembayaran PO ditolak',
            'Silakan unggah ulang bukti untuk ' || _req.request_number || '.', 'custom_order', _req.id);

    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  IF _pay.proof_path IS NULL OR NOT EXISTS (
    SELECT 1 FROM storage.objects WHERE bucket_id = 'payment-proofs' AND name = _pay.proof_path
  ) THEN
    RAISE EXCEPTION 'PROOF_REQUIRED';
  END IF;

  UPDATE public.po_payments
     SET status = 'verified', verified_by = v_user, verified_at = now(), reject_reason = NULL
   WHERE id = _payment_id;

  IF _pay.stage = 'dp' THEN
    UPDATE public.custom_orders SET status = 'in_progress' WHERE id = _req.id;
    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_req.id, v_user, 'system', 'DP terverifikasi. Pengerjaan dimulai.', true);
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'DP terverifikasi',
            'Pengerjaan ' || _req.request_number || ' dimulai.', 'custom_order', _req.id);
  ELSE
    UPDATE public.custom_orders SET status = 'completed', completed_at = now() WHERE id = _req.id;
    INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
    VALUES (_req.id, v_user, 'system', 'Pelunasan terverifikasi. Pesanan selesai.', true);
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (_req.user_id, 'po_payment', 'Pesanan PO selesai',
            _req.request_number || ' sudah lunas dan selesai.', 'custom_order', _req.id);
  END IF;

  PERFORM public.write_audit_log(
    'po.payment_verify',
    'custom_order',
    _req.id,
    NULL,
    jsonb_build_object('stage', _pay.stage, 'amount', _pay.amount),
    _reason,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('ok', true, 'status', 'verified');
END;
$$;

REVOKE ALL ON FUNCTION public.po_verify_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.po_verify_payment(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_store_finances(_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ledger bigint;
  v_held_digital bigint;
  v_held_service bigint;
  v_held bigint;
  v_reserved bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.can_access_store(_store_id) IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_ledger
    FROM public.seller_ledger
   WHERE store_id = _store_id;

  SELECT COALESCE(SUM(oi.total), 0)::bigint
    INTO v_held_digital
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.digital_order_receipts dr ON dr.order_id = o.id AND dr.status = 'pending'
   WHERE oi.store_id = _store_id
     AND o.status IN ('paid', 'refund_requested', 'refund_processing')
     AND EXISTS (
       SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.seller_ledger sl
        WHERE sl.order_id = o.id AND sl.store_id = _store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  SELECT COALESCE(SUM(oi.total), 0)::bigint
    INTO v_held_service
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.marketplace_service_orders mso ON mso.order_id = o.id
   WHERE oi.store_id = _store_id
     AND o.order_type = 'marketplace_service'
     AND o.status IN ('paid', 'refund_requested', 'refund_processing')
     AND mso.accepted_delivery_id IS NULL
     AND mso.work_state NOT IN ('accepted', 'refunded')
     AND EXISTS (
       SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.seller_ledger sl
        WHERE sl.order_id = o.id AND sl.store_id = _store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  v_held := v_held_digital + v_held_service;

  SELECT COALESCE(SUM(GREATEST(released.amount, 0)), 0)::bigint
    INTO v_reserved
    FROM (
      SELECT sl.order_id,
             SUM(
               CASE
                 WHEN sl.direction = 'credit' AND sl.source_type = 'sale' THEN sl.amount
                 WHEN sl.direction = 'debit' AND sl.source_type IN ('refund', 'reversal') THEN -sl.amount
                 ELSE 0
               END
             ) AS amount
        FROM public.seller_ledger sl
       WHERE sl.store_id = _store_id
         AND sl.order_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM public.refunds rf
            WHERE rf.order_id = sl.order_id
              AND rf.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
         )
       GROUP BY sl.order_id
    ) released;

  RETURN jsonb_build_object(
    'ledger_balance', v_ledger,
    'held_receipt', v_held,
    'held_digital', v_held_digital,
    'held_service', v_held_service,
    'refund_reserved', v_reserved,
    'available_balance', v_ledger - v_reserved,
    'released_total', (
      SELECT COALESCE(SUM(amount), 0)::bigint
        FROM public.seller_ledger
       WHERE store_id = _store_id AND direction = 'credit' AND source_type = 'sale'
    ),
    'released_trend', COALESCE((
      SELECT jsonb_agg(to_jsonb(d))
        FROM (
          SELECT (created_at AT TIME ZONE 'UTC')::date AS date, SUM(amount)::bigint AS total
            FROM public.seller_ledger
           WHERE store_id = _store_id AND direction = 'credit' AND source_type = 'sale'
             AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '29 days') AT TIME ZONE 'UTC'
           GROUP BY (created_at AT TIME ZONE 'UTC')::date
        ) d
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_finances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_finances(uuid) TO authenticated, service_role;

-- Prevent sellers from deleting files already submitted as service deliverables.
DROP POLICY IF EXISTS service_delivery_delete_seller ON storage.objects;
CREATE POLICY service_delivery_delete_seller ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'service-deliveries'
    AND public.is_service_order_seller(public.try_uuid((storage.foldername(name))[1]))
    AND NOT EXISTS (
      SELECT 1 FROM public.marketplace_service_deliveries d WHERE d.storage_path = name
    )
  );
