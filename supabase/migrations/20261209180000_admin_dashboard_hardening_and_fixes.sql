-- ============================================================================
-- Migration: 20261209180000_admin_dashboard_hardening_and_fixes.sql
-- Purpose:
--   Hardening & bug fixes lintas Dashboard Admin (Batch A + B + C + D +
--   4 residual baseline-edge items) dengan mempertahankan seluruh kontrak
--   Protected Hardened Baseline 2026-12-07.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Seed missing permission 'tasks.update' & grant to operational roles
-- ----------------------------------------------------------------------------
INSERT INTO public.permissions (key, group_name, description, is_transactional)
VALUES ('tasks.update', 'Task', 'Memperbarui status task operasional', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key)
VALUES
  ('admin', 'tasks.update'),
  ('operator', 'tasks.update'),
  ('support', 'tasks.update'),
  ('finance', 'tasks.update')
ON CONFLICT (role, permission_key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Column-level least privilege on bank account numbers (prevent payouts.view
--    PostgREST bypass while keeping server-side masking & RPC access intact)
-- ----------------------------------------------------------------------------
REVOKE SELECT ON public.withdrawals FROM authenticated;
GRANT SELECT (
  id,
  withdrawal_number,
  store_id,
  requested_by,
  gross_amount,
  fee_bps,
  fee_flat_amount,
  fee_amount,
  net_amount,
  status,
  bank_name,
  bank_account_holder,
  decision_note,
  decided_by,
  decided_at,
  transfer_note,
  transferred_by,
  transferred_at,
  completed_by,
  completed_at,
  disbursement_fee_actual,
  idempotency_key,
  created_at,
  updated_at
) ON public.withdrawals TO authenticated;

REVOKE SELECT ON public.seller_bank_accounts FROM authenticated;
GRANT SELECT (
  id,
  store_id,
  bank_name,
  account_holder_name,
  created_at,
  updated_at
) ON public.seller_bank_accounts TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Payout lifecycle hardening:
--    - Fix 404 seller notification link /seller/penarikan -> /seller/keuangan
--    - Enforce dual-control on resolve_withdrawal_reconciliation('cancelled') too
--    - Add explicit action_url/metadata on complete_withdrawal & admin_cancel_approved_withdrawal
--    - Persist _note on complete_withdrawal withdrawal_events
--    - Close orphan review_payout admin_tasks on cancel_own_withdrawal & admin_cancel_approved_withdrawal
-- ----------------------------------------------------------------------------
UPDATE public.notifications
   SET action_url = '/seller/keuangan',
       metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('target_url', '/seller/keuangan')
 WHERE action_url = '/seller/penarikan'
    OR metadata->>'target_url' = '/seller/penarikan';

CREATE OR REPLACE FUNCTION public.request_withdrawal(
  _gross_amount bigint,
  _idempotency_key text
)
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
    '/seller/keuangan',
    jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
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

CREATE OR REPLACE FUNCTION public.review_withdrawal(
  _withdrawal_id uuid,
  _decision text,
  _reason text DEFAULT NULL::text
)
RETURNS jsonb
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
      '/seller/keuangan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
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
)
RETURNS jsonb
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
      '/seller/keuangan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
    );
  END IF;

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

