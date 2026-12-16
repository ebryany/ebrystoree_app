-- ============================================================================
-- HOTFIX P0: Perbaiki kolom `order_status_histories`, `invoices`, & `payments`
-- pada `settle_gateway_payment`, `respond_service_offer`, dan
-- `approve_service_preview_and_unlock_final`.
--
-- Root Cause (terbukti di log VPS produksi 2026-12-16):
--   ERROR 42703: column "from_status" of relation "order_status_histories" does not exist
--   yang memblokir checkout Saldo (`apply_credit_to_order` -> `settle_gateway_payment`)
--   dan pelunasan QRIS/gateway.
--
-- Skema aktual terverifikasi:
-- - `order_status_histories`: (order_id, previous_status, new_status, actor_id, actor_type, public_note)
-- - `invoices`: (order_id, invoice_number, subtotal, discount, admin_fee, total, status='issued')
-- - `payments`: wajib menyertakan `user_id` (NOT NULL) dan `idempotency_key` (NOT NULL)
-- ============================================================================

-- 1. Fix `public.respond_service_offer`
CREATE OR REPLACE FUNCTION public.respond_service_offer(
  _offer_id uuid,
  _accept boolean,
  _reject_reason text DEFAULT NULL,
  _idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_offer public.service_offers;
  v_store_owner uuid;
  v_order_type text;
  v_order_id uuid;
  v_order_number text;
  v_stage1_id uuid;
  v_stage2_id uuid;
  v_payment_id uuid;
  v_pay_number text;
  v_inv_number text;
  v_has_split boolean;
  v_agreement jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_offer FROM public.service_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND OR v_offer.buyer_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF _accept AND v_offer.status = 'accepted' AND v_offer.order_id IS NOT NULL THEN
    SELECT id INTO v_stage1_id
      FROM public.order_payment_stages
     WHERE order_id = v_offer.order_id
     ORDER BY stage_no ASC LIMIT 1;
    SELECT id INTO v_payment_id
      FROM public.payments
     WHERE order_id = v_offer.order_id AND stage_id = v_stage1_id
     ORDER BY created_at DESC LIMIT 1;
    SELECT order_number INTO v_order_number FROM public.orders WHERE id = v_offer.order_id;
    RETURN jsonb_build_object(
      'accepted', true,
      'duplicate', true,
      'order_id', v_offer.order_id,
      'order_number', v_order_number,
      'stage_id', v_stage1_id,
      'payment_id', v_payment_id,
      'payable_amount', v_offer.dp_amount
    );
  END IF;

  IF v_offer.status <> 'offer_sent' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  IF NOT _accept THEN
    UPDATE public.service_offers
       SET status = 'offer_rejected',
           reject_reason = NULLIF(btrim(COALESCE(_reject_reason, '')), ''),
           updated_at = now()
     WHERE id = v_offer.id;

    IF v_offer.provider_type = 'seller' AND v_offer.store_id IS NOT NULL THEN
      SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = v_offer.store_id;
      IF v_store_owner IS NOT NULL THEN
        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_store_owner,
          'service_offer.rejected',
          'Klien meminta penyesuaian penawaran',
          'Penawaran ' || v_offer.offer_number || ' belum disetujui. Tinjau catatan klien dan kirim penawaran baru.',
          'service_offer',
          v_offer.id,
          '/seller/jasa-pesanan',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan', 'offer_id', v_offer.id)
        );
      END IF;
    END IF;

    RETURN jsonb_build_object('accepted', false, 'status', 'offer_rejected');
  END IF;

  IF v_offer.offer_expires_at IS NOT NULL AND v_offer.offer_expires_at <= now() THEN
    UPDATE public.service_offers SET status = 'expired', updated_at = now() WHERE id = v_offer.id;
    RAISE EXCEPTION 'OFFER_EXPIRED';
  END IF;

  IF v_offer.quoted_total IS NULL OR v_offer.dp_amount IS NULL THEN
    RAISE EXCEPTION 'QUOTE_INCOMPLETE';
  END IF;

  IF v_offer.provider_type = 'seller' THEN
    SELECT owner_id INTO v_store_owner FROM public.stores WHERE id = v_offer.store_id AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'STORE_NOT_FOUND'; END IF;
    IF v_store_owner = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
    v_order_type := 'marketplace_service';
  ELSE
    v_order_type := 'service';
  END IF;

  v_has_split := COALESCE(v_offer.final_amount, 0) > 0;
  v_order_number := 'EBRY-JASA-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_inv_number := 'INV-' || v_order_number;
  v_pay_number := 'PAY-' || v_order_number || '-S1';

  INSERT INTO public.orders (
    order_number, user_id, order_type, status,
    subtotal, discount_total, admin_fee, total, credit_used, amount_due,
    expired_at, idempotency_key, customer_note
  )
  VALUES (
    v_order_number, v_user, v_order_type, 'awaiting_payment',
    v_offer.quoted_total, 0, 0, v_offer.quoted_total, 0, v_offer.dp_amount,
    now() + interval '24 hours',
    COALESCE(NULLIF(btrim(_idempotency_key), ''), 'service_offer:' || v_offer.id::text),
    v_offer.brief_description
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id, item_type, service_id, marketplace_service_id, store_id,
    name_snapshot, quantity, unit_price, total
  )
  VALUES (
    v_order_id,
    CASE WHEN v_order_type = 'marketplace_service' THEN 'marketplace_service' ELSE 'service' END,
    v_offer.service_id,
    v_offer.marketplace_service_id,
    v_offer.store_id,
    v_offer.title,
    1,
    v_offer.quoted_total,
    v_offer.quoted_total
  );

  INSERT INTO public.invoices (
    order_id, invoice_number, subtotal, discount, admin_fee, total, status
  )
  VALUES (
    v_order_id, v_inv_number, v_offer.quoted_total, 0, 0, v_offer.quoted_total, 'issued'
  )
  ON CONFLICT (order_id) DO NOTHING;

  INSERT INTO public.order_payment_stages (
    order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status, due_at
  )
  VALUES (
    v_order_id,
    1,
    CASE WHEN v_has_split THEN 'dp' ELSE 'full' END,
    CASE WHEN v_has_split THEN 'DP ' || v_offer.dp_percent || '% - Mulai Pengerjaan' ELSE 'Pembayaran Penuh Jasa (100%)' END,
    v_offer.dp_amount,
    0,
    v_offer.dp_amount,
    'payable',
    now() + interval '24 hours'
  )
  RETURNING id INTO v_stage1_id;

  IF v_has_split THEN
    INSERT INTO public.order_payment_stages (
      order_id, stage_no, stage_code, title, amount, credit_used, amount_due, status
    )
    VALUES (
      v_order_id,
      2,
      'final',
      'Pelunasan ' || (100 - v_offer.dp_percent)::text || '% - Buka File Final',
      v_offer.final_amount,
      0,
      v_offer.final_amount,
      'locked'
    )
    RETURNING id INTO v_stage2_id;
  END IF;

  INSERT INTO public.payments (
    order_id, user_id, payment_number, method, provider, status,
    expected_amount, expired_at, idempotency_key, stage_id
  )
  VALUES (
    v_order_id, v_user, v_pay_number, 'qris', 'digitalpedia', 'waiting_payment',
    v_offer.dp_amount, now() + interval '24 hours',
    'pay:offer:' || v_offer.id::text || ':s1',
    v_stage1_id
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.order_payment_stages SET payment_id = v_payment_id WHERE id = v_stage1_id;

  v_agreement := jsonb_build_object(
    'scope', COALESCE(v_offer.agreement->>'scope', v_offer.brief_description),
    'exclusions', COALESCE(v_offer.agreement->>'exclusions', 'Perubahan ruang lingkup di luar kesepakatan penawaran.'),
    'deliverable', COALESCE(v_offer.agreement->>'deliverable', 'Pratinjau pengerjaan dan berkas final sesuai kesepakatan.'),
    'requirements', COALESCE(v_offer.agreement->>'requirements', 'Brief telah disepakati pada penawaran ' || v_offer.offer_number),
    'durationDays', COALESCE(v_offer.estimated_days, 3),
    'revisionLimit', COALESCE(v_offer.revision_limit, 2)
  );

  IF v_order_type = 'marketplace_service' THEN
    INSERT INTO public.marketplace_service_orders (
      order_id, service_id, store_id, agreement, agreement_version, requirements,
      revision_limit, revision_used, work_state
    )
    VALUES (
      v_order_id,
      v_offer.marketplace_service_id,
      v_offer.store_id,
      v_agreement,
      1,
      v_offer.brief_description,
      COALESCE(v_offer.revision_limit, 2),
      0,
      CASE WHEN v_has_split THEN 'awaiting_dp' ELSE 'awaiting_requirements' END
    );

    INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      v_order_id,
      'offer_accepted',
      v_user,
      'buyer',
      jsonb_build_object(
        'offer_id', v_offer.id,
        'offer_number', v_offer.offer_number,
        'quoted_total', v_offer.quoted_total,
        'dp_percent', v_offer.dp_percent,
        'dp_amount', v_offer.dp_amount,
        'final_amount', v_offer.final_amount
      )
    );
  ELSE
    INSERT INTO public.service_order_details (
      order_id, assignment_title, assignment_description, official_deadline_at,
      scope_review_status, pricing_breakdown
    )
    VALUES (
      v_order_id,
      v_offer.title,
      v_offer.brief_description,
      v_offer.requested_deadline_at,
      'approved',
      jsonb_build_object(
        'offer_id', v_offer.id,
        'offer_number', v_offer.offer_number,
        'payment_scheme', v_offer.payment_scheme,
        'dp_percent', v_offer.dp_percent,
        'dp_amount', v_offer.dp_amount,
        'final_amount', v_offer.final_amount
      )
    )
    ON CONFLICT (order_id) DO NOTHING;
  END IF;

  UPDATE public.service_offers
     SET status = 'accepted',
         order_id = v_order_id,
         updated_at = now()
   WHERE id = v_offer.id;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    v_order_id,
    NULL,
    'awaiting_payment',
    v_user,
    'customer',
    'Kesepakatan penawaran ' || v_offer.offer_number || ' disetujui. Menunggu pembayaran '
      || CASE WHEN v_has_split THEN 'DP ' || v_offer.dp_percent || '%' ELSE 'penuh 100%' END || '.'
  );

  RETURN jsonb_build_object(
    'accepted', true,
    'duplicate', false,
    'order_id', v_order_id,
    'order_number', v_order_number,
    'stage_id', v_stage1_id,
    'final_stage_id', v_stage2_id,
    'payment_id', v_payment_id,
    'payable_amount', v_offer.dp_amount,
    'final_amount', v_offer.final_amount,
    'payment_scheme', v_offer.payment_scheme
  );
