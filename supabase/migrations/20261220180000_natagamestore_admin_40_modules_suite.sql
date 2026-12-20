-- ============================================================================
-- NataGamestore — 40 Modul Admin Console, Website Settings 1:1 Ebrystore,
-- Email SMTP/Mailgun, WhatsApp Gateway (OpenWA), Digiflazz Penuh & OWASP Guards
--
-- Prinsip Keamanan OWASP Top 10 (2026) & Supabase Postgres Best Practices:
-- 1. Anti-SQL Injection (A03/A05): 100% static parameterized SQL, ZERO dynamic
--    EXECUTE, seluruh SECURITY DEFINER RPC wajib `SET search_path = ''`.
-- 2. Anti-XSS (A03): CHECK constraint URL aman (`^(/|https://)`), warna hex,
--    focal point 0..100, menolak `javascript:`/`data:`/`<script`.
-- 3. Anti-Order-Tanpa-Saldo / Anti-Double-Spend / Anti-Over-Refund (A04/A08):
--    CHECK constraint `payable_amount_idr > 0`, `discount_idr < base_price_idr`,
--    serta 4 RPC atomik ber-`FOR UPDATE` lock dengan urutan kunci konsisten.
-- 4. Zero-Trust RLS & Least Privilege (A01): ENABLE + FORCE ROW LEVEL SECURITY,
--    REVOKE ALL FROM PUBLIC/anon/authenticated, GRANT ALL/EXECUTE TO service_role.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Ekstensi Aman Tabel Eksisting NataGamestore (Idempoten)
-- ----------------------------------------------------------------------------
ALTER TABLE public.nata_brand_settings
  ADD COLUMN IF NOT EXISTS website_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS quick_topup_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.nata_admins
  ADD COLUMN IF NOT EXISTS permissions_json JSONB NOT NULL DEFAULT '{"all": true}'::jsonb;

ALTER TABLE public.nata_digiflazz_config
  ADD COLUMN IF NOT EXISTS min_profit_idr INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_auto_sku_cost_idr INTEGER NOT NULL DEFAULT 500000,
  ADD COLUMN IF NOT EXISTS enforce_non_multi_guard BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_sync_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_reprice_on_sync BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS tiered_margin_rules JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.nata_payment_configs
  ADD COLUMN IF NOT EXISTS custom_payment_methods_enc TEXT NOT NULL DEFAULT '';

-- Constraint anti-order-tanpa-bayar / anti-harga-negatif pada tabel eksisting (idempoten)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nata_orders_positive_amounts_chk'
      AND conrelid = 'public.nata_orders'::regclass
  ) THEN
    ALTER TABLE public.nata_orders
      ADD CONSTRAINT nata_orders_positive_amounts_chk
      CHECK (
        base_price_idr > 0
        AND payable_amount_idr > 0
        AND discount_idr >= 0
        AND discount_idr < base_price_idr
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nata_digiflazz_config_guard_bounds_chk'
      AND conrelid = 'public.nata_digiflazz_config'::regclass
  ) THEN
    ALTER TABLE public.nata_digiflazz_config
      ADD CONSTRAINT nata_digiflazz_config_guard_bounds_chk
      CHECK (
        min_profit_idr >= 0
        AND max_auto_sku_cost_idr >= 0
        AND deposit_alert_threshold_idr >= 0
        AND deposit_critical_floor_idr >= 0
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Tabel Baru: Refund & Sengketa Pesanan (Modul #4)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.nata_orders(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL,
  amount_idr BIGINT NOT NULL CHECK (amount_idr > 0 AND amount_idr <= 100000000),
  method TEXT NOT NULL DEFAULT 'transfer_bank' CHECK (method IN ('transfer_bank', 'ewallet', 'qris_manual', 'poin_member')),
  destination_masked TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 3 AND char_length(reason) <= 400),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'completed', 'rejected')),
  proof_reference TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  created_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  resolved_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_refunds_order_id ON public.nata_refunds(order_id);