CREATE OR REPLACE FUNCTION public.complete_withdrawal(
  _withdrawal_id uuid,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_owner uuid;
  w public.withdrawals;
  v_clean_note text := NULLIF(btrim(COALESCE(_note, '')), '');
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
    ' menjadi pendapatan platform.' ||
    CASE WHEN v_clean_note IS NOT NULL THEN ' Catatan: ' || v_clean_note ELSE '' END);

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      w.requested_by,
      'payout.completed',
      'Penarikan selesai',
      w.withdrawal_number || ' selesai. Neto Rp' ||
        replace(to_char(w.net_amount, 'FM999,999,999,999'), ',', '.') ||
        ' telah dikirim ke rekening Anda.',
      'payout',
      w.id,
      '/seller/keuangan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
    );
  END IF;

  PERFORM public.write_audit_log('payout.complete', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', 'completed', 'fee_recognized', w.fee_amount,
                       'net_paid', w.net_amount),
    v_clean_note, NULL, NULL);

  RETURN jsonb_build_object('status', 'completed');
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_cancel_approved_withdrawal(
  _withdrawal_id uuid,
  _reason text
)
RETURNS jsonb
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

  UPDATE public.admin_tasks
     SET status = 'completed', completed_at = now(), note = 'cancelled_by_admin'
   WHERE source_type = 'withdrawal' AND source_id = w.id AND status <> 'completed';

  IF w.requested_by IS NOT NULL THEN
    INSERT INTO public.notifications (
      recipient_id, type, title, message, related_type, related_id, action_url, metadata
    )
    VALUES (
      w.requested_by,
      'payout.cancelled',
      'Penarikan dibatalkan',
      w.withdrawal_number || ' dibatalkan sebelum transfer dan saldo bruto dikembalikan. Alasan: ' || btrim(_reason),
      'payout',
      w.id,
      '/seller/keuangan',
      jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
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
$function$;

CREATE OR REPLACE FUNCTION public.resolve_withdrawal_reconciliation(
  _withdrawal_id uuid,
  _outcome text,
  _note text
)
RETURNS jsonb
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

  -- Dual-control maker-checker berlaku untuk BOTH outcome ('completed' dan 'cancelled'):
  -- staf non-super_admin yang mencatat transfer tidak boleh menyelesaikan maupun membatalkan
  -- (mengkredit ulang saldo) sendiri melalui rekonsiliasi.
  IF w.transferred_by = v_user AND NOT public.is_super_admin(v_user) THEN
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
        '/seller/keuangan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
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
        '/seller/keuangan',
        jsonb_build_object('recipient_role', 'seller', 'target_url', '/seller/keuangan')
      );
    END IF;
  END IF;

  PERFORM public.write_audit_log('payout.reconciliation_resolve', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('outcome', _outcome), btrim(_note), NULL, NULL);

  RETURN jsonb_build_object('status', CASE _outcome WHEN 'completed' THEN 'completed' ELSE 'cancelled' END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_own_withdrawal(_withdrawal_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_store uuid;
  w public.withdrawals;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  v_store := public.my_store_id();
  IF v_store IS NULL THEN RAISE EXCEPTION 'NO_STORE'; END IF;

  SELECT * INTO w FROM public.withdrawals WHERE id = _withdrawal_id FOR UPDATE;
  IF NOT FOUND OR w.store_id <> v_store THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF w.status <> 'requested' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  UPDATE public.withdrawals
     SET status = 'cancelled', updated_at = now()
   WHERE id = w.id;

  INSERT INTO public.seller_ledger
    (store_id, direction, amount, gross_amount, platform_fee, source_type, source_id,
     reference, note, created_by, idempotency_key)
  VALUES
    (v_store, 'credit', w.gross_amount, w.gross_amount, 0, 'reversal', w.id,
     'WDR:' || w.withdrawal_number, 'Pembatalan penarikan ' || w.withdrawal_number,
     v_user, 'payout:' || w.id::text || ':reversal');

  INSERT INTO public.withdrawal_events (withdrawal_id, event_type, actor_id, note)
  VALUES (w.id, 'cancelled', v_user, 'Dibatalkan seller; saldo bruto dikembalikan.');

  UPDATE public.admin_tasks
     SET status = 'cancelled',
         note = 'Dibatalkan oleh seller sebelum review'
   WHERE task_type = 'review_payout'
     AND source_type = 'withdrawal'
     AND source_id = w.id
     AND status IN ('open', 'in_progress', 'blocked');

  PERFORM public.notify_payout_staff('payout.cancelled', 'Penarikan dibatalkan seller',
    w.withdrawal_number || ' dibatalkan oleh seller.', w.id);
  PERFORM public.write_audit_log('payout.cancel', 'withdrawal', w.id, to_jsonb(w),
    jsonb_build_object('status', 'cancelled'), NULL, NULL, NULL);

  RETURN jsonb_build_object('status', 'cancelled', 'restored', w.gross_amount);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 4. Platform Store Accounting, Refund Commission Reversal, & SQL Report RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_seller_earnings(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  o public.orders;
  r record;
  v_key text;
  v_count int := 0;
  v_total bigint := 0;
  v_fee_bps bigint := 0;
  v_commission_base bigint;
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
    v_fee_bps := LEAST(GREATEST(public.setting_int('marketplace_digital_fee_bps', 0), 0), 5000);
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

  -- Kecualikan toko resmi platform (stores.is_platform = true) agar penjualannya
  -- tercatat sebagai pendapatan langsung platform, bukan liabilitas saldo seller.
  FOR r IN
    SELECT oi.store_id, SUM(oi.total)::bigint AS gross
      FROM public.order_items oi
      JOIN public.stores st ON st.id = oi.store_id
     WHERE oi.order_id = o.id
       AND oi.store_id IS NOT NULL
       AND COALESCE(st.is_platform, false) = false
     GROUP BY oi.store_id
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

    v_commission_base := GREATEST(r.gross - v_reseller_cost, 0);
    v_commission := CASE
      WHEN v_commission_base <= 1 THEN 0
      ELSE LEAST((v_commission_base * v_fee_bps) / 10000, v_commission_base - 1)
    END;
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
      ELSIF v_commission > 0 AND o.order_type = 'digital_product' THEN
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key)
        VALUES
          ('digital_commission', o.id, o.id, r.store_id, v_commission,
           'ORDER:' || o.id::text, 'Komisi produk digital seller ' || o.order_number,
           'rev:digital_commission:' || o.id::text || ':' || r.store_id::text)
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
$function$;

CREATE OR REPLACE FUNCTION public.process_refund(
  _refund_id uuid,
  _reference text
)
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
  v_rev_reversal bigint;
  s record;
  pr record;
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

  -- Balikkan komisi/spread platform proporsional ketika penjualan order sudah pernah dilepas.
  IF v_has_sale THEN
    FOR pr IN
      SELECT source_type,
             store_id,
             COALESCE(SUM(amount), 0)::bigint AS booked
        FROM public.platform_revenue_ledger
       WHERE order_id = o.id
         AND source_type IN ('service_commission', 'digital_commission', 'reseller_spread')
       GROUP BY source_type, store_id
    LOOP
      IF pr.booked > 0 THEN
        IF r.amount >= o.total THEN
          v_rev_reversal := pr.booked;
        ELSE
          v_rev_reversal := LEAST(pr.booked, GREATEST(1, (pr.booked * r.amount) / GREATEST(o.total, 1)));
        END IF;
        INSERT INTO public.platform_revenue_ledger
          (source_type, source_id, order_id, store_id, amount, reference, note, idempotency_key, created_by)
        VALUES
          ('adjustment', r.id, o.id, pr.store_id, -v_rev_reversal,
           'REFUND:' || r.refund_number,
           'Reversal ' || pr.source_type || ' akibat refund ' || r.refund_number,
           'rev:commission_refund:' || r.id::text || ':' || pr.source_type || ':' || COALESCE(pr.store_id::text, 'platform'),
           auth.uid())
        ON CONFLICT (idempotency_key) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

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

CREATE OR REPLACE FUNCTION public.admin_transaction_report_summary(_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_days integer := LEAST(GREATEST(COALESCE(_days, 30), 1), 180);
  v_since timestamptz := now() - make_interval(days => v_days);
  v_service_fee_bps bigint := LEAST(GREATEST(public.setting_int('marketplace_service_fee_bps', 0), 0), 5000);
  v_digital_fee_bps bigint := LEAST(GREATEST(public.setting_int('marketplace_digital_fee_bps', 0), 0), 5000);
  v_total_orders bigint := 0;
  v_paid_orders bigint := 0;
  v_gmv bigint := 0;
  v_refunded bigint := 0;
  v_refund_count bigint := 0;
  v_direct_platform_sales bigint := 0;
  v_po_verified_revenue bigint := 0;
  v_buyer_credit_liability bigint := 0;
  v_seller_balance_liability bigint := 0;
  v_platform_store_balance bigint := 0;
  v_held_digital bigint := 0;
  v_held_service bigint := 0;
  v_ledger_breakdown jsonb := '{}'::jsonb;
  v_by_status jsonb := '{}'::jsonb;
  v_by_type jsonb := '{}'::jsonb;
  v_by_method jsonb := '{}'::jsonb;
  v_payment_statuses jsonb := '{}'::jsonb;
  v_operators jsonb := '[]'::jsonb;
  v_daily jsonb := '[]'::jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(v_user, 'reports.view') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COUNT(*)::bigint,
         COUNT(*) FILTER (WHERE paid_at IS NOT NULL)::bigint,
         COALESCE(SUM(total) FILTER (WHERE paid_at IS NOT NULL), 0)::bigint
    INTO v_total_orders, v_paid_orders, v_gmv
    FROM public.orders
   WHERE is_test_data = false
     AND created_at >= v_since;

  SELECT COALESCE(SUM(rf.amount) FILTER (WHERE rf.status = 'completed'), 0)::bigint,
         COUNT(*)::bigint
    INTO v_refunded, v_refund_count
    FROM public.refunds rf
    JOIN public.orders o ON o.id = rf.order_id
   WHERE o.is_test_data = false
     AND rf.created_at >= v_since;

  SELECT COALESCE(jsonb_object_agg(source_type, total_amount), '{}'::jsonb)
    INTO v_ledger_breakdown
    FROM (
      SELECT source_type, COALESCE(SUM(amount), 0)::bigint AS total_amount
        FROM public.platform_revenue_ledger
       WHERE created_at >= v_since
       GROUP BY source_type
    ) t;

  SELECT COALESCE(SUM(oi.total), 0)::bigint
    INTO v_direct_platform_sales
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    LEFT JOIN public.stores st ON st.id = oi.store_id
   WHERE o.is_test_data = false
     AND o.paid_at IS NOT NULL
     AND o.status <> 'refunded'
     AND o.created_at >= v_since
     AND (oi.store_id IS NULL OR COALESCE(st.is_platform, false) = true);

  SELECT COALESCE(SUM(amount), 0)::bigint
    INTO v_po_verified_revenue
    FROM public.po_payments
   WHERE status = 'verified'
     AND verified_at >= v_since;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_buyer_credit_liability
    FROM public.credit_ledger;

  SELECT COALESCE(SUM(CASE WHEN sl.direction = 'credit' THEN sl.amount ELSE -sl.amount END), 0)::bigint
    INTO v_seller_balance_liability
    FROM public.seller_ledger sl
    JOIN public.stores st ON st.id = sl.store_id
   WHERE COALESCE(st.is_platform, false) = false;

  SELECT COALESCE(SUM(CASE WHEN sl.direction = 'credit' THEN sl.amount ELSE -sl.amount END), 0)::bigint
    INTO v_platform_store_balance
    FROM public.seller_ledger sl
    JOIN public.stores st ON st.id = sl.store_id
   WHERE COALESCE(st.is_platform, false) = true;

  -- Saldo rekber digital yang dibayar pembeli tetapi belum dilepas ke seller non-platform.
  SELECT COALESCE(SUM(
    GREATEST(
      0,
      (oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0))
      - LEAST(
          (GREATEST(oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0), 0) * v_digital_fee_bps) / 10000,
          GREATEST(oi.total - COALESCE(LEAST(oi.total, j.reseller_cost_idr), 0) - 1, 0)
        )
    )
  ), 0)::bigint
    INTO v_held_digital
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.stores st ON st.id = oi.store_id
    LEFT JOIN public.digital_order_receipts dr ON dr.order_id = o.id
    LEFT JOIN lhie_private.jobs j ON j.order_item_id = oi.id AND j.reseller_cost_idr IS NOT NULL
   WHERE o.is_test_data = false
     AND COALESCE(st.is_platform, false) = false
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
        WHERE sl.order_id = o.id AND sl.store_id = oi.store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  -- Saldo rekber jasa marketplace yang belum diterima pembeli.
  SELECT COALESCE(SUM(
    GREATEST(0, oi.total - LEAST((oi.total * v_service_fee_bps) / 10000, GREATEST(oi.total - 1, 0)))
  ), 0)::bigint
    INTO v_held_service
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.stores st ON st.id = oi.store_id
    JOIN public.marketplace_service_orders mso ON mso.order_id = o.id
   WHERE o.is_test_data = false
     AND COALESCE(st.is_platform, false) = false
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
        WHERE sl.order_id = o.id AND sl.store_id = oi.store_id AND sl.direction = 'credit' AND sl.source_type = 'sale'
     );

  SELECT COALESCE(jsonb_object_agg(status, cnt), '{}'::jsonb)
    INTO v_by_status
    FROM (
      SELECT status, COUNT(*)::bigint AS cnt
        FROM public.orders
       WHERE is_test_data = false AND created_at >= v_since
       GROUP BY status
    ) s;

  SELECT COALESCE(jsonb_object_agg(order_type, jsonb_build_object('orders', cnt, 'revenue', rev)), '{}'::jsonb)
    INTO v_by_type
    FROM (
      SELECT order_type,
             COUNT(*)::bigint AS cnt,
             COALESCE(SUM(total) FILTER (WHERE paid_at IS NOT NULL), 0)::bigint AS rev
        FROM public.orders
       WHERE is_test_data = false AND created_at >= v_since
       GROUP BY order_type
    ) t;

  SELECT COALESCE(jsonb_object_agg(method, cnt), '{}'::jsonb)
    INTO v_by_method
    FROM (
      SELECT p.method, COUNT(*)::bigint AS cnt
        FROM public.payments p
        JOIN public.orders o ON o.id = p.order_id
       WHERE o.is_test_data = false AND p.created_at >= v_since
       GROUP BY p.method
    ) m;

  SELECT COALESCE(jsonb_object_agg(status, cnt), '{}'::jsonb)
    INTO v_payment_statuses
    FROM (
      SELECT p.status, COUNT(*)::bigint AS cnt
        FROM public.payments p
        JOIN public.orders o ON o.id = p.order_id
       WHERE o.is_test_data = false AND p.created_at >= v_since
       GROUP BY p.status
    ) ps;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', op.operator_id,
      'name', COALESCE(NULLIF(btrim(pr.full_name), ''), NULLIF(btrim(pr.email), ''), op.operator_id::text),
      'total', op.total,
      'completed', op.completed
    )
    ORDER BY op.completed DESC, op.total DESC
  ), '[]'::jsonb)
    INTO v_operators
    FROM (
      SELECT operator_id,
             COUNT(*)::bigint AS total,
             COUNT(*) FILTER (WHERE completed_at IS NOT NULL)::bigint AS completed
        FROM public.operator_assignments
       WHERE created_at >= v_since
       GROUP BY operator_id
    ) op
    LEFT JOIN public.profiles pr ON pr.id = op.operator_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('date', d.day, 'orders', d.orders, 'revenue', d.revenue)
    ORDER BY d.day ASC
  ), '[]'::jsonb)
    INTO v_daily
    FROM (
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COUNT(*)::bigint AS orders,
             COALESCE(SUM(total) FILTER (WHERE paid_at IS NOT NULL), 0)::bigint AS revenue
        FROM public.orders
       WHERE is_test_data = false AND created_at >= v_since
       GROUP BY 1
    ) d;

  RETURN jsonb_build_object(
    'days', v_days,
    'totalOrders', v_total_orders,
    'paidOrders', v_paid_orders,
    'revenue', v_gmv,
    'refunded', v_refunded,
    'refundCount', v_refund_count,
    'ledgerBreakdown', v_ledger_breakdown,
    'directPlatformSales', v_direct_platform_sales,
    'poVerifiedRevenue', v_po_verified_revenue,
    'buyerCreditLiability', v_buyer_credit_liability,
    'sellerBalanceLiability', v_seller_balance_liability,
    'sellerHeldEscrowLiability', v_held_digital + v_held_service,
    'heldDigitalEscrow', v_held_digital,
    'heldServiceEscrow', v_held_service,
    'platformStoreBalance', v_platform_store_balance,
    'byStatus', v_by_status,
    'byType', v_by_type,
    'byMethod', v_by_method,
    'paymentStatuses', v_payment_statuses,
    'operators', v_operators,
    'daily', v_daily
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_transaction_report_summary(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transaction_report_summary(integer) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Marketplace Service Complaints, Admin Service Takedown, Product/Seller
--    Moderation Anti-Self-Approval, admin_store_summary, & lhie_toggle_mapping
-- ----------------------------------------------------------------------------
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
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_order public.orders%ROWTYPE;
  v_mso public.marketplace_service_orders%ROWTYPE;
  v_seller_owner uuid;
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

  -- Blokir konflik kepentingan dari sisi seller (pemilik toko) juga, bukan hanya pembeli.
  IF v_mso.store_id IS NOT NULL THEN
    SELECT owner_id INTO v_seller_owner FROM public.stores WHERE id = v_mso.store_id;
    IF v_seller_owner = v_user THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
    PERFORM pg_advisory_xact_lock(710006, hashtext(v_mso.store_id::text));
  END IF;

  IF _decision = 'resume' THEN
    IF v_order.status <> 'paid' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
    v_work := v_mso.prior_work_state;
    IF v_work IS NULL OR v_work NOT IN ('awaiting_requirements', 'in_progress', 'delivered', 'revision_requested') THEN
      v_work := 'in_progress';
    END IF;

    -- Trigger trg_mso_lifecycle_timestamps otomatis menambah durasi pause komplain ke
    -- due_at / review_due_at / seller_response_due_at dan mereset complaint_opened_at
    -- saat complaint_open berubah dari true -> false. Jangan tambahkan dua kali di sini.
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

CREATE OR REPLACE FUNCTION public.transition_marketplace_service(
  _id uuid,
  _expected_version integer,
  _action text,
  _reason text DEFAULT ''::text
)
RETURNS jsonb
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
  IF _action IS NULL OR _action NOT IN ('submit','archive','approve','reject','suspend') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;
  v_moderation := _action IN ('approve','reject','suspend');
  IF v_moderation AND public.has_permission(v_user, 'services.update') IS NOT TRUE THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_moderation AND (_reason IS NULL OR length(btrim(_reason)) NOT BETWEEN 5 AND 1000) THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT s.* INTO v_store FROM public.stores s JOIN public.marketplace_services m ON m.store_id = s.id
    WHERE m.id = _id FOR SHARE OF s;
  IF NOT FOUND OR (NOT v_moderation AND v_store.owner_id <> v_user) THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_moderation AND v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_MODERATION_DENIED'; END IF;
  IF _action NOT IN ('archive', 'suspend') AND v_store.status <> 'active' THEN
    RAISE EXCEPTION 'NO_ACTIVE_STORE';
  END IF;

  SELECT * INTO v_before FROM public.marketplace_services WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_before.version <> _expected_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF (_action = 'submit' AND v_before.status NOT IN ('draft','rejected'))
    OR (_action IN ('approve','reject') AND v_before.status <> 'in_review')
    OR (_action = 'suspend' AND v_before.status <> 'approved')
    OR (_action = 'archive' AND v_before.status = 'archived') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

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
    status = CASE _action
      WHEN 'submit' THEN 'in_review'
      WHEN 'archive' THEN 'archived'
      WHEN 'suspend' THEN 'archived'
      WHEN 'approve' THEN 'approved'
      ELSE 'rejected'
    END,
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
      CASE _action
        WHEN 'approve' THEN 'seller.service_approved'
        WHEN 'suspend' THEN 'seller.service_suspended'
        ELSE 'seller.service_rejected'
      END,
      CASE _action
        WHEN 'approve' THEN 'Jasa disetujui dan tayang'
        WHEN 'suspend' THEN 'Jasa diturunkan oleh admin'
        ELSE 'Jasa ditolak moderasi'
      END,
      CASE _action
        WHEN 'approve' THEN 'Jasa "' || v_after.name || '" telah disetujui dan sekarang tayang di katalog.'
        WHEN 'suspend' THEN 'Jasa "' || v_after.name || '" diarsipkan oleh admin. Alasan: ' || btrim(_reason)
        ELSE 'Jasa "' || v_after.name || '" ditolak moderasi. Alasan: ' || btrim(_reason)
      END,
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

CREATE OR REPLACE FUNCTION public.review_product(
  _product_id uuid,
  _decision text,
  _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_p public.digital_products;
  v_owner uuid;
  v_store_status text;
  v_new text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'products.update') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 5 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;

  SELECT * INTO v_p FROM public.digital_products WHERE id = _product_id FOR UPDATE;
  IF v_p.id IS NULL OR v_p.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_p.moderation_status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;

  IF v_p.store_id IS NOT NULL THEN
    SELECT owner_id, status INTO v_owner, v_store_status FROM public.stores WHERE id = v_p.store_id;
    IF v_owner = auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
    IF _decision = 'approve' AND v_store_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'STORE_INACTIVE';
    END IF;
  END IF;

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

  PERFORM public.write_audit_log('product.moderate_' || _decision, 'digital_product', v_p.id,
    to_jsonb(v_p), jsonb_build_object('moderation_status', v_new, 'status',
      CASE WHEN _decision = 'approve' THEN 'published' ELSE 'draft' END), _reason, NULL, NULL);

  RETURN jsonb_build_object('moderation_status', v_new);
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_seller(
  _store_id uuid,
  _decision text,
  _reason text
)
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
  IF v_store.owner_id = auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;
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

CREATE OR REPLACE FUNCTION public.set_seller_suspended(
  _store_id uuid,
  _suspend boolean,
  _reason text
)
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
  IF COALESCE(v_store.is_platform, false) = true THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_store.owner_id = auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN'; END IF;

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

CREATE OR REPLACE FUNCTION public.admin_store_summary(_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_store public.stores;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF NOT public.has_permission(auth.uid(), 'sellers.view') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = _store_id;
  IF v_store.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  SELECT jsonb_build_object(
    'store', jsonb_build_object(
      'id', v_store.id,
      'name', v_store.name,
      'slug', v_store.slug,
      'description', v_store.description,
      'logo_url', v_store.logo_url,
      'status', v_store.status,
      'is_platform', v_store.is_platform,
      'contact_phone', v_store.contact_phone,
      'contact_email', v_store.contact_email,
      'verification_note', v_store.verification_note,
      'suspended_reason', v_store.suspended_reason,
      'reviewed_by', v_store.reviewed_by,
      'reviewed_at', v_store.reviewed_at,
      'created_at', v_store.created_at,
      'owner_id', v_store.owner_id
    ),
    'owner', (
      SELECT jsonb_build_object('id', p.id, 'full_name', p.full_name, 'phone', p.phone)
        FROM public.profiles p WHERE p.id = v_store.owner_id
    ),
    'balance', public.get_store_balance(_store_id),
    'finances', public.get_store_finances(_store_id),
    'rating', (
      SELECT jsonb_build_object(
        'average', COALESCE(ROUND(AVG(rating)::numeric, 2), 0),
        'total', COUNT(*)
      ) FROM public.product_reviews
       WHERE store_id = _store_id AND is_visible = true
    ),
    'products', (
      SELECT jsonb_build_object(
        'total', COUNT(*),
        'published', COUNT(*) FILTER (WHERE status = 'published'),
        'pending', COUNT(*) FILTER (WHERE moderation_status = 'pending'),
        'rejected', COUNT(*) FILTER (WHERE moderation_status = 'rejected'),
        'sold', COALESCE(SUM(sold_count), 0)
      ) FROM public.digital_products
       WHERE store_id = _store_id AND deleted_at IS NULL
    ),
    'orders', (
      SELECT jsonb_build_object(
        'total', COUNT(*),
        'paid', COUNT(*) FILTER (WHERE o.status IN ('paid','completed')),
        'gross', COALESCE(SUM(oi.total) FILTER (WHERE o.status IN ('paid','completed')), 0)
      )
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
       WHERE oi.store_id = _store_id
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.lhie_toggle_mapping(
  _actor_id uuid,
  _product_id uuid,
  _active boolean DEFAULT NULL::boolean,
  _remove boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor uuid := _actor_id;
  v_auto boolean := false;
BEGIN
  IF actor IS NULL OR NOT COALESCE(public.has_permission(actor, 'settings.manage'), false)
    OR NOT COALESCE(public.has_permission(actor, 'payments.verify'), false) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF COALESCE(_remove, false) THEN
    IF EXISTS (
      SELECT 1
        FROM lhie_private.jobs j
        JOIN public.order_items i ON i.id = j.order_item_id
        JOIN public.orders o ON o.id = i.order_id
       WHERE i.product_id = _product_id
         AND j.state <> 'ready'
         AND o.status NOT IN ('cancelled', 'refunded', 'expired')
    ) THEN
      RAISE EXCEPTION 'SUPPLIER_ACTIVE_JOBS_EXIST';
    END IF;
    DELETE FROM lhie_private.product_mapping
     WHERE product_id = _product_id
       AND ownership_kind = 'platform'
    RETURNING auto_created INTO v_auto;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING'; END IF;
    IF COALESCE(v_auto, false) THEN
      UPDATE public.digital_products
        SET status = 'draft', updated_at = now()
        WHERE id = _product_id AND store_id IS NULL;
    END IF;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping_remove',
      'digital_product',
      _product_id,
      jsonb_build_object('drafted', COALESCE(v_auto, false))
    );
    RETURN;
  END IF;

  IF _active IS NOT NULL THEN
    UPDATE lhie_private.product_mapping
      SET active = _active, updated_at = now()
      WHERE product_id = _product_id
        AND ownership_kind = 'platform';
    IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING'; END IF;
    PERFORM lhie_private.audit_admin(
      actor,
      'supplier.lhie.mapping_toggle',
      'digital_product',
      _product_id,
      jsonb_build_object('active', _active)
    );
    RETURN;
  END IF;

  RAISE EXCEPTION 'INVALID_SUPPLIER_MAPPING';
END;
$function$;

-- ----------------------------------------------------------------------------
-- 6. Admin Tasks State Machine & job_expire_topups History Logging
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_admin_task(
  _task_id uuid,
  _action text,
  _assignee uuid DEFAULT NULL::uuid,
  _note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE t public.admin_tasks; v_status text; v_assignee uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF _action NOT IN ('claim','assign','complete','cancel','reopen') THEN RAISE EXCEPTION 'INVALID_DECISION'; END IF;

  SELECT * INTO t FROM public.admin_tasks WHERE id = _task_id FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;

  IF _action = 'assign' THEN
    IF NOT public.has_permission(auth.uid(), 'tasks.assign') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  ELSIF (public.has_permission(auth.uid(), 'tasks.update') OR t.assignee_id = auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  -- State machine validation
  IF _action IN ('claim', 'assign', 'complete', 'cancel') AND t.status NOT IN ('open', 'in_progress', 'blocked') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;
  IF _action = 'reopen' AND t.status NOT IN ('completed', 'cancelled', 'blocked') THEN
    RAISE EXCEPTION 'INVALID_STATE';
  END IF;

  IF _action = 'complete' AND t.task_type = 'assign_operator' AND t.source_type = 'order' AND t.source_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.operator_assignments oa
       WHERE oa.order_id = t.source_id
         AND oa.status NOT IN ('cancelled','rejected')
    ) THEN
      RAISE EXCEPTION 'ASSIGNMENT_REQUIRED';
    END IF;
  END IF;

  v_status := t.status; v_assignee := t.assignee_id;

  IF _action = 'claim' THEN v_status := 'in_progress'; v_assignee := auth.uid();
  ELSIF _action = 'assign' THEN
    IF _assignee IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    v_status := 'in_progress'; v_assignee := _assignee;
  ELSIF _action = 'complete' THEN v_status := 'completed';
  ELSIF _action = 'cancel' THEN v_status := 'cancelled';
  ELSE v_status := 'open'; v_assignee := NULL;
  END IF;

  UPDATE public.admin_tasks
     SET status = v_status,
         assignee_id = v_assignee,
         note = COALESCE(_note, note),
         completed_at = CASE WHEN v_status = 'completed' THEN now() ELSE NULL END
   WHERE id = t.id;

  PERFORM public.write_audit_log('task.' || _action, 'admin_task', t.id, to_jsonb(t),
    jsonb_build_object('status', v_status, 'assignee_id', v_assignee), _note, NULL, NULL);

  RETURN jsonb_build_object('status', v_status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.job_expire_topups()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer := 0;
  v_started timestamptz := now();
BEGIN
  UPDATE public.credit_topups
     SET status = 'expired'
   WHERE status = 'waiting_payment'
     AND proof_submitted_at IS NULL
     AND expires_at IS NOT NULL
     AND expires_at < now();
  GET DIAGNOSTICS v_count = ROW_COUNT;

  INSERT INTO public.scheduled_job_runs (job_name, status, affected_count, detail, started_at, finished_at)
  VALUES ('expire_topups', 'success', v_count, jsonb_build_object('expired', v_count, 'affected', v_count), v_started, now());

  RETURN jsonb_build_object('expired', v_count, 'affected', v_count);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 7. Granular RBAC RLS Alignment (replacing rigid is_admin() policies)
--    Uses (SELECT auth.uid()) per Supabase Postgres RLS best practices.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS categories_admin_all ON public.categories;
DROP POLICY IF EXISTS categories_select_staff ON public.categories;
DROP POLICY IF EXISTS categories_write_staff ON public.categories;
CREATE POLICY categories_select_staff ON public.categories
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'products.view')
    OR public.has_permission((SELECT auth.uid()), 'services.view')
    OR public.has_permission((SELECT auth.uid()), 'categories.manage')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY categories_write_staff ON public.categories
  FOR ALL TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'categories.manage')
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'categories.manage')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS products_select_admin ON public.digital_products;
CREATE POLICY products_select_admin ON public.digital_products
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'products.view')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS products_write_admin ON public.digital_products;
DROP POLICY IF EXISTS products_insert_staff ON public.digital_products;
DROP POLICY IF EXISTS products_update_staff ON public.digital_products;
DROP POLICY IF EXISTS products_delete_staff ON public.digital_products;
CREATE POLICY products_insert_staff ON public.digital_products
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'products.create')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY products_update_staff ON public.digital_products
  FOR UPDATE TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'products.update')
    OR public.has_permission((SELECT auth.uid()), 'products.delete')
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'products.update')
    OR public.has_permission((SELECT auth.uid()), 'products.delete')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY products_delete_staff ON public.digital_products
  FOR DELETE TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'products.delete')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS services_select_admin ON public.services;