END;
$$;

REVOKE ALL ON FUNCTION public.respond_service_offer(uuid, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_service_offer(uuid, boolean, text, text) TO authenticated, service_role;

-- 2. Fix `public.approve_service_preview_and_unlock_final`
CREATE OR REPLACE FUNCTION public.approve_service_preview_and_unlock_final(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders;
  v_stage2 public.order_payment_stages;
  v_payment_id uuid;
  v_pay_number text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR v_order.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO v_stage2
    FROM public.order_payment_stages
   WHERE order_id = _order_id AND stage_code = 'final'
   ORDER BY stage_no DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'NO_FINAL_STAGE'; END IF;
  IF v_stage2.status = 'paid' THEN
    RETURN jsonb_build_object('already_paid', true, 'stage_id', v_stage2.id, 'payment_id', v_stage2.payment_id);
  END IF;
  IF v_stage2.status = 'payable' AND v_stage2.payment_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'already_unlocked', true,
      'stage_id', v_stage2.id,
      'payment_id', v_stage2.payment_id,
      'amount_due', v_stage2.amount_due
    );
  END IF;
  IF v_stage2.status <> 'locked' THEN RAISE EXCEPTION 'INVALID_STAGE_STATE'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.order_payment_stages
     WHERE order_id = _order_id AND stage_no < v_stage2.stage_no AND status <> 'paid'
  ) THEN
    RAISE EXCEPTION 'PRIOR_STAGE_UNPAID';
  END IF;

  v_pay_number := 'PAY-' || v_order.order_number || '-S' || v_stage2.stage_no::text;

  INSERT INTO public.payments (
    order_id, user_id, payment_number, method, provider, status,
    expected_amount, expired_at, idempotency_key, stage_id
  )
  VALUES (
    _order_id, v_user, v_pay_number, 'qris', 'digitalpedia', 'waiting_payment',
    v_stage2.amount, now() + interval '48 hours',
    'pay:stage:' || v_stage2.id::text,
    v_stage2.id
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.order_payment_stages
     SET status = 'payable',
         amount_due = amount - credit_used,
         payment_id = v_payment_id,
         due_at = now() + interval '48 hours',
         updated_at = now()
   WHERE id = v_stage2.id;

  UPDATE public.orders
     SET status = 'awaiting_payment',
         amount_due = v_stage2.amount - v_stage2.credit_used,
         expired_at = now() + interval '48 hours',
         updated_at = now()
   WHERE id = _order_id;

  IF v_order.order_type = 'marketplace_service' THEN
    UPDATE public.marketplace_service_orders
       SET work_state = 'awaiting_final_payment',
           updated_at = now()
     WHERE order_id = _order_id;

    INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
    VALUES (
      _order_id,
      'final_payment_unlocked',
      v_user,
      'buyer',
      jsonb_build_object('stage_id', v_stage2.id, 'payment_id', v_payment_id, 'amount', v_stage2.amount)
    );
  END IF;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    _order_id, v_order.status, 'awaiting_payment', v_user, 'customer',
    'Pratinjau disetujui. Tagihan pelunasan dibuka.'
  );

  RETURN jsonb_build_object(
    'unlocked', true,
    'stage_id', v_stage2.id,
    'payment_id', v_payment_id,
    'amount_due', v_stage2.amount - v_stage2.credit_used
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_service_preview_and_unlock_final(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_service_preview_and_unlock_final(uuid) TO authenticated, service_role;

-- 3. Fix `public.settle_gateway_payment` (Saldo & QRIS/Gateway Settlement)
CREATE OR REPLACE FUNCTION public.settle_gateway_payment(
  _payment_id uuid,
  _provider text,
  _provider_ref text,
  _paid_amount bigint,
  _method text DEFAULT 'qris'::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order_id uuid;
  v_pay record;
  v_order record;
  v_stage public.order_payment_stages;
  v_new_order text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_overpay bigint := 0;
  v_ready boolean := false;
  v_duration_days integer := 3;
  v_actor_type text;
  v_history_note text;
BEGIN
  SELECT order_id INTO v_order_id FROM public.payments WHERE id = _payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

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

  v_actor_type := CASE WHEN COALESCE(_provider, '') = 'credit' THEN 'customer' ELSE 'system' END;
  v_history_note := CASE
    WHEN COALESCE(_provider, '') = 'credit' THEN 'Pembayaran lunas menggunakan Saldo Ebrystore.'
    ELSE 'Pembayaran gateway terverifikasi.'
  END;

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

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'credit_received',
      'Kelebihan bayar masuk ke saldo',
      'Kelebihan pembayaran pesanan ' || v_order.order_number || ' telah dikembalikan ke saldo Ebrystore kamu.',
      'order',
      v_order.id,
      '/dashboard/saldo',
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/saldo')
    );
  END IF;

  -- === JALUR BERTAHAP (DP 50% / PELUNASAN 50% / OFFER FULL) ===
  IF v_pay.stage_id IS NOT NULL THEN
    SELECT * INTO v_stage FROM public.order_payment_stages
     WHERE id = v_pay.stage_id AND order_id = v_order.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'STAGE_NOT_FOUND'; END IF;

    UPDATE public.order_payment_stages
       SET status = 'paid',
           amount_due = 0,
           paid_at = now(),
           updated_at = now()
     WHERE id = v_stage.id;

    IF NOT EXISTS (
      SELECT 1 FROM public.order_payment_stages WHERE order_id = v_order.id AND status <> 'paid'
    ) THEN
      UPDATE public.invoices SET status = 'paid', paid_at = now() WHERE order_id = v_order.id;
    END IF;

    IF v_order.order_type = 'marketplace_service' THEN
      SELECT COALESCE((agreement->>'durationDays')::int, 3) INTO v_duration_days
        FROM public.marketplace_service_orders WHERE order_id = v_order.id;

      IF v_stage.stage_code IN ('dp', 'full') THEN
        v_new_order := 'paid';
        UPDATE public.orders
           SET status = 'paid',
               paid_at = COALESCE(paid_at, now()),
               amount_due = 0,
               completed_at = NULL
         WHERE id = v_order.id;

        UPDATE public.marketplace_service_orders
           SET work_state = 'in_progress',
               requirements_approved_at = COALESCE(requirements_approved_at, now()),
               ready_at = COALESCE(ready_at, now()),
               due_at = COALESCE(due_at, now() + make_interval(days => GREATEST(v_duration_days, 1))),
               updated_at = now()
         WHERE order_id = v_order.id;

        INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
        VALUES (
          v_order.id,
          CASE WHEN v_stage.stage_code = 'dp' THEN 'dp_paid' ELSE 'full_paid' END,
          v_order.user_id,
          'system',
          jsonb_build_object('stage_id', v_stage.id, 'amount', v_stage.amount)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_order.user_id,
          'order.paid',
          CASE WHEN v_stage.stage_code = 'dp' THEN 'DP diterima, pengerjaan dimulai' ELSE 'Pembayaran jasa diterima' END,
          'Pembayaran ' || v_stage.title || ' untuk ' || v_order.order_number || ' telah masuk Escrow Ebrystore.',
          'order',
          v_order.id,
          '/dashboard/pesanan/' || v_order.id::text,
          jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        SELECT
          s.owner_id,
          'service.ordered',
          CASE WHEN v_stage.stage_code = 'dp' THEN 'DP jasa lunas, silakan kerjakan' ELSE 'Pesanan jasa lunas' END,
          v_stage.title || ' pada ' || v_order.order_number || ' sudah masuk rekber. Silakan mulai pengerjaan.',
          'order',
          v_order.id,
          '/seller/jasa-pesanan',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
        FROM public.marketplace_service_orders m
        JOIN public.stores s ON s.id = m.store_id
        WHERE m.order_id = v_order.id;
      ELSE
        v_new_order := 'paid';
        UPDATE public.orders
           SET status = 'paid',
               amount_due = 0,
               updated_at = now()
         WHERE id = v_order.id;

        UPDATE public.marketplace_service_orders
           SET work_state = 'final_delivered',
               review_due_at = now() + interval '72 hours',
               updated_at = now()
         WHERE order_id = v_order.id;

        INSERT INTO public.marketplace_service_events (order_id, event_type, actor_id, actor_role, payload)
        VALUES (
          v_order.id,
          'final_paid',
          v_order.user_id,
          'system',
          jsonb_build_object('stage_id', v_stage.id, 'amount', v_stage.amount)
        );

        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          v_order.user_id,
          'order.paid',
          'Pelunasan diterima, file final terbuka',
          'Pelunasan pesanan ' || v_order.order_number || ' lunas. Berkas final kini siap diunduh dan dikonfirmasi.',
          'order',
          v_order.id,
          '/dashboard/pesanan/' || v_order.id::text,
          jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
        );
      END IF;
    ELSE
      IF v_stage.stage_code IN ('dp', 'full') THEN
        v_new_order := 'waiting_assignment';
        UPDATE public.orders
           SET status = 'waiting_assignment',
               paid_at = COALESCE(paid_at, now()),
               amount_due = 0
         WHERE id = v_order.id;

        INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
        VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
                v_stage.title || ' sudah lunas dan siap dikerjakan.', 'high')
        ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

        PERFORM public.notify_role_staff(
          'orders.update',
          'admin.order_paid',
          'DP / Pembayaran Bantuan Tugas diterima',
          v_stage.title || ' untuk ' || v_order.order_number || ' telah lunas dan menunggu penugasan.',
          'order',
          v_order.id,
          '/admin/pengerjaan/' || v_order.id::text,
          NULL
        );
      ELSE
        v_new_order := 'waiting_customer_review';
        UPDATE public.orders
           SET status = 'waiting_customer_review',
               amount_due = 0
         WHERE id = v_order.id;
      END IF;

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_order.user_id,
        'order.paid',
        CASE WHEN v_stage.stage_code = 'final' THEN 'Pelunasan diterima, hasil final terbuka' ELSE 'Pembayaran diterima' END,
        v_stage.title || ' untuk ' || v_order.order_number || ' telah terkonfirmasi.',
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );
    END IF;

    INSERT INTO public.order_status_histories (
      order_id, previous_status, new_status, actor_id, actor_type, public_note
    )
    VALUES (
      v_order.id, v_order.status, v_new_order, v_order.user_id, v_actor_type,
      v_stage.title || ' terkonfirmasi lunas.'
    );

    RETURN jsonb_build_object(
      'payment_status', 'paid',
      'order_status', v_new_order,
      'stage_id', v_stage.id,
      'stage_code', v_stage.stage_code,
      'already_settled', false
    );
  END IF;

  -- === JALUR EKSISTING (100% BASELINE 1 — `v_pay.stage_id IS NULL`) ===
  SELECT EXISTS (
    SELECT 1 FROM public.service_order_details
     WHERE order_id = v_order.id AND academic_category_id IS NOT NULL
  ) INTO v_is_academic;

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

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      'Pembayaran jasa diterima',
      'Pembayaran pesanan jasa ' || v_order.order_number || ' telah diterima. Menunggu seller menyetujui kebutuhan pesanan.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      s.owner_id,
      'service.ordered',
      'Pesanan jasa baru lunas',
      'Pesanan jasa ' || v_order.order_number || ' telah lunas. Tinjau dan setujui kebutuhan pembeli sebelum mulai bekerja.',
      'order',
      v_order.id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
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

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      CASE WHEN v_missing > 0 THEN 'Pembayaran diterima' ELSE 'Akses produk disiapkan' END,
      CASE WHEN v_missing > 0
           THEN 'Pembayaran order ' || v_order.order_number || ' diterima. Berkas sedang disiapkan tim kami.'
           ELSE 'Pembayaran order ' || v_order.order_number || ' diterima. Periksa produk di pustaka kamu, lalu konfirmasikan penerimaan pada detail pesanan.' END,
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT DISTINCT
      s.owner_id,
      'seller.new_order',
      'Pesanan produk baru masuk',
      'Pesanan ' || v_order.order_number || ' telah lunas. Dana ditahan sementara di rekber sampai pembeli mengonfirmasi penerimaan.',
      'order',
      v_order.id,
      '/seller/pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/pesanan')
    FROM public.order_items oi
    JOIN public.stores s ON s.id = oi.store_id
    WHERE oi.order_id = v_order.id
      AND oi.store_id IS NOT NULL
      AND COALESCE(s.is_platform, false) = false
      AND s.owner_id IS NOT NULL
      AND s.owner_id <> v_order.user_id;

  ELSIF v_is_academic THEN
    v_new_order := 'academic_review';
    UPDATE public.orders SET status = 'academic_review', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('academic_scope_review', 'order', v_order.id, 'Periksa kebutuhan akademik ' || v_order.order_number,
            'Pesanan akademik sudah lunas dan menunggu pemeriksaan kebutuhan sebelum penugasan.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'academic.payment_verified',
      'Pembayaran diterima',
      'Kebutuhan tugas pada pesanan ' || v_order.order_number || ' sedang diperiksa oleh tim.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    PERFORM public.notify_role_staff(
      'orders.update',
      'admin.order_needs_review',
      'Pesanan akademik menunggu tinjauan',
      'Pesanan ' || v_order.order_number || ' sudah lunas dan siap diperiksa ruang lingkupnya.',
      'order',
      v_order.id,
      '/admin/pengerjaan/' || v_order.id::text,
      NULL
    );
  ELSE
    v_new_order := 'waiting_assignment';
    UPDATE public.orders SET status = 'waiting_assignment', paid_at = now() WHERE id = v_order.id;
    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES ('assign_operator', 'order', v_order.id, 'Tugaskan operator untuk ' || v_order.order_number,
            'Order jasa sudah lunas dan menunggu penugasan operator.', 'high')
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'order.paid',
      'Pembayaran diterima',
      'Order ' || v_order.order_number || ' menunggu penugasan operator.',
      'order',
      v_order.id,
      '/dashboard/pesanan/' || v_order.id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
    );

    PERFORM public.notify_role_staff(
      'orders.update',
      'admin.order_paid',
      'Pesanan jasa menunggu penugasan',
      'Order ' || v_order.order_number || ' sudah lunas dan menunggu penugasan operator.',
      'order',
      v_order.id,
      '/admin/pengerjaan/' || v_order.id::text,
      NULL
    );
  END IF;

  INSERT INTO public.order_status_histories (
    order_id, previous_status, new_status, actor_id, actor_type, public_note
  )
  VALUES (
    v_order.id, v_order.status, v_new_order, v_order.user_id, v_actor_type, v_history_note
  );

  RETURN jsonb_build_object(
    'payment_status', 'paid',
    'order_status', v_new_order,
    'stock_missing', v_missing,
    'already_settled', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_gateway_payment(uuid, text, text, bigint, text) TO service_role;
