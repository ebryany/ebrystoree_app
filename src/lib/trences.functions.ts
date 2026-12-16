/**
 * Server Functions for TRENCES Memecoin Terminal & 100-Rule Anti-Rug Auto-Sniper (`/as/trences/*`).
 *
 * Security by Design:
 * - Every endpoint enforces `requireSupabaseAuth` + `assertOwnerFinanceAccess(..., { routeTemplate: "/as/trences/*" })`
 *   (strict `super_admin` + `ebry_admin_portal` HMAC cookie + MFA AAL2).
 * - Strict Zod `.strict()` schemas + fail-closed rate limiting.
 * - 100% NON-CUSTODIAL & 100% DEFENSIVE ANTI-RUG ONLY.
 * - All DB state accessed strictly through `service_role`-only SECURITY DEFINER RPCs (`trences_get_state`, `trences_mutate`).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import { evaluateDegenRiskCap } from "./owner-finance-math";
import type { PulseTokenRow, SupportedWeb3Chain } from "./owner-finance-web3.server";
import {
  SNIPER_PRESETS,
  evaluateTokenAgainst100SniperRules,
  type SniperEvaluationResult,
  type SniperProfileConfig,
} from "./trences-sniper-100";

type Ctx = { supabase: any; userId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHAIN_ENUM = z.enum(["solana", "base", "bsc", "ethereum"]);
const STAGE_ENUM = z.enum(["all", "new_pairs", "final_stretch", "migrated"]);

function isMissingRpcError(err: { code?: string | null; message?: string | null } | null): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = err.message ?? "";
  return code === "42883" || code === "PGRST202" || /could not find the function|does not exist/i.test(msg);
}

function safeTrencesError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (msg.includes("MFA_AAL2") || msg.includes("mfa_aal2")) {
    return "Verifikasi MFA TOTP (AAL2) diperlukan untuk membuka Trenches Terminal.";
  }
  if (msg.includes("OWNER_ONLY") || msg.includes("FORBIDDEN")) {
    return "Akses ditolak. Khusus Super Administrator terverifikasi.";
  }
  return fallback;
}

export type TrencesSniperProfileRow = SniperProfileConfig & {
  id: string;
  created_at?: string;
  updated_at?: string;
};

export type TrencesSniperExecutionRow = {
  id: string;
  profile_id: string | null;
  trade_id: string | null;
  chain: SupportedWeb3Chain;
  token_address: string;
  token_symbol: string;
  token_name: string;
  stage: "new_pairs" | "final_stretch" | "migrated";
  decision:
    | "SNIPED_PAPER"
    | "QUEUED_NON_CUSTODIAL"
    | "BLOCKED_ANTI_RUG"
    | "SKIPPED_FILTER"
    | "LOCKED_RISK_CAP";
  sniper_score: number;
  safety_score: number;
  rules_passed_count: number;
  rules_evaluated_count: number;
  hard_block_codes: string[];
  warnings: string[];
  entry_price_usd: number;
  market_cap_usd: number;
  liquidity_usd: number;
  size_sol: number;
  size_idr: number;
  summary: string;
  created_at: string;
};

export type TrencesWalletTrackerRow = {
  id: string;
  chain: SupportedWeb3Chain;
  wallet_address: string;
  label: string;
  category: "smart_money" | "kol" | "whale" | "dev_watch" | "known_rugger";
  win_rate_est_pct: number;
  alert_enabled: boolean;
  copy_paper_auto: boolean;
  notes: string;
  last_native_balance: number | null;
  last_checked_at: string | null;
  created_at: string;
};

export type TrencesTradeRow = {
  id: string;
  mode: "paper" | "real" | "real_logged";
  chain: string;
  token_address: string;
  token_symbol: string;
  status: "open" | "closed" | "stopped";
  entry_price_usd: number;
  exit_price_usd: number | null;
  size_idr: number;
  realized_pnl_idr: number;
  tp1_pct: number;
  sl_pct: number;
  anti_rug_score: number;
  ai_conviction_score: number | null;
  mistake_tag: string | null;
  tx_signature: string | null;
  opened_at: string;
  closed_at: string | null;
};

export type TrencesPocketMini = {
  id: string;
  name: string;
  kind: string;
  current_idr: number;
  target_idr: number;
};

function normalizeProfileRow(raw: Record<string, any>): TrencesSniperProfileRow {
  return {
    id: String(raw.id ?? "default-ultra-safe"),
    name: String(raw.name ?? "Ultra-Safe Anti-Rug 100"),
    preset_key: (raw.preset_key ?? "ultra_safe_anti_rug") as TrencesSniperProfileRow["preset_key"],
    is_active: Boolean(raw.is_active),
    execution_mode: (raw.execution_mode ?? "paper_auto") as TrencesSniperProfileRow["execution_mode"],
    chain: (raw.chain ?? "solana") as SupportedWeb3Chain,
    target_stage: (raw.target_stage ?? "all") as TrencesSniperProfileRow["target_stage"],
    buy_amount_sol: Number(raw.buy_amount_sol ?? 0.1) || 0.1,
    max_slippage_bps: Number(raw.max_slippage_bps ?? 250) || 250,
    priority_fee_tier: (raw.priority_fee_tier ?? "fast") as TrencesSniperProfileRow["priority_fee_tier"],
    anti_mev_enabled: raw.anti_mev_enabled !== false,
    jito_tip_sol: Number(raw.jito_tip_sol ?? 0.002) || 0,
    tp1_pct: Number(raw.tp1_pct ?? 100) || 100,
    tp2_pct: Number(raw.tp2_pct ?? 250) || 250,
    tp3_pct: Number(raw.tp3_pct ?? 500) || 500,
    sl_pct: Number(raw.sl_pct ?? 25) || 25,
    trailing_sl_pct: Number(raw.trailing_sl_pct ?? 18) || 18,
    dev_dump_exit_enabled: raw.dev_dump_exit_enabled !== false,
    min_sniper_score: Number(raw.min_sniper_score ?? 78) || 78,
    rules_config:
      raw.rules_config && typeof raw.rules_config === "object"
        ? (raw.rules_config as TrencesSniperProfileRow["rules_config"])
        : SNIPER_PRESETS.ultra_safe_anti_rug.rules_config,
    created_at: raw.created_at ? String(raw.created_at) : undefined,
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
  };
}

export const getTrencesTerminalState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chain: CHAIN_ENUM.default("solana"),
      })
      .strict()
      .default({ chain: "solana" })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      const vault = await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:getState",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchMemecoinPulseBoard } = await import("./owner-finance-web3.server");
      const { fetchTrencesMarketTicker, fetchLiveJupiterPricesUsd } = await import("./trences-apis.server");

      const [rpcRes, pulse, ticker] = await Promise.all([
        (supabaseAdmin as any).rpc("trences_get_state", { _actor_id: ctx.userId }),
        fetchMemecoinPulseBoard(data.chain),
        fetchTrencesMarketTicker(),
      ]);

      const migrationPending = Boolean(rpcRes.error && isMissingRpcError(rpcRes.error));
      const payload = !rpcRes.error && rpcRes.data ? (rpcRes.data as Record<string, any>) : null;

      const profiles: TrencesSniperProfileRow[] = Array.isArray(payload?.profiles) && payload.profiles.length > 0
        ? payload.profiles.map(normalizeProfileRow)
        : [{ id: "default-ultra-safe", ...SNIPER_PRESETS.ultra_safe_anti_rug }];

      const activeProfile = profiles.find((p) => p.is_active) ?? profiles[0];
      const executions: TrencesSniperExecutionRow[] = Array.isArray(payload?.executions)
        ? payload.executions.map((e: any) => ({
            id: String(e.id),
            profile_id: e.profile_id ? String(e.profile_id) : null,
            trade_id: e.trade_id ? String(e.trade_id) : null,
            chain: (e.chain ?? "solana") as SupportedWeb3Chain,
            token_address: String(e.token_address),
            token_symbol: String(e.token_symbol),
            token_name: String(e.token_name ?? ""),
            stage: (e.stage ?? "new_pairs") as TrencesSniperExecutionRow["stage"],
            decision: e.decision as TrencesSniperExecutionRow["decision"],
            sniper_score: Number(e.sniper_score ?? 0),
            safety_score: Number(e.safety_score ?? 0),
            rules_passed_count: Number(e.rules_passed_count ?? 0),
            rules_evaluated_count: Number(e.rules_evaluated_count ?? 100),
            hard_block_codes: Array.isArray(e.hard_block_codes) ? e.hard_block_codes.map(String) : [],
            warnings: Array.isArray(e.warnings) ? e.warnings.map(String) : [],
            entry_price_usd: Number(e.entry_price_usd ?? 0),
            market_cap_usd: Number(e.market_cap_usd ?? 0),
            liquidity_usd: Number(e.liquidity_usd ?? 0),
            size_sol: Number(e.size_sol ?? 0),
            size_idr: Number(e.size_idr ?? 0),
            summary: String(e.summary ?? ""),
            created_at: String(e.created_at ?? new Date().toISOString()),
          }))
        : [];

      const trackers: TrencesWalletTrackerRow[] = Array.isArray(payload?.trackers)
        ? payload.trackers.map((w: any) => ({
            id: String(w.id),
            chain: (w.chain ?? "solana") as SupportedWeb3Chain,
            wallet_address: String(w.wallet_address),
            label: String(w.label),
            category: (w.category ?? "smart_money") as TrencesWalletTrackerRow["category"],
            win_rate_est_pct: Number(w.win_rate_est_pct ?? 60),
            alert_enabled: w.alert_enabled !== false,
            copy_paper_auto: Boolean(w.copy_paper_auto),
            notes: String(w.notes ?? ""),
            last_native_balance: w.last_native_balance !== null && w.last_native_balance !== undefined
              ? Number(w.last_native_balance)
              : null,
            last_checked_at: w.last_checked_at ? String(w.last_checked_at) : null,
            created_at: String(w.created_at ?? new Date().toISOString()),
          }))
        : [];

      const trades: TrencesTradeRow[] = Array.isArray(payload?.trades)
        ? payload.trades.map((t: any) => ({
            id: String(t.id),
            mode: t.mode === "real_logged" || t.mode === "real" ? "real" : "paper",
            chain: String(t.chain ?? "solana"),
            token_address: String(t.token_address),
            token_symbol: String(t.symbol ?? t.token_symbol ?? "TOKEN"),
            status: t.status === "open" ? "open" : "closed",
            entry_price_usd: Number(t.entry_price_usd ?? 0),
            exit_price_usd: t.exit_price_usd != null ? Number(t.exit_price_usd) : null,
            size_idr: Number(t.size_idr ?? 0),
            realized_pnl_idr: Number(t.realized_pnl_idr ?? 0),
            tp1_pct: Number(t.tp1_pct ?? 100),
            sl_pct: Math.abs(Number(t.sl_pct ?? 25)),
            anti_rug_score: Number(t.safety_score_at_entry ?? t.anti_rug_score ?? 0),
            ai_conviction_score:
              t.ai_score_at_entry != null
                ? Number(t.ai_score_at_entry)
                : t.ai_conviction_score != null
                  ? Number(t.ai_conviction_score)
                  : null,
            mistake_tag: t.mistake_tag ? String(t.mistake_tag) : null,
            tx_signature: t.tx_signature ? String(t.tx_signature) : null,
            opened_at: String(t.opened_at ?? new Date().toISOString()),
            closed_at: t.closed_at ? String(t.closed_at) : null,
          }))
        : [];

      const pockets: TrencesPocketMini[] = Array.isArray(payload?.pockets)
        ? payload.pockets.map((p: any) => ({
            id: String(p.id),
            name: String(p.name),
            kind: p.is_degen_bucket ? "degen_risk" : String(p.category ?? "tabungan"),
            current_idr: Number(p.current_idr ?? 0),
            target_idr: Number(p.target_idr ?? 0),
          }))
        : [];

      const settings = (payload?.settings ?? {}) as Record<string, any>;
      const accounts = Array.isArray(payload?.accounts) ? payload.accounts : [];
      const netWorthApproxIdr = accounts.reduce(
        (sum: number, a: any) => sum + Math.max(0, Number(a?.balance_idr ?? 0)),
        0,
      );
      const degenBucketBalanceIdr = pockets
        .filter((p) => p.kind === "degen_risk")
        .reduce((sum, p) => sum + p.current_idr, 0);

      const degenRisk = evaluateDegenRiskCap({
        netWorthIdr: netWorthApproxIdr,
        degenBucketBalanceIdr,
        degenMaxNetworthBps: Number(settings.degen_max_networth_bps ?? 500),
        degenMonthlyLossCapIdr: Number(settings.degen_monthly_loss_cap_idr ?? 1_500_000),
        degenMaxSinglePosBps: Number(settings.degen_max_single_pos_bps ?? 1500),
        degenMaxOpenPositions: Number(settings.degen_max_open_positions ?? 3),
        monthRealizedCryptoPnlIdr: Number(payload?.monthRealizedPnlIdr ?? 0),
        openRealPositionsCount: Number(payload?.openRealCount ?? 0),
        cooldownUntilIso: settings.degen_cooldown_until ? String(settings.degen_cooldown_until) : null,
      });

      const closedTrades = trades.filter((t) => t.status === "closed");
      const wins = closedTrades.filter((t) => t.realized_pnl_idr > 0);
      const winRatePct = closedTrades.length > 0 ? Math.round((wins.length / closedTrades.length) * 100) : 0;
      const totalPaperPnlIdr = trades
        .filter((t) => t.mode === "paper" && t.status === "closed")
        .reduce((s, t) => s + t.realized_pnl_idr, 0);
      const totalRealPnlIdr = trades
        .filter((t) => t.mode === "real" && t.status === "closed")
        .reduce((s, t) => s + t.realized_pnl_idr, 0);

      const openSolanaMints = trades
        .filter((t) => t.status === "open" && t.chain === "solana")
        .map((t) => t.token_address);
      const livePricesUsd =
        openSolanaMints.length > 0 ? await fetchLiveJupiterPricesUsd(openSolanaMints) : {};

      return {
        ok: true as const,
        migrationPending,
        vault: {
          mfaEnrolled: vault.mfaEnrolled,
          mfaVerifiedAal2: vault.mfaVerifiedAal2,
          aalLevel: vault.aalLevel,
        },
        chain: data.chain,
        ticker,
        livePricesUsd,
        pulse,
        profiles,
        activeProfile,
        executions,
        trackers,
        trades,
        pockets,
        degenRisk,
        stats: {
          openPaperCount: trades.filter((t) => t.mode === "paper" && t.status === "open").length,
          openRealCount: trades.filter((t) => t.mode === "real" && t.status === "open").length,
          closedCount: closedTrades.length,
          winRatePct,
          totalPaperPnlIdr,
          totalRealPnlIdr,
          blockedAntiRugCount: executions.filter((e) => e.decision === "BLOCKED_ANTI_RUG").length,
          snipedCount: executions.filter(
            (e) => e.decision === "SNIPED_PAPER" || e.decision === "QUEUED_NON_CUSTODIAL",
          ).length,
          knownRuggerCount: trackers.filter((w) => w.category === "known_rugger").length,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("mfa_aal2_required")) {
        return { ok: false as const, mfaRequired: true as const, error: safeTrencesError(err, "MFA AAL2 diperlukan.") };
      }
      return { ok: false as const, mfaRequired: false as const, error: safeTrencesError(err, "Gagal memuat Trenches Terminal.") };
    }
  });

const saveProfileSchema = z
  .object({
    id: z.string().regex(UUID_RE).optional(),
    name: z.string().trim().min(2).max(80),
    preset_key: z.enum(["ultra_safe_anti_rug", "balanced_migration", "early_trench_paper", "custom"]),
    is_active: z.boolean().default(true),
    execution_mode: z.enum(["paper_auto", "guided_non_custodial"]).default("paper_auto"),
    chain: CHAIN_ENUM.default("solana"),
    target_stage: STAGE_ENUM.default("all"),
    buy_amount_sol: z.number().min(0.01).max(100),
    max_slippage_bps: z.number().int().min(10).max(2500),
    priority_fee_tier: z.enum(["normal", "fast", "turbo"]).default("fast"),
    anti_mev_enabled: z.boolean().default(true),
    jito_tip_sol: z.number().min(0).max(1),
    tp1_pct: z.number().min(10).max(10000),
    tp2_pct: z.number().min(20).max(25000),
    tp3_pct: z.number().min(50).max(50000),
    sl_pct: z.number().min(5).max(95),
    trailing_sl_pct: z.number().min(3).max(75),
    dev_dump_exit_enabled: z.boolean().default(true),
    min_sniper_score: z.number().int().min(40).max(100),
    rules_config: z
      .object({
        disabledRules: z.array(z.string().regex(/^SN\d{3}$/)).max(100).optional(),
        thresholds: z.record(z.string().max(48), z.number().finite()).optional(),
      })
      .strict()
      .default({}),
  })
  .strict();

export const saveTrencesSniperProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveProfileSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:saveProfile",
        capability: "trences.sniper.write",
        routeTemplate: "/as/trences/*",
      });

      const limited = await enforceRateLimit(ctx.userId, "ai.admin.turn");
      if (limited) return { ok: false as const, error: limited.error };

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row, error } = await (supabaseAdmin as any).rpc("trences_mutate", {
        _actor_id: ctx.userId,
        _entity: "sniper_profile",
        _action: "upsert",
        _payload: data,
      });
      if (error) {
        if (isMissingRpcError(error)) {
          return {
            ok: false as const,
            error: "Migrasi 20261216160000_trences_sniper_100.sql belum dijalankan ke Supabase.",
          };
        }
        return { ok: false as const, error: "Gagal menyimpan profil Auto-Sniper." };
      }

      return { ok: true as const, profile: normalizeProfileRow(row ?? data) };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menyimpan profil Auto-Sniper.") };
    }
  });

export const runTrencesAutoSniperScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chain: CHAIN_ENUM.default("solana"),
        maxCandidates: z.number().int().min(1).max(8).default(5),
        autoExecutePaper: z.boolean().default(true),
      })
      .strict()
      .default({ chain: "solana", maxCandidates: 5, autoExecutePaper: true })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:runAutoSniper",
        capability: "trences.sniper.execute",
        routeTemplate: "/as/trences/*",
      });

      const limited = await enforceRateLimit(ctx.userId, "ai.admin.turn");
      if (limited) return { ok: false as const, error: limited.error };

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchMemecoinPulseBoard, inspectMemecoinOnChain } = await import("./owner-finance-web3.server");
      const { fetchTrencesMarketTicker } = await import("./trences-apis.server");

      const [stateRes, pulse, ticker] = await Promise.all([
        (supabaseAdmin as any).rpc("trences_get_state", { _actor_id: ctx.userId }),
        fetchMemecoinPulseBoard(data.chain),
        fetchTrencesMarketTicker(),
      ]);

      const migrationPending = Boolean(stateRes.error && isMissingRpcError(stateRes.error));
      const st = !stateRes.error && stateRes.data ? (stateRes.data as Record<string, any>) : null;
      const profiles: TrencesSniperProfileRow[] = Array.isArray(st?.profiles) && st.profiles.length > 0
        ? st.profiles.map(normalizeProfileRow)
        : [{ id: "default-ultra-safe", ...SNIPER_PRESETS.ultra_safe_anti_rug }];
      const activeProfile = profiles.find((p) => p.is_active) ?? profiles[0];

      const trackers: TrencesWalletTrackerRow[] = Array.isArray(st?.trackers) ? st.trackers : [];
      const trades: TrencesTradeRow[] = Array.isArray(st?.trades) ? st.trades : [];
      const settings = (st?.settings ?? {}) as Record<string, any>;
      const knownRuggerAddresses = trackers
        .filter((w) => w.category === "known_rugger")
        .map((w) => w.wallet_address);
      const openTokenAddresses = trades
        .filter((t) => t.status === "open")
        .map((t) => t.token_address);

      const degenRisk = evaluateDegenRiskCap({
        netWorthIdr: 50_000_000,
        degenBucketBalanceIdr: 2_500_000,
        degenMaxNetworthBps: Number(settings.degen_max_networth_bps ?? 500),
        degenMonthlyLossCapIdr: Number(settings.degen_monthly_loss_cap_idr ?? 1_500_000),
        degenMaxSinglePosBps: Number(settings.degen_max_single_pos_bps ?? 1500),
        degenMaxOpenPositions: Number(settings.degen_max_open_positions ?? 3),
        monthRealizedCryptoPnlIdr: Number(st?.monthRealizedPnlIdr ?? 0),
        openRealPositionsCount: Number(st?.openRealCount ?? 0),
        cooldownUntilIso: settings.degen_cooldown_until ? String(settings.degen_cooldown_until) : null,
      });

      const allTokens: PulseTokenRow[] = [
        ...pulse.newPairs,
        ...pulse.finalStretch,
        ...pulse.migrated,
      ];
      const stageFiltered =
        activeProfile.target_stage === "all"
          ? allTokens
          : allTokens.filter((t) => t.stage === activeProfile.target_stage);

      // Deduplicate by tokenAddress (SN039) & prioritize highest 5m volume + liquidity
      const dedupMap = new Map<string, PulseTokenRow>();
      for (const t of stageFiltered.length > 0 ? stageFiltered : allTokens) {
        const key = t.tokenAddress.toLowerCase();
        const prev = dedupMap.get(key);
        if (!prev || t.liquidityUsd > prev.liquidityUsd) {
          dedupMap.set(key, t);
        }
      }

      const candidates = Array.from(dedupMap.values())
        .sort((a, b) => b.volume5mUsd + b.liquidityUsd * 0.1 - (a.volume5mUsd + a.liquidityUsd * 0.1))
        .slice(0, data.maxCandidates);

      const liveSolUsd = ticker.solUsd > 0 ? ticker.solUsd : 60;
      const liveSolIdr = Math.round(liveSolUsd * 16_300);
      const results: Array<{
        token: PulseTokenRow;
        evaluation: SniperEvaluationResult;
        openedTradeId: string | null;
      }> = [];

      for (const candidate of candidates) {
        const inspected = await inspectMemecoinOnChain(data.chain, candidate.tokenAddress);
        if (!inspected) continue;

        const evaluation = evaluateTokenAgainst100SniperRules({
          token: inspected.token,
          telemetry: inspected.telemetry,
          antiRug: inspected.antiRug,
          profile: activeProfile,
          knownRuggerAddresses,
          openTokenAddresses,
          realSwapLocked: degenRisk.realSwapLocked,
          riskLockReason: degenRisk.lockReason,
          solPriceUsd: liveSolUsd,
        });

        let openedTradeId: string | null = null;
        const sizeIdr = Math.max(25_000, Math.round(activeProfile.buy_amount_sol * liveSolIdr));

        // If approved for Paper Auto-Sniper and migration is live, open real Paper Position in owner_finance_private.crypto_trades
        if (
          !migrationPending &&
          data.autoExecutePaper &&
          evaluation.decision === "SNIPED_PAPER" &&
          !openTokenAddresses.includes(inspected.token.tokenAddress.toLowerCase())
        ) {
          const tradeRes = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
            _actor_id: ctx.userId,
            _entity: "crypto_trade",
            _action: "open",
            _payload: {
              mode: "paper",
              chain: data.chain,
              tokenAddress: inspected.token.tokenAddress,
              symbol: inspected.token.symbol,
              entryPriceUsd: Math.max(inspected.token.priceUsd, 1e-12),
              sizeSol: activeProfile.buy_amount_sol,
              sizeIdr,
              tp1Pct: activeProfile.tp1_pct,
              tp2Pct: activeProfile.tp2_pct,
              slPct: -Math.abs(activeProfile.sl_pct),
              trailingSlPct: activeProfile.trailing_sl_pct,
              safetyScoreAtEntry: evaluation.safetyScore,
              aiScoreAtEntry: evaluation.sniperScore,
              note: `Auto-Sniper 100-Rule (${activeProfile.preset_key})`,
            },
          });
          if (!tradeRes.error && tradeRes.data?.id) {
            openedTradeId = String(tradeRes.data.id);
            openTokenAddresses.push(inspected.token.tokenAddress.toLowerCase());
          }
        }

        if (!migrationPending) {
          await (supabaseAdmin as any).rpc("trences_mutate", {
            _actor_id: ctx.userId,
            _entity: "sniper_execution",
            _action: "insert",
            _payload: {
              profile_id: UUID_RE.test(activeProfile.id) ? activeProfile.id : null,
              trade_id: openedTradeId,
              chain: data.chain,
              token_address: inspected.token.tokenAddress,
              token_symbol: inspected.token.symbol,
              token_name: inspected.token.name,
              stage: inspected.token.stage,
              decision: evaluation.decision,
              sniper_score: evaluation.sniperScore,
              safety_score: evaluation.safetyScore,
              rules_passed_count: evaluation.rulesPassedCount,
              rules_evaluated_count: evaluation.rulesEvaluatedCount,
              hard_block_codes: evaluation.hardBlockCodes.slice(0, 12),
              warnings: evaluation.warnings.slice(0, 12),
              entry_price_usd: inspected.token.priceUsd,
              market_cap_usd: inspected.token.marketCapUsd,
              liquidity_usd: inspected.token.liquidityUsd,
              size_sol: activeProfile.buy_amount_sol,
              size_idr: sizeIdr,
              summary: evaluation.summary,
            },
          });
        }

        results.push({ token: inspected.token, evaluation, openedTradeId });
      }

      return {
        ok: true as const,
        scannedCount: results.length,
        snipedCount: results.filter((r) => r.evaluation.decision === "SNIPED_PAPER" || r.evaluation.decision === "QUEUED_NON_CUSTODIAL").length,
        blockedCount: results.filter((r) => r.evaluation.decision === "BLOCKED_ANTI_RUG").length,
        results,
      };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menjalankan siklus Auto-Sniper.") };
    }
  });

const upsertWalletTrackerSchema = z
  .object({
    chain: CHAIN_ENUM.default("solana"),
    wallet_address: z.string().trim().min(20).max(120),
    label: z.string().trim().min(2).max(60),
    category: z.enum(["smart_money", "kol", "whale", "dev_watch", "known_rugger"]).default("smart_money"),
    win_rate_est_pct: z.number().min(0).max(100).default(60),
    alert_enabled: z.boolean().default(true),
    copy_paper_auto: z.boolean().default(false),
    notes: z.string().trim().max(240).default(""),
  })
  .strict();

export const upsertTrencesWalletTracker = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => upsertWalletTrackerSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:upsertTracker",
        capability: "trences.trackers.write",
        routeTemplate: "/as/trences/*",
      });

      const { isValidTokenAddress, fetchWatchOnlyNativeBalance } = await import("./owner-finance-web3.server");
      if (!isValidTokenAddress(data.chain, data.wallet_address)) {
        return { ok: false as const, error: "Format alamat dompet/kontrak tidak valid untuk jaringan ini." };
      }

      const bal = await fetchWatchOnlyNativeBalance(data.chain, data.wallet_address).catch(() => null);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row, error } = await (supabaseAdmin as any).rpc("trences_mutate", {
        _actor_id: ctx.userId,
        _entity: "wallet_tracker",
        _action: "upsert",
        _payload: {
          ...data,
          ...(bal ? { last_native_balance: bal.nativeBalance } : {}),
        },
      });
      if (error) {
        if (isMissingRpcError(error)) {
          return {
            ok: false as const,
            error: "Migrasi 20261216160000_trences_sniper_100.sql belum dijalankan ke Supabase.",
          };
        }
        return { ok: false as const, error: "Gagal menyimpan tracker dompet." };
      }
      return { ok: true as const, tracker: row };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menyimpan tracker dompet.") };
    }
  });

export const deleteTrencesWalletTracker = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().regex(UUID_RE) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:deleteTracker",
        capability: "trences.trackers.write",
        routeTemplate: "/as/trences/*",
      });
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await (supabaseAdmin as any).rpc("trences_mutate", {
        _actor_id: ctx.userId,
        _entity: "wallet_tracker",
        _action: "delete",
        _payload: { id: data.id },
      });
      if (error) return { ok: false as const, error: "Gagal menghapus tracker dompet." };
      return { ok: true as const };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menghapus tracker dompet.") };
    }
  });

export const refreshTrencesTrackerBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().regex(UUID_RE),
        chain: CHAIN_ENUM,
        wallet_address: z.string().trim().min(20).max(120),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:refreshBalance",
        capability: "trences.trackers.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchWatchOnlyNativeBalance } = await import("./owner-finance-web3.server");
      const bal = await fetchWatchOnlyNativeBalance(data.chain, data.wallet_address);
      if (!bal) return { ok: false as const, error: "RPC tidak dapat membaca saldo watch-only saat ini." };

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await (supabaseAdmin as any).rpc("trences_mutate", {
        _actor_id: ctx.userId,
        _entity: "wallet_tracker",
        _action: "update_balance",
        _payload: { id: data.id, last_native_balance: bal.nativeBalance },
      });
      return { ok: true as const, balance: bal.nativeBalance, symbol: bal.symbol };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menyegarkan saldo dompet.") };
    }
  });

export const skimTrencesProfitToFinanceOs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        pocketId: z.string().regex(UUID_RE),
        amountIdr: z.number().int().min(10_000).max(1_000_000_000),
        note: z.string().trim().max(160).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:skimProfit",
        capability: "trences.profit_skim",
        routeTemplate: "/as/trences/*",
      });

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: res, error } = await (supabaseAdmin as any).rpc("trences_mutate", {
        _actor_id: ctx.userId,
        _entity: "profit_skim",
        _action: "transfer_to_pocket",
        _payload: {
          pocket_id: data.pocketId,
          amount_idr: data.amountIdr,
          note: data.note ?? "Profit Skimming 50% dari Trenches -> Finance OS",
        },
      });
      if (error) {
        if (isMissingRpcError(error)) {
          return { ok: false as const, error: "Migrasi 20261216160000_trences_sniper_100.sql belum aktif." };
        }
        return { ok: false as const, error: "Gagal memindahkan profit ke Kantong Finance OS." };
      }
      return { ok: true as const, result: res };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mengamankan profit ke Finance OS.") };
    }
  });

export const flattenTrencesPaperPositions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:flattenPaper",
        capability: "trences.sniper.execute",
        routeTemplate: "/as/trences/*",
      });

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: st, error } = await (supabaseAdmin as any).rpc("trences_get_state", {
        _actor_id: ctx.userId,
      });
      if (error) return { ok: false as const, error: "Gagal membaca posisi terbuka." };
      const openPaper: TrencesTradeRow[] = (Array.isArray(st?.trades) ? st.trades : []).filter(
        (t: any) => t.mode === "paper" && t.status === "open",
      );

      const openSolMints = openPaper
        .filter((p) => p.chain === "solana")
        .map((p) => p.token_address);
      const { fetchLiveJupiterPricesUsd } = await import("./trences-apis.server");
      const markPrices = openSolMints.length > 0 ? await fetchLiveJupiterPricesUsd(openSolMints) : {};

      let closed = 0;
      for (const pos of openPaper) {
        const entryPx = Math.max(Number(pos.entry_price_usd ?? 0), 1e-12);
        const livePx = markPrices[pos.token_address];
        const exitPx = livePx && livePx > 0 ? livePx : entryPx;
        const pnlPct = ((exitPx - entryPx) / entryPx) * 100;
        const realizedPnlIdr = Math.round((Number(pos.size_idr ?? 0) * pnlPct) / 100);
        const res = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
          _actor_id: ctx.userId,
          _entity: "crypto_trade",
          _action: "close",
          _payload: {
            id: pos.id,
            exitPriceUsd: exitPx,
            realizedPnlIdr,
            status: "closed_manual",
            mistakeTag: "panic_flatten_sn069",
          },
        });
        if (!res.error) closed += 1;
      }

      return { ok: true as const, closedCount: closed };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menutup seluruh posisi paper.") };
    }
  });

/* ========================= LIVE AXIOM 8-MODULE API ENDPOINTS ========================= */

export const getTrencesDiscoverFeedFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chain: CHAIN_ENUM.default("solana"),
        mode: z.enum(["trending", "new_pools", "boosted", "search"]).default("trending"),
        query: z.string().trim().max(80).optional(),
      })
      .strict()
      .default({ chain: "solana", mode: "trending" })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:discover",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchTrencesDiscoverFeed } = await import("./trences-apis.server");
      const feed = await fetchTrencesDiscoverFeed(data.chain, data.mode, data.query);
      return { ok: true as const, ...feed };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat feed Discover.") };
    }
  });

export const getTrencesTokenDeepTerminalFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chain: CHAIN_ENUM,
        tokenAddress: z.string().trim().min(20).max(120),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:tokenDeep",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { isValidTokenAddress, inspectMemecoinOnChain } = await import("./owner-finance-web3.server");
      if (!isValidTokenAddress(data.chain, data.tokenAddress)) {
        return { ok: false as const, error: "Format Contract Address tidak valid untuk jaringan ini." };
      }
      const report = await inspectMemecoinOnChain(data.chain, data.tokenAddress);
      if (!report) {
        return { ok: false as const, error: "Data pasangan DEX tidak ditemukan untuk kontrak ini." };
      }
      const { fetchTokenDeepForensics } = await import("./trences-apis.server");
      const forensics = await fetchTokenDeepForensics(
        data.chain,
        report.token.tokenAddress,
        report.token.pairAddress || null,
      );
      return { ok: true as const, report, forensics };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat terminal forensik token.") };
    }
  });