CREATE POLICY services_select_admin ON public.services
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.view')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS services_write_admin ON public.services;
DROP POLICY IF EXISTS services_insert_staff ON public.services;
DROP POLICY IF EXISTS services_update_staff ON public.services;
DROP POLICY IF EXISTS services_delete_staff ON public.services;
CREATE POLICY services_insert_staff ON public.services
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'services.create')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY services_update_staff ON public.services
  FOR UPDATE TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY services_delete_staff ON public.services
  FOR DELETE TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS packages_write_admin ON public.service_packages;
DROP POLICY IF EXISTS packages_select_staff ON public.service_packages;
DROP POLICY IF EXISTS packages_write_staff ON public.service_packages;
CREATE POLICY packages_select_staff ON public.service_packages
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.view')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY packages_write_staff ON public.service_packages
  FOR ALL TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.create')
    OR public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'services.create')
    OR public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS addons_write_admin ON public.service_addons;
DROP POLICY IF EXISTS addons_select_staff ON public.service_addons;
DROP POLICY IF EXISTS addons_write_staff ON public.service_addons;
CREATE POLICY addons_select_staff ON public.service_addons
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.view')
    OR public.is_admin((SELECT auth.uid()))
  );
CREATE POLICY addons_write_staff ON public.service_addons
  FOR ALL TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'services.create')
    OR public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'services.create')
    OR public.has_permission((SELECT auth.uid()), 'services.update')
    OR public.has_permission((SELECT auth.uid()), 'services.delete')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS audit_select_admin ON public.audit_logs;
