-- ============================================================================
-- Marketplace Transaction, Escrow, Ledger, Refund & Payout Hardening (Batch 1-3)
-- ============================================================================
-- Covers:
--   1. Consistent lock order (orders -> payments) in submit_payment_proof &
--      verify_manual_payment + reupload deadline grace + quantity-scaled quota.
--   2. Delivery-ready auto-confirm timer (digital_order_receipts.ready_at) +
--      auto-fulfillment sweep for unique files + active-refund access lock on
--      downloads & stock codes.
--   3. Concurrent refund vs withdrawal advisory lock (710006), net-of-fee
--      service escrow display, seller negative-balance alert, invoice refunded
--      status sync, credit_refund_to_balance RBAC fix, and partial-refund math.
--   4. Stuck-state fixes: admin_cancel_approved_withdrawal, service refund
--      eligibility on academic_review/waiting_customer_data, revision_requested
--      SLA deadline & cancel_overdue_service_order, Lhie inactive job filter,
--      and PO verified-DP auto-refund to Saldo Ebrystore on cancellation.
--   5. Order creation hardening (advisory idempotency lock, amount_due,
--      feature flags, active store guard).
--   6. Platform revenue ledger (platform_revenue_ledger), RBAC parity for
--      refunds.approve/refunds.reject, dual-control maker-checker (solo
--      super_admin compatible), and Realtime column restriction on withdrawals.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Schema updates, constraints, RBAC parity, and Realtime column hygiene
-- ----------------------------------------------------------------------------

ALTER TABLE public.digital_order_receipts
  ADD COLUMN IF NOT EXISTS ready_at timestamptz;

UPDATE public.digital_order_receipts dr
   SET ready_at = COALESCE(o.paid_at, dr.created_at)
  FROM public.orders o
 WHERE o.id = dr.order_id
   AND dr.ready_at IS NULL
   AND (
     dr.status = 'accepted'
     OR COALESCE((
       SELECT count(*) > 0 AND bool_and(i.ready)
         FROM public.digital_receipt_items(o.id) i
     ), false)
   );

UPDATE public.orders
   SET amount_due = GREATEST(0, total - COALESCE(credit_used, 0))
 WHERE amount_due IS NULL;

UPDATE public.marketplace_service_orders
   SET due_at = GREATEST(COALESCE(updated_at, now()) + interval '72 hours', now() + interval '72 hours')
 WHERE work_state = 'revision_requested'
   AND due_at IS NULL;

ALTER TABLE public.po_payments
  DROP CONSTRAINT IF EXISTS po_payments_status_check;
ALTER TABLE public.po_payments
  ADD CONSTRAINT po_payments_status_check
  CHECK (status IN ('pending', 'submitted', 'verified', 'rejected', 'refunded'));

-- RBAC parity so finance can reject refunds and admin can approve refunds without deadlock
INSERT INTO public.role_permissions (role, permission_key)
VALUES
  ('finance', 'refunds.reject'),
  ('admin', 'refunds.approve')
ON CONFLICT DO NOTHING;

