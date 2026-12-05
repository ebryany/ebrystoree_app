-- ============================================================================
-- SCALE PRODUK ECONOMICS ENGINE (Portal scaleproduk.ebrystore.my.id)
--
-- Scope (P0 Anti-Boncos Core - PostgreSQL 17.6 compatible, idempotent):
--   1. Permissions khusus portal Scale Produk (`scale.view`, `scale.manage`).
--   2. Pengaturan tarif dinamis pembeli (`admin_fee_mode`, `admin_fee_percent_bps`,
--      `admin_fee_min`, `admin_fee_max`), komisi produk digital seller
--      (`marketplace_digital_fee_bps`), batas minimum order
--      (`marketplace_min_order_subtotal`), dan biaya withdraw hybrid
--      (`marketplace_withdrawal_fee_flat`, `marketplace_disbursement_cost_default`).
--   3. Fungsi server-authoritative `public.compute_buyer_service_fee(_subtotal)`
--      terpasang ke semua RPC pembuatan/quote order (100% kompatibel mundur:
--      ketika mode = 'flat', hasilnya identik dengan `admin_fee` sebelumnya).
--   4. Komisi produk digital seller pada `credit_seller_earnings` + preview neto
--      pada `get_store_finances` + `platform_revenue_ledger.source_type` baru
--      `'digital_commission'`.
--   5. Kolom biaya aktual `payments.gateway_fee_actual` dan
--      `withdrawals.disbursement_fee_actual` + dukungan `withdrawals.fee_flat_amount`.
--   6. Tabel ber-RLS ketat: `public.gateway_fee_profiles` (tarif berjenjang per
--      provider) dan `public.platform_operating_expenses` (OPEX bulanan).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Permissions Portal Scale Produk (Least Privilege)
-- ----------------------------------------------------------------------------

