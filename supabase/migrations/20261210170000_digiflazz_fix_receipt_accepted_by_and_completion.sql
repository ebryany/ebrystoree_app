-- ============================================================================
-- DIGIFLAZZ FIX: KEPATUHAN CONSTRAINT `digital_order_receipts_check` &
--                `credit_seller_earnings` SAAT PENYELESAIAN PESANAN PPOB
--
-- Akar masalah:
-- 1. `public.digital_order_receipts` memiliki CHECK constraint
--    `digital_order_receipts_check` yang mewajibkan `accepted_by IS NOT NULL`
--    dan `accepted_at IS NOT NULL` ketika `status = 'accepted'`.
-- 2. Trigger `orders_credit_seller_on_paid` -> `credit_seller_earnings` juga
--    memeriksa `accepted_by = o.user_id` ketika `orders.status` berpindah ke
--    `'completed'`.
-- 3. Sebelumnya `digiflazz_apply_provider_update` mengisi `status = 'accepted'`
--    tanpa `accepted_by` dan menjalankan `UPDATE public.orders` sebelum upsert
--    `digital_order_receipts`, sehingga PostgreSQL menolak (23514) dan
--    me-rollback seluruh update sukses + SN.
-- 4. `digiflazz_admin_job_action` (`mark_succeeded`) juga diselaraskan agar
--    verifikasi manual admin turut menuntaskan order & struk pembeli.
-- ============================================================================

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

    -- Wajib upsert digital_order_receipts (dengan accepted_by = o.user_id) SEBELUM
    -- menandai orders.status = 'completed' agar constraint & trigger credit_seller_earnings lulus.
    SELECT * INTO o FROM public.orders WHERE id = j.order_id FOR UPDATE;
    IF FOUND AND o.status = 'paid' THEN
      INSERT INTO public.digital_order_receipts (order_id, ready_at, status, accepted_by, accepted_at)
      VALUES (o.id, now(), 'accepted', o.user_id, now())
      ON CONFLICT (order_id) DO UPDATE SET
        ready_at = COALESCE(public.digital_order_receipts.ready_at, now()),
        status = 'accepted',
        accepted_by = COALESCE(public.digital_order_receipts.accepted_by, o.user_id),
        accepted_at = COALESCE(public.digital_order_receipts.accepted_at, now());

      UPDATE public.orders
      SET status = 'completed', completed_at = COALESCE(completed_at, now())
      WHERE id = o.id;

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
      'provider_sn', v_clean_sn,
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

-- Selaraskan aksi manual admin `mark_succeeded` agar order & digital_order_receipts ikut tuntas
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
  o public.orders%ROWTYPE;
  v_refund jsonb;
  v_clean_note text := COALESCE(NULLIF(trim(_note), ''), 'Tindakan admin pada antrean Digiflazz');
  v_clean_sn text;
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
    v_clean_sn := trim(COALESCE(_manual_sn, ''));
    IF length(v_clean_sn) < 3 THEN
      RAISE EXCEPTION 'SN_REQUIRED';
    END IF;

    UPDATE digiflazz_private.jobs
    SET
      state = 'succeeded',
      provider_status = 'Sukses',
      provider_rc = COALESCE(provider_rc, '00'),
      provider_sn = v_clean_sn,
      completed_at = now(),
      reason = 'admin_verified_manual:' || left(v_clean_note, 120),
      updated_at = now()
    WHERE id = j.id;

    SELECT * INTO o FROM public.orders WHERE id = j.order_id FOR UPDATE;
    IF FOUND AND o.status = 'paid' THEN
      INSERT INTO public.digital_order_receipts (order_id, ready_at, status, accepted_by, accepted_at)
      VALUES (o.id, now(), 'accepted', o.user_id, now())
      ON CONFLICT (order_id) DO UPDATE SET
        ready_at = COALESCE(public.digital_order_receipts.ready_at, now()),
        status = 'accepted',
        accepted_by = COALESCE(public.digital_order_receipts.accepted_by, o.user_id),
        accepted_at = COALESCE(public.digital_order_receipts.accepted_at, now());

      UPDATE public.orders
      SET status = 'completed', completed_at = COALESCE(completed_at, now())
      WHERE id = o.id;

      INSERT INTO public.order_status_histories (
        order_id, previous_status, new_status, actor_id, actor_type, public_note
      )
      VALUES (
        o.id,
        'paid',
        'completed',
        _actor_id,
        'admin',
        'Pengisian TerasPPOB ke ' || j.customer_no || ' terverifikasi selesai. SN/Token: ' || left(v_clean_sn, 120)
      );

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        o.user_id,
        'order.completed',
        'Pengisian TerasPPOB berhasil',
        'Pesanan ' || o.order_number || ' ke ' || j.customer_no || ' telah selesai. SN/Token: ' || left(v_clean_sn, 80),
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

    PERFORM digiflazz_private.audit_admin(
      _actor_id,
      'supplier.digiflazz.job_mark_succeeded',
      'digiflazz_job',
      j.id,
      jsonb_build_object('order_id', j.order_id, 'ref_id', j.ref_id, 'note', v_clean_note)
    );
    RETURN jsonb_build_object('ok', true, 'state', 'succeeded', 'transitioned_to_succeeded', true);
  END IF;

  RAISE EXCEPTION 'INVALID_ACTION';
END;
$$;
REVOKE ALL ON FUNCTION public.digiflazz_admin_job_action(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.digiflazz_admin_job_action(uuid, uuid, text, text, text) TO service_role;