CREATE POLICY audit_select_admin ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'audit_logs.view')
    OR public.has_permission((SELECT auth.uid()), 'notifications.broadcast')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS profiles_select_staff ON public.profiles;
CREATE POLICY profiles_select_staff ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'users.view')
    OR public.has_permission((SELECT auth.uid()), 'orders.view')
    OR public.has_permission((SELECT auth.uid()), 'notifications.broadcast')
    OR public.has_permission((SELECT auth.uid()), 'payouts.view')
    OR public.has_permission((SELECT auth.uid()), 'sellers.view')
    OR public.has_permission((SELECT auth.uid()), 'tasks.view')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS user_roles_select_admin ON public.user_roles;
CREATE POLICY user_roles_select_admin ON public.user_roles
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'users.view')
    OR public.has_permission((SELECT auth.uid()), 'roles.manage')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS settings_select_admin ON public.system_settings;
CREATE POLICY settings_select_admin ON public.system_settings
  FOR SELECT TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.view')
    OR public.has_permission((SELECT auth.uid()), 'settings.website.view')
    OR public.has_permission((SELECT auth.uid()), 'settings.manage')
    OR public.is_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS settings_write_admin ON public.system_settings;
CREATE POLICY settings_write_admin ON public.system_settings
  FOR ALL TO authenticated
  USING (
    public.has_permission((SELECT auth.uid()), 'settings.manage')
    OR public.is_super_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'settings.manage')
    OR public.is_super_admin((SELECT auth.uid()))
  );