export const getTrencesPerpetualsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:perpetuals",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchHyperliquidPerpetuals } = await import("./trences-apis.server");
      const res = await fetchHyperliquidPerpetuals();
      return { ok: true as const, ...res };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat pasar Hyperliquid Perpetuals.") };
    }
  });

export const getTrencesPerpOrderbookFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        coin: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9-]+$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:perpBook",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchHyperliquidCoinDetail } = await import("./trences-apis.server");
      const detail = await fetchHyperliquidCoinDetail(data.coin);
      return { ok: true as const, detail };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat orderbook L2 Hyperliquid.") };
    }
  });

export const getTrencesYieldPoolsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chainFilter: z.enum(["Solana", "Base", "BSC", "Ethereum", "All"]).default("Solana"),
      })
      .strict()
      .default({ chainFilter: "Solana" })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:yield",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchDefiLlamaYieldPools } = await import("./trences-apis.server");
      const res = await fetchDefiLlamaYieldPools(data.chainFilter);
      return { ok: true as const, ...res };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat pool staking DeFiLlama.") };
    }
  });

export const getTrencesVisionFeedFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:vision",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchRugCheckVisionFeeds } = await import("./trences-apis.server");
      const res = await fetchRugCheckVisionFeeds();
      return { ok: true as const, ...res };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat feed RugCheck Vision.") };
    }
  });

