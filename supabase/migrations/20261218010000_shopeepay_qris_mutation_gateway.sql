-- ============================================================================
-- ShopeePay QRIS Mutasi (0% MDR UMI <= Rp500.000) — Additive Hardening Migration
-- 1. Tabel `public.qris_mutation_reservations` (RLS + service_role only)
--    - Anti-kolisi nominal aktif lintas order & top-up:
--      UNIQUE (provider, payable_amount) WHERE status = 'pending'
--    - Idempotensi mutasi global lintas order & top-up:
--      UNIQUE (provider, mutation_id) WHERE mutation_id IS NOT NULL
-- 2. Tiga RPC atomik (`service_role` only, SECURITY DEFINER, fixed search_path):
--    - allocate_qris_mutation_reservation
--    - claim_qris_mutation_reservation
--    - cancel_qris_mutation_reservation
-- 3. Registrasi `'shopeepay_qris'` di `public.gateway_fee_profiles` (0% MDR UMI)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.qris_mutation_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('shopeepay_qris')),
  target_type text NOT NULL CHECK (target_type IN ('order_payment', 'credit_topup')),
  target_id uuid NOT NULL,
  base_amount bigint NOT NULL CHECK (base_amount > 0),
  unique_code integer NOT NULL CHECK (unique_code >= 1 AND unique_code <= 999),
  payable_amount bigint NOT NULL CHECK (payable_amount = base_amount + unique_code),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'expired', 'cancelled')),
  mutation_id text,
  issuer text,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT qris_mut_res_expiry_after_create CHECK (expires_at > created_at)
);

-- Anti-kolisi keras: mustahil ada 2 tagihan pending dengan payable_amount identik pada provider yang sama
CREATE UNIQUE INDEX IF NOT EXISTS idx_qris_mut_res_active_amount
  ON public.qris_mutation_reservations (provider, payable_amount)
  WHERE status = 'pending';