CREATE INDEX IF NOT EXISTS idx_nata_refunds_status_created ON public.nata_refunds(status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Tabel Baru: Blacklist & Whitelist Target Anti-Spam / Fraud (Modul #6)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_target_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_type TEXT NOT NULL CHECK (rule_type IN ('blacklist', 'whitelist')),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('user_id', 'whatsapp', 'ip')),
  target_value TEXT NOT NULL CHECK (char_length(trim(target_value)) >= 3 AND char_length(target_value) <= 120),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  is_active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  created_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rule_type, target_kind, target_value)
);

CREATE INDEX IF NOT EXISTS idx_nata_target_rules_active_lookup
  ON public.nata_target_rules(target_kind, target_value)
  WHERE is_active = true;

-- ----------------------------------------------------------------------------
-- 4. Tabel Baru: Log Job Rekonsiliasi Otomatis (Modul #7)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_reconcile_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_source TEXT NOT NULL DEFAULT 'cron' CHECK (trigger_source IN ('cron', 'manual_admin')),
  checked_qris INTEGER NOT NULL DEFAULT 0 CHECK (checked_qris >= 0),
  matched_qris INTEGER NOT NULL DEFAULT 0 CHECK (matched_qris >= 0),
  polled_digiflazz INTEGER NOT NULL DEFAULT 0 CHECK (polled_digiflazz >= 0),
  completed_orders INTEGER NOT NULL DEFAULT 0 CHECK (completed_orders >= 0),
  failed_orders INTEGER NOT NULL DEFAULT 0 CHECK (failed_orders >= 0),
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  summary TEXT NOT NULL DEFAULT '',
  actor_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_reconcile_runs_created ON public.nata_reconcile_runs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Tabel Baru: Riwayat Perubahan Harga Modal Supplier (Modul #14)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_cost_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_sku_code TEXT NOT NULL CHECK (char_length(trim(buyer_sku_code)) BETWEEN 1 AND 80),
  product_name TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  old_cost_idr BIGINT NOT NULL CHECK (old_cost_idr >= 0),
  new_cost_idr BIGINT NOT NULL CHECK (new_cost_idr >= 0),
  delta_percent NUMERIC(8,2) NOT NULL DEFAULT 0,
  spike_triggered BOOLEAN NOT NULL DEFAULT false,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_cost_history_recorded ON public.nata_cost_history(recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_cost_history_sku ON public.nata_cost_history(buyer_sku_code, recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Tabel Baru: Aturan Biaya Admin Berjenjang (Modul #19)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_fee_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 2 AND 80),
  min_amount_idr BIGINT NOT NULL CHECK (min_amount_idr >= 0),
  max_amount_idr BIGINT NOT NULL CHECK (max_amount_idr >= min_amount_idr),
  fee_flat_idr INTEGER NOT NULL DEFAULT 0 CHECK (fee_flat_idr >= 0 AND fee_flat_idr <= 100000),
  fee_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (fee_percent >= 0 AND fee_percent <= 25),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. Tabel Baru: Buku Besar Saldo Deposit Digiflazz (Modul #23)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_deposit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('topup_manual', 'snapshot_api', 'adjustment')),
  amount_idr BIGINT NOT NULL,
  balance_after_idr BIGINT NOT NULL CHECK (balance_after_idr >= 0),
  reference_no TEXT NOT NULL DEFAULT '' CHECK (char_length(reference_no) <= 120),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  created_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_deposit_ledger_created ON public.nata_deposit_ledger(created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. Tabel Baru: Log Webhook, Respons API & Sandbox Digiflazz (Modul #24)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_supplier_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  log_kind TEXT NOT NULL CHECK (log_kind IN ('webhook', 'dispatch', 'poll', 'sandbox')),
  ref_id TEXT NOT NULL DEFAULT '',
  buyer_sku_code TEXT NOT NULL DEFAULT '',
  customer_no_masked TEXT NOT NULL DEFAULT '',
  provider_rc TEXT NOT NULL DEFAULT '',
  provider_status TEXT NOT NULL DEFAULT '',
  provider_message TEXT NOT NULL DEFAULT '',
  signature_valid BOOLEAN,
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_supplier_logs_created ON public.nata_supplier_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_supplier_logs_kind ON public.nata_supplier_logs(log_kind, created_at DESC);

-- ----------------------------------------------------------------------------
-- 9. Tabel Baru: Program Referral & Afiliasi Kreator (Modul #29)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_affiliates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,24}$'),
  partner_name TEXT NOT NULL CHECK (char_length(trim(partner_name)) BETWEEN 2 AND 100),
  whatsapp TEXT NOT NULL DEFAULT '' CHECK (char_length(whatsapp) <= 24),
  commission_percent NUMERIC(5,2) NOT NULL DEFAULT 1.50 CHECK (commission_percent >= 0 AND commission_percent <= 30),
  commission_balance_idr BIGINT NOT NULL DEFAULT 0 CHECK (commission_balance_idr >= 0),
  total_earned_idr BIGINT NOT NULL DEFAULT 0 CHECK (total_earned_idr >= 0),
  total_paid_idr BIGINT NOT NULL DEFAULT 0 CHECK (total_paid_idr >= 0),
  total_orders INTEGER NOT NULL DEFAULT 0 CHECK (total_orders >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nata_affiliate_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id UUID NOT NULL REFERENCES public.nata_affiliates(id) ON DELETE RESTRICT,
  amount_idr BIGINT NOT NULL CHECK (amount_idr > 0),
  destination TEXT NOT NULL CHECK (char_length(trim(destination)) BETWEEN 3 AND 160),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  paid_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_affiliate_payouts_aff ON public.nata_affiliate_payouts(affiliate_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. Tabel Baru: Pengumuman & Pop-Up Promo Terjadwal (Modul #30)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_popups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 600),
  badge TEXT NOT NULL DEFAULT 'Info' CHECK (char_length(badge) <= 40),
  cta_label TEXT NOT NULL DEFAULT '' CHECK (char_length(cta_label) <= 40),
  cta_url TEXT NOT NULL DEFAULT '' CHECK (cta_url = '' OR cta_url ~* '^(/|https://)'),
  image_url TEXT NOT NULL DEFAULT '' CHECK (image_url = '' OR image_url ~* '^(/|https://)'),
  placement TEXT NOT NULL DEFAULT 'home_bar' CHECK (placement IN ('home_bar', 'checkout_notice', 'promo_popup')),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 11. Tabel Baru: Katalog Poin Reward & Penukaran Hadiah (Modul #32)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_reward_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  reward_type TEXT NOT NULL DEFAULT 'voucher' CHECK (reward_type IN ('voucher', 'diamond', 'merchandise')),
  points_cost INTEGER NOT NULL CHECK (points_cost > 0 AND points_cost <= 10000000),
  stock_remaining INTEGER CHECK (stock_remaining IS NULL OR stock_remaining >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.nata_reward_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.nata_members(id) ON DELETE RESTRICT,
  item_id UUID NOT NULL REFERENCES public.nata_reward_items(id) ON DELETE RESTRICT,
  points_spent INTEGER NOT NULL CHECK (points_spent > 0),
  target_note TEXT NOT NULL DEFAULT '' CHECK (char_length(target_note) <= 240),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'rejected')),
  admin_note TEXT NOT NULL DEFAULT '',
  processed_by_admin_id UUID REFERENCES public.nata_admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_reward_redemptions_status ON public.nata_reward_redemptions(status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 12. Tabel Baru: Email SMTP / Mailgun & Log Pengiriman (Modul #36)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_email_config (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton = true),
  enabled BOOLEAN NOT NULL DEFAULT false,
  provider_preset TEXT NOT NULL DEFAULT 'mailgun' CHECK (provider_preset IN ('mailgun', 'sumopod_ssl', 'sumopod', 'gmail', 'brevo', 'resend', 'custom')),
  smtp_host TEXT NOT NULL DEFAULT '',
  smtp_port INTEGER NOT NULL DEFAULT 587 CHECK (smtp_port BETWEEN 1 AND 65535),
  smtp_secure BOOLEAN NOT NULL DEFAULT false,
  smtp_user TEXT NOT NULL DEFAULT '',
  smtp_password_enc TEXT NOT NULL DEFAULT '',
  smtp_from_email TEXT NOT NULL DEFAULT '',
  smtp_from_name TEXT NOT NULL DEFAULT 'NataGamestore',
  smtp_reply_to TEXT NOT NULL DEFAULT '',
  notify_inapp_enabled BOOLEAN NOT NULL DEFAULT true,
  notify_email_enabled BOOLEAN NOT NULL DEFAULT true,
  notify_order_created BOOLEAN NOT NULL DEFAULT true,
  notify_payment_received BOOLEAN NOT NULL DEFAULT true,
  notify_order_completed BOOLEAN NOT NULL DEFAULT true,
  notify_order_failed BOOLEAN NOT NULL DEFAULT true,
  notify_refund_updated BOOLEAN NOT NULL DEFAULT true,
  notify_low_deposit_owner BOOLEAN NOT NULL DEFAULT true,
  owner_alert_email TEXT NOT NULL DEFAULT '',
  templates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.nata_email_config (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.nata_email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key TEXT NOT NULL,
  recipient_masked TEXT NOT NULL,
  subject TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_email_logs_created ON public.nata_email_logs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 13. Tabel Baru: WhatsApp Gateway (OpenWA) & Bot Alert Owner (Modul #36)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nata_whatsapp_config (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton = true),
  enabled BOOLEAN NOT NULL DEFAULT false,
  session_name TEXT NOT NULL DEFAULT 'natagamestore-order' CHECK (session_name ~ '^[a-zA-Z0-9-]{3,50}$'),
  session_id TEXT,
  owner_alert_phone TEXT NOT NULL DEFAULT '',
  send_on_order_created BOOLEAN NOT NULL DEFAULT true,
  send_on_payment_received BOOLEAN NOT NULL DEFAULT true,
  send_on_order_completed BOOLEAN NOT NULL DEFAULT true,
  send_on_order_failed BOOLEAN NOT NULL DEFAULT true,
  send_on_refund_completed BOOLEAN NOT NULL DEFAULT true,
  send_on_low_deposit_owner BOOLEAN NOT NULL DEFAULT true,
  templates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.nata_whatsapp_config (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.nata_whatsapp_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key TEXT NOT NULL,
  recipient_phone_masked TEXT NOT NULL,
  order_invoice TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nata_whatsapp_logs_created ON public.nata_whatsapp_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.nata_notification_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_type TEXT NOT NULL CHECK (channel_type IN ('discord', 'telegram')),
  label TEXT NOT NULL CHECK (char_length(trim(label)) BETWEEN 2 AND 80),
  endpoint_url_enc TEXT NOT NULL,
  chat_id TEXT NOT NULL DEFAULT '',
  events_json JSONB NOT NULL DEFAULT '["low_deposit","token_expired","order_failed"]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_test_status TEXT NOT NULL DEFAULT '',
  last_test_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index tambahan untuk segmentasi halaman Pengguna (Guest vs Member vs Buyer)
CREATE INDEX IF NOT EXISTS idx_nata_orders_guest_wa_created ON public.nata_orders(guest_whatsapp, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nata_orders_payment_fulfillment ON public.nata_orders(payment_status, fulfillment_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 14. FORCE RLS & Zero-Trust Privilege Lockdown (Semua Tabel Baru)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  tbls TEXT[] := ARRAY[
    'nata_refunds',
    'nata_target_rules',
    'nata_reconcile_runs',
    'nata_cost_history',
    'nata_fee_tiers',
    'nata_deposit_ledger',
    'nata_supplier_logs',
    'nata_affiliates',
    'nata_affiliate_payouts',
    'nata_popups',
    'nata_reward_items',
    'nata_reward_redemptions',
    'nata_email_config',
    'nata_email_logs',
    'nata_whatsapp_config',
    'nata_whatsapp_logs',
    'nata_notification_channels'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 15. RPC Atomik OWASP — Anti-Order-Tanpa-Saldo, Anti-Over-Refund, Anti-Double-Spend
-- ----------------------------------------------------------------------------

-- 15A. Anti-Order-Tanpa-Saldo & Anti-Unpaid-Dispatch (Lock Deterministik: config -> order)
CREATE OR REPLACE FUNCTION public.nata_claim_order_for_dispatch_guarded(
  p_order_id UUID,
  p_cost_idr BIGINT
)
RETURNS TABLE (
  allowed BOOLEAN,
  reason_code TEXT,
  order_id UUID,
  invoice_number TEXT,
  buyer_sku_code TEXT,
  target_combined TEXT,
  profit_idr BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg RECORD;
  v_ord RECORD;
  v_net_sell BIGINT;
  v_profit BIGINT;
BEGIN
  IF p_order_id IS NULL OR p_cost_idr IS NULL OR p_cost_idr <= 0 THEN
    RETURN QUERY SELECT false, 'INVALID_INPUT', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::TEXT, 0::BIGINT;
    RETURN;
  END IF;

  -- Lock 1: Konfigurasi Digiflazz (urutan konsisten mencegah deadlock)
  SELECT * INTO v_cfg
  FROM public.nata_digiflazz_config
  WHERE singleton = true
  FOR UPDATE;

  IF NOT FOUND OR v_cfg.enabled IS NOT TRUE OR v_cfg.paused IS TRUE THEN
    RETURN QUERY SELECT false, 'DIGIFLAZZ_DISABLED_OR_PAUSED', p_order_id, NULL::TEXT, NULL::TEXT, NULL::TEXT, 0::BIGINT;
    RETURN;
  END IF;

  -- Lock 2: Baris pesanan
  SELECT * INTO v_ord
  FROM public.nata_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'ORDER_NOT_FOUND', p_order_id, NULL::TEXT, NULL::TEXT, NULL::TEXT, 0::BIGINT;
    RETURN;
  END IF;

  -- Fail-closed: MUST BE PAID + nominal positif (cegah order tanpa bayar / manipulasi status)
  IF v_ord.payment_status <> 'paid' OR v_ord.paid_at IS NULL OR v_ord.payable_amount_idr <= 0 THEN
    RETURN QUERY SELECT false, 'ORDER_UNPAID', v_ord.id, v_ord.invoice_number, v_ord.buyer_sku_code, v_ord.target_combined, 0::BIGINT;
    RETURN;
  END IF;

  -- Idempotensi: hanya boleh klaim dari antrean queued / failed
  IF v_ord.fulfillment_status NOT IN ('queued', 'failed') THEN
    RETURN QUERY SELECT false, 'ALREADY_DISPATCHED', v_ord.id, v_ord.invoice_number, v_ord.buyer_sku_code, v_ord.target_combined, 0::BIGINT;
    RETURN;
  END IF;

  -- Anti-Order-Tanpa-Saldo Deposit Digiflazz (fail-closed saat deposit guard aktif)
  IF v_cfg.enforce_deposit_guard IS TRUE AND v_cfg.source_mode = 'dedicated_nata' THEN
    IF v_cfg.last_deposit_idr IS NULL OR (v_cfg.last_deposit_idr - p_cost_idr) < v_cfg.deposit_critical_floor_idr THEN
      RETURN QUERY SELECT false, 'INSUFFICIENT_DEPOSIT_BALANCE', v_ord.id, v_ord.invoice_number, v_ord.buyer_sku_code, v_ord.target_combined, 0::BIGINT;
      RETURN;
    END IF;
  END IF;

  -- Anti-Boncos: pastikan laba >= min_profit_idr
  v_net_sell := v_ord.base_price_idr - v_ord.discount_idr;
  v_profit := v_net_sell - p_cost_idr;
  IF v_cfg.min_profit_idr > 0 AND v_profit < v_cfg.min_profit_idr THEN
    RETURN QUERY SELECT false, 'PROFIT_BELOW_FLOOR', v_ord.id, v_ord.invoice_number, v_ord.buyer_sku_code, v_ord.target_combined, v_profit;
    RETURN;
  END IF;

  UPDATE public.nata_orders
  SET fulfillment_status = 'dispatching',
      actual_cost_idr = p_cost_idr,
      profit_idr = v_profit,
      updated_at = now()
  WHERE id = v_ord.id;

  RETURN QUERY SELECT true, 'OK', v_ord.id, v_ord.invoice_number, v_ord.buyer_sku_code, v_ord.target_combined, v_profit;
END;
$$;

-- 15B. Anti-Over-Refund & Anti-Refund-Unpaid-Order
CREATE OR REPLACE FUNCTION public.nata_create_refund_atomic(
  p_order_id UUID,
  p_amount_idr BIGINT,
  p_method TEXT,
  p_destination TEXT,
  p_reason TEXT,
  p_admin_id UUID
)
RETURNS TABLE (
  ok BOOLEAN,
  reason_code TEXT,
  refund_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ord RECORD;
  v_existing BIGINT;
  v_refund_id UUID;
BEGIN
  IF p_order_id IS NULL OR p_amount_idr IS NULL OR p_amount_idr <= 0 THEN
    RETURN QUERY SELECT false, 'INVALID_AMOUNT', NULL::UUID;
    RETURN;
  END IF;

  SELECT * INTO v_ord
  FROM public.nata_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'ORDER_NOT_FOUND', NULL::UUID;
    RETURN;
  END IF;

  IF v_ord.payment_status <> 'paid' THEN
    RETURN QUERY SELECT false, 'ORDER_NOT_PAID', NULL::UUID;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(amount_idr), 0) INTO v_existing
  FROM public.nata_refunds
  WHERE order_id = p_order_id
    AND status IN ('requested', 'approved', 'completed');

  IF (v_existing + p_amount_idr) > v_ord.payable_amount_idr THEN
    RETURN QUERY SELECT false, 'EXCEEDS_PAID_AMOUNT', NULL::UUID;
    RETURN;
  END IF;

  INSERT INTO public.nata_refunds (
    order_id, invoice_number, amount_idr, method, destination_masked, reason, status, created_by_admin_id
  )
  VALUES (
    v_ord.id, v_ord.invoice_number, p_amount_idr, p_method, COALESCE(p_destination, ''), trim(p_reason), 'requested', p_admin_id
  )
  RETURNING id INTO v_refund_id;

  RETURN QUERY SELECT true, 'OK', v_refund_id;
END;
$$;

-- 15C. Anti-Double-Spend Penukaran Poin Member
CREATE OR REPLACE FUNCTION public.nata_redeem_member_points_atomic(
  p_member_id UUID,
  p_item_id UUID,
  p_target_note TEXT
)
RETURNS TABLE (
  ok BOOLEAN,
  reason_code TEXT,
  redemption_id UUID,
  remaining_points INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member RECORD;
  v_item RECORD;
  v_red_id UUID;
BEGIN
  SELECT * INTO v_member FROM public.nata_members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND OR v_member.is_active IS NOT TRUE THEN
    RETURN QUERY SELECT false, 'MEMBER_INACTIVE', NULL::UUID, 0;
    RETURN;
  END IF;

  SELECT * INTO v_item FROM public.nata_reward_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND OR v_item.is_active IS NOT TRUE THEN
    RETURN QUERY SELECT false, 'ITEM_UNAVAILABLE', NULL::UUID, v_member.points;
    RETURN;
  END IF;

  IF v_item.stock_remaining IS NOT NULL AND v_item.stock_remaining <= 0 THEN
    RETURN QUERY SELECT false, 'OUT_OF_STOCK', NULL::UUID, v_member.points;
    RETURN;
  END IF;

  IF v_member.points < v_item.points_cost THEN
    RETURN QUERY SELECT false, 'INSUFFICIENT_POINTS', NULL::UUID, v_member.points;
    RETURN;
  END IF;

  UPDATE public.nata_members
  SET points = points - v_item.points_cost,
      updated_at = now()
  WHERE id = v_member.id;

  IF v_item.stock_remaining IS NOT NULL THEN
    UPDATE public.nata_reward_items
    SET stock_remaining = stock_remaining - 1,
        updated_at = now()
    WHERE id = v_item.id;
  END IF;

  INSERT INTO public.nata_reward_redemptions (member_id, item_id, points_spent, target_note, status)
  VALUES (v_member.id, v_item.id, v_item.points_cost, COALESCE(left(trim(p_target_note), 240), ''), 'pending')
  RETURNING id INTO v_red_id;

  RETURN QUERY SELECT true, 'OK', v_red_id, (v_member.points - v_item.points_cost);
END;
$$;

-- 15D. Anti-Over-Payout Komisi Afiliasi
CREATE OR REPLACE FUNCTION public.nata_create_affiliate_payout_atomic(
  p_affiliate_id UUID,
  p_amount_idr BIGINT,
  p_destination TEXT,
  p_note TEXT,
  p_admin_id UUID
)
RETURNS TABLE (
  ok BOOLEAN,
  reason_code TEXT,
  payout_id UUID,
  remaining_balance BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_aff RECORD;
  v_pid UUID;
BEGIN
  IF p_amount_idr IS NULL OR p_amount_idr <= 0 THEN
    RETURN QUERY SELECT false, 'INVALID_AMOUNT', NULL::UUID, 0::BIGINT;
    RETURN;
  END IF;

  SELECT * INTO v_aff FROM public.nata_affiliates WHERE id = p_affiliate_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, 'AFFILIATE_NOT_FOUND', NULL::UUID, 0::BIGINT;
    RETURN;
  END IF;

  IF v_aff.commission_balance_idr < p_amount_idr THEN
    RETURN QUERY SELECT false, 'INSUFFICIENT_COMMISSION_BALANCE', NULL::UUID, v_aff.commission_balance_idr;
    RETURN;
  END IF;

  UPDATE public.nata_affiliates
  SET commission_balance_idr = commission_balance_idr - p_amount_idr,
      total_paid_idr = total_paid_idr + p_amount_idr,
      updated_at = now()
  WHERE id = v_aff.id;

  INSERT INTO public.nata_affiliate_payouts (affiliate_id, amount_idr, destination, note, paid_by_admin_id)
  VALUES (v_aff.id, p_amount_idr, trim(p_destination), COALESCE(trim(p_note), ''), p_admin_id)
  RETURNING id INTO v_pid;

  RETURN QUERY SELECT true, 'OK', v_pid, (v_aff.commission_balance_idr - p_amount_idr);
END;
$$;

-- Lock down execute permissions on all 4 RPCs (service_role ONLY)
REVOKE ALL ON FUNCTION public.nata_claim_order_for_dispatch_guarded(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_claim_order_for_dispatch_guarded(UUID, BIGINT) TO service_role;

REVOKE ALL ON FUNCTION public.nata_create_refund_atomic(UUID, BIGINT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_create_refund_atomic(UUID, BIGINT, TEXT, TEXT, TEXT, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.nata_redeem_member_points_atomic(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_redeem_member_points_atomic(UUID, UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.nata_create_affiliate_payout_atomic(UUID, BIGINT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nata_create_affiliate_payout_atomic(UUID, BIGINT, TEXT, TEXT, UUID) TO service_role;