-- Restrict withdrawals columns broadcast via Supabase Realtime (omit bank_account_number, bank_reference, idempotency_key)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'withdrawals'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.withdrawals;
  END IF;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.withdrawals (
    id, withdrawal_number, store_id, requested_by, gross_amount, fee_bps, fee_amount, net_amount,
    status, bank_name, bank_account_holder, decision_note, decided_by, decided_at,
    transfer_note, transferred_by, transferred_at, completed_by, completed_at, created_at, updated_at
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Platform Revenue Ledger (append-only, idempotent, least privilege)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.platform_revenue_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN (
    'service_commission',
    'withdrawal_fee',
    'admin_fee',
    'reseller_spread',
    'adjustment'
  )),
  source_id uuid NOT NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount <> 0),
  currency text NOT NULL DEFAULT 'IDR',
  reference text,
  note text,
  idempotency_key text NOT NULL UNIQUE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_revenue_ledger_created_at
  ON public.platform_revenue_ledger (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_revenue_ledger_source_type
  ON public.platform_revenue_ledger (source_type, created_at DESC);

ALTER TABLE public.platform_revenue_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_revenue_ledger_select_reports ON public.platform_revenue_ledger;
CREATE POLICY platform_revenue_ledger_select_reports
  ON public.platform_revenue_ledger
  FOR SELECT
  TO authenticated
  USING (public.has_permission(auth.uid(), 'reports.view'));

REVOKE ALL ON TABLE public.platform_revenue_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_revenue_ledger TO authenticated;
GRANT ALL ON TABLE public.platform_revenue_ledger TO service_role;

-- Historical backfill (idempotent)
INSERT INTO public.platform_revenue_ledger
  (source_type, source_id, store_id, amount, reference, note, idempotency_key, created_by, created_at)
SELECT 'withdrawal_fee', w.id, w.store_id, w.fee_amount,
       'WDR:' || w.withdrawal_number,
       'Fee penarikan seller ' || w.withdrawal_number,
       'rev:withdrawal_fee:' || w.id::text,
       w.completed_by,
       COALESCE(w.completed_at, w.updated_at, now())
  FROM public.withdrawals w
 WHERE w.status = 'completed'
   AND w.fee_amount > 0
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO public.platform_revenue_ledger
  (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key, created_by, created_at)
SELECT 'service_commission', sl.id, sl.order_id, sl.store_id, sl.platform_fee,
       sl.reference,
       'Komisi jasa marketplace',
       'rev:service_commission:' || sl.order_id::text || ':' || sl.store_id::text,
       sl.created_by,
       sl.created_at
  FROM public.seller_ledger sl
  JOIN public.orders o ON o.id = sl.order_id
 WHERE o.order_type = 'marketplace_service'
   AND sl.direction = 'credit'
   AND sl.source_type = 'sale'
   AND sl.platform_fee > 0
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO public.platform_revenue_ledger
  (source_type, source_id, order_id, amount, reference, note, idempotency_key, created_at)
SELECT 'admin_fee', o.id, o.id, o.admin_fee,
       o.order_number,
       'Biaya layanan transaksi ' || o.order_number,
       'rev:admin_fee:' || o.id::text,
       COALESCE(o.paid_at, o.created_at)
  FROM public.orders o
 WHERE o.admin_fee > 0
   AND o.paid_at IS NOT NULL
   AND o.status IN (
     'paid', 'completed', 'academic_review', 'waiting_customer_data',
     'waiting_assignment', 'assigned', 'queued', 'in_progress', 'waiting_customer_review'
   )
ON CONFLICT (idempotency_key) DO NOTHING;

INSERT INTO public.platform_revenue_ledger
  (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key, created_at)
SELECT 'reseller_spread', j.order_id, j.order_id, j.reseller_store_id,
       (LEAST(oi.total, j.reseller_cost_idr) - j.approved_amount)::bigint,
       o.order_number,
       'Selisih modal reseller Lhie ' || o.order_number,
       'rev:reseller_spread:' || j.order_id::text,
       COALESCE(o.completed_at, o.paid_at, now())
  FROM lhie_private.jobs j
  JOIN public.orders o ON o.id = j.order_id
  JOIN public.order_items oi ON oi.id = j.order_item_id
 WHERE j.state = 'ready'
   AND j.reseller_cost_idr IS NOT NULL
   AND j.approved_amount IS NOT NULL
   AND o.status IN ('paid', 'completed')
   AND (LEAST(oi.total, j.reseller_cost_idr) - j.approved_amount) > 0
ON CONFLICT (idempotency_key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Payment Proof Submission, Manual Verification, & Gateway Settlement
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_payment_proof(
  _payment_id uuid,
  _file_path text,
  _original_filename text,
  _mime_type text,
  _size_bytes bigint,
  _sender_name text,
  _amount_claimed bigint,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_proof_id uuid;
  v_limit bigint;
  v_object record;
  v_size bigint;
  v_mime text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT order_id INTO v_order_id
    FROM public.payments
   WHERE id = _payment_id AND user_id = v_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Lock orders before payments to match settle/cancel/expire/refund lock order.
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE;
  IF NOT FOUND OR v_pay.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_pay.provider <> 'manual' OR v_pay.method <> 'dana' THEN RAISE EXCEPTION 'MANUAL_ONLY'; END IF;
  IF v_pay.status NOT IN ('waiting_payment', 'rejected') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_order.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_pay.expired_at IS NOT NULL AND v_pay.expired_at <= now() THEN RAISE EXCEPTION 'PAYMENT_EXPIRED'; END IF;
  IF v_order.expired_at IS NOT NULL AND v_order.expired_at <= now() THEN RAISE EXCEPTION 'PAYMENT_EXPIRED'; END IF;

  IF COALESCE((SELECT value FROM public.system_settings WHERE key = 'manual_payment_active'), 'true'::jsonb) = 'false'::jsonb
    OR COALESCE((SELECT value FROM public.system_settings WHERE key = 'feature_manual_payment'), 'true'::jsonb) = 'false'::jsonb
    OR lower(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_method'), 'dana')) <> 'dana'
    OR length(btrim(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_number'), ''))) = 0
    OR length(btrim(COALESCE((SELECT value #>> '{}' FROM public.system_settings WHERE key = 'manual_payment_holder'), ''))) = 0
  THEN RAISE EXCEPTION 'MANUAL_PAYMENT_UNAVAILABLE'; END IF;

  v_limit := public.setting_int('proof_reupload_limit', 3);
  IF v_pay.reupload_count > v_limit THEN RAISE EXCEPTION 'REUPLOAD_LIMIT_REACHED'; END IF;

  IF _file_path IS NULL OR _file_path NOT LIKE v_user::text || '/' || _payment_id::text || '/%'
    OR _file_path LIKE '%..%' OR _file_path LIKE '%\\%'
    OR _original_filename IS NULL OR length(_original_filename) NOT BETWEEN 1 AND 200
    OR _sender_name IS NULL OR length(btrim(_sender_name)) NOT BETWEEN 2 AND 100
    OR _amount_claimed IS NULL OR _amount_claimed < 0 OR length(COALESCE(_note, '')) > 300
  THEN RAISE EXCEPTION 'INVALID_PROOF'; END IF;

  SELECT metadata INTO v_object FROM storage.objects
   WHERE bucket_id = 'payment-proofs' AND name = _file_path;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_PROOF'; END IF;

  v_size := (v_object.metadata ->> 'size')::bigint;
  v_mime := v_object.metadata ->> 'mimetype';
  IF v_size IS NULL OR v_size NOT BETWEEN 1 AND 5242880
    OR v_mime IS NULL OR v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
    OR _size_bytes IS DISTINCT FROM v_size OR _mime_type IS DISTINCT FROM v_mime
    OR EXISTS (SELECT 1 FROM public.manual_payment_proofs WHERE file_path = _file_path)
  THEN RAISE EXCEPTION 'INVALID_PROOF'; END IF;

  UPDATE public.manual_payment_proofs SET status = 'superseded'
   WHERE payment_id = _payment_id AND status = 'submitted';

  INSERT INTO public.manual_payment_proofs
    (payment_id, customer_id, file_path, original_filename, mime_type, size_bytes, sender_name, amount_claimed, customer_note)
  VALUES (_payment_id, v_user, _file_path, _original_filename, v_mime, v_size, btrim(_sender_name), _amount_claimed, NULLIF(_note, ''))
  RETURNING id INTO v_proof_id;

  UPDATE public.payments SET status = 'waiting_verification', reupload_count = reupload_count + 1 WHERE id = _payment_id;
  UPDATE public.orders SET status = 'payment_under_review' WHERE id = v_order.id;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order.id, v_order.status, 'payment_under_review', v_user, 'customer', 'Bukti pembayaran diunggah dan sedang diperiksa.');

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES ('verify_payment', 'payment', _payment_id, 'Verifikasi pembayaran ' || v_pay.payment_number,
          'Bukti pembayaran manual untuk order ' || v_order.order_number || ' menunggu verifikasi.', 'high')
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

  PERFORM public.notify_payment_staff('payment.proof_submitted', 'Bukti pembayaran baru',
    'Order ' || v_order.order_number || ' menunggu verifikasi pembayaran.', _payment_id);

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'payment.proof_submitted', 'Bukti pembayaran diterima',
          'Bukti pembayaran order ' || v_order.order_number || ' sedang diperiksa.', 'order', v_order.id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'payment.proof_submit', 'payment', _payment_id, jsonb_build_object('proof_id', v_proof_id));

  RETURN jsonb_build_object('proof_id', v_proof_id, 'order_id', v_order.id);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_payment_proof(uuid, text, text, text, bigint, text, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_payment_proof(uuid, text, text, text, bigint, text, bigint, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.verify_manual_payment(
  _payment_id uuid,
  _decision text,
  _reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_proof uuid;
  v_proof_row record;
  v_new_pay text;
  v_new_order text;
  v_role text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_ready boolean := false;
  v_grace_hours int;
  v_new_expiry timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('approved', 'rejected', 'reupload_requested') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF _decision = 'approved' THEN
    IF NOT public.has_permission(v_user, 'payments.verify') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSE
    IF NOT public.has_permission(v_user, 'payments.reject') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF _reason IS NULL OR length(trim(_reason)) < 3 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  END IF;

  SELECT order_id INTO v_order_id FROM public.payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Lock orders before payments to match settle/cancel/expire/refund lock order.
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = _payment_id AND order_id = v_order.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_pay.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
  IF v_pay.provider <> 'manual' OR v_pay.method <> 'dana' THEN RAISE EXCEPTION 'MANUAL_ONLY'; END IF;
  IF v_pay.status <> 'waiting_verification' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF v_order.status <> 'payment_under_review' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  SELECT * INTO v_proof_row FROM public.manual_payment_proofs
   WHERE payment_id = _payment_id AND customer_id = v_pay.user_id AND status = 'submitted'
   ORDER BY submitted_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROOF_REQUIRED'; END IF;
  v_proof := v_proof_row.id;

  IF _decision = 'approved' THEN
    IF v_proof_row.amount_claimed IS DISTINCT FROM v_pay.expected_amount THEN RAISE EXCEPTION 'AMOUNT_MISMATCH'; END IF;
    IF v_proof_row.file_path NOT LIKE v_pay.user_id::text || '/%'
      OR NOT EXISTS (
        SELECT 1 FROM storage.objects
         WHERE bucket_id = 'payment-proofs' AND name = v_proof_row.file_path
           AND (jsonb_extract_path_text(metadata, 'size'))::bigint BETWEEN 1 AND 5242880
           AND jsonb_extract_path_text(metadata, 'mimetype') IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
      )
    THEN RAISE EXCEPTION 'INVALID_PROOF'; END IF;
  END IF;

  SELECT string_agg(role::text, ',') INTO v_role FROM public.user_roles WHERE user_id = v_user;
  SELECT EXISTS (
    SELECT 1 FROM public.service_order_details
     WHERE order_id = v_order.id AND academic_category_id IS NOT NULL
  ) INTO v_is_academic;

  IF _decision = 'approved' THEN
    v_new_pay := 'paid';
    UPDATE public.payments SET status = 'paid', paid_amount = expected_amount, paid_at = now() WHERE id = _payment_id;
    UPDATE public.manual_payment_proofs SET status = 'approved' WHERE id = v_proof;
    UPDATE public.invoices SET status = 'paid', paid_at = now() WHERE order_id = v_order.id;

    INSERT INTO public.digital_entitlements (user_id, order_item_id, order_id, product_id, file_version, download_limit, valid_until)
    SELECT v_order.user_id, oi.id, v_order.id, oi.product_id, dp.version,
           COALESCE(dp.download_limit, 5) * GREATEST(oi.quantity, 1),
           now() + (COALESCE(dp.validity_days, 365) || ' days')::interval
      FROM public.order_items oi
      JOIN public.digital_products dp ON dp.id = oi.product_id
     WHERE oi.order_id = v_order.id AND oi.item_type = 'digital_product'
    ON CONFLICT (order_item_id) DO NOTHING;

    v_missing := public.assign_unique_files_for_order(v_order.id);

    IF COALESCE(v_order.admin_fee, 0) > 0 THEN
      INSERT INTO public.platform_revenue_ledger
        (source_type, source_id, order_id, amount, reference, note, idempotency_key, created_by)
      VALUES
        ('admin_fee', v_order.id, v_order.id, v_order.admin_fee,
         v_order.order_number, 'Biaya layanan transaksi ' || v_order.order_number,
         'rev:admin_fee:' || v_order.id::text, v_user)
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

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
      UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
      SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
        FROM public.digital_receipt_items(v_order.id) i;
      INSERT INTO public.digital_order_receipts(order_id, ready_at)
      VALUES (v_order.id, CASE WHEN v_ready THEN now() ELSE NULL END)
      ON CONFLICT (order_id) DO UPDATE
        SET ready_at = COALESCE(public.digital_order_receipts.ready_at, EXCLUDED.ready_at);
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (
        v_order.user_id,
        'order.paid',
        CASE WHEN v_missing > 0 THEN 'Pembayaran terverifikasi' ELSE 'Akses produk disiapkan' END,
        CASE WHEN v_missing > 0
             THEN 'Pembayaran order ' || v_order.order_number || ' terverifikasi. Berkas sedang disiapkan tim kami.'
             ELSE 'Pembayaran order ' || v_order.order_number || ' terverifikasi. Periksa produk di pustaka Anda, lalu konfirmasikan penerimaan pada detail pesanan.' END,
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
      VALUES (v_order.user_id, 'academic.payment_verified', 'Pembayaran telah diverifikasi',
              'Kebutuhan tugas pada pesanan ' || v_order.order_number || ' sedang diperiksa oleh tim.', 'order', v_order.id);
    ELSE
      v_new_order := 'waiting_assignment';
      UPDATE public.orders SET status = 'waiting_assignment', paid_at = now() WHERE id = v_order.id;
      INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
      VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
              'Order jasa sudah lunas dan menunggu penugasan operator.', 'high')
      ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (v_order.user_id, 'order.paid', 'Pembayaran terverifikasi',
              'Order ' || v_order.order_number || ' menunggu penugasan operator.', 'order', v_order.id);
    END IF;
  ELSE
    v_grace_hours := GREATEST(public.setting_int('manual_payment_deadline_hours', 24)::int, 1);
    v_new_expiry := CASE
      WHEN v_order.expired_at IS NULL OR v_order.expired_at <= now() + interval '1 hour'
        THEN now() + make_interval(hours => v_grace_hours)
      ELSE v_order.expired_at
    END;
    v_new_pay := CASE WHEN _decision = 'rejected' THEN 'rejected' ELSE 'waiting_payment' END;
    v_new_order := 'awaiting_payment';

    UPDATE public.payments
       SET status = v_new_pay,
           expired_at = GREATEST(COALESCE(expired_at, v_new_expiry), v_new_expiry)
     WHERE id = _payment_id;
    UPDATE public.manual_payment_proofs SET status = 'rejected' WHERE id = v_proof;
    UPDATE public.orders
       SET status = 'awaiting_payment',
           expired_at = v_new_expiry
     WHERE id = v_order.id;

    IF _decision = 'rejected' THEN
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (v_order.user_id, 'payment.rejected', 'Bukti pembayaran ditolak',
              'Bukti pembayaran order ' || v_order.order_number || ' ditolak: ' || _reason, 'order', v_order.id);
    ELSE
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (v_order.user_id, 'payment.reupload_requested', 'Unggah ulang bukti pembayaran',
              'Mohon unggah ulang bukti pembayaran order ' || v_order.order_number || ': ' || _reason, 'order', v_order.id);
    END IF;
  END IF;

  INSERT INTO public.payment_verifications (payment_id, proof_id, verifier_id, previous_status, new_status, decision, reason)
  VALUES (_payment_id, v_proof, v_user, v_pay.status, v_new_pay, _decision, _reason);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note, internal_note)
  VALUES (v_order.id, v_order.status, v_new_order, v_user, 'finance',
          CASE WHEN _decision = 'approved' THEN 'Pembayaran telah diverifikasi.' ELSE 'Pembayaran belum dapat diterima.' END, _reason);

  UPDATE public.admin_tasks SET status = 'completed', completed_at = now(), note = _reason
   WHERE task_type = 'verify_payment' AND source_type = 'payment' AND source_id = _payment_id
     AND status IN ('open', 'in_progress', 'blocked');

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason)
  VALUES (v_user, v_role, 'payment.' || _decision, 'payment', _payment_id,
          jsonb_build_object('status', v_pay.status), jsonb_build_object('status', v_new_pay), _reason);

  RETURN jsonb_build_object('payment_status', v_new_pay, 'order_status', v_new_order, 'stock_missing', v_missing);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_manual_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_manual_payment(uuid, text, text) TO authenticated, service_role;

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
SET search_path TO 'public'
AS $$
DECLARE
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_new_order text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_overpay bigint := 0;
  v_ready boolean := false;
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
         COALESCE(dp.download_limit, 5) * GREATEST(oi.quantity, 1),
         now() + (COALESCE(dp.validity_days, 365) || ' days')::interval
    FROM public.order_items oi
    JOIN public.digital_products dp ON dp.id = oi.product_id
   WHERE oi.order_id = v_order.id AND oi.item_type = 'digital_product'
  ON CONFLICT (order_item_id) DO NOTHING;

  v_missing := public.assign_unique_files_for_order(v_order.id);

  IF COALESCE(v_order.admin_fee, 0) > 0 THEN
    INSERT INTO public.platform_revenue_ledger
      (source_type, source_id, order_id, amount, reference, note, idempotency_key)
    VALUES
      ('admin_fee', v_order.id, v_order.id, v_order.admin_fee,
       v_order.order_number, 'Biaya layanan transaksi ' || v_order.order_number,
       'rev:admin_fee:' || v_order.id::text)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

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
    UPDATE public.orders SET status = 'paid', paid_at = now(), completed_at = NULL WHERE id = v_order.id;
    SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
      FROM public.digital_receipt_items(v_order.id) i;
    INSERT INTO public.digital_order_receipts(order_id, ready_at)
    VALUES (v_order.id, CASE WHEN v_ready THEN now() ELSE NULL END)
    ON CONFLICT (order_id) DO UPDATE
      SET ready_at = COALESCE(public.digital_order_receipts.ready_at, EXCLUDED.ready_at);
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

-- ----------------------------------------------------------------------------
-- 4. Block Downloads & Stock Codes During Active Refund + Ready-At Timers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.consume_download(
  _entitlement_id uuid,
  _ip text DEFAULT NULL::text,
  _ua text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_ent record;
  v_order_status text;
  v_file record;
  v_mode text;
  v_file_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO v_ent FROM public.digital_entitlements WHERE id = _entitlement_id FOR UPDATE;
  IF NOT FOUND OR v_ent.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_ent.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'REVOKED'; END IF;
  IF v_ent.valid_until < now() THEN RAISE EXCEPTION 'EXPIRED'; END IF;

  SELECT status INTO v_order_status FROM public.orders WHERE id = v_ent.order_id;
  IF v_order_status IN ('refund_requested', 'refund_processing', 'refunded', 'cancelled')
     OR EXISTS (
       SELECT 1 FROM public.refunds rf
        WHERE rf.order_id = v_ent.order_id
          AND rf.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing', 'completed')
     )
  THEN
    RAISE EXCEPTION 'REFUND_ACTIVE';
  END IF;

  IF v_ent.download_count >= v_ent.download_limit THEN RAISE EXCEPTION 'LIMIT_REACHED'; END IF;

  SELECT delivery_mode INTO v_mode FROM public.digital_products WHERE id = v_ent.product_id;

  IF COALESCE(v_mode, 'shared') = 'unique' THEN
    v_file_id := public.assign_unique_file(_entitlement_id);
    IF v_file_id IS NULL THEN RAISE EXCEPTION 'FILE_UNAVAILABLE'; END IF;
    SELECT * INTO v_file FROM public.digital_product_files WHERE id = v_file_id;
  ELSE
    SELECT * INTO v_file FROM public.digital_product_files
     WHERE product_id = v_ent.product_id AND is_active = true AND assigned_entitlement_id IS NULL
     ORDER BY created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'FILE_UNAVAILABLE'; END IF;
  END IF;

  UPDATE public.digital_entitlements SET download_count = download_count + 1 WHERE id = _entitlement_id;
  INSERT INTO public.download_logs (entitlement_id, user_id, file_id, ip, user_agent)
  VALUES (_entitlement_id, v_user, v_file.id, _ip, _ua);

  RETURN jsonb_build_object(
    'storage_path', v_file.storage_path,
    'filename', v_file.original_name,
    'remaining', v_ent.download_limit - v_ent.download_count - 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_download(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_download(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_stock_code(_entitlement_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  e public.digital_entitlements;
  v_order_status text;
  v_code text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO e FROM public.digital_entitlements WHERE id = _entitlement_id AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF e.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'REVOKED'; END IF;
  IF e.valid_until IS NOT NULL AND e.valid_until <= now() THEN RAISE EXCEPTION 'EXPIRED'; END IF;

  SELECT status INTO v_order_status FROM public.orders WHERE id = e.order_id;
  IF v_order_status IN ('refund_requested', 'refund_processing', 'refunded', 'cancelled')
     OR EXISTS (
       SELECT 1 FROM public.refunds rf
        WHERE rf.order_id = e.order_id
          AND rf.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing', 'completed')
     )
  THEN
    RAISE EXCEPTION 'REFUND_ACTIVE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.order_items oi JOIN public.digital_products p ON p.id = oi.product_id
     WHERE oi.id = e.order_item_id AND oi.order_id = e.order_id AND oi.product_id = e.product_id
       AND p.delivery_mode = 'code' AND COALESCE(oi.metadata->>'delivery_mode', p.delivery_mode) = 'code'
  ) THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  SELECT c.code INTO v_code FROM public.product_stock_codes c
   WHERE c.product_id = e.product_id AND c.assigned_entitlement_id = e.id AND c.status = 'assigned'
     AND length(btrim(c.code)) > 0 AND (c.expires_at IS NULL OR c.expires_at > now());
  IF NOT FOUND THEN RAISE EXCEPTION 'DELIVERY_NOT_READY'; END IF;

  RETURN jsonb_build_object('code', v_code);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_stock_code(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_stock_code(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fulfill_waiting_stock_orders(_product_id uuid DEFAULT NULL::uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  e record;
  v_code uuid;
  v_done integer := 0;
  v_ready boolean := false;
BEGIN
  FOR e IN
    SELECT de.id, de.user_id, de.order_id, p.name, o.order_number
      FROM public.digital_entitlements de
      JOIN public.digital_products p ON p.id = de.product_id
      JOIN public.orders o ON o.id = de.order_id
     WHERE COALESCE(p.delivery_mode, 'shared') = 'code'
       AND de.revoked_at IS NULL
       AND o.status IN ('paid', 'completed')
       AND (_product_id IS NULL OR de.product_id = _product_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.product_stock_codes c WHERE c.assigned_entitlement_id = de.id
       )
     ORDER BY de.created_at
  LOOP
    v_code := public.claim_stock_code(e.id);
    IF v_code IS NOT NULL THEN
      v_done := v_done + 1;
      SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
        FROM public.digital_receipt_items(e.order_id) i;
      IF v_ready THEN
        UPDATE public.digital_order_receipts
           SET ready_at = COALESCE(ready_at, now())
         WHERE order_id = e.order_id AND status = 'pending';
      END IF;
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

CREATE OR REPLACE FUNCTION public.fulfill_waiting_unique_file_orders(_product_id uuid DEFAULT NULL::uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  e record;
  v_file uuid;
  v_done integer := 0;
  v_ready boolean := false;
BEGIN
  FOR e IN
    SELECT de.id, de.user_id, de.order_id, p.name, o.order_number
      FROM public.digital_entitlements de
      JOIN public.digital_products p ON p.id = de.product_id
      JOIN public.orders o ON o.id = de.order_id
     WHERE COALESCE(p.delivery_mode, 'shared') = 'unique'
       AND de.revoked_at IS NULL
       AND o.status IN ('paid', 'completed')
       AND (_product_id IS NULL OR de.product_id = _product_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.digital_product_files f
          WHERE f.assigned_entitlement_id = de.id AND f.is_active = true
       )
     ORDER BY de.created_at
  LOOP
    v_file := public.assign_unique_file(e.id);
    IF v_file IS NOT NULL THEN
      v_done := v_done + 1;
      SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
        FROM public.digital_receipt_items(e.order_id) i;
      IF v_ready THEN
        UPDATE public.digital_order_receipts
           SET ready_at = COALESCE(ready_at, now())
         WHERE order_id = e.order_id AND status = 'pending';
      END IF;
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (e.user_id, 'order.delivered', 'Berkas ' || e.name || ' siap diunduh',
              'Berkas unik untuk pesanan ' || e.order_number || ' sudah tersedia di halaman pesanan Anda.',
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

REVOKE ALL ON FUNCTION public.fulfill_waiting_unique_file_orders(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_waiting_unique_file_orders(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_lhie_job(
  _order_id uuid,
  _lease uuid,
  _result text,
  _supplier_order_id uuid DEFAULT NULL::uuid,
  _invoice text DEFAULT NULL::text,
  _unit_id text DEFAULT NULL::text,
  _ciphertext text DEFAULT NULL::text,
  _retry_after integer DEFAULT NULL::integer,
  _reason text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  j lhie_private.jobs;
  active boolean;
  v_ready boolean := false;
BEGIN
  PERFORM 1 FROM public.orders WHERE id = _order_id FOR UPDATE;
  SELECT * INTO j FROM lhie_private.jobs WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR _lease IS NULL OR j.lease IS DISTINCT FROM _lease OR j.next_attempt_at <= clock_timestamp()
    THEN RETURN false; END IF;
  active := lhie_private.is_paid(_order_id) AND lhie_private.entitlement_active(_order_id, j.order_item_id);
  IF _result = 'purchased' AND j.state = 'approved' AND j.dispatched_at IS NOT NULL AND _supplier_order_id IS NOT NULL
    AND length(_invoice) BETWEEN 1 AND 160 THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN active THEN 'processing' ELSE 'review' END,
      supplier_order_id = _supplier_order_id, supplier_invoice = _invoice, next_attempt_at = clock_timestamp(),
      attempts = 0, lease = NULL, reason = CASE WHEN active THEN NULL ELSE 'local_access_hold' END
      WHERE order_id = _order_id;
    RETURN active;
  ELSIF _result = 'ready' AND j.state = 'processing' AND _supplier_order_id = j.supplier_order_id
    AND _unit_id ~ '^[1-9][0-9]{0,39}$' AND length(_ciphertext) <= 200000
    AND _ciphertext ~ '^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+=*$' THEN
    IF NOT active THEN
      UPDATE lhie_private.jobs SET state = 'review', lease = NULL, reason = 'local_access_hold' WHERE order_id = _order_id;
      RETURN false;
    END IF;
    UPDATE lhie_private.jobs SET state = 'ready', delivery_unit_id = _unit_id,
      encrypted_delivery = _ciphertext, lease = NULL, reason = NULL WHERE order_id = _order_id;
    SELECT COALESCE(count(*) > 0 AND bool_and(i.ready), false) INTO v_ready
      FROM public.digital_receipt_items(_order_id) i;
    IF v_ready THEN
      UPDATE public.digital_order_receipts
         SET ready_at = COALESCE(ready_at, now())
       WHERE order_id = _order_id AND status = 'pending';
    END IF;
  ELSIF _result = 'price_changed' AND j.state = 'approved' THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN active THEN 'awaiting_approval' ELSE 'review' END,
      reason = CASE WHEN active THEN 'price_changed' ELSE 'local_access_hold' END,
      quoted_amount = NULL, quoted_at = NULL, approved_amount = NULL, dispatched_at = NULL, lease = NULL WHERE order_id = _order_id;
  ELSIF _result IN ('retry', 'review') THEN
    UPDATE lhie_private.jobs SET state = CASE WHEN _result = 'review' OR NOT active THEN 'review' ELSE j.state END,
      next_attempt_at = clock_timestamp() + make_interval(secs => GREATEST(10, COALESCE(_retry_after, 30))),
      reason = CASE WHEN NOT active AND _result = 'retry' THEN 'local_access_hold' ELSE LEFT(_reason, 80) END,
      lease = NULL WHERE order_id = _order_id;
  ELSE
    RAISE EXCEPTION 'INVALID_SUPPLIER_TRANSITION';
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_lhie_job(uuid, uuid, text, uuid, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_lhie_job(uuid, uuid, text, uuid, text, text, text, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.job_auto_confirm_digital_receipts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_start timestamptz := now();
  v_hours int := GREATEST(public.setting_int('digital_auto_confirm_hours', 72)::int, 24);
  v_count int := 0;
  v_stamped int := 0;
  v_failed int := 0;
  v_ready boolean;
BEGIN
  FOR r IN
    SELECT o.id, o.order_number, o.user_id, dr.ready_at
      FROM public.orders o
      JOIN public.digital_order_receipts dr ON dr.order_id = o.id
     WHERE o.order_type = 'digital_product'
       AND o.status = 'paid'
       AND dr.status = 'pending'
       AND o.paid_at IS NOT NULL
       AND (dr.ready_at IS NULL OR dr.ready_at <= now() - make_interval(hours => v_hours))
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

      -- Ensure buyer always gets the full review window AFTER delivery is actually ready.
      IF r.ready_at IS NULL THEN
        UPDATE public.digital_order_receipts
           SET ready_at = now()
         WHERE order_id = r.id AND ready_at IS NULL;
        v_stamped := v_stamped + 1;
        CONTINUE;
      END IF;

      IF r.ready_at > now() - make_interval(hours => v_hours) THEN
        CONTINUE;
      END IF;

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

      -- Notify seller only when net seller earnings > 0 (avoids misleading 0-margin reseller alerts).
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      SELECT DISTINCT s.owner_id, 'seller.earnings_released', 'Dana penjualan dilepas',
             'Pendapatan pesanan ' || r.order_number || ' telah masuk ke saldo toko Anda.',
             'order', r.id
        FROM public.order_items oi
        JOIN public.stores s ON s.id = oi.store_id
        LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id AND j.reseller_cost_idr IS NOT NULL
       WHERE oi.order_id = r.id
         AND oi.store_id IS NOT NULL
         AND s.owner_id IS NOT NULL
         AND NOT COALESCE(s.is_platform, false)
         AND (oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0)) > 0;

      INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json)
      VALUES (NULL, 'system', 'order.receipt_auto_accepted', 'order', r.id,
              jsonb_build_object('status', 'paid'),
              jsonb_build_object('status', 'completed', 'auto_confirm_hours', v_hours, 'ready_at', r.ready_at));

      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;

  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, detail, started_at, finished_at)
  VALUES ('auto_confirm_digital_receipts', 'success', v_count,
          jsonb_build_object('confirmed', v_count, 'ready_stamped', v_stamped, 'failed', v_failed), v_start, now());

  RETURN jsonb_build_object(
    'job', 'auto_confirm_digital_receipts',
    'confirmed', v_count,
    'ready_stamped', v_stamped,
    'failed', v_failed
  );
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, error_message, started_at, finished_at)
  VALUES ('auto_confirm_digital_receipts', 'error', v_count, SQLERRM, v_start, now());
  RETURN jsonb_build_object('job', 'auto_confirm_digital_receipts', 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.job_auto_confirm_digital_receipts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_auto_confirm_digital_receipts() TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Escrow Display, Seller Earnings, Refund Concurrency & Dual Control
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.credit_seller_earnings(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.orders;
  r record;
  v_key text;
  v_count int := 0;
  v_total bigint := 0;
  v_fee_bps bigint := 0;
  v_commission bigint;
  v_fee bigint;
  v_reseller_cost bigint;
  v_reseller_spread bigint;
  v_pending_supplier boolean := false;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF o.order_type = 'digital_product' THEN
    IF NOT EXISTS (SELECT 1 FROM public.digital_order_receipts WHERE order_id = o.id) THEN
      IF o.status = 'completed' AND EXISTS (SELECT 1 FROM public.seller_ledger
        WHERE order_id = o.id AND direction = 'credit' AND source_type = 'sale') THEN
        RETURN jsonb_build_object('status', 'already_credited', 'legacy', true);
      END IF;
      RAISE EXCEPTION 'RECEIPT_REQUIRED';
    END IF;
    IF o.status <> 'completed' OR NOT EXISTS (SELECT 1 FROM public.digital_order_receipts
      WHERE order_id = o.id AND status = 'accepted' AND accepted_by = o.user_id AND accepted_at IS NOT NULL)
      THEN RAISE EXCEPTION 'RECEIPT_REQUIRED'; END IF;
  ELSIF o.order_type = 'marketplace_service' THEN
    IF NOT EXISTS (SELECT 1 FROM public.marketplace_service_orders
      WHERE order_id = o.id AND accepted_delivery_id IS NOT NULL AND accepted_at IS NOT NULL
        AND work_state = 'accepted' AND complaint_open = false)
      THEN RAISE EXCEPTION 'ACCEPTANCE_REQUIRED'; END IF;
    v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
  ELSIF o.status NOT IN ('paid', 'completed') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = o.id AND status = 'paid')
    THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;
  IF EXISTS (SELECT 1 FROM public.refunds WHERE order_id = o.id
    AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing'))
    THEN RAISE EXCEPTION 'REFUND_ACTIVE'; END IF;

  FOR r IN SELECT oi.store_id, SUM(oi.total)::bigint AS gross FROM public.order_items oi
    WHERE oi.order_id = o.id AND oi.store_id IS NOT NULL GROUP BY oi.store_id
  LOOP
    IF r.gross <= 0 THEN CONTINUE; END IF;

    IF EXISTS (
      SELECT 1 FROM lhie_private.jobs j
        JOIN public.order_items oi ON oi.id = j.order_item_id
       WHERE j.order_id = o.id AND oi.store_id = r.store_id
         AND j.reseller_cost_idr IS NOT NULL AND j.state <> 'ready'
    ) THEN
      v_pending_supplier := true;
      CONTINUE;
    END IF;

    SELECT COALESCE(SUM(LEAST(oi.total, j.reseller_cost_idr)), 0)::bigint,
           COALESCE(SUM(GREATEST(0, LEAST(oi.total, j.reseller_cost_idr) - COALESCE(j.approved_amount, LEAST(oi.total, j.reseller_cost_idr)))), 0)::bigint
      INTO v_reseller_cost, v_reseller_spread
      FROM lhie_private.jobs j
      JOIN public.order_items oi ON oi.id = j.order_item_id
     WHERE j.order_id = o.id AND oi.store_id = r.store_id AND j.reseller_cost_idr IS NOT NULL;

    IF v_reseller_spread > 0 THEN
      INSERT INTO public.platform_revenue_ledger
        (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
      VALUES
        ('reseller_spread', o.id, o.id, r.store_id, v_reseller_spread,
         o.order_number, 'Selisih modal reseller Lhie ' || o.order_number,
         'rev:reseller_spread:' || o.id::text)
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    v_commission := LEAST((r.gross * v_fee_bps) / 10000, r.gross - 1);
    v_fee := LEAST(v_commission + v_reseller_cost, r.gross);
    IF r.gross - v_fee <= 0 THEN CONTINUE; END IF;

    v_key := 'sale:' || o.id::text || ':' || r.store_id::text;
    INSERT INTO public.seller_ledger
      (store_id, direction, amount, gross_amount, platform_fee, source_type, order_id, reference, note, idempotency_key)
    VALUES (r.store_id, 'credit', r.gross - v_fee, r.gross, v_fee, 'sale', o.id, 'ORDER:' || o.id::text,
      CASE
        WHEN v_reseller_cost > 0 THEN 'Profit penjualan produk reseller otomatis dilepas'
        WHEN v_fee > 0 THEN 'Pendapatan penjualan dilepas (komisi platform dipotong)'
        ELSE 'Pendapatan penjualan dilepas'
      END, v_key)
    ON CONFLICT (idempotency_key) DO NOTHING;

    IF FOUND THEN
      v_count := v_count + 1;
      v_total := v_total + r.gross - v_fee;
      IF v_commission > 0 AND o.order_type = 'marketplace_service' THEN
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
        VALUES
          ('service_commission', o.id, o.id, r.store_id, v_commission,
           'ORDER:' || o.id::text, 'Komisi jasa marketplace ' || o.order_number,
           'rev:service_commission:' || o.id::text || ':' || r.store_id::text)
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'status', CASE
      WHEN v_count > 0 THEN 'credited'
      WHEN v_pending_supplier THEN 'pending_supplier'
      ELSE 'already_credited'
    END,
    'stores', v_count,
    'amount', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.credit_seller_earnings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_seller_earnings(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_store_finances(_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ledger bigint;
  v_held_digital bigint;
  v_held_service bigint;
  v_held bigint;
  v_reserved bigint;
  v_fee_bps bigint := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.can_access_store(_store_id) IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_ledger
    FROM public.seller_ledger
   WHERE store_id = _store_id;

  SELECT COALESCE(SUM(oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0)), 0)::bigint
    INTO v_held_digital
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    LEFT JOIN public.digital_order_receipts dr ON dr.order_id = o.id
    LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id AND j.reseller_cost_idr IS NOT NULL
   WHERE oi.store_id = _store_id
     AND (
       (o.status IN ('paid', 'refund_requested', 'refund_processing') AND dr.status = 'pending')
       OR (o.status = 'completed' AND j.order_item_id IS NOT NULL AND j.state <> 'ready')
     )
     AND EXISTS (
       SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.seller_ledger sl
        WHERE sl.order_id = o.id AND sl.store_id = _store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  -- Deduct marketplace_service_fee_bps so sellers see true net pending escrow matching credit_seller_earnings.
  SELECT COALESCE(SUM(
    GREATEST(0, oi.total - LEAST((oi.total * v_fee_bps) / 10000, GREATEST(oi.total - 1, 0)))
  ), 0)::bigint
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
    'service_fee_bps', v_fee_bps,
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

CREATE OR REPLACE FUNCTION public.order_monitoring_rows(
  _store_id uuid DEFAULT NULL::uuid,
  _order_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  order_id uuid,
  order_number text,
  order_status text,
  created_at timestamp with time zone,
  paid_at timestamp with time zone,
  receipt_status text,
  accepted_at timestamp with time zone,
  queue text,
  waiting_since timestamp with time zone,
  items jsonb,
  funds jsonb,
  refunds jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH scoped AS (
    SELECT o.* FROM public.orders o
    WHERE o.order_type = 'digital_product' AND (_order_id IS NULL OR o.id = _order_id)
      AND EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.order_id = o.id
        AND (_store_id IS NULL OR oi.store_id = _store_id))
  ), projected AS (
    SELECT o.id, o.order_number, o.status, o.created_at, o.paid_at,
      dr.status AS receipt_status, dr.accepted_at,
      COALESCE(delivery.items, '[]'::jsonb) AS items, delivery.ready,
      COALESCE(finance.funds, '[]'::jsonb) AS funds,
      COALESCE(refund.rows, '[]'::jsonb) AS refunds, refund.active, refund.since,
      EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = o.id
        AND p.paid_at IS NOT NULL AND p.status IN ('paid', 'refund_requested')) AS paid
    FROM scoped o
    LEFT JOIN public.digital_order_receipts dr ON dr.order_id = o.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('item_id', i.item_id, 'name', i.name,
        'product_id', oi.product_id, 'store_id', oi.store_id, 'delivery_mode', i.delivery_mode, 'ready', i.ready)
        ORDER BY i.item_id) FILTER (WHERE _store_id IS NULL OR oi.store_id = _store_id) AS items,
        bool_and(i.ready) AS ready
      FROM public.digital_receipt_items(o.id) i JOIN public.order_items oi ON oi.id = i.item_id
    ) delivery ON true
    LEFT JOIN LATERAL (
      SELECT bool_or(r.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')) AS active,
        min(r.created_at) FILTER (WHERE r.status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')) AS since,
        jsonb_agg(jsonb_build_object('id', r.id, 'number', r.refund_number, 'status', r.status,
          'amount', CASE WHEN _store_id IS NULL THEN r.amount ELSE NULL END, 'created_at', r.created_at, 'processed_at', r.processed_at) ORDER BY r.created_at DESC, r.id) AS rows
      FROM public.refunds r WHERE r.order_id = o.id
    ) refund ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('store_id', s.store_id, 'store_name', s.store_name,
        'item_total', s.total, 'released_total', l.released, 'refunded_total', l.refunded,
        'released_at', l.released_at,
        'held_receipt', CASE WHEN dr.status = 'pending' AND o.status IN ('paid', 'refund_requested', 'refund_processing')
          AND EXISTS (SELECT 1 FROM public.payments p WHERE p.order_id = o.id AND p.paid_at IS NOT NULL
            AND p.status IN ('paid', 'refund_requested')) AND NOT l.has_sale THEN s.net_total ELSE 0 END,
        'refund_reserved', CASE WHEN refund.active THEN GREATEST(l.remaining, 0) ELSE 0 END)
        ORDER BY s.store_id) AS funds
      FROM (
        SELECT oi.store_id,
               max(oi.store_name_snapshot) AS store_name,
               sum(oi.total)::bigint AS total,
               sum(oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0))::bigint AS net_total
          FROM public.order_items oi
          LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id AND j.reseller_cost_idr IS NOT NULL
         WHERE oi.order_id = o.id AND oi.store_id IS NOT NULL
           AND (_store_id IS NULL OR oi.store_id = _store_id)
         GROUP BY oi.store_id
      ) s
      CROSS JOIN LATERAL (
        SELECT COALESCE(sum(sl.amount) FILTER (WHERE sl.direction = 'credit' AND sl.source_type = 'sale'), 0)::bigint AS released,
          COALESCE(sum(sl.amount) FILTER (WHERE sl.direction = 'debit' AND sl.source_type = 'refund'), 0)::bigint AS refunded,
          COALESCE(sum(CASE WHEN sl.direction = 'credit' AND sl.source_type = 'sale' THEN sl.amount
            WHEN sl.direction = 'debit' AND sl.source_type IN ('refund', 'reversal') THEN -sl.amount ELSE 0 END), 0)::bigint AS remaining,
          count(*) FILTER (WHERE sl.direction = 'credit' AND sl.source_type = 'sale') > 0 AS has_sale,
          min(sl.created_at) FILTER (WHERE sl.direction = 'credit' AND sl.source_type = 'sale') AS released_at
        FROM public.seller_ledger sl WHERE sl.order_id = o.id AND sl.store_id = s.store_id
      ) l
    ) finance ON true
  )
  SELECT id, order_number, status, created_at, paid_at, receipt_status, accepted_at,
    CASE WHEN active THEN 'refund_active'
      WHEN paid AND status = 'paid' AND receipt_status = 'pending' THEN
        CASE WHEN ready IS TRUE THEN 'awaiting_receipt' ELSE 'delivery_blocked' END
      ELSE 'other' END,
    CASE WHEN active THEN since WHEN paid AND status = 'paid' AND receipt_status = 'pending' THEN paid_at ELSE NULL END,
    items, funds, refunds FROM projected;
$$;

REVOKE ALL ON FUNCTION public.order_monitoring_rows(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_monitoring_rows(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.request_refund(_order_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order record;
  v_pay record;
  v_id uuid;
  v_window bigint;
  v_refund_amount bigint;
  v_sid uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF COALESCE((SELECT value FROM public.system_settings WHERE key = 'feature_refund'), 'true'::jsonb) = 'false'::jsonb THEN
    RAISE EXCEPTION 'FEATURE_DISABLED';
  END IF;
  IF _reason IS NULL OR length(trim(_reason)) < 10 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  -- Serialize with request_withdrawal per involved store to prevent refund-vs-withdrawal race.
  FOR v_sid IN
    SELECT DISTINCT store_id FROM public.order_items
     WHERE order_id = _order_id AND store_id IS NOT NULL
     ORDER BY store_id
  LOOP
    PERFORM pg_advisory_xact_lock(710006, hashtext(v_sid::text));
  END LOOP;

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

  IF v_order.status NOT IN (
    'paid', 'academic_review', 'waiting_customer_data',
    'waiting_assignment', 'assigned', 'queued', 'in_progress', 'waiting_customer_review', 'completed'
  ) THEN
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

CREATE OR REPLACE FUNCTION public.resolve_service_complaint(
  _order_id uuid,
  _decision text,
  _reason text,
  _refund_amount bigint DEFAULT NULL::bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_mso public.marketplace_service_orders%ROWTYPE;
  v_pay record;
  v_refund_id uuid;
  v_work text;
  v_amount bigint;
  v_max_refundable bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('resume', 'refund', 'partial_refund') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF _decision = 'partial_refund' AND NOT public.setting_bool('marketplace_partial_refund', false) THEN
    RAISE EXCEPTION 'PARTIAL_REFUND_DISABLED';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  IF _decision = 'resume' THEN
    IF NOT public.has_permission(v_user, 'orders.update') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSE
    IF NOT public.has_permission(v_user, 'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.order_type <> 'marketplace_service' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_order.user_id = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO v_mso FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF NOT v_mso.complaint_open THEN RAISE EXCEPTION 'NO_COMPLAINT'; END IF;
  IF v_mso.accepted_delivery_id IS NOT NULL THEN RAISE EXCEPTION 'ALREADY_ACCEPTED'; END IF;

  IF v_mso.store_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(710006, hashtext(v_mso.store_id::text));
  END IF;

  IF _decision = 'resume' THEN
    IF v_order.status <> 'paid' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    v_work := v_mso.prior_work_state;
    IF v_work IS NULL OR v_work NOT IN ('awaiting_requirements', 'in_progress', 'delivered', 'revision_requested') THEN
      v_work := 'in_progress';
    END IF;
    UPDATE public.marketplace_service_orders
       SET complaint_open = false,
           work_state = v_work,
           updated_at = now()
     WHERE order_id = _order_id;
    INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'complaint_resumed',
      v_user,
      'admin',
      jsonb_build_object('reason', btrim(_reason), 'work_state', v_work)
    );
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_order.user_id,
      'service.complaint_resumed',
      'Komplain ditindaklanjuti',
      'Komplain pesanan ' || v_order.order_number || ' ditinjau admin. Pekerjaan dilanjutkan sesuai agreement.',
      'order',
      _order_id
    );
  ELSE
    IF v_order.status <> 'paid' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.refunds
       WHERE order_id = _order_id
         AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing')
    ) THEN
      RAISE EXCEPTION 'REFUND_ACTIVE';
    END IF;

    SELECT * INTO v_pay
      FROM public.payments
     WHERE order_id = _order_id AND status = 'paid'
     ORDER BY paid_at DESC
     LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'NO_PAID_PAYMENT'; END IF;

    v_max_refundable := LEAST(
      v_order.total,
      GREATEST(COALESCE(v_pay.paid_amount, 0) + COALESCE(v_order.credit_used, 0), 0)
    );
    v_amount := CASE
      WHEN _decision = 'partial_refund' THEN COALESCE(_refund_amount, 0)
      ELSE v_max_refundable
    END;
    IF v_amount < 1 OR v_amount > v_max_refundable THEN
      RAISE EXCEPTION 'INVALID_REFUND_AMOUNT';
    END IF;

    INSERT INTO public.refunds(
      order_id, payment_id, customer_id, amount, reason, status, reviewed_by, reviewed_at, decision_note
    )
    VALUES (
      _order_id,
      v_pay.id,
      v_order.user_id,
      v_amount,
      'Keputusan admin atas komplain: ' || btrim(_reason),
      'approved',
      v_user,
      now(),
      btrim(_reason)
    )
    RETURNING id INTO v_refund_id;

    UPDATE public.orders
       SET status = 'refund_processing'
     WHERE id = _order_id;

    UPDATE public.payments
       SET status = 'refund_requested'
     WHERE id = v_pay.id AND status = 'paid';

    -- Keep work_state = 'complaint_open' (do NOT set 'refunded' prematurely) so
    -- funds remain visible in held_service until process_refund completes.
    UPDATE public.marketplace_service_orders
       SET complaint_open = false,
           updated_at = now()
     WHERE order_id = _order_id;

    INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note)
    VALUES (_order_id, v_order.status, 'refund_processing', v_user, 'admin', 'Refund komplain disetujui, menunggu pengiriman dana.');

    INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'complaint_refund_approved',
      v_user,
      'admin',
      jsonb_build_object(
        'reason', btrim(_reason),
        'refund_id', v_refund_id,
        'amount', v_amount,
        'partial', _decision = 'partial_refund'
      )
    );
    INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_order.user_id,
      'service.complaint_refunded',
      'Refund komplain disetujui',
      'Komplain pesanan ' || v_order.order_number || ' disetujui untuk pengembalian dana.',
      'order',
      _order_id
    );
  END IF;

  UPDATE public.admin_tasks
     SET status = 'completed',
         completed_at = now(),
         note = btrim(_reason)
   WHERE task_type = 'review_service_complaint'
     AND source_type = 'order'
     AND source_id = _order_id
     AND status IN ('open', 'in_progress', 'blocked');

  INSERT INTO public.audit_logs(actor_id, actor_role, action, entity_type, entity_id, after_json, reason)
  VALUES (
    v_user,
    'admin',
    'marketplace_service.complaint_' || _decision,
    'order',
    _order_id,
    jsonb_build_object('decision', _decision, 'refund_id', v_refund_id, 'amount', v_amount),
    btrim(_reason)
  );

  RETURN jsonb_build_object(
    'status', CASE WHEN _decision = 'resume' THEN 'resumed' ELSE 'refund_approved' END,
    'refund_id', v_refund_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_service_complaint(uuid, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_service_complaint(uuid, text, text, bigint) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.credit_refund_to_balance(_refund_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.refunds;
  v_key text;
  v_existing public.credit_ledger;
  v_balance bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'refunds.process') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO r FROM public.refunds WHERE id = _refund_id;
  IF r.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF r.status <> 'completed' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  v_key := 'refund:' || r.id::text;

  SELECT * INTO v_existing FROM public.credit_ledger WHERE idempotency_key = v_key;
  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'already_credited', 'balance',
      public._ledger_balance(r.customer_id));
  END IF;

  INSERT INTO public.credit_ledger
    (user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key)
  VALUES
    (r.customer_id, 'credit', r.amount, 'refund', r.id, r.refund_number,
     'Saldo dari refund ' || r.refund_number, auth.uid(), v_key);

  v_balance := public._ledger_balance(r.customer_id);

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (r.customer_id, 'credit_received', 'Saldo Ebrystore bertambah',
          'Refund ' || r.refund_number || ' telah masuk sebagai saldo Ebrystore Anda.', 'credit_ledger', r.id);

  PERFORM public.write_audit_log('credit.refund', 'credit_ledger', r.id,
    NULL, jsonb_build_object('amount', r.amount, 'balance', v_balance), 'Kredit saldo dari refund', NULL, NULL);

  RETURN jsonb_build_object('status', 'credited', 'amount', r.amount, 'balance', v_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.credit_refund_to_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.credit_refund_to_balance(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.process_refund(_refund_id uuid, _reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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
  v_new_order_status text;
  v_admin_fee_refunded bigint := 0;
  v_store_balance bigint;
  v_sid uuid;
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

  -- Dual-control maker-checker: non-super_admin approver cannot execute the same refund.
  IF r.reviewed_by = auth.uid() AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'DUAL_CONTROL_REQUIRED';
  END IF;

  FOR v_sid IN
    SELECT DISTINCT store_id FROM public.order_items
     WHERE order_id = o.id AND store_id IS NOT NULL
     ORDER BY store_id
  LOOP
    PERFORM pg_advisory_xact_lock(710006, hashtext(v_sid::text));
  END LOOP;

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

  IF v_paid >= o.total THEN
    UPDATE public.invoices SET status = 'refunded' WHERE order_id = o.id;
  END IF;

  v_new_order_status := CASE
    WHEN v_paid >= o.total THEN 'refunded'
    WHEN o.order_type = 'marketplace_service' THEN 'completed'
    ELSE 'refunded'
  END;

  UPDATE public.orders
     SET status = v_new_order_status,
         completed_at = CASE WHEN v_new_order_status = 'completed' THEN COALESCE(completed_at, now()) ELSE completed_at END
   WHERE id = o.id;

  UPDATE public.marketplace_service_orders
     SET complaint_open = false, work_state = 'refunded', updated_at = now()
   WHERE order_id = o.id;

  INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (
    o.id,
    o.status,
    v_new_order_status,
    auth.uid(),
    'finance',
    CASE WHEN v_paid >= o.total THEN 'Dana refund telah dikirim ke saldo Ebrystore.'
         ELSE 'Dana refund parsial telah dikirim ke saldo Ebrystore.' END
  );

  IF v_paid >= o.total THEN
    UPDATE public.digital_entitlements
       SET revoked_at = now()
     WHERE order_id = o.id AND revoked_at IS NULL;
  END IF;

  -- Record platform admin_fee reversal when refund returns part/all of admin_fee.
  IF COALESCE(o.admin_fee, 0) > 0 AND v_paid > o.subtotal THEN
    v_admin_fee_refunded := LEAST(o.admin_fee, v_paid - o.subtotal);
    IF v_admin_fee_refunded > 0 THEN
      INSERT INTO public.platform_revenue_ledger
        (source_type, source_id, order_id, amount, reference, note, idempotency_key, created_by)
      VALUES
        ('adjustment', r.id, o.id, -v_admin_fee_refunded,
         'REFUND:' || r.refund_number, 'Reversal biaya layanan akibat refund ' || r.refund_number,
         'rev:admin_fee_refund:' || r.id::text, auth.uid())
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  END IF;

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

      SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
        INTO v_store_balance
        FROM public.seller_ledger
       WHERE store_id = s.store_id;

      IF v_store_balance < 0 THEN
        INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
        VALUES (
          'seller_negative_balance',
          'store',
          s.store_id,
          'Saldo seller negatif pasca refund ' || r.refund_number,
          'Saldo toko menjadi ' || v_store_balance || ' IDR setelah debit refund ' || r.refund_number || '. Periksa penarikan dan rekonsiliasi.',
          'urgent'
        )
        ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;
      END IF;
    END IF;
  END LOOP;

  -- Partial refund on unreleased marketplace service releases the non-refunded portion to seller.
  IF NOT v_has_sale AND v_single_store IS NOT NULL AND o.order_type = 'marketplace_service' AND r.amount < o.total THEN
    v_seller_gross := LEAST(o.subtotal, GREATEST(0, o.subtotal - r.amount));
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

      IF FOUND AND v_fee > 0 THEN
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key, created_by)
        VALUES
          ('service_commission', r.id, o.id, v_single_store, v_fee,
           'ORDER:' || o.id::text, 'Komisi jasa marketplace pasca refund parsial ' || r.refund_number,
           'rev:service_commission:' || o.id::text || ':' || v_single_store::text, auth.uid())
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;
    END IF;
  END IF;

  v_credit := public.credit_refund_to_balance(r.id);

  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
  VALUES (
    r.customer_id,
    'refund_completed',
    'Refund selesai',
    'Dana refund untuk ' || r.refund_number || ' telah masuk ke saldo Ebrystore Anda.',
    'refund',
    r.id
  );

  PERFORM public.write_audit_log(
    'refund.process',
    'refund',
    r.id,
    to_jsonb(r),
    jsonb_build_object('status', 'completed', 'credit', v_credit, 'order_status', v_new_order_status),
    _reference,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('status', 'completed', 'credit', v_credit, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.process_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_refund(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._service_refund_to_balance(
  _order_id uuid,
  _reason text,
  _actor uuid,
  _actor_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.orders%ROWTYPE;
  m public.marketplace_service_orders%ROWTYPE;
  v_pay_id uuid;
  v_refund public.refunds%ROWTYPE;
  v_owner uuid;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.order_type <> 'marketplace_service' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO m FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF o.status <> 'paid' OR m.accepted_delivery_id IS NOT NULL OR m.complaint_open
    THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF EXISTS (SELECT 1 FROM public.refunds WHERE order_id = o.id
    AND status IN ('requested', 'under_review', 'information_requested', 'approved', 'processing'))
    THEN RAISE EXCEPTION 'REFUND_ACTIVE'; END IF;
  IF o.total <= 0 THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  SELECT id INTO v_pay_id FROM public.payments WHERE order_id = o.id AND status = 'paid'
    ORDER BY paid_at DESC NULLS LAST LIMIT 1;

  INSERT INTO public.refunds (
    order_id, payment_id, customer_id, amount, reason, status,
    reviewed_by, reviewed_at, decision_note, processing_reference, processed_at
  )
  VALUES (
    o.id, v_pay_id, o.user_id, o.total, _reason, 'completed',
    _actor, now(), 'Refund otomatis pesanan jasa', 'SALDO:' || o.order_number, now()
  )
  RETURNING * INTO v_refund;

  INSERT INTO public.credit_ledger
    (user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key)
  VALUES (
    o.user_id, 'credit', v_refund.amount, 'refund', v_refund.id, v_refund.refund_number,
    'Saldo dari refund ' || v_refund.refund_number, _actor, 'refund:' || v_refund.id::text
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  IF v_pay_id IS NOT NULL THEN
    UPDATE public.payments SET status = 'refunded' WHERE id = v_pay_id;
  END IF;
  UPDATE public.invoices SET status = 'refunded' WHERE order_id = o.id;
  UPDATE public.orders SET status = 'refunded', cancelled_at = now(),
      cancellation_reason = COALESCE(cancellation_reason, _reason)
    WHERE id = o.id;
  UPDATE public.marketplace_service_orders SET work_state = 'refunded', updated_at = now()
    WHERE order_id = o.id;

  IF COALESCE(o.admin_fee, 0) > 0 THEN
    INSERT INTO public.platform_revenue_ledger
      (source_type, source_id, order_id, amount, reference, note, idempotency_key, created_by)
    VALUES
      ('adjustment', v_refund.id, o.id, -o.admin_fee,
       'REFUND:' || v_refund.refund_number, 'Reversal biaya layanan akibat refund otomatis ' || o.order_number,
       'rev:admin_fee_refund:' || v_refund.id::text, _actor)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (
    o.id, o.status, 'refunded', _actor,
    CASE _actor_role WHEN 'buyer' THEN 'customer' ELSE 'system' END,
    _reason || ' Dana ' || to_char(o.total, 'FM999G999G999') || ' masuk ke saldo Ebrystore.'
  );
  INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
  VALUES (o.id, 'refunded_to_balance', _actor, _actor_role,
    jsonb_build_object('reason', _reason, 'refund_id', v_refund.id, 'amount', o.total));

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (
    o.user_id, 'credit_received', 'Dana pesanan dikembalikan ke saldo',
    'Pesanan ' || o.order_number || ' dibatalkan. ' || _reason
      || ' Dana dikembalikan penuh ke saldo Ebrystore Anda.', 'order', o.id
  );
  SELECT owner_id INTO v_owner FROM public.stores WHERE id = m.store_id;
  IF v_owner IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      v_owner, 'service.refunded', 'Pesanan jasa dibatalkan',
      'Pesanan ' || o.order_number || ' dibatalkan dan dana dikembalikan ke pembeli. ' || _reason,
      'order', o.id
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason)
  VALUES (
    _actor, _actor_role, 'service.refund_to_balance', 'order', o.id,
    jsonb_build_object('status', o.status, 'work_state', m.work_state),
    jsonb_build_object('status', 'refunded', 'refund_id', v_refund.id, 'amount', o.total), _reason
  );

  RETURN jsonb_build_object('status', 'refunded', 'refund_id', v_refund.id, 'amount', o.total);
END;
$$;

REVOKE ALL ON FUNCTION public._service_refund_to_balance(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._service_refund_to_balance(uuid, text, uuid, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Stuck-State Fixes: Payout Cancellation, Service Revision SLA, Lhie, PO
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_cancel_approved_withdrawal(
  _withdrawal_id uuid,
  _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'payouts.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT s.owner_id INTO v_owner
    FROM public.withdrawals wd JOIN public.stores s ON s.id = wd.store_id
   WHERE wd.id = _withdrawal_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF w.status <> 'approved' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF w.bank_reference IS NOT NULL THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  UPDATE public.withdrawals
     SET status = 'cancelled',
         decision_note = btrim(_reason),
         updated_at = now()
   WHERE id = w.id;

  INSERT INTO public.seller_ledger
    (store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
     reference, note, created_by, idempotency_key)
  VALUES
    (w.store_id, 'credit', w.gross_amount, w.gross_amount, 0, 'reversal', w.id,
     'WDR:' || w.withdrawal_number, 'Pembatalan penarikan disetujui: ' || btrim(_reason),
     v_user, 'payout:' || w.id::text || ':reversal')
  ON CONFLICT (idempotency_key) DO NOTHING;

  INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
  VALUES (w.id, 'cancelled', v_user, 'Dibatalkan admin/finance sebelum transfer: ' || btrim(_reason));

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      w.requested_by,
      'payout.cancelled',
      'Penarikan dibatalkan',
      w.withdrawal_number || ' dibatalkan sebelum transfer dan saldo bruto dikembalikan. Alasan: ' || btrim(_reason),
      'payout',
      w.id
    );
  END IF;

  PERFORM public.write_audit_log(
    'payout.cancel_approved',
    'withdrawal',
    w.id,
    to_jsonb(w),
    jsonb_build_object('status', 'cancelled', 'restored', w.gross_amount),
    btrim(_reason),
    NULL,
    NULL
  );

  RETURN jsonb_build_object('status', 'cancelled', 'restored', w.gross_amount);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cancel_approved_withdrawal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_approved_withdrawal(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_withdrawal_transfer(
  _withdrawal_id uuid,
  _bank_reference text,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'payouts.process') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _bank_reference IS NULL OR length(btrim(_bank_reference)) < 3 THEN
    RAISE EXCEPTION 'REFERENCE_REQUIRED';
  END IF;

  SELECT s.owner_id INTO v_owner
    FROM public.withdrawals wd JOIN public.stores s ON s.id = wd.store_id
   WHERE wd.id = _withdrawal_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF w.status <> 'approved' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF w.bank_reference IS NOT NULL THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  -- Dual-control maker-checker (solo super_admin remains compatible).
  IF w.decided_by = v_user AND NOT public.is_super_admin(v_user) THEN
    RAISE EXCEPTION 'DUAL_CONTROL_REQUIRED';
  END IF;

  UPDATE public.withdrawals
     SET status = 'transferred',
         bank_reference = btrim(_bank_reference),
         transfer_note = NULLIF(btrim(COALESCE(_note, '')), ''),
         transferred_by = v_user,
         transferred_at = now(),
         updated_at = now()
   WHERE id = w.id;

  INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
  VALUES (w.id, 'transferred', v_user,
    'Transfer dicatat (ref ' || btrim(_bank_reference) || '). Menunggu konfirmasi selesai.');

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (w.requested_by, 'payout.transferred', 'Dana penarikan dikirim',
      w.withdrawal_number || ' telah ditransfer manual. Status final menyusul setelah verifikasi.',
      'payout', w.id);
  END IF;

  PERFORM public.write_audit_log('payout.transfer_recorded', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', 'transferred', 'bank_reference', btrim(_bank_reference)),
    _note, NULL, NULL);

  RETURN jsonb_build_object('status', 'transferred');
END;
$$;

REVOKE ALL ON FUNCTION public.record_withdrawal_transfer(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_withdrawal_transfer(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_withdrawal(
  _withdrawal_id uuid,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'payouts.process') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT s.owner_id INTO v_owner
    FROM public.withdrawals wd JOIN public.stores s ON s.id = wd.store_id
   WHERE wd.id = _withdrawal_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF w.status <> 'transferred' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  -- Dual-control maker-checker (solo super_admin remains compatible).
  IF w.transferred_by = v_user AND NOT public.is_super_admin(v_user) THEN
    RAISE EXCEPTION 'DUAL_CONTROL_REQUIRED';
  END IF;

  UPDATE public.withdrawals
     SET status = 'completed',
         completed_by = v_user,
         completed_at = now(),
         updated_at = now()
   WHERE id = w.id;

  IF w.fee_amount > 0 THEN
    INSERT INTO public.platform_revenue_ledger
      (source_type, source_id, store_id, amount, reference, note, idempotency_key, created_by)
    VALUES
      ('withdrawal_fee', w.id, w.store_id, w.fee_amount,
       'WDR:' || w.withdrawal_number, 'Fee penarikan seller ' || w.withdrawal_number,
       'rev:withdrawal_fee:' || w.id::text, v_user)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
  VALUES (w.id, 'completed', v_user,
    'Selesai. Neto ' || w.net_amount || ' diterima seller; fee ' || w.fee_amount ||
    ' menjadi pendapatan platform.');

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (w.requested_by, 'payout.completed', 'Penarikan selesai',
      w.withdrawal_number || ' selesai. Neto ' || w.net_amount || ' telah dikirim ke rekening Anda.',
      'payout', w.id);
  END IF;

  PERFORM public.write_audit_log('payout.complete', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', 'completed', 'fee_recognized', w.fee_amount,
                       'net_paid', w.net_amount),
    _note, NULL, NULL);

  RETURN jsonb_build_object('status', 'completed');
END;
$$;

REVOKE ALL ON FUNCTION public.complete_withdrawal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_withdrawal(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_mso_lifecycle_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_hours int := public.setting_int('marketplace_auto_release_hours', 72)::int;
  v_paused interval;
BEGIN
  IF NEW.work_state IS DISTINCT FROM OLD.work_state THEN
    NEW.reminder_count := 0;
    NEW.review_due_at := CASE WHEN NEW.work_state = 'delivered'
      THEN now() + make_interval(hours => v_hours) END;
    IF NEW.work_state = 'revision_requested' THEN
      -- Give seller a clear minimum 72h SLA window to complete each requested revision.
      NEW.due_at := GREATEST(COALESCE(NEW.due_at, now()), now() + interval '72 hours');
    END IF;
    IF NEW.work_state NOT IN ('in_progress', 'revision_requested') THEN
      NEW.extension_requested_days := NULL;
      NEW.extension_reason := NULL;
      NEW.extension_requested_at := NULL;
    END IF;
  END IF;

  IF OLD.complaint_open AND NOT NEW.complaint_open THEN
    v_paused := GREATEST(now() - COALESCE(OLD.complaint_opened_at, now()), interval '0 seconds');
    NEW.complaint_opened_at := NULL;
    IF NEW.work_state = 'delivered' THEN
      NEW.reminder_count := 0;
      NEW.review_due_at := now() + make_interval(hours => v_hours);
    ELSIF NEW.work_state IN ('in_progress', 'revision_requested') AND NEW.due_at IS NOT NULL THEN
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

CREATE OR REPLACE FUNCTION public.job_service_lifecycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_start timestamptz := now();
  v_refunded int := 0;
  v_accepted int := 0;
  v_reminded int := 0;
  v_failed int := 0;
  v_auto boolean := public.setting_bool('marketplace_auto_release', false);
BEGIN
  -- a) Seller tidak merespons kebutuhan sampai batas -> refund penuh ke saldo.
  FOR r IN SELECT m.order_id FROM public.marketplace_service_orders m
      JOIN public.orders o ON o.id = m.order_id
     WHERE m.work_state = 'awaiting_requirements' AND NOT m.complaint_open AND o.status = 'paid'
       AND m.seller_response_due_at IS NOT NULL AND m.seller_response_due_at < now()
     LIMIT 100
  LOOP
    BEGIN
      PERFORM public._service_refund_to_balance(r.order_id,
        'Seller tidak merespons kebutuhan sampai batas waktu.', NULL, 'system');
      v_refunded := v_refunded + 1;
    EXCEPTION WHEN OTHERS THEN v_failed := v_failed + 1;
    END;
  END LOOP;

  -- b) Jendela tinjau berakhir -> terima otomatis.
  IF v_auto THEN
    FOR r IN SELECT m.order_id FROM public.marketplace_service_orders m
        JOIN public.orders o ON o.id = m.order_id
       WHERE m.work_state = 'delivered' AND NOT m.complaint_open AND o.status = 'paid'
         AND m.review_due_at IS NOT NULL AND m.review_due_at < now()
       LIMIT 100
    LOOP
      BEGIN
        IF (public._service_auto_accept(r.order_id)->>'status') = 'accepted' THEN
          v_accepted := v_accepted + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN v_failed := v_failed + 1;
      END;
    END LOOP;
  END IF;

  -- c) Pengingat seller: sisa < 6 jam untuk merespons kebutuhan (sekali).
  FOR r IN UPDATE public.marketplace_service_orders m SET reminder_count = 1
      FROM public.orders o
     WHERE o.id = m.order_id AND o.status = 'paid' AND m.work_state = 'awaiting_requirements'
       AND NOT m.complaint_open AND m.reminder_count = 0
       AND m.seller_response_due_at BETWEEN now() AND now() + interval '6 hours'
     RETURNING m.order_id, m.store_id, o.order_number, m.seller_response_due_at
  LOOP
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      SELECT s.owner_id, 'service.response_reminder', 'Segera respons pesanan jasa',
        'Kebutuhan pesanan ' || r.order_number || ' belum disetujui. Bila tidak direspons sampai '
          || to_char(r.seller_response_due_at AT TIME ZONE 'Asia/Jakarta', 'DD-MM HH24:MI')
          || ' WIB, pesanan dibatalkan dan dana dikembalikan ke pembeli.', 'order', r.order_id
      FROM public.stores s WHERE s.id = r.store_id;
    v_reminded := v_reminded + 1;
  END LOOP;

  -- d) Pengingat pembeli saat hasil menunggu ditinjau: sisa <= 48 jam lalu <= 24 jam.
  IF v_auto THEN
    FOR r IN UPDATE public.marketplace_service_orders m
        SET reminder_count = CASE WHEN m.review_due_at <= now() + interval '24 hours' THEN 2 ELSE 1 END
        FROM public.orders o
       WHERE o.id = m.order_id AND o.status = 'paid' AND m.work_state = 'delivered'
         AND NOT m.complaint_open AND m.review_due_at > now()
         AND ((m.reminder_count = 0 AND m.review_due_at <= now() + interval '48 hours')
           OR (m.reminder_count < 2 AND m.review_due_at <= now() + interval '24 hours'))
       RETURNING m.order_id, o.user_id, o.order_number, m.review_due_at
    LOOP
      INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
        VALUES (r.user_id, 'service.review_reminder', 'Tinjau hasil pesanan jasa',
          'Hasil pesanan ' || r.order_number || ' menunggu tinjauan Anda. Bila tidak ada revisi atau komplain sampai '
            || to_char(r.review_due_at AT TIME ZONE 'Asia/Jakarta', 'DD-MM HH24:MI')
            || ' WIB, hasil diterima otomatis.', 'order', r.order_id);
      v_reminded := v_reminded + 1;
    END LOOP;
  END IF;

  -- e) Tenggat pengerjaan / revisi terlewati: beri tahu pembeli (opsi batal) dan seller, sekali.
  FOR r IN UPDATE public.marketplace_service_orders m SET reminder_count = 1
      FROM public.orders o
     WHERE o.id = m.order_id AND o.status = 'paid'
       AND NOT m.complaint_open AND m.reminder_count = 0
       AND (
         (m.work_state = 'in_progress' AND m.latest_delivery_id IS NULL)
         OR m.work_state = 'revision_requested'
       )
       AND m.due_at IS NOT NULL AND m.due_at < now()
     RETURNING m.order_id, m.store_id, m.work_state, o.user_id, o.order_number
  LOOP
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      VALUES (r.user_id, 'service.overdue',
        CASE WHEN r.work_state = 'revision_requested' THEN 'Tenggat revisi pesanan jasa terlewati'
             ELSE 'Tenggat pesanan jasa terlewati' END,
        CASE WHEN r.work_state = 'revision_requested'
             THEN 'Seller belum mengirim hasil revisi pesanan ' || r.order_number
                  || '. Anda bisa menunggu atau membatalkan dengan refund penuh ke saldo.'
             ELSE 'Seller belum mengirim hasil pesanan ' || r.order_number
                  || '. Anda bisa menunggu atau membatalkan dengan refund penuh ke saldo.' END,
        'order', r.order_id);
    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
      SELECT s.owner_id, 'service.overdue', 'Tenggat terlewati',
        'Pesanan ' || r.order_number || ' melewati tenggat. Kirim hasil atau ajukan perpanjangan; pembeli kini dapat membatalkan.',
        'order', r.order_id
      FROM public.stores s WHERE s.id = r.store_id;
    v_reminded := v_reminded + 1;
  END LOOP;

  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, detail, started_at, finished_at)
    VALUES ('service_lifecycle', 'success', v_refunded + v_accepted + v_reminded,
      jsonb_build_object('refunded', v_refunded, 'auto_accepted', v_accepted,
        'reminded', v_reminded, 'failed', v_failed), v_start, now());
  RETURN jsonb_build_object('job', 'service_lifecycle', 'refunded', v_refunded,
    'auto_accepted', v_accepted, 'reminded', v_reminded, 'failed', v_failed);
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, error_message, started_at, finished_at)
    VALUES ('service_lifecycle', 'error', 0, SQLERRM, v_start, now());
  RETURN jsonb_build_object('job', 'service_lifecycle', 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.job_service_lifecycle() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_service_lifecycle() TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_overdue_service_order(_order_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  o public.orders%ROWTYPE;
  m public.marketplace_service_orders%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id AND user_id = v_user FOR UPDATE;
  IF NOT FOUND OR o.order_type <> 'marketplace_service' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO m FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF o.status <> 'paid' OR m.complaint_open OR m.accepted_delivery_id IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF NOT (
    (m.work_state = 'in_progress' AND m.latest_delivery_id IS NULL)
    OR m.work_state = 'revision_requested'
  ) THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF m.due_at IS NULL OR m.due_at > now() THEN RAISE EXCEPTION 'NOT_OVERDUE'; END IF;

  RETURN public._service_refund_to_balance(
    _order_id,
    CASE WHEN m.work_state = 'revision_requested'
         THEN 'Pembeli membatalkan karena tenggat revisi terlewati tanpa hasil baru'
         ELSE 'Pembeli membatalkan karena tenggat terlewati tanpa hasil' END
      || CASE WHEN length(btrim(COALESCE(_reason, ''))) > 0 THEN ': ' || btrim(_reason) ELSE '' END || '.',
    v_user,
    'buyer'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_overdue_service_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_overdue_service_order(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lhie_admin_state(_actor_id uuid, _order_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE actor uuid := _actor_id;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  RETURN jsonb_build_object(
    'paused', (SELECT paused FROM lhie_private.control WHERE singleton),
    'enabled', (SELECT enabled FROM lhie_private.control WHERE singleton),
    'auto_approve', (SELECT auto_approve FROM lhie_private.control WHERE singleton),
    'auto_approve_max_idr', (SELECT auto_approve_max_idr::text FROM lhie_private.control WHERE singleton),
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
      WHERE m.ownership_kind = 'platform'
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
          JOIN public.orders o ON o.id = j.order_id
          WHERE oi.product_id = m.product_id
            AND j.state <> 'ready'
            AND o.status NOT IN ('cancelled', 'refunded', 'expired')) AS active_jobs
      FROM lhie_private.product_mapping m
      JOIN public.digital_products p ON p.id = m.product_id
      LEFT JOIN lhie_private.catalog_cache cc ON cc.lhie_product_id = m.lhie_product_id
      WHERE m.ownership_kind = 'platform'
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
      LEFT JOIN lhie_private.product_mapping m
        ON m.lhie_product_id = c.lhie_product_id AND m.ownership_kind = 'platform'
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
      'review_orders', COALESCE(count(*) FILTER (WHERE j.state = 'review' AND o.status NOT IN ('cancelled', 'refunded', 'expired')), 0)::int,
      'gross_revenue_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state <> 'review'), 0)::text,
      'approved_cost_idr', COALESCE(SUM(COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('approved', 'processing', 'ready')), 0)::text,
      'realized_profit_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total) - j.approved_amount) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state = 'ready' AND j.approved_amount IS NOT NULL), 0)::text,
      'projected_profit_idr', COALESCE(SUM(COALESCE(LEAST(i.total, j.reseller_cost_idr), i.total) - COALESCE(j.approved_amount, j.quoted_amount, j.max_cost_idr)) FILTER (WHERE o.status IN ('paid', 'completed') AND j.state IN ('awaiting_approval', 'approved', 'processing', 'ready')), 0)::text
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
        (j.approved_by IS NULL AND j.approved_amount IS NOT NULL) AS auto_approved,
        j.reseller_cost_idr::text AS reseller_cost_idr,
        j.supplier_invoice, j.dispatched_at, j.reason
      FROM lhie_private.jobs j
      JOIN public.orders o ON o.id = j.order_id
      JOIN public.order_items i ON i.id = j.order_item_id
      WHERE (_order_id IS NULL OR j.order_id = _order_id)
        AND j.state IN ('awaiting_approval', 'approved', 'processing', 'review')
        AND o.status NOT IN ('cancelled', 'refunded', 'expired')
      ORDER BY j.state <> 'awaiting_approval', j.order_id
      LIMIT 30
    ) q)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lhie_admin_state(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lhie_admin_state(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.seller_create_reseller_product(
  _catalog_id uuid,
  _name text,
  _price bigint,
  _short_description text DEFAULT NULL::text,
  _description text DEFAULT NULL::text,
  _thumbnail_url text DEFAULT NULL::text,
  _category_id uuid DEFAULT NULL::uuid,
  _publish boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_store public.stores;
  rc lhie_private.reseller_catalog;
  v_cache lhie_private.catalog_cache;
  v_name text := btrim(COALESCE(_name, ''));
  v_short text := NULLIF(btrim(COALESCE(_short_description, '')), '');
  v_desc text := NULLIF(btrim(COALESCE(_description, '')), '');
  v_thumb text := NULLIF(btrim(COALESCE(_thumbnail_url, '')), '');
  v_category uuid;
  v_base text;
  v_slug text;
  v_product_id uuid;
  v_avail boolean := false;
  v_checked timestamptz := NULL;
  v_status text := CASE WHEN COALESCE(_publish, true) THEN 'published' ELSE 'draft' END;
  v_try integer := 0;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE owner_id = v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_STORE'; END IF;
  IF v_store.status <> 'active' THEN RAISE EXCEPTION 'STORE_INACTIVE'; END IF;
  IF NOT v_store.reseller_enabled THEN RAISE EXCEPTION 'RESELLER_NOT_ENABLED'; END IF;
  IF NOT COALESCE(public.has_permission(v_user, 'seller.products.manage'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO rc FROM lhie_private.reseller_catalog WHERE id = _catalog_id AND enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESELLER_ITEM_UNAVAILABLE'; END IF;

  IF length(v_name) < 3 OR length(v_name) > 160 THEN RAISE EXCEPTION 'INVALID_PRODUCT_NAME'; END IF;
  IF (v_short IS NOT NULL AND length(v_short) > 300) OR (v_desc IS NOT NULL AND length(v_desc) > 5000) THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_TEXT';
  END IF;
  IF v_thumb IS NOT NULL AND (length(v_thumb) > 500 OR v_thumb !~ '^(https?://|/api/public/catalog-image/)') THEN
    RAISE EXCEPTION 'INVALID_THUMBNAIL';
  END IF;
  IF _price IS NULL OR _price > 1000000000 OR _price < rc.reseller_cost_idr THEN
    RAISE EXCEPTION 'RESELLER_PRICE_BELOW_COST';
  END IF;
  IF rc.min_selling_price_idr IS NOT NULL AND _price < rc.min_selling_price_idr THEN
    RAISE EXCEPTION 'RESELLER_PRICE_BELOW_MINIMUM';
  END IF;

  v_category := COALESCE(_category_id, rc.default_category_id);
  IF v_category IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
     WHERE c.id = v_category AND c.kind = 'product' AND c.deleted_at IS NULL AND c.is_active
  ) THEN
    v_category := NULL;
  END IF;

  -- Archived mapping may be replaced unless there is an active (non-cancelled/refunded/expired) job.
  DELETE FROM lhie_private.product_mapping m
   USING public.digital_products p
   WHERE p.id = m.product_id
     AND m.ownership_kind = 'reseller'
     AND m.store_id = v_store.id
     AND m.lhie_product_id = rc.lhie_product_id
     AND p.deleted_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM lhie_private.jobs j
         JOIN public.order_items oi ON oi.id = j.order_item_id
         JOIN public.orders o ON o.id = j.order_id
        WHERE oi.product_id = m.product_id
          AND j.state <> 'ready'
          AND o.status NOT IN ('cancelled', 'refunded', 'expired')
     );

  IF EXISTS (
    SELECT 1 FROM lhie_private.product_mapping m
     WHERE m.ownership_kind = 'reseller'
       AND m.store_id = v_store.id
       AND m.lhie_product_id = rc.lhie_product_id
  ) THEN
    RAISE EXCEPTION 'RESELLER_PRODUCT_EXISTS';
  END IF;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  IF v_base = '' THEN v_base := 'produk-digital'; END IF;
  v_base := left(v_base, 60);
  LOOP
    v_slug := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.digital_products WHERE slug = v_slug);
    v_try := v_try + 1;
    IF v_try > 5 THEN RAISE EXCEPTION 'SLUG_TAKEN'; END IF;
  END LOOP;

  PERFORM set_config('ebry.reseller_write', 'on', true);
  INSERT INTO public.digital_products (
    name, slug, category_id, short_description, description, thumbnail_url,
    price, discount_price, currency, status, delivery_mode, code_kind, available_stock,
    store_id, moderation_status, download_limit, validity_days, reseller_catalog_id
  )
  VALUES (
    v_name,
    v_slug,
    v_category,
    COALESCE(v_short, rc.default_short_description),
    COALESCE(v_desc, rc.default_description),
    COALESCE(v_thumb, rc.default_thumbnail_url),
    _price,
    NULL,
    'IDR',
    v_status,
    'code',
    'code',
    0,
    v_store.id,
    'approved',
    GREATEST(1, public.setting_int('download_limit_default', 5)::integer),
    GREATEST(1, public.setting_int('download_validity_days', 365)::integer),
    rc.id
  )
  RETURNING id INTO v_product_id;
  PERFORM set_config('ebry.reseller_write', 'off', true);

  SELECT * INTO v_cache FROM lhie_private.catalog_cache WHERE lhie_product_id = rc.lhie_product_id;
  IF FOUND THEN
    v_avail := v_cache.is_available
      AND v_cache.quantity_available
      AND COALESCE(v_cache.stock_available, 1) > 0
      AND v_cache.idr_eligible
      AND v_cache.idr_total IS NOT NULL
      AND v_cache.idr_total > 0
      AND v_cache.idr_total <= rc.max_supplier_cost_idr;
    v_checked := v_cache.fetched_at;
  END IF;

  INSERT INTO lhie_private.product_mapping (
    product_id, lhie_product_id, max_cost_idr, available, checked_at,
    active, margin_mode, margin_value, auto_created, updated_at,
    ownership_kind, store_id, reseller_catalog_id
  )
  VALUES (
    v_product_id, rc.lhie_product_id, rc.max_supplier_cost_idr, v_avail, v_checked,
    true, 'custom', 0, true, now(),
    'reseller', v_store.id, rc.id
  );

  PERFORM public.write_audit_log(
    'seller.reseller_product_create',
    'digital_product',
    v_product_id,
    NULL,
    jsonb_build_object(
      'store_id', v_store.id,
      'reseller_catalog_id', rc.id,
      'price', _price,
      'reseller_cost_idr', rc.reseller_cost_idr,
      'status', v_status
    ),
    NULL,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('product_id', v_product_id, 'slug', v_slug, 'status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.seller_create_reseller_product(uuid, text, bigint, text, text, text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seller_create_reseller_product(uuid, text, bigint, text, text, text, uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.po_cancel_request(_request_id uuid, _reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _req public.custom_orders;
  _staff boolean;
  _verified_total bigint := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  _staff := public.has_permission(auth.uid(), 'orders.update');
  SELECT * INTO _req FROM public.custom_orders WHERE id = _request_id FOR UPDATE;
  IF _req.id IS NULL THEN RAISE EXCEPTION 'Permintaan tidak ditemukan'; END IF;
  IF NOT _staff AND _req.user_id <> auth.uid() THEN RAISE EXCEPTION 'Tidak punya izin'; END IF;
  IF NOT _staff AND _req.status NOT IN ('submitted', 'quoted', 'quote_rejected', 'dp_waiting') THEN
    RAISE EXCEPTION 'Pesanan sudah berjalan, hubungi admin lewat chat';
  END IF;
  IF _req.status IN ('completed', 'cancelled') THEN RAISE EXCEPTION 'Permintaan sudah selesai'; END IF;

  SELECT COALESCE(SUM(amount), 0)::bigint INTO _verified_total
    FROM public.po_payments
   WHERE request_id = _request_id AND status = 'verified';

  UPDATE public.custom_orders
     SET status = 'cancelled', cancelled_at = now(), cancel_reason = _reason
   WHERE id = _request_id;

  IF _verified_total > 0 THEN
    INSERT INTO public.credit_ledger
      (user_id, direction, amount, source_type, source_id, reference, note, created_by, idempotency_key)
    VALUES
      (_req.user_id, 'credit', _verified_total, 'refund', _request_id,
       'PO:' || COALESCE(_req.request_number, _request_id::text),
       'Pengembalian dana PO yang dibatalkan ke saldo Ebrystore',
       auth.uid(), 'po_refund:' || _request_id::text)
    ON CONFLICT (idempotency_key) DO NOTHING;

    UPDATE public.po_payments
       SET status = 'refunded', updated_at = now()
     WHERE request_id = _request_id AND status = 'verified';

    INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
    VALUES (
      _req.user_id,
      'credit_received',
      'Dana PO dikembalikan ke saldo',
      'Pembayaran PO yang sudah diverifikasi sebesar Rp' || to_char(_verified_total, 'FM999G999G999')
        || ' telah dikembalikan ke saldo Ebrystore Anda.',
      'custom_order',
      _request_id
    );
  END IF;

  INSERT INTO public.po_messages(request_id, sender_id, sender_role, body, is_system)
  VALUES (
    _request_id,
    auth.uid(),
    'system',
    'Permintaan dibatalkan.' || COALESCE(' Alasan: ' || _reason, '')
      || CASE WHEN _verified_total > 0
              THEN ' Dana terverifikasi telah dikembalikan ke saldo Ebrystore.'
              ELSE '' END,
    true
  );

  PERFORM public.write_audit_log(
    'po.cancel',
    'custom_order',
    _request_id,
    jsonb_build_object('status', _req.status),
    jsonb_build_object('status', 'cancelled', 'refunded_to_credit', _verified_total),
    _reason,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('ok', true, 'refunded_to_credit', _verified_total);
END;
$$;

REVOKE ALL ON FUNCTION public.po_cancel_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.po_cancel_request(uuid, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. Order & Topup Creation Hardening
-- ----------------------------------------------------------------------------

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
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_p record;
  v_qty integer;
  v_unit bigint;
  v_retail_unit bigint;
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
  v_reseller_cost bigint;
  v_direct_reseller_price bigint;
  v_direct_reseller_applied boolean := false;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  PERFORM pg_advisory_xact_lock(710004, hashtext(_idempotency_key));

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
    IF NOT FOUND OR v_store.status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'STORE_SUSPENDED'; END IF;
    IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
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
    THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE'; END IF;
    IF COALESCE(_quantity, 1) <> 1 THEN RAISE EXCEPTION 'INVALID_SUPPLIER_QUANTITY'; END IF;
    IF NOT COALESCE(public.lhie_product_available(v_p.id), false) THEN RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE'; END IF;
    IF EXISTS (
      SELECT 1
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
       WHERE o.user_id = v_user
         AND oi.product_id = v_p.id
         AND o.status IN ('awaiting_payment', 'payment_under_review')
         AND (o.status = 'payment_under_review' OR o.expired_at IS NULL OR o.expired_at > now())
    ) THEN
      RAISE EXCEPTION 'USER_ORDER_PENDING';
    END IF;
  ELSIF COALESCE(v_p.delivery_mode, 'shared') IN ('unique', 'code') THEN
    v_qty := 1;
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

  v_retail_unit := v_unit;

  IF v_supplier.product_id IS NOT NULL AND v_supplier.ownership_kind = 'reseller' THEN
    SELECT rc.reseller_cost_idr INTO v_reseller_cost
      FROM lhie_private.reseller_catalog rc
     WHERE rc.id = v_supplier.reseller_catalog_id AND rc.enabled;
    IF v_reseller_cost IS NULL OR v_reseller_cost > v_unit THEN
      RAISE EXCEPTION 'SUPPLIER_UNAVAILABLE';
    END IF;
  ELSIF v_supplier.product_id IS NOT NULL
        AND v_supplier.ownership_kind = 'platform'
        AND v_variant_id IS NULL THEN
    SELECT rc.reseller_cost_idr
      INTO v_direct_reseller_price
      FROM lhie_private.reseller_catalog rc
     WHERE rc.lhie_product_id = v_supplier.lhie_product_id
       AND rc.enabled
       AND EXISTS (
         SELECT 1
           FROM public.stores s
          WHERE s.owner_id = v_user
            AND s.status = 'active'
            AND s.reseller_enabled
       );
    IF v_direct_reseller_price IS NOT NULL
       AND v_direct_reseller_price < v_unit
       AND v_direct_reseller_price >= v_supplier.max_cost_idr THEN
      v_unit := v_direct_reseller_price;
      v_direct_reseller_applied := true;
    END IF;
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
  IF v_direct_reseller_applied THEN
    v_meta := v_meta || jsonb_build_object(
      'pricing_tier', 'reseller_direct',
      'retail_unit_price', v_retail_unit
    );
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
    INSERT INTO lhie_private.jobs
      (order_id, order_item_id, lhie_product_id, max_cost_idr, reseller_store_id, reseller_cost_idr)
    VALUES
      (v_order_id, v_item_id, v_supplier.lhie_product_id, v_supplier.max_cost_idr,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_p.store_id END,
       CASE WHEN v_supplier.ownership_kind = 'reseller' THEN v_reseller_cost END);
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
                             'store_id', v_p.store_id, 'variant_id', v_variant_id,
                             'pricing_tier', CASE WHEN v_direct_reseller_applied THEN 'reseller_direct' ELSE 'standard' END));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_digital_order(uuid, integer, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_academic_order(
  _service_id uuid,
  _package_id uuid,
  _addon_ids uuid[],
  _academic jsonb,
  _scope_flags text[],
  _reviewer_requested boolean,
  _integrity_accepted boolean,
  _no_credential_accepted boolean,
  _draft_key uuid,
  _idempotency_key text,
  _customer_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_s record; v_pkg record; v_addon record; v_cat record;
  v_existing uuid; v_order_id uuid; v_order_number text;
  v_addon_total bigint := 0; v_addons jsonb := '[]'::jsonb;
  v_pkg_price bigint; v_urgency bigint := 0; v_reviewer bigint := 0; v_discount bigint := 0;
  v_subtotal bigint; v_fee bigint; v_total bigint;
  v_deadline timestamptz; v_hours numeric; v_level text := 'normal';
  v_urg_thr bigint; v_pri_thr bigint; v_urg_type text; v_urg_val bigint; v_pri_val bigint; v_rev_fee bigint;
  v_pricing_version text; v_expiry timestamptz; v_scope text := 'pending';
  v_reviewer_needed boolean; v_tz text; v_risky boolean;
  v_allowed_flags text[] := ARRAY['active_exam','active_quiz','lms_impersonation','credential_request',
    'data_fabrication','plagiarism_request','grade_manipulation','illegal_access','identity_impersonation','other_risk'];
  v_flag text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;
  IF _integrity_accepted IS NOT TRUE OR _no_credential_accepted IS NOT TRUE THEN
    RAISE EXCEPTION 'INTEGRITY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(710004, hashtext(_idempotency_key));

  SELECT o.id INTO v_existing FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
   WHERE p.idempotency_key = _idempotency_key AND o.user_id = v_user;
  IF v_existing IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_existing;
    RETURN jsonb_build_object('order_id', v_existing, 'order_number', v_order_number, 'duplicate', true);
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;
  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_academic_services'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'FEATURE_DISABLED';
  END IF;

  SELECT * INTO v_s FROM public.services
   WHERE id = _service_id AND status = 'published' AND deleted_at IS NULL AND is_test_data = false;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;

  SELECT * INTO v_cat FROM public.categories WHERE id = v_s.academic_category_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'CATEGORY_INACTIVE'; END IF;

  SELECT * INTO v_pkg FROM public.service_packages
   WHERE id = _package_id AND service_id = _service_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'PACKAGE_UNAVAILABLE'; END IF;

  IF COALESCE(btrim(_academic->>'course_name'), '') = ''
     OR COALESCE(btrim(_academic->>'study_program'), '') = ''
     OR COALESCE(btrim(_academic->>'education_level'), '') = ''
     OR COALESCE(btrim(_academic->>'assignment_title'), '') = ''
     OR length(COALESCE(btrim(_academic->>'assignment_description'), '')) < 20
     OR COALESCE(btrim(_academic->>'output_type'), '') = ''
     OR COALESCE(btrim(_academic->>'file_format'), '') = ''
     OR COALESCE(btrim(_academic->>'language'), '') = ''
  THEN RAISE EXCEPTION 'ACADEMIC_FIELDS_REQUIRED'; END IF;

  IF array_length(v_s.supported_education_levels, 1) IS NOT NULL
     AND NOT (_academic->>'education_level' = ANY (v_s.supported_education_levels))
  THEN RAISE EXCEPTION 'EDUCATION_LEVEL_UNSUPPORTED'; END IF;

  v_tz := NULLIF(btrim(_academic->>'customer_timezone'), '');
  IF v_tz IS NULL THEN RAISE EXCEPTION 'TIMEZONE_INVALID'; END IF;
  BEGIN
    PERFORM now() AT TIME ZONE v_tz;
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'TIMEZONE_INVALID'; END;

  BEGIN
    v_deadline := (_academic->>'official_deadline_at')::timestamptz;
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'DEADLINE_INVALID'; END;
  IF v_deadline IS NULL OR v_deadline <= now() + interval '2 hours' THEN
    RAISE EXCEPTION 'DEADLINE_INVALID';
  END IF;

  FOREACH v_flag IN ARRAY COALESCE(_scope_flags, ARRAY[]::text[]) LOOP
    IF NOT (v_flag = ANY (v_allowed_flags)) THEN RAISE EXCEPTION 'SCOPE_FLAG_INVALID'; END IF;
  END LOOP;
  v_risky := COALESCE(array_length(_scope_flags, 1), 0) > 0;
  v_scope := CASE WHEN v_risky THEN 'needs_clarification' ELSE 'pending' END;

  SELECT (value #>> '{}') INTO v_pricing_version FROM public.system_settings WHERE key = 'pricing_version';
  v_pricing_version := COALESCE(v_pricing_version, 'academic-v1');
  v_urg_thr := public.setting_int('urgency_threshold_hours', 24);
  v_pri_thr := public.setting_int('priority_threshold_hours', 72);
  SELECT (value #>> '{}') INTO v_urg_type FROM public.system_settings WHERE key = 'urgency_fee_type';
  v_urg_type := COALESCE(v_urg_type, 'fixed');
  v_urg_val := public.setting_int('urgency_fee_value', 50000);
  v_pri_val := public.setting_int('priority_fee_value', 20000);
  v_rev_fee := public.setting_int('reviewer_fee', 25000);

  v_pkg_price := v_pkg.price;

  FOR v_addon IN
    SELECT * FROM public.service_addons
     WHERE service_id = _service_id AND is_active = true
       AND id = ANY(COALESCE(_addon_ids, ARRAY[]::uuid[]))
     ORDER BY sort_order
  LOOP
    v_addon_total := v_addon_total + v_addon.price;
    v_addons := v_addons || jsonb_build_object('id', v_addon.id, 'name', v_addon.name, 'price', v_addon.price);
  END LOOP;

  IF COALESCE(array_length(_addon_ids, 1), 0) <> jsonb_array_length(v_addons) THEN
    RAISE EXCEPTION 'ADDON_INVALID';
  END IF;

  v_hours := EXTRACT(EPOCH FROM (v_deadline - now())) / 3600.0;
  IF v_pkg.urgency_supported THEN
    IF v_hours < v_urg_thr THEN v_level := 'urgent';
    ELSIF v_hours < v_pri_thr THEN v_level := 'priority';
    END IF;
  END IF;

  IF v_level = 'urgent' THEN
    v_urgency := CASE WHEN v_urg_type = 'percent'
                      THEN ((v_pkg_price + v_addon_total) * v_urg_val) / 100
                      ELSE v_urg_val END;
  ELSIF v_level = 'priority' THEN
    v_urgency := CASE WHEN v_urg_type = 'percent'
                      THEN ((v_pkg_price + v_addon_total) * v_pri_val) / 100
                      ELSE v_pri_val END;
  END IF;

  v_reviewer_needed := v_s.requires_quality_review
                       OR COALESCE(_reviewer_requested, false)
                       OR v_pkg.priority IN ('priority', 'express');
  IF v_reviewer_needed AND NOT v_pkg.quality_review_included THEN
    v_reviewer := v_rev_fee;
  END IF;

  v_subtotal := v_pkg_price + v_addon_total + v_urgency + v_reviewer - v_discount;
  IF v_subtotal < 0 THEN v_subtotal := 0; END IF;
  v_fee := public.setting_int('admin_fee', 0);
  v_total := v_subtotal + v_fee;
  v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;

  INSERT INTO public.orders (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES (v_user, 'service', 'awaiting_payment', v_subtotal, v_fee, v_total, v_total, NULLIF(_customer_note, ''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (order_id, item_type, service_id, package_id, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES (v_order_id, 'service', v_s.id, v_pkg.id, v_s.name || ' - ' || v_pkg.name, v_s.slug, v_pkg_price, 1, v_pkg_price,
          jsonb_build_object('estimated_days', v_pkg.estimated_days, 'free_revisions', v_pkg.free_revisions,
                             'sla_hours', v_pkg.sla_hours, 'academic_category', v_cat.slug));

  FOR v_addon IN
    SELECT * FROM public.service_addons
     WHERE service_id = _service_id AND is_active = true AND id = ANY(COALESCE(_addon_ids, ARRAY[]::uuid[]))
  LOOP
    INSERT INTO public.order_items (order_id, item_type, service_id, addon_id, name_snapshot, unit_price, quantity, total)
    VALUES (v_order_id, 'addon', v_s.id, v_addon.id, v_addon.name, v_addon.price, 1, v_addon.price);
  END LOOP;

  INSERT INTO public.service_order_details (
    order_id, package_snapshot, addons_snapshot, requirements, requirements_note,
    estimated_days, revision_allowance, requirements_complete,
    academic_category_id, course_name, study_program, education_level, assignment_title,
    assignment_description, lecturer_instructions, official_deadline_at, customer_timezone,
    language, output_type, file_format, citation_style, estimated_pages, revision_limit_snapshot,
    institution_name, software_required, dataset_description, presentation_duration, special_notes,
    extra_fields, integrity_accepted_at, integrity_policy_version, no_credential_accepted_at,
    scope_review_status, scope_flags,
    package_price_snapshot, addon_total_snapshot, urgency_fee_snapshot, reviewer_fee_snapshot,
    discount_snapshot, subtotal_snapshot, total_snapshot, urgency_level, pricing_version, pricing_breakdown,
    customer_deadline
  ) VALUES (
    v_order_id,
    jsonb_build_object('id', v_pkg.id, 'name', v_pkg.name, 'price', v_pkg_price,
                       'estimated_days', v_pkg.estimated_days, 'free_revisions', v_pkg.free_revisions,
                       'sla_hours', v_pkg.sla_hours, 'service_name', v_s.name, 'service_slug', v_s.slug),
    v_addons,
    COALESCE(_academic->'extra_fields', '{}'::jsonb),
    NULLIF(btrim(_academic->>'assignment_description'), ''),
    COALESCE(v_pkg.estimated_days, 1),
    COALESCE(v_pkg.free_revisions, v_s.default_revision_limit),
    true,
    v_cat.id,
    btrim(_academic->>'course_name'),
    btrim(_academic->>'study_program'),
    btrim(_academic->>'education_level'),
    btrim(_academic->>'assignment_title'),
    btrim(_academic->>'assignment_description'),
    NULLIF(btrim(_academic->>'lecturer_instructions'), ''),
    v_deadline,
    v_tz,
    btrim(_academic->>'language'),
    btrim(_academic->>'output_type'),
    btrim(_academic->>'file_format'),
    NULLIF(btrim(_academic->>'citation_style'), ''),
    NULLIF(_academic->>'estimated_pages', '')::int,
    COALESCE(v_pkg.free_revisions, v_s.default_revision_limit),
    NULLIF(btrim(_academic->>'institution_name'), ''),
    NULLIF(btrim(_academic->>'software_required'), ''),
    NULLIF(btrim(_academic->>'dataset_description'), ''),
    NULLIF(_academic->>'presentation_duration', '')::int,
    NULLIF(btrim(_academic->>'special_notes'), ''),
    COALESCE(_academic->'extra_fields', '{}'::jsonb),
    now(), v_s.integrity_policy_version, now(),
    v_scope, COALESCE(_scope_flags, ARRAY[]::text[]),
    v_pkg_price, v_addon_total, v_urgency, v_reviewer, v_discount, v_subtotal, v_total,
    v_level, v_pricing_version,
    jsonb_build_object('package_price', v_pkg_price, 'addon_total', v_addon_total,
                       'urgency_level', v_level, 'urgency_fee', v_urgency,
                       'reviewer_fee', v_reviewer, 'discount', v_discount,
                       'subtotal', v_subtotal, 'admin_fee', v_fee, 'total', v_total,
                       'pricing_version', v_pricing_version),
    v_deadline
  );

  IF _draft_key IS NOT NULL THEN
    UPDATE public.academic_order_attachments
       SET order_id = v_order_id, draft_key = NULL
     WHERE draft_key = _draft_key AND uploaded_by = v_user AND order_id IS NULL AND deleted_at IS NULL;
  END IF;

  INSERT INTO public.invoices (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  SELECT v_order_id, jsonb_build_object('name', pr.full_name, 'email', pr.email), 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry
    FROM public.profiles pr WHERE pr.id = v_user;

  INSERT INTO public.payments (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan akademik dibuat, menunggu pembayaran.');

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'academic.order_created', 'Pesanan akademik dibuat',
          'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'academic_order.create', 'order', v_order_id,
          jsonb_build_object('total', v_total, 'service_id', v_s.id, 'package_id', v_pkg.id,
                             'urgency_level', v_level, 'scope_flags', COALESCE(_scope_flags, ARRAY[]::text[])));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number,
                            'duplicate', false, 'total', v_total, 'urgency_level', v_level);
END;
$$;

REVOKE ALL ON FUNCTION public.create_academic_order(uuid, uuid, uuid[], jsonb, text[], boolean, boolean, boolean, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_academic_order(uuid, uuid, uuid[], jsonb, text[], boolean, boolean, boolean, uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_service_order(
  _service_id uuid,
  _package_id uuid,
  _addon_ids uuid[],
  _requirements jsonb,
  _requirements_note text,
  _idempotency_key text,
  _customer_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_s record; v_pkg record; v_addon record;
  v_subtotal bigint := 0; v_fee bigint; v_total bigint;
  v_order_id uuid; v_order_number text; v_expiry timestamptz; v_existing uuid;
  v_addons jsonb := '[]'::jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'orders.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;

  PERFORM pg_advisory_xact_lock(710004, hashtext(_idempotency_key));

  SELECT o.id INTO v_existing FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
   WHERE p.idempotency_key = _idempotency_key AND o.user_id = v_user;
  IF v_existing IS NOT NULL THEN
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_existing;
    RETURN jsonb_build_object('order_id', v_existing, 'order_number', v_order_number, 'duplicate', true);
  END IF;

  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;

  SELECT * INTO v_s FROM public.services
   WHERE id = _service_id AND status = 'published' AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;

  SELECT * INTO v_pkg FROM public.service_packages
   WHERE id = _package_id AND service_id = _service_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'PACKAGE_UNAVAILABLE'; END IF;

  v_subtotal := v_pkg.price;
  v_fee := public.setting_int('admin_fee', 0);
  v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;

  INSERT INTO public.orders (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES (v_user, 'service', 'awaiting_payment', 0, v_fee, 0, 0, NULLIF(_customer_note, ''), v_expiry)
  RETURNING id, order_number INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (order_id, item_type, service_id, package_id, name_snapshot, sku_snapshot, unit_price, quantity, total, metadata)
  VALUES (v_order_id, 'service', v_s.id, v_pkg.id, v_s.name || ' - ' || v_pkg.name, v_s.slug, v_pkg.price, 1, v_pkg.price,
          jsonb_build_object('estimated_days', v_pkg.estimated_days, 'free_revisions', v_pkg.free_revisions, 'sla_hours', v_pkg.sla_hours));

  FOR v_addon IN
    SELECT * FROM public.service_addons
     WHERE service_id = _service_id AND is_active = true AND id = ANY(COALESCE(_addon_ids, ARRAY[]::uuid[]))
     ORDER BY sort_order
  LOOP
    v_subtotal := v_subtotal + v_addon.price;
    v_addons := v_addons || jsonb_build_object('id', v_addon.id, 'name', v_addon.name, 'price', v_addon.price);
    INSERT INTO public.order_items (order_id, item_type, service_id, addon_id, name_snapshot, unit_price, quantity, total)
    VALUES (v_order_id, 'addon', v_s.id, v_addon.id, v_addon.name, v_addon.price, 1, v_addon.price);
  END LOOP;

  v_total := v_subtotal + v_fee;
  UPDATE public.orders SET subtotal = v_subtotal, total = v_total, amount_due = v_total WHERE id = v_order_id;

  INSERT INTO public.service_order_details (order_id, package_snapshot, addons_snapshot, requirements, requirements_note, estimated_days, revision_allowance, requirements_complete)
  VALUES (v_order_id,
          jsonb_build_object('id', v_pkg.id, 'name', v_pkg.name, 'price', v_pkg.price,
                             'estimated_days', v_pkg.estimated_days, 'free_revisions', v_pkg.free_revisions,
                             'sla_hours', v_pkg.sla_hours, 'service_name', v_s.name, 'service_slug', v_s.slug),
          v_addons,
          COALESCE(_requirements, '{}'::jsonb),
          NULLIF(_requirements_note, ''),
          COALESCE(v_pkg.estimated_days, 1),
          COALESCE(v_pkg.free_revisions, 0),
          COALESCE(_requirements_note, '') <> '');

  INSERT INTO public.invoices (order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
  SELECT v_order_id, jsonb_build_object('name', pr.full_name, 'email', pr.email), 'IDR', v_subtotal, v_fee, v_total, 'issued', v_expiry
    FROM public.profiles pr WHERE pr.id = v_user;

  INSERT INTO public.payments (order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
  VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan jasa dibuat, menunggu pembayaran.');

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'order.created', 'Pesanan jasa dibuat',
          'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, after_json)
  VALUES (v_user, 'customer', 'order.create', 'order', v_order_id,
          jsonb_build_object('total', v_total, 'service_id', v_s.id, 'package_id', v_pkg.id));

  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_service_order(uuid, uuid, uuid[], jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_service_order(uuid, uuid, uuid[], jsonb, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.create_marketplace_service_order(
  _service_id uuid,
  _idempotency_key text,
  _expected_version integer,
  _expected_total bigint,
  _requirements text,
  _agreement_accepted boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_listing public.marketplace_services%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_existing record;
  v_order_id uuid;
  v_order_number text;
  v_fee bigint;
  v_total bigint;
  v_expiry timestamptz;
  v_hours bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.has_permission(v_user, 'orders.create') IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _service_id IS NULL OR _idempotency_key IS NULL OR _idempotency_key !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY'; END IF;
  IF _agreement_accepted IS NOT TRUE THEN RAISE EXCEPTION 'AGREEMENT_REQUIRED'; END IF;
  IF _requirements IS NULL OR length(btrim(_requirements)) NOT BETWEEN 10 AND 5000 THEN RAISE EXCEPTION 'REQUIREMENTS_REQUIRED'; END IF;

  PERFORM pg_advisory_xact_lock(710004, hashtext(_idempotency_key));
  SELECT o.id, o.order_number, o.user_id, o.order_type, m.service_id INTO v_existing
    FROM public.payments p JOIN public.orders o ON o.id = p.order_id
    LEFT JOIN public.marketplace_service_orders m ON m.order_id = o.id
    WHERE p.idempotency_key = _idempotency_key;
  IF FOUND THEN
    IF v_existing.user_id <> v_user OR v_existing.order_type <> 'marketplace_service'
      OR v_existing.service_id IS DISTINCT FROM _service_id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number, 'duplicate', true);
  END IF;
  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE
    THEN RAISE EXCEPTION 'CHECKOUT_DISABLED'; END IF;

  SELECT s.* INTO v_store FROM public.stores s JOIN public.marketplace_services m ON m.store_id = s.id
    WHERE m.id = _service_id FOR SHARE OF s;
  IF NOT FOUND OR v_store.status <> 'active' THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  SELECT * INTO v_listing FROM public.marketplace_services WHERE id = _service_id FOR SHARE;
  IF NOT FOUND OR v_listing.status <> 'approved' OR v_listing.store_id <> v_store.id THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  PERFORM 1 FROM public.categories WHERE id = v_listing.category_id AND kind = 'service'
    AND is_active AND deleted_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  IF (v_listing.agreement->>'durationDays')::bigint NOT BETWEEN 1 AND 36500 THEN RAISE EXCEPTION 'INVALID_AGREEMENT'; END IF;
  v_fee := public.setting_int('admin_fee', 0);
  v_hours := public.setting_int('order_expiry_hours', 24);
  IF v_fee NOT BETWEEN 0 AND 1000000000 OR v_hours NOT BETWEEN 1 AND 8760 THEN RAISE EXCEPTION 'INVALID_CHECKOUT_SETTINGS'; END IF;
  v_total := v_listing.price + v_fee;
  IF _expected_version IS NULL OR _expected_version <> v_listing.version OR _expected_total IS DISTINCT FROM v_total
    THEN RAISE EXCEPTION 'STALE_QUOTE'; END IF;
  v_expiry := now() + (v_hours || ' hours')::interval;

  INSERT INTO public.orders(user_id, order_type, status, subtotal, admin_fee, total, amount_due, expired_at)
    VALUES (v_user, 'marketplace_service', 'awaiting_payment', v_listing.price, v_fee, v_total, v_total, v_expiry)
    RETURNING id, order_number INTO v_order_id, v_order_number;
  INSERT INTO public.order_items(order_id, item_type, marketplace_service_id, store_id, store_name_snapshot,
    name_snapshot, unit_price, quantity, total, metadata)
    VALUES (v_order_id, 'marketplace_service', v_listing.id, v_store.id, v_store.name,
      v_listing.name, v_listing.price, 1, v_listing.price,
      jsonb_build_object('agreement_version', v_listing.version, 'category_name',
        (SELECT name FROM public.categories WHERE id = v_listing.category_id)));
  INSERT INTO public.marketplace_service_orders(order_id, service_id, store_id, agreement, agreement_version,
    requirements, revision_limit)
    VALUES (v_order_id, v_listing.id, v_store.id, v_listing.agreement, v_listing.version,
      jsonb_build_object('note', btrim(_requirements)), (v_listing.agreement->>'revisionLimit')::integer);
  INSERT INTO public.invoices(order_id, customer_snapshot, currency, subtotal, admin_fee, total, status, due_at)
    VALUES (v_order_id, COALESCE((SELECT jsonb_build_object('name', full_name, 'email', email)
      FROM public.profiles WHERE id = v_user), '{}'::jsonb), 'IDR', v_listing.price, v_fee, v_total, 'issued', v_expiry);
  INSERT INTO public.payments(order_id, user_id, provider, method, status, expected_amount, idempotency_key, expired_at)
    VALUES (v_order_id, v_user, 'manual', 'dana', 'waiting_payment', v_total, _idempotency_key, v_expiry);
  INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, payload)
    VALUES (v_order_id, 'order_created', v_user, 'buyer', jsonb_build_object('agreement_version', v_listing.version, 'agreement_accepted', true));
  INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note)
    VALUES (v_order_id, NULL, 'awaiting_payment', v_user, 'customer', 'Pesanan jasa dibuat, menunggu pembayaran.');
  INSERT INTO public.notifications(recipient_id, type, title, message, related_type, related_id)
    VALUES (v_user, 'order.created', 'Pesanan jasa dibuat', 'Pesanan ' || v_order_number || ' menunggu pembayaran.', 'order', v_order_id);
  INSERT INTO public.audit_logs(actor_id, actor_role, action, entity_type, entity_id, after_json)
    VALUES (v_user, 'customer', 'marketplace_service.order_create', 'order', v_order_id,
      jsonb_build_object('service_id', v_listing.id, 'store_id', v_store.id, 'agreement_version', v_listing.version, 'total', v_total, 'agreement_accepted', true));
  RETURN jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_marketplace_service_order(uuid, text, integer, bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_service_order(uuid, text, integer, bigint, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_credit_topup(_amount bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_row public.credit_topups;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE
     OR COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_topup'), true) IS NOT TRUE
  THEN
    RAISE EXCEPTION 'CHECKOUT_DISABLED';
  END IF;
  IF _amount IS NULL OR _amount < 10000 THEN RAISE EXCEPTION 'AMOUNT_TOO_SMALL'; END IF;
  IF _amount > 1000000 THEN RAISE EXCEPTION 'AMOUNT_TOO_LARGE'; END IF;

  INSERT INTO public.credit_topups (user_id, amount, status, expires_at)
  VALUES (v_user, _amount, 'waiting_payment', now() + interval '1 hour')
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'topup_number', v_row.topup_number,
    'amount', v_row.amount,
    'status', v_row.status,
    'expires_at', v_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_credit_topup(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_credit_topup(bigint) TO authenticated, service_role;
