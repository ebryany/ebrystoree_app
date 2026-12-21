-- ============================================================================
-- NATAGAMESTORE — Saldo Member Terisolasi, Top-Up QRIS Otomatis, Checkout Saldo,
-- Auto-Refund Digiflazz Gagal & Kontrol Saldo Admin NataGamestore
--
-- Prinsip Keamanan & Integritas Finansial (OWASP Top 10 2025/2026):
-- 1. 100% terisolasi dari Ebrystore (`credit_ledger`, `credit_topups`, `orders`).
-- 2. Fail-closed RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`) & `REVOKE ALL`
--    dari `PUBLIC, anon, authenticated` pada seluruh tabel & RPC `nata_*`.
-- 3. Anti-double-spend, anti-double-refund & anti-saldo-negatif melalui:
--    - `CHECK (balance_idr >= 0)` & `CHECK (balance_after_idr = balance_before_idr + amount_idr)`
--    - Partial UNIQUE index per `(order_id)` untuk debit/refund dan `(topup_id)` untuk top-up
--    - Penguncian baris atomik `FOR UPDATE` dengan urutan kunci konsisten (`orders`/`topups` -> `members`)
--    - Semua fungsi RPC memakai `SECURITY DEFINER SET search_path = ''`.
-- 4. Anti-kolisi & anti-replay mutasi lintas Order QRIS + Top-Up Saldo QRIS
--    pada akun ShopeePay teman (port 3046) memakai advisory lock bersama.
-- ============================================================================

-- 1. Tambah kolom saldo pada `nata_members` & tautan `member_id` pada `nata_orders`
ALTER TABLE public.nata_members
  ADD COLUMN IF NOT EXISTS balance_idr bigint NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'nata_members_balance_non_negative_chk'
       AND conrelid = 'public.nata_members'::regclass
  ) THEN
    ALTER TABLE public.nata_members
      ADD CONSTRAINT nata_members_balance_non_negative_chk
      CHECK (balance_idr >= 0);
  END IF;
END $$;

ALTER TABLE public.nata_orders
  ADD COLUMN IF NOT EXISTS member_id uuid REFERENCES public.nata_members(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_nata_orders_member_id
  ON public.nata_orders (member_id, created_at DESC)
  WHERE member_id IS NOT NULL;

-- Perluas metode refund pada `nata_refunds` bila tabel sudah ada
DO $$
BEGIN
  IF to_regclass('public.nata_refunds') IS NOT NULL THEN
    ALTER TABLE public.nata_refunds DROP CONSTRAINT IF EXISTS nata_refunds_method_check;
    ALTER TABLE public.nata_refunds
      ADD CONSTRAINT nata_refunds_method_check
      CHECK (method IN ('transfer_bank', 'ewallet', 'qris_manual', 'poin_member', 'saldo_member'));
  END IF;
END $$;

-- 2. Tabel Top-Up Saldo Member via QRIS NataGamestore (Sidecar Port 3046)
CREATE TABLE IF NOT EXISTS public.nata_member_topups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topup_number text UNIQUE NOT NULL CHECK (topup_number ~ '^NTUP-[0-9A-Z-]+$'),
  idempotency_key text UNIQUE NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 80),
  member_id uuid NOT NULL REFERENCES public.nata_members(id) ON DELETE RESTRICT,
  base_amount_idr bigint NOT NULL CHECK (base_amount_idr >= 5000 AND base_amount_idr <= 5000000),
  unique_code integer NOT NULL DEFAULT 0 CHECK (unique_code >= 0 AND unique_code <= 999),
  payable_amount_idr bigint NOT NULL CHECK (payable_amount_idr = base_amount_idr + unique_code),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'cancelled')),
  qr_payload text,
  mutation_id text,
  payment_issuer text,
  client_ip text,
  paid_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT nata_member_topups_expiry_after_create CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_member_topups_active_amount
  ON public.nata_member_topups (payable_amount_idr)
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_member_topups_mutation_id
  ON public.nata_member_topups (mutation_id)
  WHERE mutation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_nata_member_topups_member
  ON public.nata_member_topups (member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nata_member_topups_pending_scan
  ON public.nata_member_topups (status, updated_at ASC)
  WHERE status = 'pending';

-- 3. Buku Besar Mutasi Dompet Member (Immutable Audit Ledger)
CREATE TABLE IF NOT EXISTS public.nata_member_wallet_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.nata_members(id) ON DELETE RESTRICT,
  entry_type text NOT NULL CHECK (
    entry_type IN ('topup_qris', 'order_debit', 'order_refund', 'admin_credit', 'admin_debit')
  ),
  amount_idr bigint NOT NULL CHECK (amount_idr <> 0),
  balance_before_idr bigint NOT NULL CHECK (balance_before_idr >= 0),
  balance_after_idr bigint NOT NULL CHECK (
    balance_after_idr >= 0 AND balance_after_idr = balance_before_idr + amount_idr
  ),
  idempotency_key text UNIQUE NOT NULL CHECK (char_length(idempotency_key) BETWEEN 6 AND 120),
  order_id uuid REFERENCES public.nata_orders(id) ON DELETE SET NULL,
  topup_id uuid REFERENCES public.nata_member_topups(id) ON DELETE SET NULL,
  admin_id uuid REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_wallet_ledger_member_created
  ON public.nata_member_wallet_ledger (member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nata_wallet_ledger_created
  ON public.nata_member_wallet_ledger (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_wallet_ledger_order_debit_once
  ON public.nata_member_wallet_ledger (order_id)
  WHERE entry_type = 'order_debit' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_wallet_ledger_order_refund_once
  ON public.nata_member_wallet_ledger (order_id)
  WHERE entry_type = 'order_refund' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_nata_wallet_ledger_topup_credit_once
  ON public.nata_member_wallet_ledger (topup_id)
  WHERE entry_type = 'topup_qris' AND topup_id IS NOT NULL;

-- 4. RLS & Least Privilege (Fail-Closed: 100% service_role ONLY)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['nata_member_topups', 'nata_member_wallet_ledger'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', tbl);
  END LOOP;
END $$;

-- ============================================================================
-- RPC 1 (Upgrade): Alokasi Kode Unik QRIS Order — Anti-Kolisi Lintas Order & Top-Up
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_allocate_qris_reservation(
  _order_id uuid,
  _base_amount bigint,
  _max_amount bigint DEFAULT 500000,
  _ttl_seconds integer DEFAULT 900
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_ttl integer := LEAST(GREATEST(COALESCE(_ttl_seconds, 900), 180), 3600);
  v_max bigint := LEAST(GREATEST(COALESCE(_max_amount, 500000), 10000), 10000000);
  v_expires timestamptz := v_now + make_interval(secs => v_ttl);
  v_code integer;
  v_row public.nata_qris_reservations%ROWTYPE;
BEGIN
  IF _order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_ORDER';
  END IF;
  IF _base_amount IS NULL OR _base_amount < 500 THEN
    RAISE EXCEPTION 'AMOUNT_TOO_SMALL';
  END IF;
  IF _base_amount > v_max THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_CAP';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nata_qris_mut_alloc:v1'));

  UPDATE public.nata_qris_reservations
     SET status = 'expired'
   WHERE status = 'pending'
     AND expires_at <= v_now;

  UPDATE public.nata_member_topups
     SET status = 'expired',
         updated_at = v_now
   WHERE status = 'pending'
     AND expires_at <= v_now;

  UPDATE public.nata_qris_reservations
     SET status = 'cancelled'
   WHERE order_id = _order_id
     AND status = 'pending';

  SELECT gs.c
    INTO v_code
    FROM generate_series(1, 999) AS gs(c)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.nata_qris_reservations r
      WHERE r.status = 'pending'
        AND r.payable_amount = (_base_amount + gs.c)
   )
     AND NOT EXISTS (
     SELECT 1
       FROM public.nata_member_topups t
      WHERE t.status = 'pending'
        AND t.payable_amount_idr = (_base_amount + gs.c)
   )
   ORDER BY random()
   LIMIT 1;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'UNIQUE_CODE_POOL_EXHAUSTED';
  END IF;

  INSERT INTO public.nata_qris_reservations (
    order_id, base_amount, unique_code, payable_amount, status, created_at, expires_at
  )
  VALUES (
    _order_id, _base_amount, v_code, _base_amount + v_code, 'pending', v_now, v_expires
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'order_id', v_row.order_id,
    'base_amount', v_row.base_amount,
    'unique_code', v_row.unique_code,
    'payable_amount', v_row.payable_amount,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_allocate_qris_reservation(uuid, bigint, bigint, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_allocate_qris_reservation(uuid, bigint, bigint, integer)
  TO service_role;

-- ============================================================================
-- RPC 2 (Upgrade): Klaim Mutasi Order QRIS — Tolak Mutation ID yang Sudah Dipakai Top-Up
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_claim_qris_payment(
  _reservation_id uuid,
  _mutation_id text,
  _paid_payable_amount bigint,
  _issuer text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_res public.nata_qris_reservations%ROWTYPE;
  v_ord public.nata_orders%ROWTYPE;
  v_clean_mut text := NULLIF(btrim(_mutation_id), '');
  v_clean_issuer text := NULLIF(left(btrim(COALESCE(_issuer, '')), 80), '');
BEGIN
  IF _reservation_id IS NULL OR v_clean_mut IS NULL THEN
    RAISE EXCEPTION 'INVALID_CLAIM_INPUT';
  END IF;

  SELECT *
    INTO v_res
    FROM public.nata_qris_reservations
   WHERE id = _reservation_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESERVATION_NOT_FOUND';
  END IF;

  IF v_res.payable_amount <> _paid_payable_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  SELECT *
    INTO v_ord
    FROM public.nata_orders
   WHERE id = v_res.order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF v_res.status = 'settled' THEN
    IF v_res.mutation_id = v_clean_mut THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_paid', true,
        'order_id', v_ord.id,
        'invoice_number', v_ord.invoice_number,
        'payable_amount', v_res.payable_amount
      );
    END IF;
    RAISE EXCEPTION 'RESERVATION_ALREADY_CLAIMED_DIFFERENT_MUTATION';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.nata_qris_reservations
     WHERE mutation_id = v_clean_mut
       AND id <> v_res.id
  ) OR EXISTS (
    SELECT 1
      FROM public.nata_member_topups
     WHERE mutation_id = v_clean_mut
  ) THEN
    RAISE EXCEPTION 'MUTATION_ALREADY_USED';
  END IF;

  UPDATE public.nata_qris_reservations
     SET status = 'settled',
         mutation_id = v_clean_mut,
         issuer = COALESCE(v_clean_issuer, issuer),
         matched_at = now()
   WHERE id = v_res.id;

  UPDATE public.nata_orders
     SET payment_status = 'paid',
         paid_at = COALESCE(paid_at, now()),
         payment_mutation_id = v_clean_mut,
         payment_issuer = COALESCE(v_clean_issuer, payment_issuer),
         updated_at = now()
   WHERE id = v_ord.id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_paid', (v_ord.payment_status = 'paid'),
    'order_id', v_ord.id,
    'invoice_number', v_ord.invoice_number,
    'payable_amount', v_res.payable_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_claim_qris_payment(uuid, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_qris_payment(uuid, text, bigint, text)
  TO service_role;

-- ============================================================================
-- RPC 3: Alokasi Kode Unik & Buat Tagihan Top-Up Saldo Member via QRIS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_allocate_member_topup_qris(
  _member_id uuid,
  _topup_number text,
  _idempotency_key text,
  _base_amount bigint,
  _max_amount bigint DEFAULT 500000,
  _ttl_seconds integer DEFAULT 900,
  _client_ip text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_ttl integer := LEAST(GREATEST(COALESCE(_ttl_seconds, 900), 180), 3600);
  v_max bigint := LEAST(GREATEST(COALESCE(_max_amount, 500000), 10000), 5000000);
  v_expires timestamptz := v_now + make_interval(secs => v_ttl);
  v_member public.nata_members%ROWTYPE;
  v_existing public.nata_member_topups%ROWTYPE;
  v_code integer;
  v_row public.nata_member_topups%ROWTYPE;
BEGIN
  IF _member_id IS NULL OR NULLIF(btrim(COALESCE(_idempotency_key, '')), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_TOPUP_INPUT';
  END IF;
  IF _base_amount IS NULL OR _base_amount < 5000 THEN
    RAISE EXCEPTION 'TOPUP_AMOUNT_TOO_SMALL';
  END IF;
  IF _base_amount > v_max THEN
    RAISE EXCEPTION 'TOPUP_AMOUNT_EXCEEDS_CAP';
  END IF;

  SELECT *
    INTO v_member
    FROM public.nata_members
   WHERE id = _member_id
     FOR UPDATE;

  IF NOT FOUND OR NOT v_member.is_active THEN
    RAISE EXCEPTION 'MEMBER_INACTIVE';
  END IF;

  SELECT *
    INTO v_existing
    FROM public.nata_member_topups
   WHERE idempotency_key = _idempotency_key;

  IF FOUND THEN
    IF v_existing.member_id <> _member_id THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'topup_number', v_existing.topup_number,
      'base_amount_idr', v_existing.base_amount_idr,
      'unique_code', v_existing.unique_code,
      'payable_amount_idr', v_existing.payable_amount_idr,
      'status', v_existing.status,
      'qr_payload', v_existing.qr_payload,
      'created_at', v_existing.created_at,
      'expires_at', v_existing.expires_at,
      'reused', true
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nata_qris_mut_alloc:v1'));

  UPDATE public.nata_qris_reservations
     SET status = 'expired'
   WHERE status = 'pending'
     AND expires_at <= v_now;

  UPDATE public.nata_member_topups
     SET status = 'expired',
         updated_at = v_now
   WHERE status = 'pending'
     AND expires_at <= v_now;

  -- Batalkan top-up pending lama milik member yang sama agar tidak menumpuk kode unik
  UPDATE public.nata_member_topups
     SET status = 'cancelled',
         updated_at = v_now
   WHERE member_id = _member_id
     AND status = 'pending';

  SELECT gs.c
    INTO v_code
    FROM generate_series(1, 999) AS gs(c)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.nata_qris_reservations r
      WHERE r.status = 'pending'
        AND r.payable_amount = (_base_amount + gs.c)
   )
     AND NOT EXISTS (
     SELECT 1
       FROM public.nata_member_topups t
      WHERE t.status = 'pending'
        AND t.payable_amount_idr = (_base_amount + gs.c)
   )
   ORDER BY random()
   LIMIT 1;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'UNIQUE_CODE_POOL_EXHAUSTED';
  END IF;

  INSERT INTO public.nata_member_topups (
    topup_number,
    idempotency_key,
    member_id,
    base_amount_idr,
    unique_code,
    payable_amount_idr,
    status,
    client_ip,
    created_at,
    updated_at,
    expires_at
  )
  VALUES (
    _topup_number,
    _idempotency_key,
    _member_id,
    _base_amount,
    v_code,
    _base_amount + v_code,
    'pending',
    NULLIF(left(btrim(COALESCE(_client_ip, '')), 64), ''),
    v_now,
    v_now,
    v_expires
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'topup_number', v_row.topup_number,
    'base_amount_idr', v_row.base_amount_idr,
    'unique_code', v_row.unique_code,
    'payable_amount_idr', v_row.payable_amount_idr,
    'status', v_row.status,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'reused', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_allocate_member_topup_qris(uuid, text, text, bigint, bigint, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_allocate_member_topup_qris(uuid, text, text, bigint, bigint, integer, text)
  TO service_role;

-- ============================================================================
-- RPC 4: Klaim Mutasi Top-Up Saldo Member QRIS & Kredit Saldo Secara Atomik
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_claim_member_topup_qris(
  _topup_id uuid,
  _mutation_id text,
  _paid_payable_amount bigint,
  _issuer text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_topup public.nata_member_topups%ROWTYPE;
  v_member public.nata_members%ROWTYPE;
  v_clean_mut text := NULLIF(btrim(_mutation_id), '');
  v_clean_issuer text := NULLIF(left(btrim(COALESCE(_issuer, '')), 80), '');
  v_before bigint;
  v_after bigint;
BEGIN
  IF _topup_id IS NULL OR v_clean_mut IS NULL THEN
    RAISE EXCEPTION 'INVALID_CLAIM_INPUT';
  END IF;

  SELECT *
    INTO v_topup
    FROM public.nata_member_topups
   WHERE id = _topup_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TOPUP_NOT_FOUND';
  END IF;

  IF v_topup.payable_amount_idr <> _paid_payable_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  SELECT *
    INTO v_member
    FROM public.nata_members
   WHERE id = v_topup.member_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND';
  END IF;

  IF v_topup.status = 'paid' THEN
    IF v_topup.mutation_id = v_clean_mut THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_paid', true,
        'topup_id', v_topup.id,
        'topup_number', v_topup.topup_number,
        'credited_idr', v_topup.base_amount_idr,
        'balance_after_idr', v_member.balance_idr
      );
    END IF;
    RAISE EXCEPTION 'TOPUP_ALREADY_CLAIMED_DIFFERENT_MUTATION';
  END IF;

  IF v_topup.status <> 'pending' THEN
    RAISE EXCEPTION 'TOPUP_NOT_PENDING';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.nata_member_topups
     WHERE mutation_id = v_clean_mut
       AND id <> v_topup.id
  ) OR EXISTS (
    SELECT 1
      FROM public.nata_qris_reservations
     WHERE mutation_id = v_clean_mut
  ) THEN
    RAISE EXCEPTION 'MUTATION_ALREADY_USED';
  END IF;

  v_before := v_member.balance_idr;
  -- Hanya kreditkan `base_amount_idr` (bukan kode unik +Rp1..999)
  v_after := v_before + v_topup.base_amount_idr;

  UPDATE public.nata_member_topups
     SET status = 'paid',
         mutation_id = v_clean_mut,
         payment_issuer = COALESCE(v_clean_issuer, payment_issuer),
         paid_at = COALESCE(paid_at, now()),
         updated_at = now()
   WHERE id = v_topup.id;

  UPDATE public.nata_members
     SET balance_idr = v_after,
         updated_at = now()
   WHERE id = v_member.id;

  INSERT INTO public.nata_member_wallet_ledger (
    member_id,
    entry_type,
    amount_idr,
    balance_before_idr,
    balance_after_idr,
    idempotency_key,
    topup_id,
    note
  )
  VALUES (
    v_member.id,
    'topup_qris',
    v_topup.base_amount_idr,
    v_before,
    v_after,
    'topup_qris:' || v_topup.id::text,
    v_topup.id,
    'Isi saldo otomatis QRIS (' || v_topup.topup_number || ')'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'already_paid', false,
    'topup_id', v_topup.id,
    'topup_number', v_topup.topup_number,
    'credited_idr', v_topup.base_amount_idr,
    'balance_after_idr', v_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_claim_member_topup_qris(uuid, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_member_topup_qris(uuid, text, bigint, text)
  TO service_role;

-- ============================================================================
-- RPC 5: Bayar Order Langsung Menggunakan Saldo Member Secara Atomik (FOR UPDATE)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_pay_order_with_balance(
  _order_id uuid,
  _member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord public.nata_orders%ROWTYPE;
  v_member public.nata_members%ROWTYPE;
  v_before bigint;
  v_after bigint;
BEGIN
  IF _order_id IS NULL OR _member_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', 'Parameter pembayaran tidak valid.');
  END IF;

  -- Urutan kunci konsisten: `nata_orders` dulu, lalu `nata_members`
  SELECT *
    INTO v_ord
    FROM public.nata_orders
   WHERE id = _order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND', 'error', 'Pesanan tidak ditemukan.');
  END IF;

  SELECT *
    INTO v_member
    FROM public.nata_members
   WHERE id = _member_id
     FOR UPDATE;

  IF NOT FOUND OR NOT v_member.is_active THEN
    RETURN jsonb_build_object('ok', false, 'code', 'MEMBER_INACTIVE', 'error', 'Akun member tidak aktif.');
  END IF;

  IF v_ord.payment_provider <> 'nata_member_balance' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WRONG_PROVIDER', 'error', 'Pesanan ini tidak menggunakan metode Saldo.');
  END IF;

  IF v_ord.member_id IS NOT NULL AND v_ord.member_id <> _member_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ORDER_OWNER', 'error', 'Pesanan ini milik akun lain.');
  END IF;

  IF v_ord.payment_status = 'paid' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_paid', true,
      'order_id', v_ord.id,
      'invoice_number', v_ord.invoice_number,
      'debited_idr', v_ord.payable_amount_idr,
      'balance_after_idr', v_member.balance_idr
    );
  END IF;

  IF v_ord.payment_status <> 'waiting_payment' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_PAYABLE', 'error', 'Status pesanan tidak dapat dibayar lagi.');
  END IF;

  IF v_ord.payable_amount_idr <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'error', 'Nominal pesanan tidak valid.');
  END IF;

  v_before := v_member.balance_idr;
  IF v_before < v_ord.payable_amount_idr THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INSUFFICIENT_BALANCE',
      'available_balance_idr', v_before,
      'required_idr', v_ord.payable_amount_idr,
      'error', 'Saldo member tidak mencukupi untuk transaksi ini.'
    );
  END IF;

  v_after := v_before - v_ord.payable_amount_idr;

  UPDATE public.nata_members
     SET balance_idr = v_after,
         updated_at = now()
   WHERE id = v_member.id;

  INSERT INTO public.nata_member_wallet_ledger (
    member_id,
    entry_type,
    amount_idr,
    balance_before_idr,
    balance_after_idr,
    idempotency_key,
    order_id,
    note
  )
  VALUES (
    v_member.id,
    'order_debit',
    -v_ord.payable_amount_idr,
    v_before,
    v_after,
    'order_debit:' || v_ord.id::text,
    v_ord.id,
    'Pembayaran ' || v_ord.product_name || ' (' || v_ord.invoice_number || ')'
  );

  UPDATE public.nata_orders
     SET member_id = v_member.id,
         payment_status = 'paid',
         paid_at = COALESCE(paid_at, now()),
         payment_issuer = 'Saldo Member NataGamestore',
         updated_at = now()
   WHERE id = v_ord.id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_paid', false,
    'order_id', v_ord.id,
    'invoice_number', v_ord.invoice_number,
    'debited_idr', v_ord.payable_amount_idr,
    'balance_after_idr', v_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_pay_order_with_balance(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_pay_order_with_balance(uuid, uuid)
  TO service_role;

-- ============================================================================
-- RPC 6: Auto-Refund Idempoten ke Saldo Member Saat Digiflazz Gagal Permanen
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_refund_order_to_member_balance(
  _order_id uuid,
  _reason text DEFAULT 'Pengembalian otomatis karena transaksi provider gagal'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord public.nata_orders%ROWTYPE;
  v_member public.nata_members%ROWTYPE;
  v_before bigint;
  v_after bigint;
  v_note text := left(btrim(COALESCE(NULLIF(_reason, ''), 'Pengembalian otomatis karena transaksi provider gagal')), 260);
BEGIN
  IF _order_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'INVALID_ORDER_ID');
  END IF;

  SELECT *
    INTO v_ord
    FROM public.nata_orders
   WHERE id = _order_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'ORDER_NOT_FOUND');
  END IF;

  IF v_ord.payment_provider <> 'nata_member_balance'
     OR v_ord.payment_status <> 'paid'
     OR v_ord.member_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_ELIGIBLE_FOR_BALANCE_REFUND');
  END IF;

  IF v_ord.fulfillment_status NOT IN ('failed', 'refunded') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'ORDER_NOT_FAILED');
  END IF;

  SELECT *
    INTO v_member
    FROM public.nata_members
   WHERE id = v_ord.member_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'MEMBER_NOT_FOUND');
  END IF;

  -- Idempoten: jika sudah pernah direfund ke ledger, jangan pernah kredit dua kali
  IF EXISTS (
    SELECT 1
      FROM public.nata_member_wallet_ledger
     WHERE order_id = v_ord.id
       AND entry_type = 'order_refund'
  ) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_refunded', true,
      'order_id', v_ord.id,
      'refunded_idr', v_ord.payable_amount_idr,
      'balance_after_idr', v_member.balance_idr
    );
  END IF;

  -- Pastikan benar-benar pernah terdebit sebelumnya
  IF NOT EXISTS (
    SELECT 1
      FROM public.nata_member_wallet_ledger
     WHERE order_id = v_ord.id
       AND entry_type = 'order_debit'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'DEBIT_NOT_FOUND');
  END IF;

  v_before := v_member.balance_idr;
  v_after := v_before + v_ord.payable_amount_idr;

  UPDATE public.nata_members
     SET balance_idr = v_after,
         updated_at = now()
   WHERE id = v_member.id;

  INSERT INTO public.nata_member_wallet_ledger (
    member_id,
    entry_type,
    amount_idr,
    balance_before_idr,
    balance_after_idr,
    idempotency_key,
    order_id,
    note
  )
  VALUES (
    v_member.id,
    'order_refund',
    v_ord.payable_amount_idr,
    v_before,
    v_after,
    'order_refund:' || v_ord.id::text,
    v_ord.id,
    v_note || ' (' || v_ord.invoice_number || ')'
  );

  UPDATE public.nata_orders
     SET fulfillment_status = 'refunded',
         admin_note = COALESCE(NULLIF(admin_note, ''), 'Auto-refund penuh ke Saldo Member: ' || v_note),
         updated_at = now()
   WHERE id = v_ord.id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_refunded', false,
    'order_id', v_ord.id,
    'refunded_idr', v_ord.payable_amount_idr,
    'balance_after_idr', v_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_refund_order_to_member_balance(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_refund_order_to_member_balance(uuid, text)
  TO service_role;

-- ============================================================================
-- RPC 7: Penyesuaian Saldo Member oleh Admin NataGamestore (Atomik & Teraudit)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.nata_admin_adjust_member_balance(
  _member_id uuid,
  _delta_idr bigint,
  _reason text,
  _admin_id uuid,
  _idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.nata_members%ROWTYPE;
  v_existing public.nata_member_wallet_ledger%ROWTYPE;
  v_before bigint;
  v_after bigint;
  v_clean_reason text := left(btrim(COALESCE(_reason, '')), 260);
  v_clean_idem text := btrim(COALESCE(_idempotency_key, ''));
BEGIN
  IF _member_id IS NULL OR _delta_idr IS NULL OR _delta_idr = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Nominal penyesuaian saldo tidak boleh nol.');
  END IF;
  IF abs(_delta_idr) > 100000000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Nominal penyesuaian melebihi batas aman Rp100.000.000 per aksi.');
  END IF;
  IF char_length(v_clean_reason) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Alasan penyesuaian saldo minimal 3 karakter.');
  END IF;
  IF char_length(v_clean_idem) < 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kunci idempotensi wajib diisi.');
  END IF;

  SELECT *
    INTO v_existing
    FROM public.nata_member_wallet_ledger
   WHERE idempotency_key = v_clean_idem;

  IF FOUND THEN
    IF v_existing.member_id <> _member_id THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Kunci idempotensi sudah dipakai untuk member lain.');
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'reused', true,
      'member_id', v_existing.member_id,
      'balance_before_idr', v_existing.balance_before_idr,
      'balance_after_idr', v_existing.balance_after_idr,
      'delta_idr', v_existing.amount_idr
    );
  END IF;

  SELECT *
    INTO v_member
    FROM public.nata_members
   WHERE id = _member_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Akun member tidak ditemukan.');
  END IF;

  v_before := v_member.balance_idr;
  v_after := v_before + _delta_idr;

  IF v_after < 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Saldo member tidak boleh negatif. Sisa saldo saat ini Rp' || to_char(v_before, 'FM999,999,999') || '.'
    );
  END IF;

  UPDATE public.nata_members
     SET balance_idr = v_after,
         updated_at = now()
   WHERE id = v_member.id;

  INSERT INTO public.nata_member_wallet_ledger (
    member_id,
    entry_type,
    amount_idr,
    balance_before_idr,
    balance_after_idr,
    idempotency_key,
    admin_id,
    note
  )
  VALUES (
    v_member.id,
    CASE WHEN _delta_idr > 0 THEN 'admin_credit' ELSE 'admin_debit' END,
    _delta_idr,
    v_before,
    v_after,
    v_clean_idem,
    _admin_id,
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'ok', true,
    'reused', false,
    'member_id', v_member.id,
    'balance_before_idr', v_before,
    'balance_after_idr', v_after,
    'delta_idr', _delta_idr
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nata_admin_adjust_member_balance(uuid, bigint, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_admin_adjust_member_balance(uuid, bigint, text, uuid, text)
  TO service_role;
