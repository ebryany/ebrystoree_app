-- ============================================================================
-- EBRYSTORE Trenches Memecoin Terminal & 100-Rule Anti-Rug Auto-Sniper
-- Additive migration inside `owner_finance_private` (super_admin ONLY)
--
-- Security by Design:
-- 1. All tables live in private schema `owner_finance_private` (not exposed via PostgREST).
-- 2. Strict `ENABLE + FORCE ROW LEVEL SECURITY`, ZERO policies for `anon`/`authenticated`.
-- 3. `REVOKE ALL` from `PUBLIC, anon, authenticated`.
-- 4. 100% NON-CUSTODIAL: Zero private keys, seed phrases, or signer secrets ever stored.
-- 5. 100% DEFENSIVE ANTI-RUG ONLY: Sniper profiles store defensive safety filters,
--    TP/SL exits, and known-rugger denylist trackers.
-- 6. Access strictly via `service_role`-only `SECURITY DEFINER` RPCs asserting `is_super_admin`.
-- ============================================================================

CREATE TABLE IF NOT EXISTS owner_finance_private.sniper_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  preset_key text NOT NULL DEFAULT 'ultra_safe_anti_rug'
    CHECK (preset_key IN ('ultra_safe_anti_rug', 'balanced_migration', 'early_trench_paper', 'custom')),
  is_active boolean NOT NULL DEFAULT false,
  execution_mode text NOT NULL DEFAULT 'paper_auto'
    CHECK (execution_mode IN ('paper_auto', 'guided_non_custodial')),
  chain text NOT NULL DEFAULT 'solana'
    CHECK (chain IN ('solana', 'base', 'bsc', 'ethereum')),
  target_stage text NOT NULL DEFAULT 'all'
    CHECK (target_stage IN ('all', 'new_pairs', 'final_stretch', 'migrated')),
  buy_amount_sol numeric(14, 6) NOT NULL DEFAULT 0.1 CHECK (buy_amount_sol > 0 AND buy_amount_sol <= 100),
  max_slippage_bps integer NOT NULL DEFAULT 300 CHECK (max_slippage_bps BETWEEN 10 AND 2500),
  priority_fee_tier text NOT NULL DEFAULT 'fast'
    CHECK (priority_fee_tier IN ('normal', 'fast', 'turbo')),
  anti_mev_enabled boolean NOT NULL DEFAULT true,
  jito_tip_sol numeric(12, 6) NOT NULL DEFAULT 0.002 CHECK (jito_tip_sol >= 0 AND jito_tip_sol <= 1),
  tp1_pct numeric(8, 2) NOT NULL DEFAULT 100 CHECK (tp1_pct BETWEEN 10 AND 10000),
  tp2_pct numeric(8, 2) NOT NULL DEFAULT 250 CHECK (tp2_pct BETWEEN 20 AND 25000),
  tp3_pct numeric(8, 2) NOT NULL DEFAULT 500 CHECK (tp3_pct BETWEEN 50 AND 50000),
  sl_pct numeric(8, 2) NOT NULL DEFAULT 25 CHECK (sl_pct BETWEEN 5 AND 95),
  trailing_sl_pct numeric(8, 2) NOT NULL DEFAULT 18 CHECK (trailing_sl_pct BETWEEN 3 AND 75),
  dev_dump_exit_enabled boolean NOT NULL DEFAULT true,
  min_sniper_score integer NOT NULL DEFAULT 78 CHECK (min_sniper_score BETWEEN 40 AND 100),
  rules_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS owner_finance_private.sniper_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES owner_finance_private.sniper_profiles(id) ON DELETE SET NULL,
  trade_id uuid REFERENCES owner_finance_private.crypto_paper_trades(id) ON DELETE SET NULL,
  chain text NOT NULL DEFAULT 'solana'
    CHECK (chain IN ('solana', 'base', 'bsc', 'ethereum')),
  token_address text NOT NULL CHECK (char_length(token_address) BETWEEN 20 AND 120),
  token_symbol text NOT NULL CHECK (char_length(token_symbol) BETWEEN 1 AND 32),
  token_name text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT 'new_pairs'
    CHECK (stage IN ('new_pairs', 'final_stretch', 'migrated')),
  decision text NOT NULL
    CHECK (decision IN ('SNIPED_PAPER', 'QUEUED_NON_CUSTODIAL', 'BLOCKED_ANTI_RUG', 'SKIPPED_FILTER', 'LOCKED_RISK_CAP')),
  sniper_score integer NOT NULL DEFAULT 0 CHECK (sniper_score BETWEEN 0 AND 100),
  safety_score integer NOT NULL DEFAULT 0 CHECK (safety_score BETWEEN 0 AND 100),
  rules_passed_count integer NOT NULL DEFAULT 0,
  rules_evaluated_count integer NOT NULL DEFAULT 100,
  hard_block_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  entry_price_usd numeric(24, 12) NOT NULL DEFAULT 0,
  market_cap_usd numeric(20, 2) NOT NULL DEFAULT 0,
  liquidity_usd numeric(20, 2) NOT NULL DEFAULT 0,
  size_sol numeric(14, 6) NOT NULL DEFAULT 0,
  size_idr bigint NOT NULL DEFAULT 0,
  summary text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS owner_finance_private.smart_wallet_trackers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chain text NOT NULL DEFAULT 'solana'
    CHECK (chain IN ('solana', 'base', 'bsc', 'ethereum')),
  wallet_address text NOT NULL CHECK (char_length(wallet_address) BETWEEN 20 AND 120),
  label text NOT NULL CHECK (char_length(label) BETWEEN 2 AND 60),
  category text NOT NULL DEFAULT 'smart_money'
    CHECK (category IN ('smart_money', 'kol', 'whale', 'dev_watch', 'known_rugger')),
  win_rate_est_pct numeric(5, 2) NOT NULL DEFAULT 60 CHECK (win_rate_est_pct BETWEEN 0 AND 100),
  alert_enabled boolean NOT NULL DEFAULT true,
  copy_paper_auto boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  last_native_balance numeric(20, 6),
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, chain, wallet_address)
);

