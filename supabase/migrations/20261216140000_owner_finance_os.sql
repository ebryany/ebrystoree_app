-- ============================================================================
-- Migration: 20261216140000_owner_finance_os.sql
-- Purpose:   Additive, strictly isolated Owner Finance OS + Pump.fun / Solana
--            Trading & Anti-Rug Cockpit (`owner_finance_private` schema).
--
-- Security by Design:
-- - Zero changes to Baseline 1–4 marketplace/escrow/PPOB tables.
-- - Dedicated private schema `owner_finance_private` NOT exposed to PostgREST.
-- - `REVOKE ALL` from PUBLIC, anon, authenticated on schema, tables, & RPCs.
-- - `ENABLE` + `FORCE ROW LEVEL SECURITY` on every table.
-- - Every RPC is `SECURITY DEFINER`, `service_role`-only, and explicitly asserts
--   `public.is_super_admin(_actor_id)` + scopes rows to `owner_id = _actor_id`.
-- - ZERO private keys or seed phrases are ever stored (public watch-only addresses only).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS owner_finance_private;

REVOKE ALL ON SCHEMA owner_finance_private FROM PUBLIC;
REVOKE ALL ON SCHEMA owner_finance_private FROM anon;
REVOKE ALL ON SCHEMA owner_finance_private FROM authenticated;
GRANT USAGE ON SCHEMA owner_finance_private TO service_role;

