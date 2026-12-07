-- ============================================================================
-- Migration: 20261207100000_e2e_marketplace_rekber_notifications_hardening.sql
-- Purpose:
--   1. [P0] Fix public.get_store_balance() NULL key mismatch ('available' vs
--      'available_balance') and fail-closed balance check in request_withdrawal().
--   2. [P1] Add fee_flat_amount to get_my_withdrawal_policy(), enforce dual-control
--      and withdrawal_fee revenue booking in resolve_withdrawal_reconciliation(),
--      and add DEFAULT NULL to cancel_overdue_service_order(_order_id, _reason).
--   3. [P1] Prevent stock-code / unique-file restocks from unpublishing approved
--      seller products; enforce active store & non-reseller checks + auto-fulfill
--      waiting orders in seller_ingest_stock_codes(); add 'digitalpedia' to
--      gateway_fee_profiles provider check; seed 'settings.dangerous.update'.
--   4. [P0/P1] Fix multi-user marketplace notifications (Buyer, Seller, Admin,
--      Finance, Operator) with explicit action_url + metadata, eliminate missing
--      seller/buyer/admin/dual-control alerts, sync chat read state, fix
--      trg_notifications_setting_gate type mappings, restrict authenticated
--      UPDATE on public.notifications to (read_at) only, and add
--      digital_order_receipts to supabase_realtime.
--
-- Rollback plan:
--   All functions use CREATE OR REPLACE and can be restored from live definitions
--   prior to 20261207100000. Column-level UPDATE grant on public.notifications can
--   be reverted with GRANT UPDATE ON public.notifications TO authenticated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Internal helper: permission-scoped staff notifier (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_role_staff(
  _permission text,
  _type text,
  _title text,
  _msg text,
  _related_type text,
  _related_id uuid,
  _action_url text DEFAULT NULL,
  _exclude_user_id uuid DEFAULT NULL
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT DISTINCT
    ur.user_id,
    _type,
    _title,
    _msg,
    _related_type,
    _related_id,
    _action_url,
    jsonb_build_object(
      'recipient_role', 'admin',
      'target_url', _action_url
    )
  FROM public.user_roles ur
  WHERE (_exclude_user_id IS NULL OR ur.user_id <> _exclude_user_id)
    AND (
      ur.role = 'super_admin'
      OR EXISTS (
        SELECT 1
          FROM public.role_permissions rp
         WHERE rp.role = ur.role
           AND rp.permission_key = _permission
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.notify_role_staff(text, text, text, text, text, uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_role_staff(text, text, text, text, text, uuid, text, uuid)
  TO service_role;

-- Update legacy staff helpers so they populate explicit action_url & metadata.
CREATE OR REPLACE FUNCTION public.notify_payment_staff(
  _type text,
  _title text,
  _msg text,
  _related_id uuid
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT DISTINCT
    ur.user_id,
    _type,
    _title,
    _msg,
    'payment',
    _related_id,
    CASE WHEN _related_id IS NOT NULL THEN '/admin/payments/' || _related_id::text ELSE '/admin/payments' END,
    jsonb_build_object(
      'recipient_role', 'admin',
      'target_url', CASE WHEN _related_id IS NOT NULL THEN '/admin/payments/' || _related_id::text ELSE '/admin/payments' END
    )
  FROM public.user_roles ur
  WHERE ur.role IN ('finance', 'admin', 'super_admin');
$function$;

CREATE OR REPLACE FUNCTION public.notify_payout_staff(
  _type text,
  _title text,
  _msg text,
  _related_id uuid
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT DISTINCT
    ur.user_id,
    _type,
    _title,
    _msg,
    'payout',
    _related_id,
    CASE WHEN _related_id IS NOT NULL THEN '/admin/payouts/' || _related_id::text ELSE '/admin/payouts' END,
    jsonb_build_object(
      'recipient_role', 'admin',
      'target_url', CASE WHEN _related_id IS NOT NULL THEN '/admin/payouts/' || _related_id::text ELSE '/admin/payouts' END
    )
  FROM public.user_roles ur
  WHERE ur.role IN ('finance', 'admin', 'super_admin');
$function$;

-- ----------------------------------------------------------------------------
-- 1. [P0] Fix get_store_balance() NULL key mismatch + fail-closed withdrawal
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_balance(_store_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (f->>'available')::bigint,
    (f->>'available_balance')::bigint,
    0
  )
  FROM (SELECT public.get_store_finances(_store_id) AS f) s;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_withdrawal_policy()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_store uuid;
  v_bank record;
  v_feature boolean;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  v_store := public.my_store_id();
  IF v_store IS NULL THEN
    RETURN jsonb_build_object('has_store', false, 'feature_enabled', false);
  END IF;
  v_feature := COALESCE(
    (SELECT value FROM public.system_settings WHERE key = 'feature_manual_payout'),
    'false'::jsonb
  ) = 'true'::jsonb;
  SELECT * INTO v_bank FROM public.seller_bank_accounts WHERE store_id = v_store;
  RETURN jsonb_build_object(
    'has_store', true,
    'feature_enabled', v_feature,
    'min_payout', public.setting_int('marketplace_min_payout', 5000),
    'fee_bps', LEAST(GREATEST(public.setting_int('marketplace_withdrawal_fee_bps', 1500), 0), 5000),
    'fee_flat_amount', LEAST(GREATEST(public.setting_int('marketplace_withdrawal_fee_flat', 0), 0), 100000),
    'bank', CASE WHEN v_bank.store_id IS NULL THEN NULL ELSE jsonb_build_object(
      'bank_name', v_bank.bank_name,
      'account_number', v_bank.account_number,
      'account_holder_name', v_bank.account_holder_name,
      'account_number_masked', '****' || right(regexp_replace(btrim(v_bank.account_number), '[ -]', '', 'g'), 4),
      'updated_at', v_bank.updated_at
    ) END
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.request_withdrawal(_gross_amount bigint, _idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_store uuid;
  v_status_store text;
  v_bank public.seller_bank_accounts;
  v_existing public.withdrawals;
  v_min bigint;
  v_bps integer;
  v_flat bigint;
  v_gross bigint;
  v_fee bigint;
  v_net bigint;
  v_avail bigint;
  v_id uuid;
  v_number text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _idempotency_key IS NULL OR length(_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  SELECT * INTO v_existing FROM public.withdrawals WHERE idempotency_key = _idempotency_key;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.requested_by <> v_user THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RETURN jsonb_build_object(
      'withdrawal_id', v_existing.id,
      'withdrawal_number', v_existing.withdrawal_number,
      'status', v_existing.status,
      'gross_amount', v_existing.gross_amount,
      'fee_bps', v_existing.fee_bps,
      'fee_flat_amount', v_existing.fee_flat_amount,
      'fee_amount', v_existing.fee_amount,
      'net_amount', v_existing.net_amount,
      'duplicate', true
    );
  END IF;

  v_store := public.my_store_id();
  IF v_store IS NULL THEN RAISE EXCEPTION 'NO_STORE'; END IF;

  IF COALESCE((SELECT value FROM public.system_settings WHERE key = 'feature_manual_payout'),
      'false'::jsonb) <> 'true'::jsonb THEN
    RAISE EXCEPTION 'FEATURE_DISABLED';
  END IF;

  SELECT status INTO v_status_store FROM public.stores WHERE id = v_store FOR UPDATE;
  IF v_status_store IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'STORE_INACTIVE'; END IF;

  SELECT * INTO v_bank FROM public.seller_bank_accounts WHERE store_id = v_store;
  IF v_bank.store_id IS NULL THEN RAISE EXCEPTION 'BANK_ACCOUNT_REQUIRED'; END IF;

  v_min  := GREATEST(public.setting_int('marketplace_min_payout', 5000), 1);
  v_bps  := LEAST(GREATEST(public.setting_int('marketplace_withdrawal_fee_bps', 1500), 0), 5000)::integer;
  v_flat := LEAST(GREATEST(public.setting_int('marketplace_withdrawal_fee_flat', 0), 0), 100000);

  v_gross := _gross_amount;
  IF v_gross IS NULL OR v_gross < 1 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;
  IF v_gross < v_min THEN RAISE EXCEPTION 'BELOW_MINIMUM'; END IF;

  PERFORM pg_advisory_xact_lock(710006, hashtext(v_store::text));

  SELECT * INTO v_existing FROM public.withdrawals WHERE idempotency_key = _idempotency_key;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.requested_by <> v_user THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    RETURN jsonb_build_object(
      'withdrawal_id', v_existing.id,
      'withdrawal_number', v_existing.withdrawal_number,
      'status', v_existing.status,
      'gross_amount', v_existing.gross_amount,
      'fee_bps', v_existing.fee_bps,
      'fee_flat_amount', v_existing.fee_flat_amount,
      'fee_amount', v_existing.fee_amount,
      'net_amount', v_existing.net_amount,
      'duplicate', true
    );
  END IF;

  -- Fail-closed: NULL or negative available balance MUST reject withdrawal.
  v_avail := public.get_store_balance(v_store);
  IF v_avail IS NULL OR v_avail < 0 OR v_gross > v_avail THEN
    RAISE EXCEPTION 'INSUFFICIENT_BALANCE';
  END IF;

  v_fee := v_flat + ((v_gross * v_bps + 5000) / 10000);
  v_net := v_gross - v_fee;
  IF v_net <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;

  INSERT INTO public.withdrawals (
    store_id, requested_by, gross_amount, fee_bps, fee_flat_amount, fee_amount, net_amount, status,
    bank_name, bank_account_number, bank_account_holder, idempotency_key
  ) VALUES (
    v_store, v_user, v_gross, v_bps, v_flat, v_fee, v_net, 'requested',
    v_bank.bank_name, v_bank.account_number, v_bank.account_holder_name, _idempotency_key
  ) RETURNING id, withdrawal_number INTO v_id, v_number;

  INSERT INTO public.seller_ledger (
    store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
    reference, note, created_by, idempotency_key
  ) VALUES (
    v_store, 'debit', v_gross, v_gross, 0, 'payout', v_id,
    'WDR:' || v_number, 'Reservasi penarikan ' || v_number, v_user,
    'payout:' || v_id::text || ':reserve'
  );

  INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
  VALUES (v_id, 'requested', v_user,
    'Pengajuan ' || v_number || ': bruto Rp' || replace(to_char(v_gross, 'FM999,999,999,999'), ',', '.') ||
    ', fee Rp' || replace(to_char(v_fee, 'FM999,999,999,999'), ',', '.') ||
    ' (flat Rp' || replace(to_char(v_flat, 'FM999,999,999,999'), ',', '.') || ' + ' || v_bps || ' bps), neto Rp' ||
    replace(to_char(v_net, 'FM999,999,999,999'), ',', '.'));

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    v_user,
    'payout.requested',
    'Pengajuan penarikan terkirim',
    v_number || ' menunggu review finance. Saldo bruto Rp' ||
      replace(to_char(v_gross, 'FM999,999,999,999'), ',', '.') ||
      ' ditahan; perkiraan diterima Rp' ||
      replace(to_char(v_net, 'FM999,999,999,999'), ',', '.') || '.',
    'payout',
    v_id,
    '/seller/penarikan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/penarikan')
  );

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES ('review_payout', 'withdrawal', v_id,
    'Review penarikan ' || v_number,
    'Pengajuan penarikan seller menunggu review finance.', 'high')
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open','in_progress','blocked') DO NOTHING;

  PERFORM public.notify_payout_staff('payout.requested', 'Pengajuan penarikan baru',
    'Pengajuan ' || v_number || ' menunggu review finance.', v_id);

  PERFORM public.write_audit_log('payout.request', 'withdrawal', v_id, NULL,
    jsonb_build_object('store_id', v_store, 'gross', v_gross, 'fee_bps', v_bps,
                       'fee_flat_amount', v_flat, 'fee', v_fee, 'net', v_net, 'status', 'requested'),
    NULL, NULL, NULL);

  RETURN jsonb_build_object(
    'withdrawal_id', v_id,
    'withdrawal_number', v_number,
    'status', 'requested',
    'gross_amount', v_gross,
    'fee_bps', v_bps,
    'fee_flat_amount', v_flat,
    'fee_amount', v_fee,
    'net_amount', v_net,
    'available_after', v_avail - v_gross,
    'duplicate', false
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 2. [P1] Withdrawal reconciliation dual-control + revenue ledger + handoff alerts
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_withdrawal_reconciliation(
  _withdrawal_id uuid,
  _outcome text,
  _note text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _outcome IS NULL OR _outcome NOT IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF NOT public.has_permission(v_user, 'payouts.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _note IS NULL OR length(btrim(_note)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT s.owner_id INTO v_owner
    FROM public.withdrawals wd JOIN public.stores s ON s.id = wd.store_id
   WHERE wd.id = _withdrawal_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF w.status <> 'needs_reconciliation' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  -- Dual-control maker-checker: non-super_admin who recorded transfer cannot self-complete via reconciliation.
  IF _outcome = 'completed' AND w.transferred_by = v_user AND NOT public.is_super_admin(v_user) THEN
    RAISE EXCEPTION 'DUAL_CONTROL_REQUIRED';
  END IF;

  UPDATE public.withdrawals
     SET status = CASE _outcome WHEN 'completed' THEN 'completed' ELSE 'cancelled' END,
         completed_by = CASE _outcome WHEN 'completed' THEN v_user ELSE NULL END,
         completed_at = CASE _outcome WHEN 'completed' THEN now() ELSE NULL END,
         updated_at = now()
   WHERE id = w.id;

  IF _outcome = 'completed' THEN
    IF COALESCE(w.fee_amount, 0) > 0 THEN
      INSERT INTO public.platform_revenue_ledger (
        source_type, source_id, store_id, amount, reference, note, idempotency_key, created_by
      )
      VALUES (
        'withdrawal_fee', w.id, w.store_id, w.fee_amount,
        'WDR:' || w.withdrawal_number,
        'Biaya penarikan seller (rekonsiliasi) ' || w.withdrawal_number,
        'rev:withdrawal_fee:' || w.id::text,
        v_user
      )
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
    VALUES (w.id, 'completed', v_user, 'Rekonsiliasi: transfer terkonfirmasi. ' || btrim(_note));

    IF w.requested_by IS NOT NULL THEN
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        w.requested_by,
        'payout.completed',
        'Penarikan selesai',
        w.withdrawal_number || ' selesai setelah rekonsiliasi transfer.',
        'payout',
        w.id,
        '/seller/penarikan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/penarikan')
      );
    END IF;
  ELSE
    INSERT INTO public.seller_ledger (
      store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
      reference, note, created_by, idempotency_key
    )
    VALUES (
      w.store_id, 'credit', w.gross_amount, w.gross_amount, 0, 'reversal', w.id,
      'WDR:' || w.withdrawal_number, 'Rekonsiliasi: transfer tidak terjadi. ' || btrim(_note),
      v_user, 'payout:' || w.id::text || ':reversal'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
    VALUES (w.id, 'cancelled', v_user, 'Rekonsiliasi: dana tidak keluar, saldo dikembalikan. ' || btrim(_note));

    IF w.requested_by IS NOT NULL THEN
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        w.requested_by,
        'payout.cancelled',
        'Penarikan dibatalkan',
        w.withdrawal_number || ' dibatalkan setelah rekonsiliasi. Saldo dikembalikan.',
        'payout',
        w.id,
        '/seller/penarikan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/penarikan')
      );
    END IF;
  END IF;

  PERFORM public.write_audit_log('payout.reconciliation_resolve', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('outcome', _outcome), btrim(_note), NULL, NULL);

  RETURN jsonb_build_object('status', CASE _outcome WHEN 'completed' THEN 'completed' ELSE 'cancelled' END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_withdrawal(
  _withdrawal_id uuid,
  _decision text,
  _reason text DEFAULT NULL::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('approve','reject') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF NOT public.has_permission(v_user, 'payouts.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _decision = 'reject' AND (_reason IS NULL OR length(btrim(_reason)) < 5) THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT s.owner_id INTO v_owner
    FROM public.withdrawals wd JOIN public.stores s ON s.id = wd.store_id
   WHERE wd.id = _withdrawal_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF w.status <> 'requested' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  UPDATE public.withdrawals
     SET status = CASE _decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END,
         decision_note = NULLIF(btrim(COALESCE(_reason, '')), ''),
         decided_by = v_user,
         decided_at = now(),
         updated_at = now()
   WHERE id = w.id;

  IF _decision = 'reject' THEN
    INSERT INTO public.seller_ledger (
      store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
      reference, note, created_by, idempotency_key
    )
    VALUES (
      w.store_id, 'credit', w.gross_amount, w.gross_amount, 0, 'reversal', w.id,
      'WDR:' || w.withdrawal_number, 'Penarikan ditolak: ' || btrim(_reason),
      v_user, 'payout:' || w.id::text || ':reversal'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
    VALUES (w.id, 'rejected', v_user, btrim(_reason));
  ELSE
    INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
    VALUES (w.id, 'approved', v_user, NULLIF(btrim(COALESCE(_reason, '')), ''));

    -- Dual-control handoff: alert other finance staff to execute manual transfer.
    PERFORM public.notify_role_staff(
      'payouts.process',
      'payout.ready_for_transfer',
      'Penarikan siap ditransfer',
      w.withdrawal_number || ' telah disetujui dan siap diproses transfer oleh finance.',
      'payout',
      w.id,
      '/admin/payouts/' || w.id::text,
      v_user
    );
  END IF;

  UPDATE public.admin_tasks SET status = 'completed', completed_at = now(), note = _decision
    WHERE source_type = 'withdrawal' AND source_id = w.id AND status <> 'completed';

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      w.requested_by,
      'payout.' || CASE _decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END,
      CASE _decision WHEN 'approve' THEN 'Penarikan disetujui' ELSE 'Penarikan ditolak' END,
      CASE _decision WHEN 'approve'
        THEN w.withdrawal_number || ' disetujui dan akan diproses transfer manual.'
        ELSE w.withdrawal_number || ' ditolak. Alasan: ' || btrim(_reason) END,
      'payout',
      w.id,
      '/seller/penarikan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/penarikan')
    );
  END IF;

  PERFORM public.write_audit_log('payout.' || _decision, 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', CASE _decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END),
    _reason, NULL, NULL);

  RETURN jsonb_build_object('status', CASE _decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_withdrawal_transfer(
  _withdrawal_id uuid,
  _bank_reference text,
  _note text DEFAULT NULL::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      w.requested_by,
      'payout.transferred',
      'Dana penarikan dikirim',
      w.withdrawal_number || ' telah ditransfer manual. Status final menyusul setelah verifikasi.',
      'payout',
      w.id,
      '/seller/penarikan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/penarikan')
    );
  END IF;

  -- Dual-control handoff: alert other finance staff to verify and complete payout.
  PERFORM public.notify_role_staff(
    'payouts.process',
    'payout.ready_for_completion',
    'Verifikasi selesai penarikan',
    'Transfer ' || w.withdrawal_number || ' telah dicatat dan menunggu verifikasi selesai.',
    'payout',
    w.id,
    '/admin/payouts/' || w.id::text,
    v_user
  );

  PERFORM public.write_audit_log('payout.transfer_recorded', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', 'transferred', 'bank_reference', btrim(_bank_reference)),
    _note, NULL, NULL);

  RETURN jsonb_build_object('status', 'transferred');
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. [P1] cancel_overdue_service_order default _reason = NULL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_overdue_service_order(
  _order_id uuid,
  _reason text DEFAULT NULL::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

-- ----------------------------------------------------------------------------
-- 4. [P1] Seller stock/file restocking & moderation trigger integrity
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_file_change_reset_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pid uuid := COALESCE(NEW.product_id, OLD.product_id);
  v_is_platform boolean;
  v_delivery_mode text;
  v_mod_status text;
BEGIN
  -- Admin and service_role operations never unpublish seller products.
  IF auth.uid() IS NULL OR public.is_admin(auth.uid()) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT COALESCE(s.is_platform, true), COALESCE(dp.delivery_mode, 'shared'), dp.moderation_status
    INTO v_is_platform, v_delivery_mode, v_mod_status
    FROM public.digital_products dp
    LEFT JOIN public.stores s ON s.id = dp.store_id
   WHERE dp.id = v_pid;

  IF COALESCE(v_is_platform, true) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Pure restocking of stock codes or unique files on an already-approved product
  -- must NOT unpublish the live listing.
  IF v_mod_status = 'approved' THEN
    IF TG_TABLE_NAME = 'product_stock_codes' AND TG_OP = 'INSERT' THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'digital_product_files' AND v_delivery_mode = 'unique' AND TG_OP = 'INSERT' THEN
      RETURN NEW;
    END IF;
  END IF;

  UPDATE public.digital_products
     SET moderation_status = 'pending',
         status = 'draft',
         reviewed_by = NULL,
         reviewed_at = NULL,
         moderation_note = NULL
   WHERE id = v_pid
     AND moderation_status <> 'pending';

  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.seller_ingest_stock_codes(_product_id uuid, _codes text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_store_id uuid;
  v_store_status text;
  v_mode text;
  v_reseller_catalog_id uuid;
  v_inserted int := 0;
  v_skipped int := 0;
  v_fulfilled int := 0;
  v_code text;
BEGIN
  SELECT public.verify_seller_product_ownership(_product_id) INTO v_store_id;
  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT status INTO v_store_status FROM public.stores WHERE id = v_store_id;
  IF v_store_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'STORE_INACTIVE';
  END IF;

  SELECT delivery_mode, reseller_catalog_id
    INTO v_mode, v_reseller_catalog_id
    FROM public.digital_products
   WHERE id = _product_id;

  IF v_reseller_catalog_id IS NOT NULL THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_mode IS DISTINCT FROM 'code' THEN
    RAISE EXCEPTION 'MODE_NOT_CODE';
  END IF;

  IF _codes IS NULL OR COALESCE(array_length(_codes, 1), 0) = 0 THEN
    RETURN jsonb_build_object('inserted', 0, 'skipped', 0, 'fulfilled', 0);
  END IF;

  IF array_length(_codes, 1) > 500 THEN
    RAISE EXCEPTION 'TOO_MANY_CODES';
  END IF;

  FOREACH v_code IN ARRAY _codes LOOP
    v_code := btrim(v_code);
    IF length(v_code) < 1 THEN CONTINUE; END IF;

    BEGIN
      INSERT INTO public.product_stock_codes (product_id, code, source, status)
      VALUES (_product_id, v_code, 'seller', 'available');
      v_inserted := v_inserted + 1;
    EXCEPTION WHEN unique_violation THEN
      v_skipped := v_skipped + 1;
    END;
  END LOOP;

  IF v_inserted > 0 THEN
    v_fulfilled := public.fulfill_waiting_stock_orders(_product_id);
  END IF;

  RETURN jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped, 'fulfilled', v_fulfilled);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 5. [P1] Add 'digitalpedia' to gateway_fee_profiles & seed settings.dangerous.update
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.gateway_fee_profiles'::regclass
       AND conname = 'gateway_fee_profiles_provider_check'
  ) THEN
    ALTER TABLE public.gateway_fee_profiles
      DROP CONSTRAINT gateway_fee_profiles_provider_check;
    ALTER TABLE public.gateway_fee_profiles
      ADD CONSTRAINT gateway_fee_profiles_provider_check
      CHECK (provider = ANY (ARRAY['sennpayy'::text, 'sumopod'::text, 'shopeepay'::text, 'digitalpedia'::text, 'midtrans'::text, 'manual'::text]));
  END IF;
END $$;

INSERT INTO public.permissions (key, group_name, description)
VALUES (
  'settings.dangerous.update',
  'Pengaturan',
  'Mengubah pengaturan website berbahaya dan operasional tingkat tinggi'
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key)
VALUES ('super_admin', 'settings.dangerous.update')
ON CONFLICT (role, permission_key) DO NOTHING;

-- Sync product_inquiry bell notifications as read when opening chat on web.
CREATE OR REPLACE FUNCTION public.mark_inquiry_read(_inquiry_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_inquiry public.product_inquiries%ROWTYPE;
  v_store uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO v_inquiry FROM public.product_inquiries WHERE id = _inquiry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF v_inquiry.user_id = v_user THEN
    UPDATE public.product_inquiries SET customer_read_at = now() WHERE id = _inquiry_id;
    UPDATE public.notifications
       SET read_at = now()
     WHERE recipient_id = v_user
       AND related_type = 'product_inquiry'
       AND related_id = _inquiry_id
       AND read_at IS NULL;
    RETURN jsonb_build_object('role', 'customer');
  END IF;

  v_store := public.my_store_id();
  IF v_inquiry.store_id IS NOT NULL AND v_store IS NOT NULL AND v_inquiry.store_id = v_store THEN
    UPDATE public.product_inquiries SET merchant_read_at = now() WHERE id = _inquiry_id;
    UPDATE public.notifications
       SET read_at = now()
     WHERE recipient_id = v_user
       AND related_type = 'product_inquiry'
       AND related_id = _inquiry_id
       AND read_at IS NULL;
    RETURN jsonb_build_object('role', 'seller');
  END IF;

  IF public.is_staff(v_user) THEN
    UPDATE public.product_inquiries SET merchant_read_at = now() WHERE id = _inquiry_id;
    UPDATE public.notifications
       SET read_at = now()
     WHERE recipient_id = v_user
       AND related_type = 'product_inquiry'
       AND related_id = _inquiry_id
       AND read_at IS NULL;
    RETURN jsonb_build_object('role', 'staff');
  END IF;

  RAISE EXCEPTION 'FORBIDDEN';
END;
$function$;

-- ----------------------------------------------------------------------------
-- 6. [P0/P1] Multi-User Marketplace Notifications (Payment, Escrow, Moderation,
--    Refunds, Top-Up Proofs, Stock Shortage, Chat Read Sync & Setting Gate)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_manual_payment(
  _payment_id uuid,
  _decision text,
  _reason text DEFAULT NULL::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

      -- Notify Buyer with buyer order link.
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_order.user_id,
        'order.paid',
        'Pembayaran jasa terverifikasi',
        'Pembayaran pesanan jasa ' || v_order.order_number || ' telah terverifikasi. Menunggu seller menyetujui kebutuhan pesanan.',
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );

      -- Notify Seller with seller service order link.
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
        CASE WHEN v_missing > 0 THEN 'Pembayaran terverifikasi' ELSE 'Akses produk disiapkan' END,
        CASE WHEN v_missing > 0
             THEN 'Pembayaran order ' || v_order.order_number || ' terverifikasi. Berkas sedang disiapkan tim kami.'
             ELSE 'Pembayaran order ' || v_order.order_number || ' terverifikasi. Periksa produk di pustaka Anda, lalu konfirmasikan penerimaan pada detail pesanan.' END,
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );

      -- Notify each involved Seller store owner about new digital product sale.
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
        'Pembayaran telah diverifikasi',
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
        v_user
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
        'Pembayaran terverifikasi',
        'Order ' || v_order.order_number || ' menunggu penugasan operator.',
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );

      PERFORM public.notify_role_staff(
        'orders.update',
        'admin.order_needs_assignment',
        'Pesanan jasa menunggu penugasan',
        'Pesanan ' || v_order.order_number || ' sudah lunas dan menunggu penugasan operator.',
        'order',
        v_order.id,
        '/admin/pengerjaan/' || v_order.id::text,
        v_user
      );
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
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_order.user_id,
        'payment.rejected',
        'Bukti pembayaran ditolak',
        'Bukti pembayaran order ' || v_order.order_number || ' ditolak: ' || _reason,
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );
    ELSE
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_order.user_id,
        'payment.reupload_requested',
        'Unggah ulang bukti pembayaran',
        'Mohon unggah ulang bukti pembayaran order ' || v_order.order_number || ': ' || _reason,
        'order',
        v_order.id,
        '/dashboard/pesanan/' || v_order.id::text,
        jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || v_order.id::text)
      );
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
$function$;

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
  v_new_order text;
  v_is_academic boolean;
  v_missing integer := 0;
  v_overpay bigint := 0;
  v_ready boolean := false;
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

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'credit_received',
      'Kelebihan bayar masuk ke saldo',
      'Kelebihan pembayaran pesanan ' || v_order.order_number || ' telah dikembalikan ke saldo Ebrystore Anda.',
      'order',
      v_order.id,
      '/dashboard/saldo',
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/saldo')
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
           ELSE 'Pembayaran order ' || v_order.order_number || ' diterima. Periksa produk di pustaka Anda, lalu konfirmasikan penerimaan pada detail pesanan.' END,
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
      'admin.order_needs_assignment',
      'Pesanan jasa menunggu penugasan',
      'Pesanan ' || v_order.order_number || ' sudah lunas dan menunggu penugasan operator.',
      'order',
      v_order.id,
      '/admin/pengerjaan/' || v_order.id::text,
      NULL
    );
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
$function$;

-- Notify seller when buyer confirms digital receipt & escrow releases.
CREATE OR REPLACE FUNCTION public.confirm_digital_receipt(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders;
  r public.digital_order_receipts;
  v_ready boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.user_id <> auth.uid() THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF o.order_type <> 'digital_product' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  SELECT * INTO r FROM public.digital_order_receipts WHERE order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF r.status = 'accepted' AND o.status = 'completed' THEN
    RETURN jsonb_build_object('status', 'accepted', 'duplicate', true);
  END IF;
  IF o.status <> 'paid' OR r.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE order_id = o.id AND status = 'paid') THEN
    RAISE EXCEPTION 'NO_PAID_PAYMENT';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.refunds
     WHERE order_id = o.id
       AND status IN ('requested','under_review','information_requested','approved','processing')
  ) THEN
    RAISE EXCEPTION 'REFUND_ACTIVE';
  END IF;
  PERFORM 1 FROM public.digital_entitlements WHERE order_id = o.id FOR UPDATE;
  SELECT count(*) > 0 AND bool_and(i.ready) INTO v_ready FROM public.digital_receipt_items(o.id) i;
  IF v_ready IS NOT TRUE THEN RAISE EXCEPTION 'DELIVERY_NOT_READY'; END IF;

  UPDATE public.digital_order_receipts
     SET status = 'accepted', accepted_by = auth.uid(), accepted_at = now()
   WHERE order_id = o.id;
  UPDATE public.orders
     SET status = 'completed', completed_at = now()
   WHERE id = o.id;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_id, actor_type, public_note)
  VALUES (o.id, o.status, 'completed', auth.uid(), 'customer',
          'Pembeli mengonfirmasi seluruh produk diterima dan sesuai.');

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    o.user_id,
    'order.receipt_accepted',
    'Penerimaan dikonfirmasi',
    'Anda mengonfirmasi produk pada pesanan ' || o.order_number || ' diterima dan sesuai.',
    'order',
    o.id,
    '/dashboard/pesanan/' || o.id::text,
    jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || o.id::text)
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT DISTINCT
    s.owner_id,
    'seller.earnings_released',
    'Dana penjualan dilepas ke saldo toko',
    'Pembeli mengonfirmasi penerimaan pesanan ' || o.order_number || '. Pendapatan bersih telah masuk ke saldo toko Anda.',
    'order',
    o.id,
    '/seller/keuangan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
  FROM public.order_items oi
  JOIN public.stores s ON s.id = oi.store_id
  WHERE oi.order_id = o.id
    AND oi.store_id IS NOT NULL
    AND COALESCE(s.is_platform, false) = false
    AND s.owner_id IS NOT NULL
    AND s.owner_id <> o.user_id;

  PERFORM public.write_audit_log(
    'order.receipt_accepted', 'order', o.id,
    jsonb_build_object('status', o.status),
    jsonb_build_object('status', 'completed', 'accepted_by', auth.uid()),
    NULL, NULL, NULL
  );

  RETURN jsonb_build_object('status', 'accepted', 'duplicate', false);
END;
$function$;

-- Notify seller when product or service moderation completes.
CREATE OR REPLACE FUNCTION public.review_product(_product_id uuid, _decision text, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_p public.digital_products;
  v_owner uuid;
  v_new text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'products.update') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_p FROM public.digital_products WHERE id = _product_id FOR UPDATE;
  IF v_p.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_p.moderation_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  v_new := CASE _decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END;

  UPDATE public.digital_products
     SET moderation_status = v_new,
         moderation_note = _reason,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         status = CASE WHEN _decision = 'approve' THEN 'published' ELSE 'draft' END
   WHERE id = v_p.id;

  UPDATE public.admin_tasks SET status = 'completed', completed_at = now(), note = _reason
   WHERE source_type = 'digital_product' AND source_id = v_p.id AND status <> 'completed';

  IF v_p.store_id IS NOT NULL THEN
    SELECT owner_id INTO v_owner FROM public.stores WHERE id = v_p.store_id;
    IF v_owner IS NOT NULL THEN
      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      VALUES (
        v_owner,
        CASE WHEN _decision = 'approve' THEN 'seller.product_approved' ELSE 'seller.product_rejected' END,
        CASE WHEN _decision = 'approve' THEN 'Produk disetujui dan tayang' ELSE 'Produk ditolak moderasi' END,
        CASE WHEN _decision = 'approve'
             THEN 'Produk "' || v_p.name || '" telah disetujui dan sekarang tayang di katalog.'
             ELSE 'Produk "' || v_p.name || '" ditolak moderasi. Alasan: ' || btrim(_reason) END,
        'digital_product',
        v_p.id,
        '/seller/produk',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/produk')
      );
    END IF;
  END IF;

  PERFORM public.write_audit_log('product.moderate_' || _decision, 'digital_product', v_p.id,
    to_jsonb(v_p), jsonb_build_object('moderation_status', v_new, 'status',
      CASE WHEN _decision = 'approve' THEN 'published' ELSE 'draft' END), _reason, NULL, NULL);

  RETURN jsonb_build_object('moderation_status', v_new);
END;
$function$;

CREATE OR REPLACE FUNCTION public.transition_marketplace_service(
  _id uuid,
  _expected_version integer,
  _action text,
  _reason text DEFAULT ''::text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_before public.marketplace_services%ROWTYPE;
  v_after public.marketplace_services%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_moderation boolean;
  v_max_active bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _action IS NULL OR _action NOT IN ('submit','archive','approve','reject') THEN RAISE EXCEPTION 'INVALID_ACTION'; END IF;
  v_moderation := _action IN ('approve','reject');
  IF v_moderation AND public.has_permission(v_user, 'services.update') IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_moderation AND (_reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 5 AND 1000) THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  SELECT s.* INTO v_store FROM public.stores s JOIN public.marketplace_services m ON m.store_id = s.id
    WHERE m.id = _id FOR SHARE OF s;
  IF NOT FOUND OR (NOT v_moderation AND v_store.owner_id <> v_user) THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_moderation AND v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_MODERATION_DENIED'; END IF;
  IF _action <> 'archive' AND v_store.status <> 'active' THEN RAISE EXCEPTION 'NO_ACTIVE_STORE'; END IF;
  SELECT * INTO v_before FROM public.marketplace_services WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_before.version <> _expected_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF (_action = 'submit' AND v_before.status NOT IN ('draft','rejected'))
    OR (v_moderation AND v_before.status <> 'in_review')
    OR (_action = 'archive' AND v_before.status = 'archived') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF _action = 'submit' THEN
    v_max_active := GREATEST(public.setting_int('marketplace_max_active_services', 50), 1);
    IF (
      SELECT count(*) FROM public.marketplace_services
      WHERE store_id = v_store.id AND status IN ('in_review', 'approved') AND id <> _id
    ) >= v_max_active THEN
      RAISE EXCEPTION 'MAX_ACTIVE_SERVICES_REACHED';
    END IF;
  END IF;
  IF _action IN ('submit','approve') THEN
    PERFORM 1 FROM public.categories WHERE id = v_before.category_id AND kind = 'service'
      AND is_active AND deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_CATEGORY'; END IF;
  END IF;

  UPDATE public.marketplace_services SET
    status = CASE _action WHEN 'submit' THEN 'in_review' WHEN 'archive' THEN 'archived'
      WHEN 'approve' THEN 'approved' ELSE 'rejected' END,
    version = version + 1,
    moderation_note = CASE WHEN v_moderation THEN btrim(_reason) ELSE NULL END,
    reviewed_by = CASE WHEN v_moderation THEN v_user ELSE NULL END,
    reviewed_at = CASE WHEN v_moderation THEN now() ELSE NULL END,
    updated_at = now()
  WHERE id = _id
  RETURNING * INTO v_after;

  IF v_moderation AND v_store.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_store.owner_id,
      CASE WHEN _action = 'approve' THEN 'seller.service_approved' ELSE 'seller.service_rejected' END,
      CASE WHEN _action = 'approve' THEN 'Jasa disetujui dan tayang' ELSE 'Jasa ditolak moderasi' END,
      CASE WHEN _action = 'approve'
           THEN 'Jasa "' || v_after.name || '" telah disetujui dan sekarang tayang di katalog.'
           ELSE 'Jasa "' || v_after.name || '" ditolak moderasi. Alasan: ' || btrim(_reason) END,
      'store',
      v_store.id,
      '/seller/jasa',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa')
    );
  END IF;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, reason)
  VALUES (v_user, CASE WHEN v_moderation THEN 'admin' ELSE 'seller' END,
    'marketplace_service.' || _action, 'marketplace_service', _id,
    to_jsonb(v_before), to_jsonb(v_after), CASE WHEN v_moderation THEN btrim(_reason) ELSE NULL END);

  RETURN jsonb_build_object('id', v_after.id, 'version', v_after.version);
END;
$function$;

-- Seller store moderation / suspension: Indonesian copy + include reason + action_url.
CREATE OR REPLACE FUNCTION public.review_seller(_store_id uuid, _decision text, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_store public.stores; v_new text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'sellers.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = _store_id FOR UPDATE;
  IF v_store.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_store.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  v_new := CASE _decision WHEN 'approve' THEN 'active' ELSE 'rejected' END;

  UPDATE public.stores
     SET status = v_new, reviewed_by = auth.uid(), reviewed_at = now(), verification_note = _reason
   WHERE id = v_store.id;

  IF _decision = 'approve' THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (v_store.owner_id, 'seller')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  UPDATE public.admin_tasks SET status = 'completed', completed_at = now(), note = _reason
   WHERE source_type = 'store' AND source_id = v_store.id AND status <> 'completed';

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    v_store.owner_id,
    'seller.' || v_new,
    CASE WHEN _decision = 'approve' THEN 'Pengajuan toko disetujui' ELSE 'Pengajuan toko ditolak' END,
    CASE WHEN _decision = 'approve'
         THEN 'Toko "' || v_store.name || '" kini aktif. Anda dapat mulai menerbitkan produk dan jasa.'
         ELSE 'Pengajuan toko "' || v_store.name || '" ditolak. Alasan: ' || btrim(_reason) END,
    'store',
    v_store.id,
    '/seller',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller')
  );

  PERFORM public.write_audit_log('seller.' || _decision, 'store', v_store.id, to_jsonb(v_store),
    jsonb_build_object('status', v_new), _reason, NULL, NULL);

  RETURN jsonb_build_object('status', v_new);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_seller_suspended(_store_id uuid, _suspend boolean, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_store public.stores; v_new text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'sellers.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = _store_id FOR UPDATE;
  IF v_store.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF _suspend THEN
    IF v_store.status <> 'active' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    v_new := 'suspended';
    UPDATE public.stores SET status = v_new, suspended_reason = _reason WHERE id = v_store.id;
  ELSE
    IF v_store.status <> 'suspended' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    v_new := 'active';
    UPDATE public.stores SET status = v_new, suspended_reason = NULL WHERE id = v_store.id;
  END IF;

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    v_store.owner_id,
    'seller.' || v_new,
    CASE WHEN _suspend THEN 'Toko ditangguhkan' ELSE 'Toko diaktifkan kembali' END,
    CASE WHEN _suspend
         THEN 'Toko "' || v_store.name || '" ditangguhkan sementara. Alasan: ' || btrim(_reason)
         ELSE 'Toko "' || v_store.name || '" telah diaktifkan kembali. Catatan: ' || btrim(_reason) END,
    'store',
    v_store.id,
    '/seller',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller')
  );

  PERFORM public.write_audit_log('seller.' || v_new, 'store', v_store.id, to_jsonb(v_store),
    jsonb_build_object('status', v_new), _reason, NULL, NULL);

  RETURN jsonb_build_object('status', v_new);
END;
$function$;

-- Manual top-up proof submission: notify Finance/Admin + create verify_topup admin task.
CREATE OR REPLACE FUNCTION public.submit_manual_topup_proof(
  _topup_id uuid,
  _file_path text,
  _sender_name text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  t public.credit_topups;
  v_object record;
  v_size bigint;
  v_mime text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;

  SELECT * INTO t FROM public.credit_topups WHERE id = _topup_id FOR UPDATE;
  IF NOT FOUND OR t.user_id <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF t.provider <> 'manual' OR t.status <> 'waiting_payment' THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF t.expires_at IS NOT NULL AND t.expires_at <= now() THEN
    RAISE EXCEPTION 'PAYMENT_EXPIRED';
  END IF;
  IF t.proof_submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'PROOF_ALREADY_SUBMITTED';
  END IF;

  IF _file_path IS NULL
    OR _file_path NOT LIKE v_user::text || '/topup-' || _topup_id::text || '/%'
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
    OR EXISTS (SELECT 1 FROM public.credit_topups WHERE proof_path = _file_path AND id <> _topup_id)
  THEN
    RAISE EXCEPTION 'INVALID_PROOF';
  END IF;

  UPDATE public.credit_topups
     SET proof_path = _file_path,
         proof_sender_name = btrim(_sender_name),
         proof_submitted_at = now()
   WHERE id = t.id;

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES (
    'verify_topup',
    'credit_topups',
    t.id,
    'Verifikasi isi saldo ' || t.topup_number,
    'Bukti transfer isi saldo sebesar Rp' || replace(to_char(t.amount, 'FM999,999,999,999'), ',', '.') ||
      ' dari ' || btrim(_sender_name) || ' menunggu verifikasi.',
    'high'
  )
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open','in_progress','blocked') DO NOTHING;

  PERFORM public.notify_role_staff(
    'payments.verify',
    'topup.proof_submitted',
    'Bukti isi saldo manual masuk',
    'Pengguna mengirim bukti transfer untuk isi saldo ' || t.topup_number ||
      ' (Rp' || replace(to_char(t.amount, 'FM999,999,999,999'), ',', '.') || ').',
    'credit_topups',
    t.id,
    '/admin/topups',
    v_user
  );

  PERFORM public.write_audit_log(
    'topup.proof_submit',
    'credit_topups',
    t.id,
    NULL,
    jsonb_build_object('topup_number', t.topup_number, 'amount', t.amount, 'mime', v_mime, 'size', v_size),
    'Unggah bukti transfer isi saldo manual',
    NULL,
    NULL
  );

  RETURN jsonb_build_object('ok', true, 'topup_id', t.id);
END;
$function$;

-- Refund request: point Finance/Admin to /admin/refunds/<id> + alert Seller.
CREATE OR REPLACE FUNCTION public.request_refund(_order_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

  PERFORM public.notify_role_staff(
    'refunds.approve',
    'refund.requested',
    'Permintaan refund baru',
    'Order ' || v_order.order_number || ' mengajukan refund.',
    'refund',
    v_id,
    '/admin/refunds/' || v_id::text,
    v_user
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT DISTINCT
    s.owner_id,
    'seller.refund_requested',
    'Pembeli mengajukan refund',
    'Pembeli mengajukan refund pada pesanan ' || v_order.order_number || '. Pencairan dana terkait dibekukan selama peninjauan admin.',
    'order',
    _order_id,
    '/seller/pesanan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/pesanan')
  FROM public.order_items oi
  JOIN public.stores s ON s.id = oi.store_id
  WHERE oi.order_id = _order_id
    AND oi.store_id IS NOT NULL
    AND COALESCE(s.is_platform, false) = false
    AND s.owner_id IS NOT NULL
    AND s.owner_id <> v_user;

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
$function$;

-- Review refund: Indonesian status labels, dual-control Finance B task+alert, Seller alert, buyer link.
CREATE OR REPLACE FUNCTION public.review_refund(_refund_id uuid, _decision text, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r public.refunds;
  o public.orders;
  v_order_id uuid;
  v_new text;
  v_restore text;
  v_status_label text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _decision IS NULL OR _decision NOT IN ('approve', 'reject', 'request_info') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
  IF _decision = 'reject' THEN
    IF NOT public.has_permission(auth.uid(), 'refunds.reject') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSE
    IF NOT public.has_permission(auth.uid(), 'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  END IF;

  SELECT order_id INTO v_order_id FROM public.refunds WHERE id = _refund_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT * INTO o FROM public.orders WHERE id = v_order_id FOR UPDATE;
  SELECT * INTO r FROM public.refunds WHERE id = _refund_id AND order_id = o.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF r.customer_id = auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
  IF r.status NOT IN ('requested', 'under_review', 'information_requested') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  v_new := CASE _decision
    WHEN 'approve' THEN 'approved'
    WHEN 'reject' THEN 'rejected'
    ELSE 'information_requested'
  END;
  v_status_label := CASE _decision
    WHEN 'approve' THEN 'disetujui (menunggu pengiriman dana)'
    WHEN 'reject' THEN 'ditolak'
    ELSE 'memerlukan informasi tambahan'
  END;

  UPDATE public.refunds
     SET status = v_new,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         decision_note = _reason
   WHERE id = r.id;

  IF _decision = 'approve' THEN
    UPDATE public.orders SET status = 'refund_processing' WHERE id = o.id;
    INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note)
    VALUES (o.id, o.status, 'refund_processing', auth.uid(), 'finance', 'Refund disetujui, menunggu pengiriman dana');

    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES (
      'process_refund',
      'refund',
      r.id,
      'Proses pengiriman dana refund ' || r.refund_number,
      'Refund untuk pesanan ' || o.order_number || ' telah disetujui dan menunggu eksekusi finance.',
      'high'
    )
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    PERFORM public.notify_role_staff(
      'refunds.process',
      'refund.ready_to_process',
      'Refund siap diproses finance',
      'Refund ' || r.refund_number || ' untuk pesanan ' || o.order_number || ' telah disetujui dan menunggu eksekusi pengiriman dana.',
      'refund',
      r.id,
      '/admin/refunds/' || r.id::text,
      auth.uid()
    );
  ELSIF _decision = 'reject' THEN
    IF EXISTS (SELECT 1 FROM public.marketplace_service_orders WHERE order_id = o.id) THEN
      SELECT CASE WHEN prior_order_status IN ('paid', 'completed') THEN prior_order_status ELSE 'paid' END
        INTO v_restore
        FROM public.marketplace_service_orders
       WHERE order_id = o.id
         FOR UPDATE;
      UPDATE public.marketplace_service_orders
         SET complaint_open = false,
             work_state = CASE
               WHEN work_state = 'complaint_open' THEN
                 CASE
                   WHEN prior_work_state IN ('awaiting_requirements', 'in_progress', 'delivered', 'revision_requested')
                     THEN prior_work_state
                   ELSE 'in_progress'
                 END
               ELSE work_state
             END,
             updated_at = now()
       WHERE order_id = o.id;
    ELSIF EXISTS (SELECT 1 FROM public.digital_order_receipts WHERE order_id = o.id) THEN
      SELECT CASE status WHEN 'pending' THEN 'paid' ELSE 'completed' END INTO v_restore
        FROM public.digital_order_receipts WHERE order_id = o.id;
    ELSE
      SELECT previous_status INTO v_restore FROM public.order_status_histories
       WHERE order_id = o.id AND new_status = 'refund_requested'
       ORDER BY created_at DESC LIMIT 1;
      v_restore := COALESCE(v_restore, 'completed');
    END IF;
    UPDATE public.payments SET status = 'paid' WHERE id = r.payment_id AND status = 'refund_requested';
    UPDATE public.orders SET status = v_restore WHERE id = o.id AND status = 'refund_requested';
    INSERT INTO public.order_status_histories(order_id, previous_status, new_status, actor_id, actor_type, public_note, internal_note)
    VALUES (o.id, o.status, v_restore, auth.uid(), 'finance', 'Pengajuan refund ditolak', _reason);
  END IF;

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    r.customer_id,
    'refund_' || v_new,
    'Status refund diperbarui',
    'Pengajuan refund ' || r.refund_number || ' kini ' || v_status_label || '. Catatan: ' || btrim(_reason),
    'refund',
    r.id,
    '/dashboard/pesanan/' || o.id::text,
    jsonb_build_object('recipient_role', 'buyer', 'order_id', o.id, 'target_url', '/dashboard/pesanan/' || o.id::text)
  );

  IF _decision IN ('approve', 'reject') THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT DISTINCT
      s.owner_id,
      'seller.refund_' || v_new,
      CASE WHEN _decision = 'approve' THEN 'Refund pesanan disetujui admin' ELSE 'Refund pesanan ditolak admin' END,
      'Pengajuan refund ' || r.refund_number || ' pada pesanan ' || o.order_number || ' telah ' || v_status_label || '.',
      'order',
      o.id,
      '/seller/pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/pesanan')
    FROM public.order_items oi
    JOIN public.stores s ON s.id = oi.store_id
    WHERE oi.order_id = o.id
      AND oi.store_id IS NOT NULL
      AND COALESCE(s.is_platform, false) = false
      AND s.owner_id IS NOT NULL
      AND s.owner_id <> r.customer_id;
  END IF;

  IF _decision <> 'request_info' THEN
    UPDATE public.admin_tasks
       SET status = 'completed', completed_at = now(), note = _reason
     WHERE task_type = 'review_refund' AND source_type = 'refund' AND source_id = r.id AND status <> 'completed';
  END IF;

  PERFORM public.write_audit_log(
    'refund.' || _decision,
    'refund',
    r.id,
    to_jsonb(r),
    jsonb_build_object('status', v_new),
    _reason,
    NULL,
    NULL
  );

  RETURN jsonb_build_object('status', v_new);
END;
$function$;

-- Open & resolve service complaint: consistent work_state='complaint_open', notify Admin & Seller & Finance B.
CREATE OR REPLACE FUNCTION public.open_service_complaint(
  _order_id uuid,
  _reason text,
  _delivery_id uuid DEFAULT NULL::uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
         work_state = 'complaint_open',
         updated_at = now()
   WHERE order_id = _order_id;

  INSERT INTO public.marketplace_service_events(order_id, event_type, actor_id, actor_role, delivery_id, payload)
  VALUES (_order_id, 'complaint_opened', v_user, 'buyer', _delivery_id, jsonb_build_object('reason', btrim(_reason)));

  INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
  VALUES ('review_service_complaint', 'order', _order_id,
          'Tinjau komplain jasa ' || v_order.order_number, btrim(_reason), 'high')
  ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT
    s.owner_id,
    'service.complaint_opened',
    'Komplain pembeli',
    'Pembeli mengajukan komplain pesanan ' || v_order.order_number || '. Admin akan meninjau; pencairan ditahan.',
    'order',
    _order_id,
    '/seller/jasa-pesanan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
  FROM public.stores s WHERE s.id = v_mso.store_id;

  PERFORM public.notify_role_staff(
    'orders.update',
    'admin.service_complaint_opened',
    'Komplain pesanan jasa baru',
    'Pembeli membuka komplain pada pesanan ' || v_order.order_number || ' dan menunggu mediasi admin.',
    'order',
    _order_id,
    '/admin/orders/' || _order_id::text,
    v_user
  );

  RETURN jsonb_build_object('status', 'complaint_open');
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_service_complaint(
  _order_id uuid,
  _decision text,
  _reason text,
  _refund_amount bigint DEFAULT NULL::bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'service.complaint_resumed',
      'Komplain ditindaklanjuti',
      'Komplain pesanan ' || v_order.order_number || ' ditinjau admin. Pekerjaan dilanjutkan sesuai kesepakatan.',
      'order',
      _order_id,
      '/dashboard/pesanan/' || _order_id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || _order_id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      s.owner_id,
      'seller.complaint_resumed',
      'Komplain selesai, lanjutkan pengerjaan',
      'Admin memutuskan pesanan jasa ' || v_order.order_number || ' dilanjutkan. Tenggat disesuaikan otomatis.',
      'order',
      _order_id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
    FROM public.stores s WHERE s.id = v_mso.store_id;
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

    -- Keep work_state = 'complaint_open' so trg_mso_lifecycle_timestamps does not bump deadlines
    -- and held_service remains visible until process_refund completes.
    UPDATE public.marketplace_service_orders
       SET complaint_open = false,
           work_state = 'complaint_open',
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

    INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
    VALUES (
      'process_refund',
      'refund',
      v_refund_id,
      'Proses dana refund komplain ' || v_order.order_number,
      'Keputusan mediasi komplain menyetujui refund sebesar Rp' ||
        replace(to_char(v_amount, 'FM999,999,999,999'), ',', '.') || '. Menunggu eksekusi finance.',
      'high'
    )
    ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open', 'in_progress', 'blocked') DO NOTHING;

    PERFORM public.notify_role_staff(
      'refunds.process',
      'refund.ready_to_process',
      'Refund komplain siap diproses',
      'Komplain pesanan ' || v_order.order_number || ' diputus refund dan menunggu pengiriman dana finance.',
      'refund',
      v_refund_id,
      '/admin/refunds/' || v_refund_id::text,
      v_user
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      v_order.user_id,
      'service.complaint_refunded',
      'Refund komplain disetujui',
      'Komplain pesanan ' || v_order.order_number || ' disetujui untuk pengembalian dana.',
      'order',
      _order_id,
      '/dashboard/pesanan/' || _order_id::text,
      jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || _order_id::text)
    );

    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      s.owner_id,
      'seller.complaint_refunded',
      'Keputusan komplain: pengembalian dana',
      'Admin menyetujui pengembalian dana pada komplain pesanan ' || v_order.order_number || '. Catatan: ' || btrim(_reason),
      'order',
      _order_id,
      '/seller/jasa-pesanan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
    FROM public.stores s WHERE s.id = v_mso.store_id;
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
$function$;

-- credit_refund_to_balance + process_refund: remove duplicate buyer notif, link properly, notify Seller & Admin on negative balance.
CREATE OR REPLACE FUNCTION public.credit_refund_to_balance(_refund_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r public.refunds;
  v_key text;
  v_existing public.credit_ledger;
  v_ledger_id uuid;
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
     'Saldo dari refund ' || r.refund_number, auth.uid(), v_key)
  RETURNING id INTO v_ledger_id;

  v_balance := public._ledger_balance(r.customer_id);

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    r.customer_id,
    'credit_received',
    'Refund masuk ke saldo Ebrystore',
    'Dana refund ' || r.refund_number || ' sebesar Rp' ||
      replace(to_char(r.amount, 'FM999,999,999,999'), ',', '.') || ' telah masuk ke saldo Ebrystore Anda.',
    'credit_ledger',
    v_ledger_id,
    '/dashboard/saldo',
    jsonb_build_object('recipient_role', 'buyer', 'order_id', r.order_id, 'refund_id', r.id, 'target_url', '/dashboard/saldo')
  );

  PERFORM public.write_audit_log('credit.refund', 'credit_ledger', v_ledger_id,
    NULL, jsonb_build_object('refund_id', r.id, 'amount', r.amount, 'balance', v_balance),
    'Kredit saldo dari refund', NULL, NULL);

  RETURN jsonb_build_object('status', 'credited', 'ledger_id', v_ledger_id, 'amount', r.amount, 'balance', v_balance);
END;
$function$;

CREATE OR REPLACE FUNCTION public.process_refund(_refund_id uuid, _reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      SELECT
        st.owner_id,
        'seller.refund_debited',
        'Saldo toko didebit untuk refund',
        'Refund ' || r.refund_number || ' pada pesanan ' || o.order_number || ' memotong saldo toko sebesar Rp' ||
          replace(to_char(v_debit, 'FM999,999,999,999'), ',', '.') || '.',
        'order',
        o.id,
        '/seller/keuangan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
      FROM public.stores st WHERE st.id = s.store_id AND st.owner_id IS NOT NULL;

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

        PERFORM public.notify_role_staff(
          'payouts.process',
          'admin.seller_negative_balance',
          'Peringatan saldo seller negatif',
          'Saldo toko menjadi Rp' || replace(to_char(v_store_balance, 'FM999,999,999,999'), ',', '.') ||
            ' pasca refund ' || r.refund_number || '. Segera periksa penarikan dan rekonsiliasi.',
          'store',
          s.store_id,
          '/admin/seller/' || s.store_id::text,
          NULL
        );
      END IF;
    END IF;
  END LOOP;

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

      INSERT INTO public.notifications (
        recipient_id, type, title, message, related_type, related_id, action_url, metadata
      )
      SELECT
        st.owner_id,
        'seller.earnings_released',
        'Pendapatan parsial dilepas ke saldo toko',
        'Refund parsial ' || r.refund_number || ' pada pesanan ' || o.order_number || ' selesai. Sisa bagian Anda telah masuk ke saldo toko.',
        'order',
        o.id,
        '/seller/keuangan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
      FROM public.stores st WHERE st.id = v_single_store AND st.owner_id IS NOT NULL;
    END IF;
  ELSIF NOT v_has_sale AND v_single_store IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    SELECT
      st.owner_id,
      'seller.refund_completed',
      'Refund pesanan selesai',
      'Refund ' || r.refund_number || ' pada pesanan ' || o.order_number || ' telah selesai diproses. Dana rekber dikembalikan ke pembeli.',
      'order',
      o.id,
      CASE WHEN o.order_type = 'marketplace_service' THEN '/seller/jasa-pesanan' ELSE '/seller/pesanan' END,
      jsonb_build_object(
        'recipient_role', 'seller',
        'target_url', CASE WHEN o.order_type = 'marketplace_service' THEN '/seller/jasa-pesanan' ELSE '/seller/pesanan' END
      )
    FROM public.stores st WHERE st.id = v_single_store AND COALESCE(st.is_platform, false) = false AND st.owner_id IS NOT NULL;
  END IF;

  v_credit := public.credit_refund_to_balance(r.id);

  -- Avoid duplicate buyer notification when credit_refund_to_balance already inserted one.
  IF COALESCE(v_credit->>'status', '') <> 'credited' THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      r.customer_id,
      'refund_completed',
      'Refund selesai',
      'Dana refund untuk ' || r.refund_number || ' telah masuk ke saldo Ebrystore Anda.',
      'refund',
      r.id,
      '/dashboard/saldo',
      jsonb_build_object('recipient_role', 'buyer', 'order_id', o.id, 'target_url', '/dashboard/saldo')
    );
  END IF;

  UPDATE public.admin_tasks
     SET status = 'completed', completed_at = now(), note = _reference
   WHERE task_type IN ('review_refund', 'process_refund')
     AND source_type = 'refund'
     AND source_id = r.id
     AND status <> 'completed';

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
$function$;

-- _service_auto_accept: explicit role/action_url for Buyer vs Seller.
CREATE OR REPLACE FUNCTION public._service_auto_accept(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders%ROWTYPE;
  m public.marketplace_service_orders%ROWTYPE;
  d public.marketplace_service_deliveries%ROWTYPE;
  v_credit jsonb;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  SELECT * INTO m FROM public.marketplace_service_orders WHERE order_id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'paid' OR m.work_state <> 'delivered' OR m.complaint_open
    OR m.accepted_delivery_id IS NOT NULL OR m.latest_delivery_id IS NULL
    OR m.review_due_at IS NULL OR m.review_due_at > now() THEN
    RETURN jsonb_build_object('status', 'skipped');
  END IF;

  SELECT * INTO d FROM public.marketplace_service_deliveries WHERE id = m.latest_delivery_id;
  UPDATE public.marketplace_service_orders
     SET accepted_delivery_id = d.id, accepted_at = now(), work_state = 'accepted', updated_at = now()
   WHERE order_id = _order_id;
  UPDATE public.orders
     SET status = 'completed', completed_at = now()
   WHERE id = _order_id;

  INSERT INTO public.order_status_histories (order_id, previous_status, new_status, actor_type, public_note)
  VALUES (_order_id, 'paid', 'completed', 'system',
    'Hasil versi ' || d.version || ' diterima otomatis karena jendela tinjau berakhir tanpa revisi atau komplain.');

  INSERT INTO public.marketplace_service_events (order_id, event_type, actor_role, delivery_id, payload)
  VALUES (_order_id, 'auto_accepted', 'system', d.id, jsonb_build_object('version', d.version));

  v_credit := public.credit_seller_earnings(_order_id);

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  VALUES (
    o.user_id,
    'service.auto_accepted',
    'Hasil diterima otomatis',
    'Jendela tinjau pesanan ' || o.order_number || ' berakhir. Hasil versi ' || d.version || ' dianggap diterima.',
    'order',
    _order_id,
    '/dashboard/pesanan/' || _order_id::text,
    jsonb_build_object('recipient_role', 'buyer', 'target_url', '/dashboard/pesanan/' || _order_id::text)
  );

  INSERT INTO public.notifications (
    recipient_id, type, title, message, related_type, related_id, action_url, metadata
  )
  SELECT
    s.owner_id,
    'service.accepted',
    'Hasil diterima otomatis',
    'Pesanan ' || o.order_number || ' diterima otomatis. Pendapatan dilepas ke saldo toko.',
    'order',
    _order_id,
    '/seller/jasa-pesanan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/jasa-pesanan')
  FROM public.stores s WHERE s.id = m.store_id;

  RETURN jsonb_build_object('status', 'accepted', 'credit', v_credit);
END;
$function$;

-- Stock shortage alerts to Seller store owner as well as admin_tasks.
CREATE OR REPLACE FUNCTION public.assign_stock_codes_for_order(_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  e record;
  v_code uuid;
  v_missing integer := 0;
BEGIN
  FOR e IN
    SELECT de.id, de.product_id, p.name, p.store_id, s.owner_id, COALESCE(s.is_platform, true) AS is_platform
      FROM public.digital_entitlements de
      JOIN public.digital_products p ON p.id = de.product_id
      LEFT JOIN public.stores s ON s.id = p.store_id
     WHERE de.order_id = _order_id AND de.revoked_at IS NULL AND p.delivery_mode = 'code'
       AND NOT EXISTS (SELECT 1 FROM lhie_private.jobs j WHERE j.order_item_id = de.order_item_id)
  LOOP
    v_code := public.claim_stock_code(e.id);
    IF v_code IS NULL THEN
      v_missing := v_missing + 1;
      INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
      VALUES ('stock_shortage', 'order', _order_id, 'Stok kode habis untuk ' || e.name,
        'Pesanan sudah lunas tetapi belum ada kode/link tersedia. Menunggu kiriman otomatis atau input manual.', 'urgent')
      ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open','in_progress','blocked') DO NOTHING;

      IF NOT e.is_platform AND e.owner_id IS NOT NULL THEN
        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          e.owner_id,
          'seller.stock_shortage',
          'Stok kode produk habis',
          'Pesanan baru untuk "' || e.name || '" sudah lunas namun stok kode habis. Segera tambah stok agar pesanan terkirim.',
          'digital_product',
          e.product_id,
          '/seller/produk',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/produk')
        );
      END IF;
    END IF;
  END LOOP;
  RETURN v_missing;
END;
$function$;

CREATE OR REPLACE FUNCTION public.assign_unique_files_for_order(_order_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  e record;
  v_file uuid;
  v_missing integer := 0;
BEGIN
  FOR e IN
    SELECT de.id, de.product_id, p.name, p.store_id, s.owner_id, COALESCE(s.is_platform, true) AS is_platform
      FROM public.digital_entitlements de
      JOIN public.digital_products p ON p.id = de.product_id
      LEFT JOIN public.stores s ON s.id = p.store_id
     WHERE de.order_id = _order_id AND COALESCE(p.delivery_mode,'shared') = 'unique'
  LOOP
    v_file := public.assign_unique_file(e.id);
    IF v_file IS NULL THEN
      v_missing := v_missing + 1;
      INSERT INTO public.admin_tasks (task_type, source_type, source_id, title, description, priority)
      VALUES ('stock_shortage', 'order', _order_id,
              'Stok berkas habis untuk ' || e.name,
              'Pesanan sudah lunas tetapi tidak ada berkas unik tersedia. Unggah berkas baru agar pembeli dapat mengunduh.',
              'urgent')
      ON CONFLICT (task_type, source_type, source_id) WHERE status IN ('open','in_progress','blocked') DO NOTHING;

      IF NOT e.is_platform AND e.owner_id IS NOT NULL THEN
        INSERT INTO public.notifications (
          recipient_id, type, title, message, related_type, related_id, action_url, metadata
        )
        VALUES (
          e.owner_id,
          'seller.stock_shortage',
          'Stok berkas unik habis',
          'Pesanan baru untuk "' || e.name || '" sudah lunas namun berkas unik habis. Segera unggah berkas baru agar pembeli dapat mengunduh.',
          'digital_product',
          e.product_id,
          '/seller/produk',
          jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/produk')
        );
      END IF;
    END IF;
  END LOOP;

  v_missing := v_missing + public.assign_stock_codes_for_order(_order_id);
  RETURN v_missing;
END;
$function$;

-- Fix trg_notifications_setting_gate type mappings so admin notification settings work.
CREATE OR REPLACE FUNCTION public.trg_notifications_setting_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.setting_bool('notify_inapp_enabled', true) THEN
    RETURN NULL;
  END IF;
  IF NEW.type IN ('order.created', 'academic.order_created')
     AND NOT public.setting_bool('notify_order_created', true) THEN
    RETURN NULL;
  ELSIF NEW.type IN ('operator.assigned', 'assignment.created', 'order.assigned')
     AND NOT public.setting_bool('notify_operator_assigned', true) THEN
    RETURN NULL;
  ELSIF NEW.type IN ('progress.updated', 'order.progress')
     AND NOT public.setting_bool('notify_progress_updated', true) THEN
    RETURN NULL;
  ELSIF NEW.type IN ('draft.ready', 'order.draft_ready')
     AND NOT public.setting_bool('notify_draft_ready', true) THEN
    RETURN NULL;
  ELSIF NEW.type IN ('revision.done', 'order.revision_done')
     AND NOT public.setting_bool('notify_revision_done', true) THEN
    RETURN NULL;
  ELSIF NEW.type IN ('result.ready', 'order.result_submitted')
     AND NOT public.setting_bool('notify_result_ready', true) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 7. [Security] Least-privilege UPDATE on public.notifications & Realtime sync
-- ----------------------------------------------------------------------------
REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'digital_order_receipts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.digital_order_receipts;
  END IF;
END $$;