export const getTrencesWalletActivityFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        chain: CHAIN_ENUM,
        walletAddress: z.string().trim().min(20).max(120),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:walletActivity",
        capability: "trences.trackers.read",
        routeTemplate: "/as/trences/*",
      });
      const { isValidTokenAddress, fetchWatchOnlyNativeBalance } = await import("./owner-finance-web3.server");
      if (!isValidTokenAddress(data.chain, data.walletAddress)) {
        return { ok: false as const, error: "Format alamat dompet tidak valid." };
      }
      const { fetchSolanaWalletSignatures } = await import("./trences-apis.server");
      const [balance, signatures] = await Promise.all([
        fetchWatchOnlyNativeBalance(data.chain, data.walletAddress).catch(() => null),
        data.chain === "solana" ? fetchSolanaWalletSignatures(data.walletAddress, 15) : Promise.resolve([]),
      ]);
      return { ok: true as const, balance, signatures };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal membaca aktivitas on-chain dompet.") };
    }
  });

/* ========================= FASE 1: REAL MAINNET NON-CUSTODIAL EXECUTION ========================= */

const SOL_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,48}$/;

export const createTrencesSiwsChallengeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        walletAddress: z.string().trim().regex(SOL_PUBKEY_RE),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:siwsChallenge",
        capability: "trences.wallet.auth",
        routeTemplate: "/as/trences/*",
      });
      const { createSiwsChallenge } = await import("./trences-web3-exec.server");
      const challenge = createSiwsChallenge(data.walletAddress, ctx.userId);
      return { ok: true as const, challenge };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal membuat tantangan SIWS.") };
    }
  });

export const verifyTrencesSiwsSignatureFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        walletAddress: z.string().trim().regex(SOL_PUBKEY_RE),
        challengeToken: z.string().trim().min(32).max(1200),
        signatureBase64: z.string().trim().min(60).max(200),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:siwsVerify",
        capability: "trences.wallet.auth",
        routeTemplate: "/as/trences/*",
      });
      const { verifySiwsOwnershipProof } = await import("./trences-web3-exec.server");
      return verifySiwsOwnershipProof({
        walletAddress: data.walletAddress,
        userId: ctx.userId,
        challengeToken: data.challengeToken,
        signatureBase64: data.signatureBase64,
      });
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memverifikasi kepemilikan dompet SIWS.") };
    }
  });

export const getTrencesRealWalletHoldingsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        walletAddress: z.string().trim().regex(SOL_PUBKEY_RE),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:walletHoldings",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchRealSolanaWalletHoldings } = await import("./trences-web3-exec.server");
      const snapshot = await fetchRealSolanaWalletHoldings(data.walletAddress);
      if (!snapshot) {
        return { ok: false as const, error: "RPC Solana tidak dapat membaca saldo dompet saat ini." };
      }
      return { ok: true as const, snapshot };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menyinkronkan saldo SPL on-chain.") };
    }
  });

export const buildTrencesRealSwapTxFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        walletAddress: z.string().trim().regex(SOL_PUBKEY_RE),
        side: z.enum(["buy", "sell"]),
        tokenMint: z.string().trim().regex(SOL_PUBKEY_RE),
        amountSol: z.number().min(0.005).max(25).optional(),
        sellPercent: z.number().min(1).max(100).optional(),
        slippageBps: z.number().int().min(10).max(1500).default(250),
        priorityFeeSol: z.number().min(0).max(0.01).default(0.0005),
        venue: z.enum(["auto", "pump", "jupiter"]).default("auto"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:buildRealSwap",
        capability: "trences.swap.build",
        routeTemplate: "/as/trences/*",
      });

      const limited = await enforceRateLimit(ctx.userId, "ai.admin.turn");
      if (limited) return { ok: false as const, error: limited.error };

      // Check Finance OS Risk-Cap live from DB before allowing any real Buy TX
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: statePayload } = await (supabaseAdmin as any).rpc("trences_get_state", {
        _actor_id: ctx.userId,
      });
      const settings = (statePayload?.settings ?? {}) as Record<string, any>;
      const accounts = Array.isArray(statePayload?.accounts) ? statePayload.accounts : [];
      const pockets = Array.isArray(statePayload?.pockets) ? statePayload.pockets : [];
      const netWorthIdr = accounts.reduce(
        (sum: number, a: any) => sum + Math.max(0, Number(a?.balance_idr ?? 0)),
        0,
      );
      const degenBucketBalanceIdr = pockets
        .filter((p: any) => Boolean(p?.is_degen_bucket))
        .reduce((sum: number, p: any) => sum + Number(p?.current_idr ?? 0), 0);

      const risk = evaluateDegenRiskCap({
        netWorthIdr,
        degenBucketBalanceIdr,
        degenMaxNetworthBps: Number(settings.degen_max_networth_bps ?? 500),
        degenMonthlyLossCapIdr: Number(settings.degen_monthly_loss_cap_idr ?? 1_500_000),
        degenMaxSinglePosBps: Number(settings.degen_max_single_pos_bps ?? 1500),
        degenMaxOpenPositions: Number(settings.degen_max_open_positions ?? 3),
        monthRealizedCryptoPnlIdr: Number(statePayload?.monthRealizedPnlIdr ?? 0),
        openRealPositionsCount: Number(statePayload?.openRealCount ?? 0),
        cooldownUntilIso: settings.degen_cooldown_until ? String(settings.degen_cooldown_until) : null,
      });

      const { buildRealNonCustodialSwapTx } = await import("./trences-web3-exec.server");
      return await buildRealNonCustodialSwapTx({
        walletAddress: data.walletAddress,
        side: data.side,
        tokenMint: data.tokenMint,
        amountSol: data.amountSol,
        sellPercent: data.sellPercent,
        slippageBps: data.slippageBps,
        priorityFeeSol: data.priorityFeeSol,
        venue: data.venue,
        realSwapLocked: risk.realSwapLocked,
        riskLockReason: risk.lockReason,
      });
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal merakit unsigned swap transaction.") };
    }
  });

export const broadcastTrencesSignedTxFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        signedTxBase64: z.string().trim().min(100).max(16_000),
        recordTrade: z
          .object({
            side: z.enum(["buy", "sell"]),
            tokenMint: z.string().trim().regex(SOL_PUBKEY_RE),
            symbol: z.string().trim().min(1).max(24),
            entryPriceUsd: z.number().positive(),
            sizeSol: z.number().min(0).max(100),
            sizeIdr: z.number().min(0).max(10_000_000_000),
            safetyScore: z.number().int().min(0).max(100).default(75),
          })
          .strict()
          .optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:broadcastSignedTx",
        capability: "trences.swap.broadcast",
        routeTemplate: "/as/trences/*",
      });

      const limited = await enforceRateLimit(ctx.userId, "ai.admin.turn");
      if (limited) return { ok: false as const, error: limited.error };

      const { broadcastSignedSolanaTx } = await import("./trences-web3-exec.server");
      const out = await broadcastSignedSolanaTx(data.signedTxBase64);
      if (!out.ok) return out;

      // Record real mainnet buy trade into private ledger (non-fatal if migration pending)
      if (data.recordTrade && data.recordTrade.side === "buy") {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await (supabaseAdmin as any)
          .rpc("owner_finance_mutate", {
            _actor_id: ctx.userId,
            _entity: "crypto_trade",
            _action: "open",
            _payload: {
              mode: "real_logged",
              chain: "solana",
              tokenAddress: data.recordTrade.tokenMint,
              symbol: data.recordTrade.symbol,
              entryPriceUsd: data.recordTrade.entryPriceUsd,
              sizeSol: data.recordTrade.sizeSol,
              sizeIdr: Math.max(25_000, Math.round(data.recordTrade.sizeIdr)),
              tp1Pct: 100,
              tp2Pct: 250,
              slPct: -25,
              trailingSlPct: 18,
              safetyScoreAtEntry: data.recordTrade.safetyScore,
              txSignature: out.signature,
              note: `Real Non-Custodial Mainnet TX (${out.rpcSource})`,
            },
          })
          .catch(() => {});
      }

      return out;
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mengirim transaksi ke Solana Mainnet.") };
    }
  });

export const getTrencesTxConfirmationFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        signature: z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{64,100}$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:txConfirm",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchSolanaTxConfirmation } = await import("./trences-web3-exec.server");
      const info = await fetchSolanaTxConfirmation(data.signature);
      return { ok: true as const, info };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mengecek status konfirmasi transaksi.") };
    }
  });

/* ========================= FASE 2 & 3 REAL PRO WEB3 ENDPOINTS ========================= */

const EVM_ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

export const getTrencesJitoEngineFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:jitoEngine",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchJitoBlockEngineStatus } = await import("./trences-web3-pro.server");
      const status = await fetchJitoBlockEngineStatus();
      return { ok: true as const, status };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal membaca status Jito Block Engine.") };
    }
  });

export const getTrencesParsedWalletIntelFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        walletAddress: z.string().trim().regex(SOL_PUBKEY_RE),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:parsedWalletIntel",
        capability: "trences.trackers.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchParsedSolanaWalletSwaps } = await import("./trences-web3-pro.server");
      const { fetchRealSolanaWalletHoldings } = await import("./trences-web3-exec.server");
      const [swaps, holdings] = await Promise.all([
        fetchParsedSolanaWalletSwaps(data.walletAddress, 6),
        fetchRealSolanaWalletHoldings(data.walletAddress).catch(() => null),
      ]);
      return { ok: true as const, swaps, holdings };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mendekode swap & SPL dompet.") };
    }
  });

export const runTrencesSyntheticHoneypotFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        tokenMint: z.string().trim().regex(SOL_PUBKEY_RE),
        symbol: z.string().trim().max(32).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:syntheticHoneypot",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { checkSpoofedSolanaTicker, runSyntheticSellHoneypotCheck } = await import(
        "./trences-web3-pro.server"
      );
      const [honeypot, spoof] = await Promise.all([
        runSyntheticSellHoneypotCheck(data.tokenMint),
        Promise.resolve(checkSpoofedSolanaTicker(data.symbol, data.tokenMint)),
      ]);
      return { ok: true as const, honeypot, spoof };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal menjalankan uji jual sintetis.") };
    }
  });

export const getTrencesStakingAndPegFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:stakingPeg",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchSolanaStakingAndPegOverview } = await import("./trences-web3-pro.server");
      const overview = await fetchSolanaStakingAndPegOverview();
      return { ok: true as const, overview };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat validator & peg stablecoin.") };
    }
  });