-- Idempotensi global lintas payments + credit_topups: 1 mutation_id hanya bisa dipakai tepat 1x
CREATE UNIQUE INDEX IF NOT EXISTS idx_qris_mut_res_mutation_id
  ON public.qris_mutation_reservations (provider, mutation_id)
  WHERE mutation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_qris_mut_res_target
  ON public.qris_mutation_reservations (provider, target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_qris_mut_res_pending_exp
  ON public.qris_mutation_reservations (provider, expires_at)
  WHERE status = 'pending';

ALTER TABLE public.qris_mutation_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.qris_mutation_reservations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.qris_mutation_reservations TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 1: Alokasi atomik kode unik +Rp1..999 anti-kolisi dengan batas nominal
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.allocate_qris_mutation_reservation(
  _provider text,
  _target_type text,
  _target_id uuid,
  _base_amount bigint,
  _max_amount bigint DEFAULT 500000,
  _ttl_seconds integer DEFAULT 900
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := now();
  v_ttl integer := LEAST(GREATEST(COALESCE(_ttl_seconds, 900), 180), 3600);
  v_max bigint := LEAST(GREATEST(COALESCE(_max_amount, 500000), 10000), 10000000);
  v_expires timestamptz := v_now + make_interval(secs => v_ttl);
  v_code integer;
  v_row public.qris_mutation_reservations%ROWTYPE;
BEGIN
  IF _provider IS DISTINCT FROM 'shopeepay_qris' THEN
    RAISE EXCEPTION 'INVALID_PROVIDER';
  END IF;
  IF _target_type NOT IN ('order_payment', 'credit_topup') OR _target_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET';
  END IF;
  IF _base_amount IS NULL OR _base_amount < 500 THEN
    RAISE EXCEPTION 'AMOUNT_TOO_SMALL';
  END IF;
  IF _base_amount > v_max THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_CAP';
  END IF;

  -- Kunci transaksi per provider agar alokasi payable_amount bebas race condition
  PERFORM pg_advisory_xact_lock(hashtext('qris_mut_alloc:' || _provider));

  -- 1. Kedaluwarsakan reservasi pending yang sudah lewat batas waktu
  UPDATE public.qris_mutation_reservations
     SET status = 'expired'
   WHERE provider = _provider
     AND status = 'pending'
     AND expires_at <= v_now;

  -- 2. Batalkan reservasi pending lama untuk target yang sama (agar refresh tidak membocorkan slot)
  UPDATE public.qris_mutation_reservations
     SET status = 'cancelled'
   WHERE provider = _provider
     AND target_type = _target_type
     AND target_id = _target_id
     AND status = 'pending';

  -- 3. Pilih kode unik acak 1..999 yang payable_amount-nya belum dipakai reservasi pending lain
  SELECT c
    INTO v_code
    FROM generate_series(1, 999) AS gs(c)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.qris_mutation_reservations r
      WHERE r.provider = _provider
        AND r.status = 'pending'
        AND r.payable_amount = (_base_amount + gs.c)
   )
   ORDER BY random()
   LIMIT 1;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'UNIQUE_CODE_POOL_EXHAUSTED';
  END IF;

  INSERT INTO public.qris_mutation_reservations (
    provider,
    target_type,
    target_id,
    base_amount,
    unique_code,
    payable_amount,
    status,
    created_at,
    expires_at
  )
  VALUES (
    _provider,
    _target_type,
    _target_id,
    _base_amount,
    v_code,
    _base_amount + v_code,
    'pending',
    v_now,
    v_expires
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'provider', v_row.provider,
    'target_type', v_row.target_type,
    'target_id', v_row.target_id,
    'base_amount', v_row.base_amount,
    'unique_code', v_row.unique_code,
    'payable_amount', v_row.payable_amount,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_qris_mutation_reservation(text, text, uuid, bigint, bigint, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_qris_mutation_reservation(text, text, uuid, bigint, bigint, integer)
  TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 2: Klaim atomik mutasi masuk (enforce unique mutation_id + exact amount)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_qris_mutation_reservation(
  _reservation_id uuid,
  _provider text,
  _mutation_id text,
  _paid_payable_amount bigint,
  _issuer text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.qris_mutation_reservations%ROWTYPE;
  v_clean_mut text := NULLIF(BTRIM(_mutation_id), '');
  v_clean_issuer text := NULLIF(LEFT(BTRIM(COALESCE(_issuer, '')), 80), '');
BEGIN
  IF _reservation_id IS NULL OR _provider IS DISTINCT FROM 'shopeepay_qris' OR v_clean_mut IS NULL THEN
    RAISE EXCEPTION 'INVALID_CLAIM_INPUT';
  END IF;

  SELECT *
    INTO v_row
    FROM public.qris_mutation_reservations
   WHERE id = _reservation_id
     AND provider = _provider
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RESERVATION_NOT_FOUND';
  END IF;

  IF v_row.payable_amount <> _paid_payable_amount THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH';
  END IF;

  -- Idempoten bila mutasi yang sama sudah mengklaim reservasi ini sebelumnya
  IF v_row.status = 'settled' THEN
    IF v_row.mutation_id = v_clean_mut THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_claimed', true,
        'reservation_id', v_row.id,
        'base_amount', v_row.base_amount,
        'unique_code', v_row.unique_code,
        'payable_amount', v_row.payable_amount,
        'mutation_id', v_row.mutation_id
      );
    END IF;
    RAISE EXCEPTION 'RESERVATION_ALREADY_CLAIMED_DIFFERENT_MUTATION';
  END IF;

  -- Tolak bila mutation_id sudah pernah melunasi reservasi lain (order maupun top-up)
  IF EXISTS (
    SELECT 1
      FROM public.qris_mutation_reservations
     WHERE provider = _provider
       AND mutation_id = v_clean_mut
       AND id <> v_row.id
  ) THEN
    RAISE EXCEPTION 'MUTATION_ALREADY_USED';
  END IF;

  -- Izinkan klaim untuk status pending maupun baru saja expired (late payment akan masuk rekonsiliasi)
  UPDATE public.qris_mutation_reservations
     SET status = 'settled',
         mutation_id = v_clean_mut,
         issuer = COALESCE(v_clean_issuer, issuer),
         matched_at = now()
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'ok', true,
    'already_claimed', false,
    'reservation_id', v_row.id,
    'base_amount', v_row.base_amount,
    'unique_code', v_row.unique_code,
    'payable_amount', v_row.payable_amount,
    'mutation_id', v_clean_mut
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_qris_mutation_reservation(uuid, text, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_qris_mutation_reservation(uuid, text, text, bigint, text)
  TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 3: Lepas reservasi pending saat pembeli pindah metode / batal
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_qris_mutation_reservation(
  _provider text,
  _target_type text,
  _target_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF _provider IS DISTINCT FROM 'shopeepay_qris' OR _target_id IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.qris_mutation_reservations
     SET status = 'cancelled'
   WHERE provider = _provider
     AND target_type = _target_type
     AND target_id = _target_id
     AND status = 'pending';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_qris_mutation_reservation(text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_qris_mutation_reservation(text, text, uuid)
  TO service_role;

-- ----------------------------------------------------------------------------
-- Daftarkan 'shopeepay_qris' ke gateway_fee_profiles (0% MDR UMI <= Rp500.000)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'gateway_fee_profiles'
  ) THEN
    ALTER TABLE public.gateway_fee_profiles
      DROP CONSTRAINT IF EXISTS gateway_fee_profiles_provider_check;
    ALTER TABLE public.gateway_fee_profiles
      ADD CONSTRAINT gateway_fee_profiles_provider_check
      CHECK (
        provider = ANY (
          ARRAY[
            'sennpayy'::text,
            'sumopod'::text,
            'shopeepay'::text,
            'shopeepay_qris'::text,
            'digitalpedia'::text,
            'midtrans'::text,
            'manual'::text
          ]
        )
      );

    INSERT INTO public.gateway_fee_profiles (
      provider,
      display_name,
      is_active,
      tier_threshold_idr,
      below_threshold_bps,
      below_threshold_flat_idr,
      above_threshold_bps,
      above_threshold_flat_idr,
      settlement_days,
      fee_bearer,
      notes
    )
    VALUES (
      'shopeepay_qris',
      'ShopeePay QRIS Mutasi (0% UMI)',
      false,
      500000,
      0,
      0,
      30,
      0,
      0,
      'merchant',
      'QRIS Mutasi ShopeePay UMI 0% MDR (batas <= Rp500.000) dengan kode unik anti-kolisi & auto-failover'
    )
    ON CONFLICT (provider) DO NOTHING;
  END IF;
END;
$$;