-- ----------------------------------------------------------------------------
-- 1. Settings & Policy Guardrails (Profit First, Emergency Fund, Degen Risk-Cap)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.settings (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  fiscal_month_start_day smallint NOT NULL DEFAULT 1 CHECK (fiscal_month_start_day BETWEEN 1 AND 28),
  emergency_fund_months smallint NOT NULL DEFAULT 6 CHECK (emergency_fund_months BETWEEN 1 AND 24),
  daily_spending_cap_idr bigint NOT NULL DEFAULT 150000 CHECK (daily_spending_cap_idr >= 0),
  -- Profit First default target splits (sum <= 10000 bps = 100%)
  pf_owner_pay_bps integer NOT NULL DEFAULT 4000 CHECK (pf_owner_pay_bps BETWEEN 0 AND 10000),
  pf_business_reserve_bps integer NOT NULL DEFAULT 2000 CHECK (pf_business_reserve_bps BETWEEN 0 AND 10000),
  pf_investment_bps integer NOT NULL DEFAULT 2000 CHECK (pf_investment_bps BETWEEN 0 AND 10000),
  pf_tax_zakat_bps integer NOT NULL DEFAULT 1000 CHECK (pf_tax_zakat_bps BETWEEN 0 AND 10000),
  pf_profit_vault_bps integer NOT NULL DEFAULT 1000 CHECK (pf_profit_vault_bps BETWEEN 0 AND 10000),
  -- Degen / Koin Micin Hard Risk Guardrails
  degen_max_networth_bps integer NOT NULL DEFAULT 500 CHECK (degen_max_networth_bps BETWEEN 0 AND 2500),
  degen_monthly_loss_cap_idr bigint NOT NULL DEFAULT 1000000 CHECK (degen_monthly_loss_cap_idr >= 0),
  degen_max_single_pos_bps integer NOT NULL DEFAULT 2000 CHECK (degen_max_single_pos_bps BETWEEN 100 AND 10000),
  degen_max_open_positions smallint NOT NULL DEFAULT 3 CHECK (degen_max_open_positions BETWEEN 1 AND 15),
  degen_cooldown_until timestamptz NULL,
  -- QRIS Saving Deposit Safeguards
  qris_deposit_daily_cap_idr bigint NOT NULL DEFAULT 2000000 CHECK (qris_deposit_daily_cap_idr >= 0),
  qris_deposit_monthly_cap_idr bigint NOT NULL DEFAULT 10000000 CHECK (qris_deposit_monthly_cap_idr >= 0),
  -- Tax & Zakat Parameters
  ptkp_code text NOT NULL DEFAULT 'TK/0' CHECK (ptkp_code IN ('TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3')),
  gold_price_per_gram_idr bigint NOT NULL DEFAULT 1750000 CHECK (gold_price_per_gram_idr > 0),
  usd_to_idr integer NOT NULL DEFAULT 16200 CHECK (usd_to_idr > 0),
  sol_to_usd numeric(18, 6) NOT NULL DEFAULT 165.0 CHECK (sol_to_usd > 0),
  privacy_default_masked boolean NOT NULL DEFAULT false,
  telegram_alerts_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Multi-Account Vault (Bank, E-Wallet, Cash, RDN, Credit, Watch-Only Crypto)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  safe_alias text NOT NULL CHECK (char_length(trim(safe_alias)) BETWEEN 1 AND 60),
  institution text NOT NULL DEFAULT '' CHECK (char_length(institution) <= 60),
  account_type text NOT NULL CHECK (account_type IN ('bank','ewallet','cash','rdn','credit_card','crypto_watch','business_op')),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR','USD','SGD','SOL','USDC')),
  balance_idr bigint NOT NULL DEFAULT 0,
  credit_limit_idr bigint NOT NULL DEFAULT 0 CHECK (credit_limit_idr >= 0),
  annual_interest_bps integer NOT NULL DEFAULT 0 CHECK (annual_interest_bps BETWEEN 0 AND 5000),
  -- Public watch-only address ONLY (Solana base58 or EVM 0x); NEVER private keys or seeds
  public_wallet_address text NULL CHECK (public_wallet_address IS NULL OR char_length(public_wallet_address) <= 128),
  wallet_chain text NULL CHECK (wallet_chain IS NULL OR wallet_chain IN ('solana','base','bsc','ethereum')),
  last_reconciled_at timestamptz NULL,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_accounts_owner_active
  ON owner_finance_private.accounts (owner_id, is_archived, account_type);

-- ----------------------------------------------------------------------------
-- 3. Smart Saving Pockets / Sinking Funds
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.pockets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NULL REFERENCES owner_finance_private.accounts(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  category text NOT NULL DEFAULT 'tabungan' CHECK (char_length(category) <= 40),
  target_idr bigint NOT NULL DEFAULT 0 CHECK (target_idr >= 0),
  current_idr bigint NOT NULL DEFAULT 0 CHECK (current_idr >= 0),
  target_date date NULL,
  priority_rank smallint NOT NULL DEFAULT 5 CHECK (priority_rank BETWEEN 1 AND 99),
  is_locked boolean NOT NULL DEFAULT false,
  is_emergency_fund boolean NOT NULL DEFAULT false,
  is_degen_bucket boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_pockets_owner_rank
  ON owner_finance_private.pockets (owner_id, is_archived, priority_rank);

-- ----------------------------------------------------------------------------
-- 4. Personal + Business Bridge Transactions Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tx_type text NOT NULL CHECK (tx_type IN (
    'income','expense','transfer','owner_draw','capital_injection',
    'saving_deposit','profit_skim','reconciliation','investment_buy',
    'investment_sell','debt_payment','reimbursement'
  )),
  source_channel text NOT NULL DEFAULT 'manual' CHECK (source_channel IN (
    'manual','ai_natural','telegram','qris_pg','profit_sweep','csv_import','crypto_skim','reconcile'
  )),
  account_id uuid NULL REFERENCES owner_finance_private.accounts(id) ON DELETE SET NULL,
  to_account_id uuid NULL REFERENCES owner_finance_private.accounts(id) ON DELETE SET NULL,
  pocket_id uuid NULL REFERENCES owner_finance_private.pockets(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'lainnya' CHECK (char_length(category) <= 60),
  sub_category text NULL CHECK (sub_category IS NULL OR char_length(sub_category) <= 60),
  income_source text NULL CHECK (income_source IS NULL OR income_source IN (
    'salary','ebrystore_draw','freelance','passive_income','crypto_profit','gift','other'
  )),
  amount_idr bigint NOT NULL CHECK (amount_idr <> 0),
  fee_idr bigint NOT NULL DEFAULT 0 CHECK (fee_idr >= 0),
  merchant_clean text NULL CHECK (merchant_clean IS NULL OR char_length(merchant_clean) <= 100),
  note text NULL CHECK (note IS NULL OR char_length(note) <= 500),
  tags text[] NOT NULL DEFAULT '{}'::text[],
  reimbursement_status text NULL CHECK (reimbursement_status IS NULL OR reimbursement_status IN ('unclaimed','submitted','paid')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NULL,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_of_tx_owner_idempotency
  ON owner_finance_private.transactions (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_of_tx_owner_occurred
  ON owner_finance_private.transactions (owner_id, occurred_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_of_tx_owner_type_cat
  ON owner_finance_private.transactions (owner_id, tx_type, category)
  WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 5. Saving Deposits Bridge (Jalur 1 QRIS PG, Jalur 2 Rp0 MDR, Jalur 3 Profit Sweep)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.saving_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  deposit_number text NOT NULL UNIQUE,
  mode text NOT NULL CHECK (mode IN ('qris_pg','direct_zero_fee','profit_sweep')),
  provider text NULL CHECK (provider IS NULL OR provider IN ('sennpayy','digitalpedia','sumopod','manual','ebrystore_profit')),
  provider_payment_id text NULL,
  qr_reference text NULL,
  qr_payload text NULL,
  target_account_id uuid NULL REFERENCES owner_finance_private.accounts(id) ON DELETE SET NULL,
  amount_idr bigint NOT NULL CHECK (amount_idr > 0),
  estimated_mdr_idr bigint NOT NULL DEFAULT 0 CHECK (estimated_mdr_idr >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','cancelled')),
  clearing_status text NOT NULL DEFAULT 'not_applicable' CHECK (clearing_status IN ('not_applicable','awaiting_settlement','transferred_to_personal')),
  split_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text NULL CHECK (note IS NULL OR char_length(note) <= 300),
  expires_at timestamptz NULL,
  paid_at timestamptz NULL,
  cleared_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_deposits_owner_status
  ON owner_finance_private.saving_deposits (owner_id, status, clearing_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Auto-Split Allocation Rules
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.allocation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  trigger_type text NOT NULL DEFAULT 'saving_deposit' CHECK (trigger_type IN ('salary','saving_deposit','ebrystore_draw','windfall')),
  splits jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_alloc_owner ON owner_finance_private.allocation_rules (owner_id, is_active);

-- ----------------------------------------------------------------------------
-- 7. Monthly Envelope Budgets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month text NOT NULL CHECK (period_month ~ '^\d{4}-\d{2}$'),
  category text NOT NULL CHECK (char_length(trim(category)) BETWEEN 1 AND 60),
  budget_idr bigint NOT NULL CHECK (budget_idr >= 0),
  rollover_enabled boolean NOT NULL DEFAULT false,
  rollover_carried_idr bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, period_month, category)
);

CREATE INDEX IF NOT EXISTS idx_of_budgets_owner_period
  ON owner_finance_private.budgets (owner_id, period_month);

-- ----------------------------------------------------------------------------
-- 8. Recurring Bills & Subscriptions Radar
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.recurring_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  category text NOT NULL DEFAULT 'langganan' CHECK (char_length(category) <= 50),
  amount_idr bigint NOT NULL CHECK (amount_idr > 0),
  cadence text NOT NULL DEFAULT 'monthly' CHECK (cadence IN ('weekly','monthly','quarterly','yearly')),
  next_due_date date NOT NULL,
  account_id uuid NULL REFERENCES owner_finance_private.accounts(id) ON DELETE SET NULL,
  auto_remind_days smallint NOT NULL DEFAULT 3 CHECK (auto_remind_days BETWEEN 0 AND 30),
  is_business_opex boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_bills_owner_due
  ON owner_finance_private.recurring_bills (owner_id, is_active, next_due_date);

-- ----------------------------------------------------------------------------
-- 9. Multi-Asset Investments (IDX, Reksadana, SBN, Gold, Deposit, US, Crypto Spot, Physical)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.investments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  asset_class text NOT NULL CHECK (asset_class IN (
    'idx_stock','mutual_fund','sbn','gold','deposit','us_equity','crypto_spot','physical'
  )),
  symbol text NOT NULL CHECK (char_length(trim(symbol)) BETWEEN 1 AND 24),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 100),
  platform text NOT NULL DEFAULT '' CHECK (char_length(platform) <= 60),
  quantity numeric(24, 8) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  avg_buy_price_idr numeric(24, 4) NOT NULL DEFAULT 0 CHECK (avg_buy_price_idr >= 0),
  current_price_idr numeric(24, 4) NOT NULL DEFAULT 0 CHECK (current_price_idr >= 0),
  target_allocation_bps integer NOT NULL DEFAULT 0 CHECK (target_allocation_bps BETWEEN 0 AND 10000),
  is_sharia boolean NOT NULL DEFAULT false,
  maturity_date date NULL,
  coupon_rate_bps integer NOT NULL DEFAULT 0 CHECK (coupon_rate_bps BETWEEN 0 AND 5000),
  thesis_note text NULL CHECK (thesis_note IS NULL OR char_length(thesis_note) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_inv_owner_class
  ON owner_finance_private.investments (owner_id, asset_class);

-- ----------------------------------------------------------------------------
-- 10. Debts & Receivables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.debts_receivables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('debt','receivable')),
  counterparty text NOT NULL CHECK (char_length(trim(counterparty)) BETWEEN 1 AND 100),
  category text NOT NULL DEFAULT 'pribadi' CHECK (char_length(category) <= 50),
  principal_idr bigint NOT NULL CHECK (principal_idr > 0),
  remaining_idr bigint NOT NULL CHECK (remaining_idr >= 0),
  interest_rate_bps integer NOT NULL DEFAULT 0 CHECK (interest_rate_bps BETWEEN 0 AND 10000),
  monthly_payment_idr bigint NOT NULL DEFAULT 0 CHECK (monthly_payment_idr >= 0),
  due_date date NULL,
  is_productive boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paid','written_off')),
  note text NULL CHECK (note IS NULL OR char_length(note) <= 400),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_debt_owner_kind
  ON owner_finance_private.debts_receivables (owner_id, kind, status);

-- ----------------------------------------------------------------------------
-- 11. Pump.fun / Solana / Multi-Chain Memecoin Watchlist & Deployer Denylist
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.crypto_watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chain text NOT NULL DEFAULT 'solana' CHECK (chain IN ('solana','base','bsc','ethereum')),
  token_address text NOT NULL CHECK (char_length(trim(token_address)) BETWEEN 16 AND 128),
  symbol text NOT NULL DEFAULT 'TOKEN' CHECK (char_length(symbol) <= 32),
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 100),
  folder text NOT NULL DEFAULT 'pantauan' CHECK (char_length(folder) <= 40),
  is_denylisted boolean NOT NULL DEFAULT false,
  last_safety_score smallint NULL CHECK (last_safety_score IS NULL OR last_safety_score BETWEEN 0 AND 100),
  last_ai_score smallint NULL CHECK (last_ai_score IS NULL OR last_ai_score BETWEEN 0 AND 100),
  last_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, chain, token_address)
);

CREATE INDEX IF NOT EXISTS idx_of_watchlist_owner
  ON owner_finance_private.crypto_watchlist (owner_id, is_denylisted, updated_at DESC);

-- ----------------------------------------------------------------------------
-- 12. Paper Trading Shadow AI + Real Logged Trade Journal & Profit Skimming
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.crypto_paper_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'paper' CHECK (mode IN ('paper','real_logged')),
  chain text NOT NULL DEFAULT 'solana' CHECK (chain IN ('solana','base','bsc','ethereum')),
  token_address text NOT NULL CHECK (char_length(trim(token_address)) BETWEEN 16 AND 128),
  symbol text NOT NULL CHECK (char_length(trim(symbol)) BETWEEN 1 AND 32),
  entry_price_usd numeric(24, 12) NOT NULL CHECK (entry_price_usd > 0),
  exit_price_usd numeric(24, 12) NULL CHECK (exit_price_usd IS NULL OR exit_price_usd > 0),
  size_sol numeric(18, 6) NOT NULL CHECK (size_sol > 0),
  size_idr bigint NOT NULL CHECK (size_idr > 0),
  tp1_pct numeric(10, 2) NOT NULL DEFAULT 100,
  tp2_pct numeric(10, 2) NOT NULL DEFAULT 250,
  sl_pct numeric(10, 2) NOT NULL DEFAULT -25,
  trailing_sl_pct numeric(10, 2) NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed_tp','closed_sl','closed_manual','closed_dev_dump')),
  realized_pnl_idr bigint NOT NULL DEFAULT 0,
  skimmed_amount_idr bigint NOT NULL DEFAULT 0 CHECK (skimmed_amount_idr >= 0),
  skimmed_to_pocket_id uuid NULL REFERENCES owner_finance_private.pockets(id) ON DELETE SET NULL,
  safety_score_at_entry smallint NULL CHECK (safety_score_at_entry IS NULL OR safety_score_at_entry BETWEEN 0 AND 100),
  ai_score_at_entry smallint NULL CHECK (ai_score_at_entry IS NULL OR ai_score_at_entry BETWEEN 0 AND 100),
  mistake_tag text NULL CHECK (mistake_tag IS NULL OR char_length(mistake_tag) <= 60),
  tx_signature text NULL CHECK (tx_signature IS NULL OR char_length(tx_signature) <= 128),
  note text NULL CHECK (note IS NULL OR char_length(note) <= 400),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_of_trades_owner_status
  ON owner_finance_private.crypto_paper_trades (owner_id, mode, status, opened_at DESC);

-- ----------------------------------------------------------------------------
-- 13. Private 9Router CFO Chat History (Isolated from public AI chats)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL CHECK (char_length(content) <= 16000),
  model_used text NULL,
  cost_microusd integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_ai_msg_owner
  ON owner_finance_private.ai_messages (owner_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 14. Immutable Append-Only Audit Trail
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS owner_finance_private.audit_trail (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (char_length(action) <= 80),
  entity_type text NOT NULL CHECK (char_length(entity_type) <= 50),
  entity_id text NULL,
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 300),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_of_audit_owner_created
  ON owner_finance_private.audit_trail (owner_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- Enable & Force Row-Level Security + Revoke All Non-Service Access
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'settings','accounts','pockets','transactions','saving_deposits',
    'allocation_rules','budgets','recurring_bills','investments',
    'debts_receivables','crypto_watchlist','crypto_paper_trades',
    'ai_messages','audit_trail'
  ] LOOP
    EXECUTE format('ALTER TABLE owner_finance_private.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE owner_finance_private.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON TABLE owner_finance_private.%I FROM PUBLIC, anon, authenticated', tbl);
    EXECUTE format('GRANT ALL ON TABLE owner_finance_private.%I TO service_role', tbl);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- RPC 1: Read-Only Live EBRYSTORE Business Truth (Closes Legacy Report Gaps)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_finance_ebrystore_truth(
  _actor_id uuid,
  _period_month text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, digiflazz_private, lhie_private, owner_finance_private
AS $$
DECLARE
  v_month text := COALESCE(NULLIF(trim(_period_month), ''), to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM'));
  v_month_start timestamptz := ((v_month || '-01')::date::timestamp AT TIME ZONE 'Asia/Jakarta');
  v_month_end timestamptz := (((v_month || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Jakarta');
  v_30d_start timestamptz := now() - interval '30 days';

  v_fee_ledger_mtd bigint := 0;
  v_fee_ledger_30d bigint := 0;
  v_fee_breakdown jsonb := '{}'::jsonb;

  v_ppob_gross_mtd bigint := 0;
  v_ppob_cost_mtd bigint := 0;
  v_ppob_profit_mtd bigint := 0;
  v_ppob_profit_30d bigint := 0;
  v_ppob_deposit_idr bigint := 0;

  v_lhie_gross_mtd bigint := 0;
  v_lhie_cost_mtd bigint := 0;
  v_lhie_profit_mtd bigint := 0;
  v_lhie_profit_30d bigint := 0;

  v_service_platform_mtd bigint := 0;
  v_service_platform_30d bigint := 0;
  v_po_verified_mtd bigint := 0;
  v_dp_pending_final_idr bigint := 0;

  v_gateway_mdr_mtd bigint := 0;
  v_topup_mdr_mtd bigint := 0;
  v_disbursement_mtd bigint := 0;
  v_opex_mtd bigint := 0;
  v_ai_cost_microusd bigint := 0;

  v_buyer_credit_liability bigint := 0;
  v_seller_balance_liability bigint := 0;
  v_held_digital bigint := 0;
  v_held_service bigint := 0;
  v_pending_payout_net bigint := 0;
  v_gmv_mtd bigint := 0;
  v_paid_orders_mtd integer := 0;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  -- GMV & paid orders MTD
  SELECT COALESCE(SUM(total), 0)::bigint, COUNT(*)::integer
  INTO v_gmv_mtd, v_paid_orders_mtd
  FROM public.orders
  WHERE is_test_data = false
    AND paid_at IS NOT NULL
    AND paid_at >= v_month_start
    AND paid_at < v_month_end;

  -- Platform fee ledger MTD & 30d
  SELECT COALESCE(SUM(amount), 0)::bigint
  INTO v_fee_ledger_mtd
  FROM public.platform_revenue_ledger
  WHERE created_at >= v_month_start AND created_at < v_month_end;

  SELECT COALESCE(SUM(amount), 0)::bigint
  INTO v_fee_ledger_30d
  FROM public.platform_revenue_ledger
  WHERE created_at >= v_30d_start;

  SELECT COALESCE(jsonb_object_agg(source_type, total_amt), '{}'::jsonb)
  INTO v_fee_breakdown
  FROM (
    SELECT source_type, COALESCE(SUM(amount), 0)::bigint AS total_amt
    FROM public.platform_revenue_ledger
    WHERE created_at >= v_month_start AND created_at < v_month_end
    GROUP BY source_type
  ) s;

  -- TerasPPOB / Digiflazz realized profit + live deposit (safe if schema absent)
  BEGIN
    SELECT
      COALESCE(SUM(selling_price_idr), 0)::bigint,
      COALESCE(SUM(COALESCE(actual_cost_idr, max_cost_idr, 0)), 0)::bigint,
      COALESCE(SUM(selling_price_idr - COALESCE(actual_cost_idr, max_cost_idr, 0)), 0)::bigint
    INTO v_ppob_gross_mtd, v_ppob_cost_mtd, v_ppob_profit_mtd
    FROM digiflazz_private.jobs
    WHERE state = 'succeeded'
      AND created_at >= v_month_start AND created_at < v_month_end;

    SELECT COALESCE(SUM(selling_price_idr - COALESCE(actual_cost_idr, max_cost_idr, 0)), 0)::bigint
    INTO v_ppob_profit_30d
    FROM digiflazz_private.jobs
    WHERE state = 'succeeded' AND created_at >= v_30d_start;

    SELECT COALESCE(last_deposit_idr, 0)::bigint
    INTO v_ppob_deposit_idr
    FROM digiflazz_private.control
    LIMIT 1;
  EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    v_ppob_gross_mtd := 0; v_ppob_cost_mtd := 0; v_ppob_profit_mtd := 0; v_ppob_profit_30d := 0; v_ppob_deposit_idr := 0;
  END;

  -- Lhie Store platform-owned realized profit (excluding white-label reseller spread already in platform_revenue_ledger)
  BEGIN
    SELECT
      COALESCE(SUM(oi.total), 0)::bigint,
      COALESCE(SUM(COALESCE(j.approved_amount, j.max_cost_idr, 0)), 0)::bigint,
      COALESCE(SUM(oi.total - COALESCE(j.approved_amount, j.max_cost_idr, 0)), 0)::bigint
    INTO v_lhie_gross_mtd, v_lhie_cost_mtd, v_lhie_profit_mtd
    FROM lhie_private.jobs j
    JOIN public.order_items oi ON oi.id = j.order_item_id
    WHERE j.state = 'ready'
      AND j.reseller_store_id IS NULL
      AND j.created_at >= v_month_start AND j.created_at < v_month_end;

    SELECT COALESCE(SUM(oi.total - COALESCE(j.approved_amount, j.max_cost_idr, 0)), 0)::bigint
    INTO v_lhie_profit_30d
    FROM lhie_private.jobs j
    JOIN public.order_items oi ON oi.id = j.order_item_id
    WHERE j.state = 'ready'
      AND j.reseller_store_id IS NULL
      AND j.created_at >= v_30d_start;
  EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    v_lhie_gross_mtd := 0; v_lhie_cost_mtd := 0; v_lhie_profit_mtd := 0; v_lhie_profit_30d := 0;
  END;

  -- Bantuan Tugas Platform direct revenue (excluding admin_fee already in fee ledger & excluding TerasPPOB/Lhie)
  SELECT COALESCE(SUM(oi.total), 0)::bigint
  INTO v_service_platform_mtd
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.is_test_data = false
    AND o.paid_at IS NOT NULL
    AND o.status <> 'refunded'
    AND o.order_type = 'service'
    AND oi.store_id IS NULL
    AND o.paid_at >= v_month_start AND o.paid_at < v_month_end;

  SELECT COALESCE(SUM(oi.total), 0)::bigint
  INTO v_service_platform_30d
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.is_test_data = false
    AND o.paid_at IS NOT NULL
    AND o.status <> 'refunded'
    AND o.order_type = 'service'
    AND oi.store_id IS NULL
    AND o.paid_at >= v_30d_start;

  -- Legacy verified PO payments MTD
  BEGIN
    SELECT COALESCE(SUM(amount), 0)::bigint
    INTO v_po_verified_mtd
    FROM public.po_payments
    WHERE status = 'verified'
      AND created_at >= v_month_start AND created_at < v_month_end;
  EXCEPTION WHEN undefined_table THEN
    v_po_verified_mtd := 0;
  END;

  -- Upcoming Pelunasan 50% pipeline on active DP service orders
  BEGIN
    SELECT COALESCE(SUM(amount), 0)::bigint
    INTO v_dp_pending_final_idr
    FROM public.order_payment_stages
    WHERE stage_code IN ('final', 'milestone')
      AND status IN ('locked', 'due');
  EXCEPTION WHEN undefined_table THEN
    v_dp_pending_final_idr := 0;
  END;

  -- Gateway MDR costs (order payments + credit topups, conservative 0.7% estimate when actual null on >100k QRIS)
  SELECT COALESCE(SUM(
    CASE
      WHEN provider IN ('manual', 'credit') THEN 0
      WHEN gateway_fee_actual IS NOT NULL THEN gateway_fee_actual
      WHEN COALESCE(paid_amount, expected_amount, 0) > 100000 THEN ROUND(COALESCE(paid_amount, expected_amount, 0) * 0.007)
      ELSE 0
    END
  ), 0)::bigint
  INTO v_gateway_mdr_mtd
  FROM public.payments
  WHERE status = 'paid'
    AND created_at >= v_month_start AND created_at < v_month_end;

  SELECT COALESCE(SUM(
    CASE
      WHEN provider = 'manual' THEN 0
      WHEN COALESCE(paid_amount, amount, 0) > 100000 THEN ROUND(COALESCE(paid_amount, amount, 0) * 0.007)
      ELSE 0
    END
  ), 0)::bigint
  INTO v_topup_mdr_mtd
  FROM public.credit_topups
  WHERE status = 'paid'
    AND created_at >= v_month_start AND created_at < v_month_end;

  -- Payout disbursement costs MTD
  SELECT COALESCE(SUM(COALESCE(disbursement_fee_actual, 2500)), 0)::bigint
  INTO v_disbursement_mtd
  FROM public.withdrawals
  WHERE status = 'completed'
    AND completed_at >= v_month_start AND completed_at < v_month_end;

  -- Platform OPEX MTD
  BEGIN
    SELECT COALESCE(SUM(amount_idr), 0)::bigint
    INTO v_opex_mtd
    FROM public.platform_operating_expenses
    WHERE period_month = v_month;
  EXCEPTION WHEN undefined_table THEN
    v_opex_mtd := 0;
  END;

  -- 9Router AI monthly cost (micro-USD)
  BEGIN
    SELECT COALESCE(month_global_cost_microusd, 0)::bigint
    INTO v_ai_cost_microusd
    FROM ai_private.provider_config
    LIMIT 1;
  EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    v_ai_cost_microusd := 0;
  END;

  -- Third-party Escrow & Liabilities (point-in-time)
  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
  INTO v_buyer_credit_liability
  FROM public.credit_ledger;

  SELECT COALESCE(SUM(CASE WHEN sl.direction = 'credit' THEN sl.amount ELSE -sl.amount END), 0)::bigint
  INTO v_seller_balance_liability
  FROM public.seller_ledger sl
  JOIN public.stores st ON st.id = sl.store_id
  WHERE COALESCE(st.is_platform, false) = false;

  SELECT COALESCE(SUM(o.subtotal), 0)::bigint
  INTO v_held_digital
  FROM public.digital_order_receipts r
  JOIN public.orders o ON o.id = r.order_id
  WHERE r.status = 'pending' AND o.is_test_data = false AND o.paid_at IS NOT NULL;

  SELECT COALESCE(SUM(o.subtotal), 0)::bigint
  INTO v_held_service
  FROM public.marketplace_service_orders mso
  JOIN public.orders o ON o.id = mso.order_id
  WHERE mso.accepted_delivery_id IS NULL
    AND mso.work_state NOT IN ('accepted', 'refunded', 'cancelled')
    AND o.is_test_data = false
    AND o.paid_at IS NOT NULL;

  SELECT COALESCE(SUM(net_amount), 0)::bigint
  INTO v_pending_payout_net
  FROM public.withdrawals
  WHERE status IN ('requested', 'approved', 'transferred', 'needs_reconciliation');

  RETURN jsonb_build_object(
    'periodMonth', v_month,
    'gmvMtdIdr', v_gmv_mtd,
    'paidOrdersMtd', v_paid_orders_mtd,
    'feeLedgerMtdIdr', v_fee_ledger_mtd,
    'feeLedger30dIdr', v_fee_ledger_30d,
    'feeBreakdownMtd', v_fee_breakdown,
    'ppobGrossMtdIdr', v_ppob_gross_mtd,
    'ppobCostMtdIdr', v_ppob_cost_mtd,
    'ppobProfitMtdIdr', v_ppob_profit_mtd,
    'ppobProfit30dIdr', v_ppob_profit_30d,
    'ppobDepositIdr', v_ppob_deposit_idr,
    'lhieGrossMtdIdr', v_lhie_gross_mtd,
    'lhieCostMtdIdr', v_lhie_cost_mtd,
    'lhieProfitMtdIdr', v_lhie_profit_mtd,
    'lhieProfit30dIdr', v_lhie_profit_30d,
    'servicePlatformMtdIdr', v_service_platform_mtd,
    'servicePlatform30dIdr', v_service_platform_30d,
    'poVerifiedMtdIdr', v_po_verified_mtd,
    'dpPendingFinalIdr', v_dp_pending_final_idr,
    'gatewayMdrMtdIdr', v_gateway_mdr_mtd,
    'topupMdrMtdIdr', v_topup_mdr_mtd,
    'disbursementCostMtdIdr', v_disbursement_mtd,
    'opexMtdIdr', v_opex_mtd,
    'aiCostMicrousdMtd', v_ai_cost_microusd,
    'buyerCreditLiabilityIdr', GREATEST(0, v_buyer_credit_liability),
    'sellerBalanceLiabilityIdr', GREATEST(0, v_seller_balance_liability),
    'heldDigitalEscrowIdr', GREATEST(0, v_held_digital),
    'heldServiceEscrowIdr', GREATEST(0, v_held_service),
    'pendingPayoutNetIdr', GREATEST(0, v_pending_payout_net)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_finance_ebrystore_truth(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_finance_ebrystore_truth(uuid, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 2: Load Complete Owner Finance OS State in One Round-Trip
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_finance_get_state(
  _actor_id uuid,
  _period_month text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, owner_finance_private
AS $$
DECLARE
  v_month text := COALESCE(NULLIF(trim(_period_month), ''), to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM'));
  v_settings jsonb;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  INSERT INTO owner_finance_private.settings (owner_id)
  VALUES (_actor_id)
  ON CONFLICT (owner_id) DO NOTHING;

  SELECT to_jsonb(s) INTO v_settings
  FROM owner_finance_private.settings s
  WHERE s.owner_id = _actor_id;

  RETURN jsonb_build_object(
    'periodMonth', v_month,
    'settings', v_settings,
    'accounts', COALESCE((
      SELECT jsonb_agg(to_jsonb(a) ORDER BY a.is_archived ASC, a.account_type ASC, a.name ASC)
      FROM owner_finance_private.accounts a
      WHERE a.owner_id = _actor_id
    ), '[]'::jsonb),
    'pockets', COALESCE((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.is_archived ASC, p.priority_rank ASC, p.name ASC)
      FROM owner_finance_private.pockets p
      WHERE p.owner_id = _actor_id
    ), '[]'::jsonb),
    'transactions', COALESCE((
      SELECT jsonb_agg(to_jsonb(t))
      FROM (
        SELECT * FROM owner_finance_private.transactions
        WHERE owner_id = _actor_id AND deleted_at IS NULL
        ORDER BY occurred_at DESC, created_at DESC
        LIMIT 200
      ) t
    ), '[]'::jsonb),
    'savingDeposits', COALESCE((
      SELECT jsonb_agg(to_jsonb(d))
      FROM (
        SELECT * FROM owner_finance_private.saving_deposits
        WHERE owner_id = _actor_id
        ORDER BY created_at DESC
        LIMIT 60
      ) d
    ), '[]'::jsonb),
    'allocationRules', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.is_active DESC, r.name ASC)
      FROM owner_finance_private.allocation_rules r
      WHERE r.owner_id = _actor_id
    ), '[]'::jsonb),
    'budgets', COALESCE((
      SELECT jsonb_agg(to_jsonb(b) ORDER BY b.category ASC)
      FROM owner_finance_private.budgets b
      WHERE b.owner_id = _actor_id AND b.period_month = v_month
    ), '[]'::jsonb),
    'recurringBills', COALESCE((
      SELECT jsonb_agg(to_jsonb(rb) ORDER BY rb.is_active DESC, rb.next_due_date ASC)
      FROM owner_finance_private.recurring_bills rb
      WHERE rb.owner_id = _actor_id
    ), '[]'::jsonb),
    'investments', COALESCE((
      SELECT jsonb_agg(to_jsonb(inv) ORDER BY inv.asset_class ASC, inv.symbol ASC)
      FROM owner_finance_private.investments inv
      WHERE inv.owner_id = _actor_id
    ), '[]'::jsonb),
    'debtsReceivables', COALESCE((
      SELECT jsonb_agg(to_jsonb(dr) ORDER BY dr.status ASC, dr.due_date ASC NULLS LAST)
      FROM owner_finance_private.debts_receivables dr
      WHERE dr.owner_id = _actor_id
    ), '[]'::jsonb),
    'cryptoWatchlist', COALESCE((
      SELECT jsonb_agg(to_jsonb(cw) ORDER BY cw.is_denylisted ASC, cw.updated_at DESC)
      FROM owner_finance_private.crypto_watchlist cw
      WHERE cw.owner_id = _actor_id
    ), '[]'::jsonb),
    'cryptoPaperTrades', COALESCE((
      SELECT jsonb_agg(to_jsonb(ct))
      FROM (
        SELECT * FROM owner_finance_private.crypto_paper_trades
        WHERE owner_id = _actor_id
        ORDER BY opened_at DESC
        LIMIT 120
      ) ct
    ), '[]'::jsonb),
    'aiMessages', COALESCE((
      SELECT jsonb_agg(to_jsonb(am) ORDER BY am.created_at ASC)
      FROM (
        SELECT * FROM owner_finance_private.ai_messages
        WHERE owner_id = _actor_id
        ORDER BY created_at DESC
        LIMIT 30
      ) am
    ), '[]'::jsonb),
    'auditTrail', COALESCE((
      SELECT jsonb_agg(to_jsonb(au))
      FROM (
        SELECT * FROM owner_finance_private.audit_trail
        WHERE owner_id = _actor_id
        ORDER BY created_at DESC
        LIMIT 40
      ) au
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_finance_get_state(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_finance_get_state(uuid, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 3: Atomic Account Reconcile ("Cocokkan Saldo Asli")
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_finance_reconcile_account(
  _actor_id uuid,
  _account_id uuid,
  _actual_balance_idr bigint,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, owner_finance_private
AS $$
DECLARE
  v_acc owner_finance_private.accounts%ROWTYPE;
  v_delta bigint;
  v_tx_id uuid := NULL;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  SELECT * INTO v_acc
  FROM owner_finance_private.accounts
  WHERE id = _account_id AND owner_id = _actor_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND';
  END IF;

  v_delta := _actual_balance_idr - v_acc.balance_idr;

  UPDATE owner_finance_private.accounts
  SET balance_idr = _actual_balance_idr,
      last_reconciled_at = now(),
      updated_at = now()
  WHERE id = v_acc.id;

  IF v_delta <> 0 THEN
    INSERT INTO owner_finance_private.transactions (
      owner_id, tx_type, source_channel, account_id, category, amount_idr, note
    )
    VALUES (
      _actor_id,
      'reconciliation',
      'reconcile',
      v_acc.id,
      'rekonsiliasi_saldo',
      v_delta,
      COALESCE(NULLIF(trim(_note), ''), 'Penyesuaian saldo aktual: ' || v_acc.name)
    )
    RETURNING id INTO v_tx_id;
  END IF;

  INSERT INTO owner_finance_private.audit_trail (owner_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    _actor_id,
    'account.reconcile',
    'account',
    v_acc.id::text,
    'Rekonsiliasi ' || v_acc.safe_alias || ' (selisih Rp' || v_delta::text || ')',
    jsonb_build_object('previous', v_acc.balance_idr, 'actual', _actual_balance_idr, 'delta', v_delta)
  );

  RETURN jsonb_build_object(
    'accountId', v_acc.id,
    'previousBalanceIdr', v_acc.balance_idr,
    'actualBalanceIdr', _actual_balance_idr,
    'deltaIdr', v_delta,
    'transactionId', v_tx_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_finance_reconcile_account(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_finance_reconcile_account(uuid, uuid, bigint, text) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 4: Atomic Ledger Transaction + Balance/Pocket Update
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_finance_record_transaction(
  _actor_id uuid,
  _payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, owner_finance_private
AS $$
DECLARE
  v_tx_type text := _payload->>'txType';
  v_source text := COALESCE(NULLIF(_payload->>'sourceChannel', ''), 'manual');
  v_acc_id uuid := NULLIF(_payload->>'accountId', '')::uuid;
  v_to_acc_id uuid := NULLIF(_payload->>'toAccountId', '')::uuid;
  v_pocket_id uuid := NULLIF(_payload->>'pocketId', '')::uuid;
  v_amount bigint := (_payload->>'amountIdr')::bigint;
  v_fee bigint := GREATEST(0, COALESCE((_payload->>'feeIdr')::bigint, 0));
  v_category text := COALESCE(NULLIF(trim(_payload->>'category'), ''), 'lainnya');
  v_sub text := NULLIF(trim(_payload->>'subCategory'), '');
  v_income_src text := NULLIF(trim(_payload->>'incomeSource'), '');
  v_merchant text := NULLIF(trim(_payload->>'merchantClean'), '');
  v_note text := NULLIF(trim(_payload->>'note'), '');
  v_reimb text := NULLIF(trim(_payload->>'reimbursementStatus'), '');
  v_idem text := NULLIF(trim(_payload->>'idempotencyKey'), '');
  v_occurred timestamptz := COALESCE(NULLIF(_payload->>'occurredAt', '')::timestamptz, now());
  v_tags text[] := COALESCE(
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(_payload->'tags', '[]'::jsonb))),
    '{}'::text[]
  );
  v_existing owner_finance_private.transactions%ROWTYPE;
  v_inserted owner_finance_private.transactions%ROWTYPE;
  v_abs_amt bigint := abs(v_amount);
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  IF v_amount IS NULL OR v_amount = 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM owner_finance_private.transactions
    WHERE owner_id = _actor_id AND idempotency_key = v_idem;
    IF FOUND THEN
      RETURN jsonb_build_object('duplicate', true, 'transaction', to_jsonb(v_existing));
    END IF;
  END IF;

  IF v_acc_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM owner_finance_private.accounts WHERE id = v_acc_id AND owner_id = _actor_id
  ) THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND';
  END IF;

  IF v_to_acc_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM owner_finance_private.accounts WHERE id = v_to_acc_id AND owner_id = _actor_id
  ) THEN
    RAISE EXCEPTION 'TARGET_ACCOUNT_NOT_FOUND';
  END IF;

  IF v_pocket_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM owner_finance_private.pockets WHERE id = v_pocket_id AND owner_id = _actor_id
  ) THEN
    RAISE EXCEPTION 'POCKET_NOT_FOUND';
  END IF;

  INSERT INTO owner_finance_private.transactions (
    owner_id, tx_type, source_channel, account_id, to_account_id, pocket_id,
    category, sub_category, income_source, amount_idr, fee_idr, merchant_clean,
    note, tags, reimbursement_status, occurred_at, idempotency_key
  )
  VALUES (
    _actor_id, v_tx_type, v_source, v_acc_id, v_to_acc_id, v_pocket_id,
    v_category, v_sub, v_income_src, v_abs_amt, v_fee, v_merchant,
    v_note, v_tags, v_reimb, v_occurred, v_idem
  )
  RETURNING * INTO v_inserted;

  -- Update account balances cleanly according to tx_type
  IF v_tx_type IN ('income', 'owner_draw', 'investment_sell', 'profit_skim', 'reimbursement') THEN
    IF v_acc_id IS NOT NULL THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr + v_abs_amt - v_fee, updated_at = now()
      WHERE id = v_acc_id AND owner_id = _actor_id;
    END IF;
  ELSIF v_tx_type IN ('expense', 'capital_injection', 'investment_buy', 'debt_payment') THEN
    IF v_acc_id IS NOT NULL THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr - v_abs_amt - v_fee, updated_at = now()
      WHERE id = v_acc_id AND owner_id = _actor_id;
    END IF;
  ELSIF v_tx_type = 'transfer' THEN
    IF v_acc_id IS NOT NULL THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr - v_abs_amt - v_fee, updated_at = now()
      WHERE id = v_acc_id AND owner_id = _actor_id;
    END IF;
    IF v_to_acc_id IS NOT NULL THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr + v_abs_amt, updated_at = now()
      WHERE id = v_to_acc_id AND owner_id = _actor_id;
    END IF;
  ELSIF v_tx_type = 'saving_deposit' THEN
    IF v_acc_id IS NOT NULL AND v_to_acc_id IS NOT NULL AND v_acc_id <> v_to_acc_id THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr - v_abs_amt - v_fee, updated_at = now()
      WHERE id = v_acc_id AND owner_id = _actor_id;
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr + v_abs_amt, updated_at = now()
      WHERE id = v_to_acc_id AND owner_id = _actor_id;
    ELSIF v_acc_id IS NOT NULL THEN
      UPDATE owner_finance_private.accounts
      SET balance_idr = balance_idr + v_abs_amt - v_fee, updated_at = now()
      WHERE id = v_acc_id AND owner_id = _actor_id;
    END IF;
  END IF;

  -- Update pocket balance when targeted
  IF v_pocket_id IS NOT NULL THEN
    IF v_tx_type IN ('saving_deposit', 'profit_skim', 'income', 'owner_draw') THEN
      UPDATE owner_finance_private.pockets
      SET current_idr = current_idr + v_abs_amt, updated_at = now()
      WHERE id = v_pocket_id AND owner_id = _actor_id;
    ELSIF v_tx_type = 'expense' THEN
      UPDATE owner_finance_private.pockets
      SET current_idr = GREATEST(0, current_idr - v_abs_amt), updated_at = now()
      WHERE id = v_pocket_id AND owner_id = _actor_id;
    END IF;
  END IF;

  INSERT INTO owner_finance_private.audit_trail (owner_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    _actor_id,
    'transaction.create',
    'transaction',
    v_inserted.id::text,
    v_tx_type || ' ' || v_category || ' Rp' || v_abs_amt::text,
    jsonb_build_object('txType', v_tx_type, 'sourceChannel', v_source, 'amountIdr', v_abs_amt)
  );

  RETURN jsonb_build_object('duplicate', false, 'transaction', to_jsonb(v_inserted));
END;
$$;

REVOKE ALL ON FUNCTION public.owner_finance_record_transaction(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_finance_record_transaction(uuid, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- RPC 5: Unified Whitelisted CRUD & State Transitions for Owner Finance OS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_finance_mutate(
  _actor_id uuid,
  _entity text,
  _action text,
  _payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, owner_finance_private
AS $$
DECLARE
  v_id uuid := NULLIF(_payload->>'id', '')::uuid;
  v_row jsonb;
  v_split jsonb;
  v_dep owner_finance_private.saving_deposits%ROWTYPE;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  -- SETTINGS
  IF _entity = 'settings' AND _action = 'upsert' THEN
    INSERT INTO owner_finance_private.settings (owner_id) VALUES (_actor_id) ON CONFLICT (owner_id) DO NOTHING;
    UPDATE owner_finance_private.settings
    SET
      fiscal_month_start_day = COALESCE((_payload->>'fiscalMonthStartDay')::smallint, fiscal_month_start_day),
      emergency_fund_months = COALESCE((_payload->>'emergencyFundMonths')::smallint, emergency_fund_months),
      daily_spending_cap_idr = COALESCE((_payload->>'dailySpendingCapIdr')::bigint, daily_spending_cap_idr),
      pf_owner_pay_bps = COALESCE((_payload->>'pfOwnerPayBps')::integer, pf_owner_pay_bps),
      pf_business_reserve_bps = COALESCE((_payload->>'pfBusinessReserveBps')::integer, pf_business_reserve_bps),
      pf_investment_bps = COALESCE((_payload->>'pfInvestmentBps')::integer, pf_investment_bps),
      pf_tax_zakat_bps = COALESCE((_payload->>'pfTaxZakatBps')::integer, pf_tax_zakat_bps),
      pf_profit_vault_bps = COALESCE((_payload->>'pfProfitVaultBps')::integer, pf_profit_vault_bps),
      degen_max_networth_bps = COALESCE((_payload->>'degenMaxNetworthBps')::integer, degen_max_networth_bps),
      degen_monthly_loss_cap_idr = COALESCE((_payload->>'degenMonthlyLossCapIdr')::bigint, degen_monthly_loss_cap_idr),
      degen_max_single_pos_bps = COALESCE((_payload->>'degenMaxSinglePosBps')::integer, degen_max_single_pos_bps),
      degen_max_open_positions = COALESCE((_payload->>'degenMaxOpenPositions')::smallint, degen_max_open_positions),
      degen_cooldown_until = CASE
        WHEN _payload ? 'clearCooldown' AND (_payload->>'clearCooldown')::boolean THEN NULL
        WHEN _payload ? 'degenCooldownUntil' THEN NULLIF(_payload->>'degenCooldownUntil', '')::timestamptz
        ELSE degen_cooldown_until
      END,
      qris_deposit_daily_cap_idr = COALESCE((_payload->>'qrisDepositDailyCapIdr')::bigint, qris_deposit_daily_cap_idr),
      qris_deposit_monthly_cap_idr = COALESCE((_payload->>'qrisDepositMonthlyCapIdr')::bigint, qris_deposit_monthly_cap_idr),
      ptkp_code = COALESCE(NULLIF(_payload->>'ptkpCode', ''), ptkp_code),
      gold_price_per_gram_idr = COALESCE((_payload->>'goldPricePerGramIdr')::bigint, gold_price_per_gram_idr),
      usd_to_idr = COALESCE((_payload->>'usdToIdr')::integer, usd_to_idr),
      sol_to_usd = COALESCE((_payload->>'solToUsd')::numeric, sol_to_usd),
      privacy_default_masked = COALESCE((_payload->>'privacyDefaultMasked')::boolean, privacy_default_masked),
      telegram_alerts_enabled = COALESCE((_payload->>'telegramAlertsEnabled')::boolean, telegram_alerts_enabled),
      updated_at = now()
    WHERE owner_id = _actor_id
    RETURNING to_jsonb(settings.*) INTO v_row;

  -- ACCOUNT
  ELSIF _entity = 'account' AND _action = 'upsert' THEN
    IF v_id IS NULL THEN
      INSERT INTO owner_finance_private.accounts (
        owner_id, name, safe_alias, institution, account_type, currency,
        balance_idr, credit_limit_idr, annual_interest_bps, public_wallet_address, wallet_chain
      )
      VALUES (
        _actor_id,
        trim(_payload->>'name'),
        COALESCE(NULLIF(trim(_payload->>'safeAlias'), ''), trim(_payload->>'name')),
        COALESCE(trim(_payload->>'institution'), ''),
        _payload->>'accountType',
        COALESCE(NULLIF(_payload->>'currency', ''), 'IDR'),
        COALESCE((_payload->>'balanceIdr')::bigint, 0),
        COALESCE((_payload->>'creditLimitIdr')::bigint, 0),
        COALESCE((_payload->>'annualInterestBps')::integer, 0),
        NULLIF(trim(_payload->>'publicWalletAddress'), ''),
        NULLIF(trim(_payload->>'walletChain'), '')
      )
      RETURNING to_jsonb(accounts.*) INTO v_row;
    ELSE
      UPDATE owner_finance_private.accounts
      SET
        name = COALESCE(NULLIF(trim(_payload->>'name'), ''), name),
        safe_alias = COALESCE(NULLIF(trim(_payload->>'safeAlias'), ''), safe_alias),
        institution = COALESCE(_payload->>'institution', institution),
        credit_limit_idr = COALESCE((_payload->>'creditLimitIdr')::bigint, credit_limit_idr),
        annual_interest_bps = COALESCE((_payload->>'annualInterestBps')::integer, annual_interest_bps),
        public_wallet_address = CASE WHEN _payload ? 'publicWalletAddress' THEN NULLIF(trim(_payload->>'publicWalletAddress'), '') ELSE public_wallet_address END,
        wallet_chain = CASE WHEN _payload ? 'walletChain' THEN NULLIF(trim(_payload->>'walletChain'), '') ELSE wallet_chain END,
        is_archived = COALESCE((_payload->>'isArchived')::boolean, is_archived),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(accounts.*) INTO v_row;
    END IF;

  -- POCKET
  ELSIF _entity = 'pocket' AND _action = 'upsert' THEN
    IF v_id IS NULL THEN
      INSERT INTO owner_finance_private.pockets (
        owner_id, account_id, name, category, target_idr, current_idr,
        target_date, priority_rank, is_locked, is_emergency_fund, is_degen_bucket
      )
      VALUES (
        _actor_id,
        NULLIF(_payload->>'accountId', '')::uuid,
        trim(_payload->>'name'),
        COALESCE(NULLIF(trim(_payload->>'category'), ''), 'tabungan'),
        COALESCE((_payload->>'targetIdr')::bigint, 0),
        COALESCE((_payload->>'currentIdr')::bigint, 0),
        NULLIF(_payload->>'targetDate', '')::date,
        COALESCE((_payload->>'priorityRank')::smallint, 5),
        COALESCE((_payload->>'isLocked')::boolean, false),
        COALESCE((_payload->>'isEmergencyFund')::boolean, false),
        COALESCE((_payload->>'isDegenBucket')::boolean, false)
      )
      RETURNING to_jsonb(pockets.*) INTO v_row;
    ELSE
      UPDATE owner_finance_private.pockets
      SET
        account_id = CASE WHEN _payload ? 'accountId' THEN NULLIF(_payload->>'accountId', '')::uuid ELSE account_id END,
        name = COALESCE(NULLIF(trim(_payload->>'name'), ''), name),
        category = COALESCE(NULLIF(trim(_payload->>'category'), ''), category),
        target_idr = COALESCE((_payload->>'targetIdr')::bigint, target_idr),
        current_idr = COALESCE((_payload->>'currentIdr')::bigint, current_idr),
        target_date = CASE WHEN _payload ? 'targetDate' THEN NULLIF(_payload->>'targetDate', '')::date ELSE target_date END,
        priority_rank = COALESCE((_payload->>'priorityRank')::smallint, priority_rank),
        is_locked = COALESCE((_payload->>'isLocked')::boolean, is_locked),
        is_emergency_fund = COALESCE((_payload->>'isEmergencyFund')::boolean, is_emergency_fund),
        is_degen_bucket = COALESCE((_payload->>'isDegenBucket')::boolean, is_degen_bucket),
        is_archived = COALESCE((_payload->>'isArchived')::boolean, is_archived),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(pockets.*) INTO v_row;
    END IF;

  -- SAVING DEPOSIT (CREATE / SETTLE / CLEAR)
  ELSIF _entity = 'saving_deposit' AND _action = 'create' THEN
    INSERT INTO owner_finance_private.saving_deposits (
      owner_id, deposit_number, mode, provider, provider_payment_id, qr_reference, qr_payload,
      target_account_id, amount_idr, estimated_mdr_idr, status, clearing_status, split_snapshot, note, expires_at, paid_at
    )
    VALUES (
      _actor_id,
      _payload->>'depositNumber',
      _payload->>'mode',
      NULLIF(_payload->>'provider', ''),
      NULLIF(_payload->>'providerPaymentId', ''),
      NULLIF(_payload->>'qrReference', ''),
      NULLIF(_payload->>'qrPayload', ''),
      NULLIF(_payload->>'targetAccountId', '')::uuid,
      (_payload->>'amountIdr')::bigint,
      COALESCE((_payload->>'estimatedMdrIdr')::bigint, 0),
      COALESCE(NULLIF(_payload->>'status', ''), 'pending'),
      COALESCE(NULLIF(_payload->>'clearingStatus', ''), 'not_applicable'),
      COALESCE(_payload->'splitSnapshot', '[]'::jsonb),
      NULLIF(trim(_payload->>'note'), ''),
      NULLIF(_payload->>'expiresAt', '')::timestamptz,
      CASE WHEN COALESCE(_payload->>'status', 'pending') = 'paid' THEN now() ELSE NULL END
    )
    RETURNING * INTO v_dep;

    IF v_dep.status = 'paid' THEN
      IF v_dep.target_account_id IS NOT NULL THEN
        UPDATE owner_finance_private.accounts
        SET balance_idr = balance_idr + v_dep.amount_idr, updated_at = now()
        WHERE id = v_dep.target_account_id AND owner_id = _actor_id;
      END IF;
      FOR v_split IN SELECT * FROM jsonb_array_elements(v_dep.split_snapshot) LOOP
        IF NULLIF(v_split->>'pocketId', '') IS NOT NULL AND COALESCE((v_split->>'amountIdr')::bigint, 0) > 0 THEN
          UPDATE owner_finance_private.pockets
          SET current_idr = current_idr + (v_split->>'amountIdr')::bigint, updated_at = now()
          WHERE id = (v_split->>'pocketId')::uuid AND owner_id = _actor_id;
        END IF;
      END LOOP;
      INSERT INTO owner_finance_private.transactions (
        owner_id, tx_type, source_channel, account_id, category, amount_idr, fee_idr, note, idempotency_key
      )
      VALUES (
        _actor_id,
        CASE WHEN v_dep.mode = 'profit_sweep' THEN 'owner_draw' ELSE 'saving_deposit' END,
        CASE WHEN v_dep.mode = 'profit_sweep' THEN 'profit_sweep' WHEN v_dep.mode = 'qris_pg' THEN 'qris_pg' ELSE 'manual' END,
        v_dep.target_account_id,
        'tabungan',
        v_dep.amount_idr,
        v_dep.estimated_mdr_idr,
        COALESCE(v_dep.note, 'Setor tabungan ' || v_dep.deposit_number),
        'savdep:' || v_dep.deposit_number
      )
      ON CONFLICT DO NOTHING;
    END IF;
    v_row := to_jsonb(v_dep);

  ELSIF _entity = 'saving_deposit' AND _action = 'settle' THEN
    SELECT * INTO v_dep
    FROM owner_finance_private.saving_deposits
    WHERE id = v_id AND owner_id = _actor_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'DEPOSIT_NOT_FOUND'; END IF;

    IF v_dep.status <> 'paid' THEN
      UPDATE owner_finance_private.saving_deposits
      SET status = 'paid',
          clearing_status = CASE WHEN mode = 'qris_pg' THEN 'awaiting_settlement' ELSE clearing_status END,
          paid_at = now(),
          updated_at = now()
      WHERE id = v_dep.id
      RETURNING * INTO v_dep;

      IF v_dep.target_account_id IS NOT NULL THEN
        UPDATE owner_finance_private.accounts
        SET balance_idr = balance_idr + v_dep.amount_idr, updated_at = now()
        WHERE id = v_dep.target_account_id AND owner_id = _actor_id;
      END IF;
      FOR v_split IN SELECT * FROM jsonb_array_elements(v_dep.split_snapshot) LOOP
        IF NULLIF(v_split->>'pocketId', '') IS NOT NULL AND COALESCE((v_split->>'amountIdr')::bigint, 0) > 0 THEN
          UPDATE owner_finance_private.pockets
          SET current_idr = current_idr + (v_split->>'amountIdr')::bigint, updated_at = now()
          WHERE id = (v_split->>'pocketId')::uuid AND owner_id = _actor_id;
        END IF;
      END LOOP;
      INSERT INTO owner_finance_private.transactions (
        owner_id, tx_type, source_channel, account_id, category, amount_idr, fee_idr, note, idempotency_key
      )
      VALUES (
        _actor_id, 'saving_deposit', 'qris_pg', v_dep.target_account_id, 'tabungan',
        v_dep.amount_idr, v_dep.estimated_mdr_idr,
        COALESCE(v_dep.note, 'Setor QRIS ' || v_dep.deposit_number),
        'savdep:' || v_dep.deposit_number
      )
      ON CONFLICT DO NOTHING;
    END IF;
    v_row := to_jsonb(v_dep);

  ELSIF _entity = 'saving_deposit' AND _action = 'mark_cleared' THEN
    UPDATE owner_finance_private.saving_deposits
    SET clearing_status = 'transferred_to_personal', cleared_at = now(), updated_at = now()
    WHERE id = v_id AND owner_id = _actor_id AND status = 'paid'
    RETURNING to_jsonb(saving_deposits.*) INTO v_row;

  -- BUDGET
  ELSIF _entity = 'budget' AND _action = 'upsert' THEN
    INSERT INTO owner_finance_private.budgets (owner_id, period_month, category, budget_idr, rollover_enabled, rollover_carried_idr)
    VALUES (
      _actor_id,
      _payload->>'periodMonth',
      trim(_payload->>'category'),
      (_payload->>'budgetIdr')::bigint,
      COALESCE((_payload->>'rolloverEnabled')::boolean, false),
      COALESCE((_payload->>'rolloverCarriedIdr')::bigint, 0)
    )
    ON CONFLICT (owner_id, period_month, category)
    DO UPDATE SET
      budget_idr = EXCLUDED.budget_idr,
      rollover_enabled = EXCLUDED.rollover_enabled,
      rollover_carried_idr = EXCLUDED.rollover_carried_idr,
      updated_at = now()
    RETURNING to_jsonb(budgets.*) INTO v_row;

  -- RECURRING BILL
  ELSIF _entity = 'recurring_bill' AND _action = 'upsert' THEN
    IF v_id IS NULL THEN
      INSERT INTO owner_finance_private.recurring_bills (
        owner_id, name, category, amount_idr, cadence, next_due_date, account_id, auto_remind_days, is_business_opex
      )
      VALUES (
        _actor_id, trim(_payload->>'name'), COALESCE(NULLIF(trim(_payload->>'category'), ''), 'langganan'),
        (_payload->>'amountIdr')::bigint, COALESCE(NULLIF(_payload->>'cadence', ''), 'monthly'),
        (_payload->>'nextDueDate')::date, NULLIF(_payload->>'accountId', '')::uuid,
        COALESCE((_payload->>'autoRemindDays')::smallint, 3), COALESCE((_payload->>'isBusinessOpex')::boolean, false)
      )
      RETURNING to_jsonb(recurring_bills.*) INTO v_row;
    ELSE
      UPDATE owner_finance_private.recurring_bills
      SET
        name = COALESCE(NULLIF(trim(_payload->>'name'), ''), name),
        amount_idr = COALESCE((_payload->>'amountIdr')::bigint, amount_idr),
        next_due_date = COALESCE(NULLIF(_payload->>'nextDueDate', '')::date, next_due_date),
        is_active = COALESCE((_payload->>'isActive')::boolean, is_active),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(recurring_bills.*) INTO v_row;
    END IF;

  -- INVESTMENT
  ELSIF _entity = 'investment' AND _action = 'upsert' THEN
    IF v_id IS NULL THEN
      INSERT INTO owner_finance_private.investments (
        owner_id, asset_class, symbol, name, platform, quantity, avg_buy_price_idr,
        current_price_idr, target_allocation_bps, is_sharia, maturity_date, coupon_rate_bps, thesis_note
      )
      VALUES (
        _actor_id, _payload->>'assetClass', upper(trim(_payload->>'symbol')), trim(_payload->>'name'),
        COALESCE(trim(_payload->>'platform'), ''), (_payload->>'quantity')::numeric,
        (_payload->>'avgBuyPriceIdr')::numeric, (_payload->>'currentPriceIdr')::numeric,
        COALESCE((_payload->>'targetAllocationBps')::integer, 0), COALESCE((_payload->>'isSharia')::boolean, false),
        NULLIF(_payload->>'maturityDate', '')::date, COALESCE((_payload->>'couponRateBps')::integer, 0),
        NULLIF(trim(_payload->>'thesisNote'), '')
      )
      RETURNING to_jsonb(investments.*) INTO v_row;
    ELSE
      UPDATE owner_finance_private.investments
      SET
        quantity = COALESCE((_payload->>'quantity')::numeric, quantity),
        avg_buy_price_idr = COALESCE((_payload->>'avgBuyPriceIdr')::numeric, avg_buy_price_idr),
        current_price_idr = COALESCE((_payload->>'currentPriceIdr')::numeric, current_price_idr),
        target_allocation_bps = COALESCE((_payload->>'targetAllocationBps')::integer, target_allocation_bps),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(investments.*) INTO v_row;
    END IF;

  -- DEBT / RECEIVABLE
  ELSIF _entity = 'debt_receivable' AND _action = 'upsert' THEN
    IF v_id IS NULL THEN
      INSERT INTO owner_finance_private.debts_receivables (
        owner_id, kind, counterparty, category, principal_idr, remaining_idr,
        interest_rate_bps, monthly_payment_idr, due_date, is_productive, note
      )
      VALUES (
        _actor_id, _payload->>'kind', trim(_payload->>'counterparty'),
        COALESCE(NULLIF(trim(_payload->>'category'), ''), 'pribadi'),
        (_payload->>'principalIdr')::bigint,
        COALESCE((_payload->>'remainingIdr')::bigint, (_payload->>'principalIdr')::bigint),
        COALESCE((_payload->>'interestRateBps')::integer, 0),
        COALESCE((_payload->>'monthlyPaymentIdr')::bigint, 0),
        NULLIF(_payload->>'dueDate', '')::date,
        COALESCE((_payload->>'isProductive')::boolean, false),
        NULLIF(trim(_payload->>'note'), '')
      )
      RETURNING to_jsonb(debts_receivables.*) INTO v_row;
    ELSE
      UPDATE owner_finance_private.debts_receivables
      SET
        remaining_idr = COALESCE((_payload->>'remainingIdr')::bigint, remaining_idr),
        status = COALESCE(NULLIF(_payload->>'status', ''), status),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(debts_receivables.*) INTO v_row;
    END IF;

  -- CRYPTO WATCHLIST
  ELSIF _entity = 'crypto_watchlist' AND _action = 'upsert' THEN
    INSERT INTO owner_finance_private.crypto_watchlist (
      owner_id, chain, token_address, symbol, name, folder, is_denylisted, last_safety_score, last_ai_score, last_snapshot
    )
    VALUES (
      _actor_id,
      COALESCE(NULLIF(_payload->>'chain', ''), 'solana'),
      trim(_payload->>'tokenAddress'),
      COALESCE(NULLIF(trim(_payload->>'symbol'), ''), 'TOKEN'),
      COALESCE(trim(_payload->>'name'), ''),
      COALESCE(NULLIF(trim(_payload->>'folder'), ''), 'pantauan'),
      COALESCE((_payload->>'isDenylisted')::boolean, false),
      (_payload->>'lastSafetyScore')::smallint,
      (_payload->>'lastAiScore')::smallint,
      COALESCE(_payload->'lastSnapshot', '{}'::jsonb)
    )
    ON CONFLICT (owner_id, chain, token_address)
    DO UPDATE SET
      symbol = EXCLUDED.symbol,
      name = EXCLUDED.name,
      folder = EXCLUDED.folder,
      is_denylisted = EXCLUDED.is_denylisted,
      last_safety_score = COALESCE(EXCLUDED.last_safety_score, owner_finance_private.crypto_watchlist.last_safety_score),
      last_ai_score = COALESCE(EXCLUDED.last_ai_score, owner_finance_private.crypto_watchlist.last_ai_score),
      last_snapshot = CASE WHEN EXCLUDED.last_snapshot <> '{}'::jsonb THEN EXCLUDED.last_snapshot ELSE owner_finance_private.crypto_watchlist.last_snapshot END,
      updated_at = now()
    RETURNING to_jsonb(crypto_watchlist.*) INTO v_row;

  -- CRYPTO PAPER / REAL LOGGED TRADE
  ELSIF _entity = 'crypto_trade' AND _action = 'open' THEN
    INSERT INTO owner_finance_private.crypto_paper_trades (
      owner_id, mode, chain, token_address, symbol, entry_price_usd, size_sol, size_idr,
      tp1_pct, tp2_pct, sl_pct, trailing_sl_pct, safety_score_at_entry, ai_score_at_entry, tx_signature, note
    )
    VALUES (
      _actor_id,
      COALESCE(NULLIF(_payload->>'mode', ''), 'paper'),
      COALESCE(NULLIF(_payload->>'chain', ''), 'solana'),
      trim(_payload->>'tokenAddress'),
      trim(_payload->>'symbol'),
      (_payload->>'entryPriceUsd')::numeric,
      (_payload->>'sizeSol')::numeric,
      (_payload->>'sizeIdr')::bigint,
      COALESCE((_payload->>'tp1Pct')::numeric, 100),
      COALESCE((_payload->>'tp2Pct')::numeric, 250),
      COALESCE((_payload->>'slPct')::numeric, -25),
      (_payload->>'trailingSlPct')::numeric,
      (_payload->>'safetyScoreAtEntry')::smallint,
      (_payload->>'aiScoreAtEntry')::smallint,
      NULLIF(trim(_payload->>'txSignature'), ''),
      NULLIF(trim(_payload->>'note'), '')
    )
    RETURNING to_jsonb(crypto_paper_trades.*) INTO v_row;

  ELSIF _entity = 'crypto_trade' AND _action = 'close' THEN
    UPDATE owner_finance_private.crypto_paper_trades
    SET
      exit_price_usd = (_payload->>'exitPriceUsd')::numeric,
      status = COALESCE(NULLIF(_payload->>'status', ''), 'closed_manual'),
      realized_pnl_idr = (_payload->>'realizedPnlIdr')::bigint,
      mistake_tag = NULLIF(trim(_payload->>'mistakeTag'), ''),
      closed_at = now()
    WHERE id = v_id AND owner_id = _actor_id AND status = 'open'
    RETURNING to_jsonb(crypto_paper_trades.*) INTO v_row;

  ELSIF _entity = 'crypto_trade' AND _action = 'skim_profit' THEN
    UPDATE owner_finance_private.crypto_paper_trades
    SET
      skimmed_amount_idr = skimmed_amount_idr + (_payload->>'skimAmountIdr')::bigint,
      skimmed_to_pocket_id = (_payload->>'pocketId')::uuid
    WHERE id = v_id AND owner_id = _actor_id AND realized_pnl_idr > 0
    RETURNING to_jsonb(crypto_paper_trades.*) INTO v_row;

    IF v_row IS NOT NULL THEN
      UPDATE owner_finance_private.pockets
      SET current_idr = current_idr + (_payload->>'skimAmountIdr')::bigint, updated_at = now()
      WHERE id = (_payload->>'pocketId')::uuid AND owner_id = _actor_id;

      INSERT INTO owner_finance_private.transactions (
        owner_id, tx_type, source_channel, pocket_id, category, income_source, amount_idr, note
      )
      VALUES (
        _actor_id, 'profit_skim', 'crypto_skim', (_payload->>'pocketId')::uuid, 'tabungan', 'crypto_profit',
        (_payload->>'skimAmountIdr')::bigint,
        'Profit skim dari trade ' || COALESCE(v_row->>'symbol', 'CRYPTO')
      );
    END IF;

  -- AI CFO MESSAGE
  ELSIF _entity = 'ai_message' AND _action = 'append' THEN
    INSERT INTO owner_finance_private.ai_messages (owner_id, role, content, model_used, cost_microusd)
    VALUES (
      _actor_id,
      _payload->>'role',
      _payload->>'content',
      NULLIF(_payload->>'modelUsed', ''),
      COALESCE((_payload->>'costMicrousd')::integer, 0)
    )
    RETURNING to_jsonb(ai_messages.*) INTO v_row;

  -- SOFT DELETE TRANSACTION
  ELSIF _entity = 'transaction' AND _action = 'soft_delete' THEN
    UPDATE owner_finance_private.transactions
    SET deleted_at = now()
    WHERE id = v_id AND owner_id = _actor_id AND deleted_at IS NULL
    RETURNING to_jsonb(transactions.*) INTO v_row;

  ELSE
    RAISE EXCEPTION 'INVALID_ENTITY_OR_ACTION';
  END IF;

  IF _entity <> 'ai_message' THEN
    INSERT INTO owner_finance_private.audit_trail (owner_id, action, entity_type, entity_id, summary)
    VALUES (_actor_id, _entity || '.' || _action, _entity, COALESCE(v_row->>'id', v_id::text), _entity || ' ' || _action);
  END IF;

  RETURN COALESCE(v_row, '{}'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.owner_finance_mutate(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_finance_mutate(uuid, text, text, jsonb) TO service_role;