export const getTrencesEvmOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        evmChain: z.enum(["base", "bsc", "ethereum"]).default("base"),
        evmAddress: z.string().trim().regex(EVM_ADDR_RE).optional(),
      })
      .strict()
      .default({ evmChain: "base" })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:evmOverview",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchEvmGasTelemetry, fetchEvmWalletAllowances } = await import("./trences-web3-pro.server");
      const [networks, walletData] = await Promise.all([
        fetchEvmGasTelemetry(),
        data.evmAddress ? fetchEvmWalletAllowances(data.evmChain, data.evmAddress) : Promise.resolve(null),
      ]);
      return { ok: true as const, networks, walletData };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat telemetri RPC EVM.") };
    }
  });

export const decodeTrencesEvmCalldataFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        hexInput: z.string().trim().min(8).max(4096),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:decodeCalldata",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { decodeEvmCalldataSignature } = await import("./trences-web3-pro.server");
      const decoded = await decodeEvmCalldataSignature(data.hexInput);
      return { ok: true as const, decoded };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mendekode calldata via OpenChain.") };
    }
  });

export const getTrencesBridgeQuoteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        srcChain: CHAIN_ENUM,
        dstChain: CHAIN_ENUM,
        amountIn: z.number().positive().max(10_000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:bridgeQuote",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      if (data.srcChain === data.dstChain) {
        return { ok: false as const, error: "Jaringan asal dan tujuan harus berbeda." };
      }
      const { fetchDebridgeLiveQuote } = await import("./trences-web3-pro.server");
      const quote = await fetchDebridgeLiveQuote(data);
      if (!quote) {
        return { ok: false as const, error: "deBridge DLN tidak mengembalikan quote untuk pasangan ini." };
      }
      return { ok: true as const, quote };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mengambil quote lintas-chain deBridge.") };
    }
  });

export const getTrencesHyperliquidProFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        evmAddress: z.string().trim().regex(EVM_ADDR_RE).optional(),
      })
      .strict()
      .default({})
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:hlPro",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchHyperliquidClearinghouse, fetchHyperliquidProExtras } = await import(
        "./trences-web3-pro.server"
      );
      const [extras, account] = await Promise.all([
        fetchHyperliquidProExtras(),
        data.evmAddress ? fetchHyperliquidClearinghouse(data.evmAddress) : Promise.resolve(null),
      ]);
      return { ok: true as const, extras, account };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal memuat analitik pro Hyperliquid.") };
    }
  });

export const getTrencesUpstreamHealthFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:upstreamHealth",
        capability: "trences.read",
        routeTemplate: "/as/trences/*",
      });
      const { fetchWeb3UpstreamHealthMatrix } = await import("./trences-web3-pro.server");
      const matrix = await fetchWeb3UpstreamHealthMatrix();
      return { ok: true as const, matrix };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "Gagal mengecek kesehatan upstream Web3.") };
    }
  });

export const runTrencesAiCopilotBriefFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        mode: z.enum(["portfolio_coach", "perp_funding_brief"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
      await assertOwnerFinanceAccess(ctx, {
        endpoint: "serverFn:trences:aiCopilot",
        capability: "trences.ai.read",
        routeTemplate: "/as/trences/*",
      });
      const limited = await enforceRateLimit(ctx.userId, "ai.admin.turn");
      if (limited) return { ok: false as const, error: limited.error };

      const { callAiRouterChatCompletion } = await import("./ai-system.server");
      const { scrubAiSensitiveText } = await import("./ai-guardrails.server");

      if (data.mode === "perp_funding_brief") {
        const { fetchHyperliquidProExtras } = await import("./trences-web3-pro.server");
        const extras = await fetchHyperliquidProExtras();
        const dossier = scrubAiSensitiveText(JSON.stringify(extras, null, 2)).text;
        const ai = await callAiRouterChatCompletion({
          systemPrompt: [
            "Anda adalah Analis Derivatif & Perpetuals Web3 (Read-Only) di Teras Web3.",
            "Gunakan HANYA angka dari DOSSIER HYPERLIQUID LIVE di bawah ini. Jangan mengarang angka.",
            "Berikan ringkasan Bahasa Indonesia padat (maks 5 poin): kondisi funding ekstrem long/short, potensi squeeze, dan risiko spread mark-vs-oracle.",
            "",
            "DOSSIER LIVE:",
            dossier,
          ].join("\n"),
          userPrompt: "Buat briefing rezim funding rate Hyperliquid saat ini.",
          maxOutputTokens: 600,
          temperature: 0.2,
        });
        if (!ai.ok) {
          return { ok: false as const, error: ai.error || "9Router AI Copilot sedang tidak tersedia." };
        }
        return { ok: true as const, summary: ai.content, modelUsed: ai.modelUsed || "9Router" };
      }

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: st } = await (supabaseAdmin as any).rpc("trences_get_state", { _actor_id: ctx.userId });
      const trades = Array.isArray(st?.trades) ? st.trades.slice(0, 30) : [];
      const dossier = scrubAiSensitiveText(
        JSON.stringify(
          trades.map((t: any) => ({
            symbol: t.symbol,
            mode: t.mode,
            status: t.status,
            sizeIdr: t.size_idr,
            pnlIdr: t.realized_pnl_idr,
            safety: t.safety_score_at_entry,
            tag: t.mistake_tag,
          })),
          null,
          2,
        ),
      ).text;
      const ai = await callAiRouterChatCompletion({
        systemPrompt: [
          "Anda adalah Coach Disiplin Trading Web3 (Read-Only) di Teras Web3.",
          "Gunakan HANYA data riwayat posisi nyata berikut. Jika masih kosong, beri panduan 3 aturan disiplin sesi pertama.",
          "Berikan evaluasi Bahasa Indonesia ringkas (maks 5 poin) fokus pada win-rate, kepatuhan TP/SL, & pengendalian risiko.",
          "",
          "RIWAYAT TRADING NYATA:",
          dossier,
        ].join("\n"),
        userPrompt: "Evaluasi performa dan disiplin risiko portofolio trading saya.",
        maxOutputTokens: 600,
        temperature: 0.2,
      });
      if (!ai.ok) {
        return { ok: false as const, error: ai.error || "9Router AI Copilot sedang tidak tersedia." };
      }
      return { ok: true as const, summary: ai.content, modelUsed: ai.modelUsed || "9Router" };
    } catch (err) {
      return { ok: false as const, error: safeTrencesError(err, "9Router AI Copilot sedang tidak tersedia.") };
    }
  });