INSERT INTO public.permissions (key, group_name, description, is_transactional) VALUES
  ('scale.view',   'Keuangan', 'Melihat portal Scale Produk, P&L, simulator margin, dan tarif ekonomi', true),
  ('scale.manage', 'Keuangan', 'Mengubah tarif layanan, komisi marketplace, profil gateway, dan OPEX', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions (role, permission_key) VALUES
  ('finance', 'scale.view'),
  ('admin',   'scale.view'),
  ('admin',   'scale.manage')
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Seed Pengaturan Ekonomi (Default Aman & Kompatibel Mundur)
-- ----------------------------------------------------------------------------

INSERT INTO public.system_settings (key, value, description, is_public) VALUES
  ('admin_fee_mode', '"flat"'::jsonb,
   'Mode biaya layanan pembeli: flat, percent, atau hybrid (flat + persen dengan min/max).', true),
  ('admin_fee_percent_bps', '0'::jsonb,
   'Persentase biaya layanan pembeli dalam basis poin (150 = 1,5%). Aktif pada mode percent/hybrid.', true),
  ('admin_fee_min', '0'::jsonb,
   'Batas minimum biaya layanan pembeli (Rp) pada mode percent/hybrid.', true),
  ('admin_fee_max', '0'::jsonb,
   'Batas maksimum biaya layanan pembeli (Rp) pada mode percent/hybrid. 0 = tanpa batas atas.', true),
  ('marketplace_digital_fee_bps', '0'::jsonb,
   'Komisi platform untuk produk digital seller dalam basis poin (500 = 5%). Dipotong saat dana dilepas ke seller.', true),
  ('marketplace_min_order_subtotal', '0'::jsonb,
   'Batas minimum subtotal pesanan (Rp) untuk mencegah transaksi mikro rugi biaya gateway. 0 = nonaktif.', true),
  ('marketplace_withdrawal_fee_flat', '0'::jsonb,
   'Biaya penarikan flat (Rp) yang ditambahkan di atas fee persen withdraw seller (misal 4000 untuk biaya transfer bank).', true),
  ('marketplace_disbursement_cost_default', '2500'::jsonb,
   'Estimasi biaya transfer bank aktual (BI-FAST) per payout untuk kalkulasi P&L bila disbursement_fee_actual belum diisi.', false)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Fungsi Pure SQL: Hitung Biaya Layanan Pembeli (Server-Authoritative)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compute_buyer_service_fee(_subtotal bigint)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_sub bigint := GREATEST(COALESCE(_subtotal, 0), 0);
  v_mode text;
  v_flat bigint;
  v_bps bigint;
  v_min bigint;
  v_max bigint;
  v_fee bigint;
BEGIN
  SELECT COALESCE(NULLIF(btrim(value #>> '{}'), ''), 'flat')
    INTO v_mode
    FROM public.system_settings
   WHERE key = 'admin_fee_mode';
  v_mode := lower(COALESCE(v_mode, 'flat'));

  v_flat := LEAST(GREATEST(public.setting_int('admin_fee', 0), 0), 1000000);
  v_bps  := LEAST(GREATEST(public.setting_int('admin_fee_percent_bps', 0), 0), 2000);
  v_min  := LEAST(GREATEST(public.setting_int('admin_fee_min', 0), 0), 1000000);
  v_max  := LEAST(GREATEST(public.setting_int('admin_fee_max', 0), 0), 10000000);

  IF v_mode = 'percent' THEN
    v_fee := (v_sub * v_bps + 5000) / 10000;
  ELSIF v_mode = 'hybrid' THEN
    v_fee := v_flat + ((v_sub * v_bps + 5000) / 10000);
  ELSE
    -- Mode 'flat' (default mundur)
    RETURN v_flat;
  END IF;

  IF v_min > 0 AND v_fee < v_min THEN
    v_fee := v_min;
  END IF;
  IF v_max > 0 AND v_fee > v_max THEN
    v_fee := v_max;
  END IF;

  RETURN GREATEST(v_fee, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.compute_buyer_service_fee(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_buyer_service_fee(bigint) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Perluasan platform_revenue_ledger, payments, & withdrawals
-- ----------------------------------------------------------------------------

-- 4a. Tambah source_type 'digital_commission' pada platform_revenue_ledger
DO $$
DECLARE
  v_con text;
BEGIN
  SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = 'public'
     AND t.relname = 'platform_revenue_ledger'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%source_type%';
  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.platform_revenue_ledger DROP CONSTRAINT %I', v_con);
  END IF;
END;
$$;

ALTER TABLE public.platform_revenue_ledger
  ADD CONSTRAINT platform_revenue_ledger_source_type_check
  CHECK (source_type IN (
    'service_commission',
    'digital_commission',
    'withdrawal_fee',
    'admin_fee',
    'reseller_spread',
    'adjustment'
  ));

-- 4b. Biaya gateway aktual per pembayaran
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS gateway_fee_actual bigint
  CHECK (gateway_fee_actual IS NULL OR (gateway_fee_actual >= 0 AND gateway_fee_actual <= 100000000));

-- 4c. Biaya transfer bank aktual & komponen flat fee pada withdrawals
ALTER TABLE public.withdrawals
  ADD COLUMN IF NOT EXISTS fee_flat_amount bigint NOT NULL DEFAULT 0
  CHECK (fee_flat_amount >= 0 AND fee_flat_amount <= 100000);

ALTER TABLE public.withdrawals
  ADD COLUMN IF NOT EXISTS disbursement_fee_actual bigint
  CHECK (disbursement_fee_actual IS NULL OR (disbursement_fee_actual >= 0 AND disbursement_fee_actual <= 100000));

-- Perbarui CHECK fee_amount agar mendukung fee_flat_amount + persentase bps
DO $$
DECLARE
  v_con text;
BEGIN
  SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = 'public'
     AND t.relname = 'withdrawals'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%fee_amount =%';
  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.withdrawals DROP CONSTRAINT %I', v_con);
  END IF;
END;
$$;

ALTER TABLE public.withdrawals
  ADD CONSTRAINT withdrawals_fee_amount_hybrid_check
  CHECK (fee_amount = fee_flat_amount + ((gross_amount * fee_bps + 5000) / 10000));

-- ----------------------------------------------------------------------------
-- 5. Tabel Profil Tarif Payment Gateway Berjenjang (`gateway_fee_profiles`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.gateway_fee_profiles (
  provider text PRIMARY KEY CHECK (provider IN ('sennpayy', 'sumopod', 'shopeepay', 'midtrans', 'manual')),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 80),
  is_active boolean NOT NULL DEFAULT false,
  tier_threshold_idr bigint NOT NULL DEFAULT 100000 CHECK (tier_threshold_idr >= 0 AND tier_threshold_idr <= 1000000000),
  below_threshold_bps integer NOT NULL DEFAULT 70 CHECK (below_threshold_bps BETWEEN 0 AND 2000),
  below_threshold_flat_idr bigint NOT NULL DEFAULT 500 CHECK (below_threshold_flat_idr BETWEEN 0 AND 100000),
  above_threshold_bps integer NOT NULL DEFAULT 100 CHECK (above_threshold_bps BETWEEN 0 AND 2000),
  above_threshold_flat_idr bigint NOT NULL DEFAULT 0 CHECK (above_threshold_flat_idr BETWEEN 0 AND 100000),
  settlement_days integer NOT NULL DEFAULT 1 CHECK (settlement_days BETWEEN 0 AND 30),
  fee_bearer text NOT NULL DEFAULT 'merchant' CHECK (fee_bearer IN ('merchant', 'customer')),
  notes text,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gateway_fee_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gateway_fee_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.gateway_fee_profiles TO authenticated;
GRANT ALL ON TABLE public.gateway_fee_profiles TO service_role;

DROP POLICY IF EXISTS gateway_fee_profiles_select_scale ON public.gateway_fee_profiles;
CREATE POLICY gateway_fee_profiles_select_scale
  ON public.gateway_fee_profiles
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin(auth.uid())
    OR public.has_permission(auth.uid(), 'scale.view')
    OR public.has_permission(auth.uid(), 'reports.view')
  );

INSERT INTO public.gateway_fee_profiles (
  provider, display_name, is_active, tier_threshold_idr,
  below_threshold_bps, below_threshold_flat_idr,
  above_threshold_bps, above_threshold_flat_idr,
  settlement_days, fee_bearer, notes
) VALUES
  ('sennpayy', 'SennPayy QRIS', true, 100000, 70, 500, 100, 0, 1, 'merchant',
   'Tarif default QRIS berjenjang. Sesuaikan dengan kontrak aktif SennPayy.'),
  ('midtrans', 'Midtrans Connect QRIS', false, 100000, 70, 500, 100, 0, 2, 'merchant',
   'Midtrans Connect: 0,7% + Rp500 di bawah Rp100.000, 1% mulai Rp100.000.'),
  ('sumopod', 'SumoPod QRIS', false, 0, 70, 0, 70, 0, 1, 'merchant',
   'MDR QRIS standar 0,7%.'),
  ('shopeepay', 'ShopeePay Direct QRIS', false, 0, 70, 0, 70, 0, 1, 'merchant',
   'MDR QRIS standar 0,7%.'),
  ('manual', 'Transfer Manual Bank / E-Wallet', false, 0, 0, 0, 0, 0, 0, 'merchant',
   'Tanpa biaya payment gateway otomatis; verifikasi manual oleh finance.')
ON CONFLICT (provider) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Tabel Biaya Operasional Bulanan (`platform_operating_expenses`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.platform_operating_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_month text NOT NULL CHECK (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category text NOT NULL CHECK (category IN (
    'vps_server',
    'database_supabase',
    'domain_cloudflare',
    'maintainer_dev',
    'support_ops',
    'marketing_ads',
    'payment_misc',
    'other'
  )),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 120),
  amount_idr bigint NOT NULL CHECK (amount_idr > 0 AND amount_idr <= 10000000000),
  is_recurring boolean NOT NULL DEFAULT true,
  note text CHECK (note IS NULL OR length(note) <= 400),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_opex_period
  ON public.platform_operating_expenses (period_month DESC, category);

ALTER TABLE public.platform_operating_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_operating_expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_operating_expenses TO authenticated;
GRANT ALL ON TABLE public.platform_operating_expenses TO service_role;

DROP POLICY IF EXISTS platform_opex_select_scale ON public.platform_operating_expenses;
CREATE POLICY platform_opex_select_scale
  ON public.platform_operating_expenses
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin(auth.uid())
    OR public.has_permission(auth.uid(), 'scale.view')
    OR public.has_permission(auth.uid(), 'reports.view')
  );

-- ----------------------------------------------------------------------------
-- 7. Perbarui `credit_seller_earnings` & `get_store_finances` (Komisi Produk Digital)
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

    -- Komisi dihitung dari nilai jual seller non-modal-reseller agar HPP supplier tidak terpotong ganda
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
  v_digital_fee_bps bigint := LEAST(GREATEST(public.setting_int('marketplace_digital_fee_bps', 0), 0), 5000);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.can_access_store(_store_id) IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
    INTO v_ledger
    FROM public.seller_ledger
   WHERE store_id = _store_id;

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
    'available', GREATEST(v_ledger - v_reserved, 0),
    'ledger_balance', v_ledger,
    'held', v_held,
    'held_digital', v_held_digital,
    'held_service', v_held_service,
    'reserved', v_reserved,
    'released_total', COALESCE((
      SELECT SUM(amount)::bigint FROM public.seller_ledger
       WHERE store_id = _store_id AND direction = 'credit' AND source_type = 'sale'
    ), 0),
    'payout_total', COALESCE((
      SELECT SUM(amount)::bigint FROM public.seller_ledger
       WHERE store_id = _store_id AND direction = 'debit' AND source_type = 'payout'
    ), 0),
    'refund_total', COALESCE((
      SELECT SUM(amount)::bigint FROM public.seller_ledger
       WHERE store_id = _store_id AND direction = 'debit' AND source_type IN ('refund', 'reversal')
    ), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_finances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_finances(uuid) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. Pasang `compute_buyer_service_fee` + `marketplace_min_order_subtotal` ke RPC Order & Quote
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.quote_marketplace_service_order(_service_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_listing public.marketplace_services%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_category public.categories%ROWTYPE;
  v_fee bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED'; END IF;
  IF public.has_permission(v_user, 'orders.create') IS NOT TRUE THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF COALESCE((SELECT value = 'true'::jsonb FROM public.system_settings WHERE key = 'feature_checkout'), true) IS NOT TRUE
    THEN RAISE EXCEPTION 'CHECKOUT_DISABLED'; END IF;
  SELECT * INTO v_listing FROM public.marketplace_services WHERE id = _service_id AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  SELECT * INTO v_store FROM public.stores WHERE id = v_listing.store_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  IF v_store.owner_id = v_user THEN RAISE EXCEPTION 'SELF_PURCHASE_DENIED'; END IF;
  SELECT * INTO v_category FROM public.categories WHERE id = v_listing.category_id
    AND kind = 'service' AND is_active AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'SERVICE_UNAVAILABLE'; END IF;
  IF (v_listing.agreement->>'durationDays')::bigint NOT BETWEEN 1 AND 36500 THEN RAISE EXCEPTION 'INVALID_AGREEMENT'; END IF;
  v_fee := public.compute_buyer_service_fee(v_listing.price);
  IF v_fee NOT BETWEEN 0 AND 1000000000 THEN RAISE EXCEPTION 'INVALID_CHECKOUT_SETTINGS'; END IF;
  RETURN jsonb_build_object(
    'id', v_listing.id, 'name', v_listing.name, 'price', v_listing.price,
    'agreement', v_listing.agreement, 'media', v_listing.media, 'version', v_listing.version,
    'store', jsonb_build_object('name', v_store.name, 'slug', v_store.slug),
    'category', jsonb_build_object('name', v_category.name, 'slug', v_category.slug),
    'adminFee', v_fee, 'total', v_listing.price + v_fee
  );
END;
$$;

REVOKE ALL ON FUNCTION public.quote_marketplace_service_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quote_marketplace_service_order(uuid) TO authenticated;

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
  v_min_sub bigint;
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

  v_min_sub := GREATEST(public.setting_int('marketplace_min_order_subtotal', 0), 0);
  IF v_min_sub > 0 AND v_listing.price < v_min_sub THEN RAISE EXCEPTION 'ORDER_BELOW_MINIMUM'; END IF;

  v_fee := public.compute_buyer_service_fee(v_listing.price);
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
  v_min_sub bigint;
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
  v_subtotal bigint := 0; v_min_sub bigint; v_fee bigint; v_total bigint;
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
  v_expiry := now() + (public.setting_int('order_expiry_hours', 24) || ' hours')::interval;

  INSERT INTO public.orders (user_id, order_type, status, subtotal, admin_fee, total, amount_due, customer_note, expired_at)
  VALUES (v_user, 'service', 'awaiting_payment', 0, 0, 0, 0, NULLIF(_customer_note, ''), v_expiry)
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

  v_min_sub := GREATEST(public.setting_int('marketplace_min_order_subtotal', 0), 0);
  IF v_min_sub > 0 AND v_subtotal < v_min_sub THEN
    RAISE EXCEPTION 'ORDER_BELOW_MINIMUM';
  END IF;

  v_fee := public.compute_buyer_service_fee(v_subtotal);
  v_total := v_subtotal + v_fee;
  UPDATE public.orders SET subtotal = v_subtotal, admin_fee = v_fee, total = v_total, amount_due = v_total WHERE id = v_order_id;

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

-- ----------------------------------------------------------------------------
-- 9. Perbarui `request_withdrawal` agar mendukung fee hybrid (flat Rp + bps)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.request_withdrawal(
  _gross_amount bigint,
  _idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
  IF v_gross > v_avail THEN RAISE EXCEPTION 'INSUFFICIENT_BALANCE'; END IF;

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
    'Pengajuan ' || v_number || ': bruto ' || v_gross || ', fee ' || v_fee ||
    ' (flat ' || v_flat || ' + ' || v_bps || ' bps), neto ' || v_net);

  INSERT INTO public.notifications (recipient_id, type, title, message, related_type, related_id)
  VALUES (v_user, 'payout.requested', 'Pengajuan penarikan terkirim',
    v_number || ' menunggu review finance. Saldo bruto ' || v_gross ||
    ' ditahan; perkiraan diterima ' || v_net || '.',
    'payout', v_id);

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
$$;

REVOKE ALL ON FUNCTION public.request_withdrawal(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(bigint, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 10. Perketat privilese berbahaya pada tabel baru (Security by Design)
-- ----------------------------------------------------------------------------

REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.gateway_fee_profiles FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.platform_operating_expenses FROM PUBLIC, anon, authenticated;