CREATE INDEX IF NOT EXISTS idx_trences_profiles_owner
  ON owner_finance_private.sniper_profiles (owner_id, is_active DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_trences_executions_owner_time
  ON owner_finance_private.sniper_executions (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trences_executions_token
  ON owner_finance_private.sniper_executions (owner_id, token_address, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trences_wallets_owner_cat
  ON owner_finance_private.smart_wallet_trackers (owner_id, category, updated_at DESC);

-- Strict RLS & Zero Exposure for anon/authenticated
ALTER TABLE owner_finance_private.sniper_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_finance_private.sniper_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE owner_finance_private.sniper_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_finance_private.sniper_executions FORCE ROW LEVEL SECURITY;
ALTER TABLE owner_finance_private.smart_wallet_trackers ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_finance_private.smart_wallet_trackers FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE owner_finance_private.sniper_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE owner_finance_private.sniper_executions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE owner_finance_private.smart_wallet_trackers FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 1: Read Trenches Terminal State (Profiles, Executions, Trackers, Trades, Risk-Cap Bridge)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trences_get_state(_actor_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = owner_finance_private, public, pg_temp
AS $$
DECLARE
  v_settings jsonb;
  v_profiles jsonb;
  v_executions jsonb;
  v_trackers jsonb;
  v_trades jsonb;
  v_pockets jsonb;
  v_accounts jsonb;
  v_month_start date := date_trunc('month', (now() AT TIME ZONE 'Asia/Jakarta'))::date;
  v_month_realized_pnl bigint := 0;
  v_open_real_count integer := 0;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  -- Ensure default settings row exists
  INSERT INTO owner_finance_private.settings (owner_id)
  VALUES (_actor_id)
  ON CONFLICT (owner_id) DO NOTHING;

  -- Seed default Ultra-Safe Anti-Rug sniper profile on first visit
  IF NOT EXISTS (SELECT 1 FROM owner_finance_private.sniper_profiles WHERE owner_id = _actor_id) THEN
    INSERT INTO owner_finance_private.sniper_profiles (
      owner_id, name, preset_key, is_active, execution_mode, chain, target_stage,
      buy_amount_sol, max_slippage_bps, priority_fee_tier, anti_mev_enabled,
      jito_tip_sol, tp1_pct, tp2_pct, tp3_pct, sl_pct, trailing_sl_pct,
      dev_dump_exit_enabled, min_sniper_score
    ) VALUES (
      _actor_id, 'Ultra-Safe Anti-Rug 100', 'ultra_safe_anti_rug', true, 'paper_auto', 'solana', 'all',
      0.10, 250, 'fast', true,
      0.002, 100, 250, 500, 25, 18,
      true, 78
    );
  END IF;

  SELECT to_jsonb(s) INTO v_settings
  FROM owner_finance_private.settings s
  WHERE s.owner_id = _actor_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.is_active DESC, p.updated_at DESC), '[]'::jsonb)
  INTO v_profiles
  FROM owner_finance_private.sniper_profiles p
  WHERE p.owner_id = _actor_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC), '[]'::jsonb)
  INTO v_executions
  FROM (
    SELECT *
    FROM owner_finance_private.sniper_executions
    WHERE owner_id = _actor_id
    ORDER BY created_at DESC
    LIMIT 120
  ) e;

  SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.updated_at DESC), '[]'::jsonb)
  INTO v_trackers
  FROM owner_finance_private.smart_wallet_trackers w
  WHERE w.owner_id = _actor_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.opened_at DESC), '[]'::jsonb)
  INTO v_trades
  FROM (
    SELECT *
    FROM owner_finance_private.crypto_paper_trades
    WHERE owner_id = _actor_id
    ORDER BY opened_at DESC
    LIMIT 150
  ) t;

  SELECT COALESCE(jsonb_agg(to_jsonb(pk) ORDER BY pk.priority_rank ASC), '[]'::jsonb)
  INTO v_pockets
  FROM owner_finance_private.pockets pk
  WHERE pk.owner_id = _actor_id AND pk.is_archived = false;

  SELECT COALESCE(jsonb_agg(to_jsonb(ac) ORDER BY ac.created_at ASC), '[]'::jsonb)
  INTO v_accounts
  FROM owner_finance_private.accounts ac
  WHERE ac.owner_id = _actor_id AND ac.is_archived = false;

  SELECT COALESCE(SUM(realized_pnl_idr), 0)::bigint
  INTO v_month_realized_pnl
  FROM owner_finance_private.crypto_paper_trades
  WHERE owner_id = _actor_id
    AND mode = 'real_logged'
    AND status <> 'open'
    AND closed_at >= v_month_start;

  SELECT COUNT(*)::integer
  INTO v_open_real_count
  FROM owner_finance_private.crypto_paper_trades
  WHERE owner_id = _actor_id
    AND mode = 'real_logged'
    AND status = 'open';

  RETURN jsonb_build_object(
    'settings', COALESCE(v_settings, '{}'::jsonb),
    'profiles', v_profiles,
    'executions', v_executions,
    'trackers', v_trackers,
    'trades', v_trades,
    'pockets', v_pockets,
    'accounts', v_accounts,
    'monthRealizedPnlIdr', v_month_realized_pnl,
    'openRealCount', v_open_real_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: Mutate Trenches State (Profiles, Execution Logs, Trackers, Profit Skim)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trences_mutate(
  _actor_id uuid,
  _entity text,
  _action text,
  _payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = owner_finance_private, public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_row jsonb;
  v_pocket_id uuid;
  v_amount_idr bigint;
BEGIN
  IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN
    RAISE EXCEPTION 'OWNER_ONLY';
  END IF;

  -- 1. Sniper Profile CRUD
  IF _entity = 'sniper_profile' THEN
    IF _action = 'upsert' THEN
      v_id := NULLIF(_payload->>'id', '')::uuid;

      IF COALESCE((_payload->>'is_active')::boolean, false) THEN
        UPDATE owner_finance_private.sniper_profiles
        SET is_active = false, updated_at = now()
        WHERE owner_id = _actor_id;
      END IF;

      IF v_id IS NOT NULL THEN
        UPDATE owner_finance_private.sniper_profiles
        SET
          name = COALESCE(NULLIF(trim(_payload->>'name'), ''), name),
          preset_key = COALESCE(NULLIF(_payload->>'preset_key', ''), preset_key),
          is_active = COALESCE((_payload->>'is_active')::boolean, is_active),
          execution_mode = COALESCE(NULLIF(_payload->>'execution_mode', ''), execution_mode),
          chain = COALESCE(NULLIF(_payload->>'chain', ''), chain),
          target_stage = COALESCE(NULLIF(_payload->>'target_stage', ''), target_stage),
          buy_amount_sol = COALESCE((_payload->>'buy_amount_sol')::numeric, buy_amount_sol),
          max_slippage_bps = COALESCE((_payload->>'max_slippage_bps')::integer, max_slippage_bps),
          priority_fee_tier = COALESCE(NULLIF(_payload->>'priority_fee_tier', ''), priority_fee_tier),
          anti_mev_enabled = COALESCE((_payload->>'anti_mev_enabled')::boolean, anti_mev_enabled),
          jito_tip_sol = COALESCE((_payload->>'jito_tip_sol')::numeric, jito_tip_sol),
          tp1_pct = COALESCE((_payload->>'tp1_pct')::numeric, tp1_pct),
          tp2_pct = COALESCE((_payload->>'tp2_pct')::numeric, tp2_pct),
          tp3_pct = COALESCE((_payload->>'tp3_pct')::numeric, tp3_pct),
          sl_pct = COALESCE((_payload->>'sl_pct')::numeric, sl_pct),
          trailing_sl_pct = COALESCE((_payload->>'trailing_sl_pct')::numeric, trailing_sl_pct),
          dev_dump_exit_enabled = COALESCE((_payload->>'dev_dump_exit_enabled')::boolean, dev_dump_exit_enabled),
          min_sniper_score = COALESCE((_payload->>'min_sniper_score')::integer, min_sniper_score),
          rules_config = COALESCE(_payload->'rules_config', rules_config),
          updated_at = now()
        WHERE id = v_id AND owner_id = _actor_id
        RETURNING to_jsonb(sniper_profiles.*) INTO v_row;
      ELSE
        INSERT INTO owner_finance_private.sniper_profiles (
          owner_id, name, preset_key, is_active, execution_mode, chain, target_stage,
          buy_amount_sol, max_slippage_bps, priority_fee_tier, anti_mev_enabled,
          jito_tip_sol, tp1_pct, tp2_pct, tp3_pct, sl_pct, trailing_sl_pct,
          dev_dump_exit_enabled, min_sniper_score, rules_config
        ) VALUES (
          _actor_id,
          COALESCE(NULLIF(trim(_payload->>'name'), ''), 'Sniper Profile'),
          COALESCE(NULLIF(_payload->>'preset_key', ''), 'custom'),
          COALESCE((_payload->>'is_active')::boolean, true),
          COALESCE(NULLIF(_payload->>'execution_mode', ''), 'paper_auto'),
          COALESCE(NULLIF(_payload->>'chain', ''), 'solana'),
          COALESCE(NULLIF(_payload->>'target_stage', ''), 'all'),
          COALESCE((_payload->>'buy_amount_sol')::numeric, 0.1),
          COALESCE((_payload->>'max_slippage_bps')::integer, 250),
          COALESCE(NULLIF(_payload->>'priority_fee_tier', ''), 'fast'),
          COALESCE((_payload->>'anti_mev_enabled')::boolean, true),
          COALESCE((_payload->>'jito_tip_sol')::numeric, 0.002),
          COALESCE((_payload->>'tp1_pct')::numeric, 100),
          COALESCE((_payload->>'tp2_pct')::numeric, 250),
          COALESCE((_payload->>'tp3_pct')::numeric, 500),
          COALESCE((_payload->>'sl_pct')::numeric, 25),
          COALESCE((_payload->>'trailing_sl_pct')::numeric, 18),
          COALESCE((_payload->>'dev_dump_exit_enabled')::boolean, true),
          COALESCE((_payload->>'min_sniper_score')::integer, 78),
          COALESCE(_payload->'rules_config', '{}'::jsonb)
        )
        RETURNING to_jsonb(sniper_profiles.*) INTO v_row;
      END IF;
      RETURN COALESCE(v_row, '{}'::jsonb);

    ELSIF _action = 'delete' THEN
      v_id := (_payload->>'id')::uuid;
      DELETE FROM owner_finance_private.sniper_profiles
      WHERE id = v_id AND owner_id = _actor_id;
      RETURN jsonb_build_object('deleted', true, 'id', v_id);
    END IF;

  -- 2. Log Auto-Sniper Execution / Anti-Rug Block
  ELSIF _entity = 'sniper_execution' AND _action = 'insert' THEN
    INSERT INTO owner_finance_private.sniper_executions (
      owner_id, profile_id, trade_id, chain, token_address, token_symbol, token_name,
      stage, decision, sniper_score, safety_score, rules_passed_count, rules_evaluated_count,
      hard_block_codes, warnings, entry_price_usd, market_cap_usd, liquidity_usd,
      size_sol, size_idr, summary
    ) VALUES (
      _actor_id,
      NULLIF(_payload->>'profile_id', '')::uuid,
      NULLIF(_payload->>'trade_id', '')::uuid,
      COALESCE(NULLIF(_payload->>'chain', ''), 'solana'),
      _payload->>'token_address',
      COALESCE(NULLIF(_payload->>'token_symbol', ''), 'TOKEN'),
      COALESCE(_payload->>'token_name', ''),
      COALESCE(NULLIF(_payload->>'stage', ''), 'new_pairs'),
      _payload->>'decision',
      COALESCE((_payload->>'sniper_score')::integer, 0),
      COALESCE((_payload->>'safety_score')::integer, 0),
      COALESCE((_payload->>'rules_passed_count')::integer, 0),
      COALESCE((_payload->>'rules_evaluated_count')::integer, 100),
      COALESCE(_payload->'hard_block_codes', '[]'::jsonb),
      COALESCE(_payload->'warnings', '[]'::jsonb),
      COALESCE((_payload->>'entry_price_usd')::numeric, 0),
      COALESCE((_payload->>'market_cap_usd')::numeric, 0),
      COALESCE((_payload->>'liquidity_usd')::numeric, 0),
      COALESCE((_payload->>'size_sol')::numeric, 0),
      COALESCE((_payload->>'size_idr')::bigint, 0),
      COALESCE(_payload->>'summary', '')
    )
    RETURNING to_jsonb(sniper_executions.*) INTO v_row;
    RETURN v_row;

  -- 3. Smart Money / KOL / Dev / Known-Rugger Wallet Tracker CRUD
  ELSIF _entity = 'wallet_tracker' THEN
    IF _action = 'upsert' THEN
      INSERT INTO owner_finance_private.smart_wallet_trackers (
        owner_id, chain, wallet_address, label, category, win_rate_est_pct,
        alert_enabled, copy_paper_auto, notes, last_native_balance, last_checked_at
      ) VALUES (
        _actor_id,
        COALESCE(NULLIF(_payload->>'chain', ''), 'solana'),
        trim(_payload->>'wallet_address'),
        trim(_payload->>'label'),
        COALESCE(NULLIF(_payload->>'category', ''), 'smart_money'),
        COALESCE((_payload->>'win_rate_est_pct')::numeric, 60),
        COALESCE((_payload->>'alert_enabled')::boolean, true),
        COALESCE((_payload->>'copy_paper_auto')::boolean, false),
        COALESCE(_payload->>'notes', ''),
        NULLIF(_payload->>'last_native_balance', '')::numeric,
        CASE WHEN _payload ? 'last_native_balance' THEN now() ELSE NULL END
      )
      ON CONFLICT (owner_id, chain, wallet_address) DO UPDATE
      SET
        label = EXCLUDED.label,
        category = EXCLUDED.category,
        win_rate_est_pct = EXCLUDED.win_rate_est_pct,
        alert_enabled = EXCLUDED.alert_enabled,
        copy_paper_auto = EXCLUDED.copy_paper_auto,
        notes = EXCLUDED.notes,
        last_native_balance = COALESCE(EXCLUDED.last_native_balance, owner_finance_private.smart_wallet_trackers.last_native_balance),
        last_checked_at = COALESCE(EXCLUDED.last_checked_at, owner_finance_private.smart_wallet_trackers.last_checked_at),
        updated_at = now()
      RETURNING to_jsonb(smart_wallet_trackers.*) INTO v_row;
      RETURN v_row;

    ELSIF _action = 'update_balance' THEN
      v_id := (_payload->>'id')::uuid;
      UPDATE owner_finance_private.smart_wallet_trackers
      SET
        last_native_balance = (_payload->>'last_native_balance')::numeric,
        last_checked_at = now(),
        updated_at = now()
      WHERE id = v_id AND owner_id = _actor_id
      RETURNING to_jsonb(smart_wallet_trackers.*) INTO v_row;
      RETURN COALESCE(v_row, '{}'::jsonb);

    ELSIF _action = 'delete' THEN
      v_id := (_payload->>'id')::uuid;
      DELETE FROM owner_finance_private.smart_wallet_trackers
      WHERE id = v_id AND owner_id = _actor_id;
      RETURN jsonb_build_object('deleted', true, 'id', v_id);
    END IF;

  -- 4. Bridge: Skim Realized Memecoin Profit -> Finance OS Saving Pocket
  ELSIF _entity = 'profit_skim' AND _action = 'transfer_to_pocket' THEN
    v_pocket_id := (_payload->>'pocket_id')::uuid;
    v_amount_idr := (_payload->>'amount_idr')::bigint;
    IF v_amount_idr IS NULL OR v_amount_idr <= 0 THEN
      RAISE EXCEPTION 'INVALID_SKIM_AMOUNT';
    END IF;

    UPDATE owner_finance_private.pockets
    SET current_idr = current_idr + v_amount_idr, updated_at = now()
    WHERE id = v_pocket_id AND owner_id = _actor_id
    RETURNING to_jsonb(pockets.*) INTO v_row;

    IF v_row IS NULL THEN
      RAISE EXCEPTION 'POCKET_NOT_FOUND';
    END IF;

    INSERT INTO owner_finance_private.transactions (
      owner_id, tx_type, source_channel, pocket_id, category, income_source, amount_idr, occurred_at, note
    ) VALUES (
      _actor_id, 'profit_skim', 'crypto_skim', v_pocket_id,
      'tabungan',
      'crypto_profit',
      v_amount_idr,
      now(),
      COALESCE(NULLIF(_payload->>'note', ''), 'Amankan profit trading Trenches ke Kantong Finance OS')
    );

    RETURN jsonb_build_object('ok', true, 'pocket', v_row, 'amount_idr', v_amount_idr);
  END IF;

  RAISE EXCEPTION 'UNKNOWN_TRENCES_MUTATION';
END;
$$;

REVOKE ALL ON FUNCTION public.trences_get_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trences_get_state(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.trences_mutate(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trences_mutate(uuid, text, text, jsonb) TO service_role;
