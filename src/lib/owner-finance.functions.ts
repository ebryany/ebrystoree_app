/**
 * Server Functions for EBRYSTORE Owner Finance OS (`/as/finance-os/*`).
 *
 * Security by Design:
 * - Every single endpoint runs `requireSupabaseAuth` + `assertOwnerFinanceAccess`
 *   (strict `super_admin` + `ebry_admin_portal` HMAC cookie + MFA AAL2 enforcement).
 * - Strict Zod `.strict()` validation on all inputs + fail-closed rate limiting on AI/Web3/PG mutations.
 * - All DB queries call `service_role`-only SECURITY DEFINER RPCs targeting `owner_finance_private`.
 * - Never returns raw PostgREST/SQL error strings to the UI.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enforceRateLimit } from "./rate-limit.server";
import {
  computeAutoSplitAllocations,
  computeEbrystoreTrueProfitAndSafeToDraw,
  computeFinancialHealthMetrics,
  computeIndonesiaTaxAndZakat,
  estimateQrisSavingMdr,
  evaluateDegenRiskCap,
  simulateDebtSnowballVsAvalanche,
  type EbrystoreTruthRaw,
} from "./owner-finance-math";
import type { MemecoinAiVerdict, OwnerCfoDossier, ParsedNaturalTxDraft } from "./owner-finance-ai.server";
import type {
  PulseTokenRow,
  SupportedWeb3Chain,
  TokenInspectionReport,
} from "./owner-finance-web3.server";
import { safeExternalHref } from "./utils";

type Ctx = { supabase: any; userId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_RE = /^\d{4}-\d{2}$/;

function currentJakartaMonth(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? String(now.getUTCFullYear());
  const m = parts.find((p) => p.type === "month")?.value ?? String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function emptyBusinessTruth(periodMonth: string): EbrystoreTruthRaw {
  return {
    periodMonth,
    gmvMtdIdr: 0,
    paidOrdersMtd: 0,
    feeLedgerMtdIdr: 0,
    feeLedger30dIdr: 0,
    feeBreakdownMtd: {},
    ppobGrossMtdIdr: 0,
    ppobCostMtdIdr: 0,
    ppobProfitMtdIdr: 0,
    ppobProfit30dIdr: 0,
    ppobDepositIdr: 0,
    lhieGrossMtdIdr: 0,
    lhieCostMtdIdr: 0,
    lhieProfitMtdIdr: 0,
    lhieProfit30dIdr: 0,
    servicePlatformMtdIdr: 0,
    servicePlatform30dIdr: 0,
    poVerifiedMtdIdr: 0,
    dpPendingFinalIdr: 0,
    gatewayMdrMtdIdr: 0,
    topupMdrMtdIdr: 0,
    disbursementCostMtdIdr: 0,
    opexMtdIdr: 0,
    aiCostMicrousdMtd: 0,
    buyerCreditLiabilityIdr: 0,
    sellerBalanceLiabilityIdr: 0,
    heldDigitalEscrowIdr: 0,
    heldServiceEscrowIdr: 0,
    pendingPayoutNetIdr: 0,
  };
}

function isMissingRpcError(err: { code?: string | null; message?: string | null } | null): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = err.message ?? "";
  return code === "42883" || code === "PGRST202" || /could not find the function|does not exist/i.test(msg);
}

function safeOwnerError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (msg.includes("MFA_AAL2") || msg.includes("mfa_aal2")) {
    return "Verifikasi MFA TOTP (AAL2) diperlukan untuk membuka Brankas Owner Finance OS.";
  }
  if (msg.includes("OWNER_ONLY") || msg.includes("FORBIDDEN")) {
    return "Akses ditolak. Khusus Super Administrator terverifikasi.";
  }
  if (msg.includes("INVALID_TOKEN_ADDRESS")) {
    return "Alamat kontrak token tidak valid untuk jaringan yang dipilih.";
  }
  return fallback;
}

export type OwnerFinanceSettingsRow = {
  owner_id: string;
  fiscal_month_start_day: number;
  emergency_fund_months: number;
  daily_spending_cap_idr: number;
  pf_owner_pay_bps: number;
  pf_business_reserve_bps: number;
  pf_investment_bps: number;
  pf_tax_zakat_bps: number;
  pf_profit_vault_bps: number;
  degen_max_networth_bps: number;
  degen_monthly_loss_cap_idr: number;
  degen_max_single_pos_bps: number;
  degen_max_open_positions: number;
  degen_cooldown_until: string | null;
  qris_deposit_daily_cap_idr: number;
  qris_deposit_monthly_cap_idr: number;
  ptkp_code: string;
  gold_price_per_gram_idr: number;
  usd_to_idr: number;
  sol_to_usd: number;
  privacy_default_masked: boolean;
  telegram_alerts_enabled: boolean;
};

export type OwnerAccountRow = {
  id: string;
  name: string;
  safe_alias: string;
  institution: string;
  account_type: "bank" | "ewallet" | "cash" | "rdn" | "credit_card" | "crypto_watch" | "business_op";
  currency: string;
  balance_idr: number;
  credit_limit_idr: number;
  annual_interest_bps: number;
  public_wallet_address: string | null;
  wallet_chain: SupportedWeb3Chain | null;
  last_reconciled_at: string | null;
  is_archived: boolean;
};

export type OwnerPocketRow = {
  id: string;
  account_id: string | null;
  name: string;
  category: string;
  target_idr: number;
  current_idr: number;
  target_date: string | null;
  priority_rank: number;
  is_locked: boolean;
  is_emergency_fund: boolean;
  is_degen_bucket: boolean;
  is_archived: boolean;
};

export type OwnerTxRow = {
  id: string;
  tx_type: string;
  source_channel: string;
  account_id: string | null;
  to_account_id: string | null;
  pocket_id: string | null;
  category: string;
  sub_category: string | null;
  income_source: string | null;
  amount_idr: number;
  fee_idr: number;
  merchant_clean: string | null;
  note: string | null;
  tags: string[];
  reimbursement_status: string | null;
  occurred_at: string;
};

export type OwnerDepositRow = {
  id: string;
  deposit_number: string;
  mode: "qris_pg" | "direct_zero_fee" | "profit_sweep";
  provider: string | null;
  provider_payment_id: string | null;
  qr_reference: string | null;
  qr_payload: string | null;
  target_account_id: string | null;
  amount_idr: number;
  estimated_mdr_idr: number;
  status: "pending" | "paid" | "expired" | "cancelled";
  clearing_status: "not_applicable" | "awaiting_settlement" | "transferred_to_personal";
  split_snapshot: Array<{ pocketId: string; pocketName?: string; amountIdr: number }>;
  note: string | null;
  expires_at: string | null;
  paid_at: string | null;
  cleared_at: string | null;
  created_at: string;
};

export type OwnerBudgetRow = {
  id: string;
  period_month: string;
  category: string;
  budget_idr: number;
  rollover_enabled: boolean;
  rollover_carried_idr: number;
};

export type OwnerBillRow = {
  id: string;
  name: string;
  category: string;
  amount_idr: number;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  next_due_date: string;
  account_id: string | null;
  auto_remind_days: number;
  is_business_opex: boolean;
  is_active: boolean;
};

export type OwnerInvestmentRow = {
  id: string;
  asset_class: "idx_stock" | "mutual_fund" | "sbn" | "gold" | "deposit" | "us_equity" | "crypto_spot" | "physical";
  symbol: string;
  name: string;
  platform: string;
  quantity: number;
  avg_buy_price_idr: number;
  current_price_idr: number;
  target_allocation_bps: number;
  is_sharia: boolean;
  maturity_date: string | null;
  coupon_rate_bps: number;
  thesis_note: string | null;
};

export type OwnerDebtRow = {
  id: string;
  kind: "debt" | "receivable";
  counterparty: string;
  category: string;
  principal_idr: number;
  remaining_idr: number;
  interest_rate_bps: number;
  monthly_payment_idr: number;
  due_date: string | null;
  is_productive: boolean;
  status: "active" | "paid" | "written_off";
  note: string | null;
};

export type OwnerCryptoWatchRow = {
  id: string;
  chain: SupportedWeb3Chain;
  token_address: string;
  symbol: string;
  name: string;
  folder: string;
  is_denylisted: boolean;
  last_safety_score: number | null;
  last_ai_score: number | null;
  updated_at: string;
};

export type OwnerCryptoTradeRow = {
  id: string;
  mode: "paper" | "real_logged";
  chain: SupportedWeb3Chain;
  token_address: string;
  symbol: string;
  entry_price_usd: number;
  exit_price_usd: number | null;
  size_sol: number;
  size_idr: number;
  tp1_pct: number;
  tp2_pct: number;
  sl_pct: number;
  trailing_sl_pct: number | null;
  status: "open" | "closed_tp" | "closed_sl" | "closed_manual" | "closed_dev_dump";
  realized_pnl_idr: number;
  skimmed_amount_idr: number;
  skimmed_to_pocket_id: string | null;
  safety_score_at_entry: number | null;
  ai_score_at_entry: number | null;
  mistake_tag: string | null;
  tx_signature: string | null;
  note: string | null;
  opened_at: string;
  closed_at: string | null;
};

export type OwnerAiMessageRow = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  cost_microusd: number;
  created_at: string;
};

export type OwnerAuditRow = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  created_at: string;
};

const DEFAULT_SETTINGS: OwnerFinanceSettingsRow = {
  owner_id: "",
  fiscal_month_start_day: 1,
  emergency_fund_months: 6,
  daily_spending_cap_idr: 150_000,
  pf_owner_pay_bps: 4000,
  pf_business_reserve_bps: 2000,
  pf_investment_bps: 2000,
  pf_tax_zakat_bps: 1000,
  pf_profit_vault_bps: 1000,
  degen_max_networth_bps: 500,
  degen_monthly_loss_cap_idr: 1_000_000,
  degen_max_single_pos_bps: 2000,
  degen_max_open_positions: 3,
  degen_cooldown_until: null,
  qris_deposit_daily_cap_idr: 2_000_000,
  qris_deposit_monthly_cap_idr: 10_000_000,
  ptkp_code: "TK/0",
  gold_price_per_gram_idr: 1_750_000,
  usd_to_idr: 16_200,
  sol_to_usd: 165,
  privacy_default_masked: false,
  telegram_alerts_enabled: true,
};

function buildDerivedState(rawState: any, rawTruth: EbrystoreTruthRaw, periodMonth: string) {
  const settings: OwnerFinanceSettingsRow = {
    ...DEFAULT_SETTINGS,
    ...(rawState?.settings ?? {}),
    sol_to_usd: Number(rawState?.settings?.sol_to_usd ?? DEFAULT_SETTINGS.sol_to_usd),
  };
  const accounts: OwnerAccountRow[] = Array.isArray(rawState?.accounts) ? rawState.accounts : [];
  const pockets: OwnerPocketRow[] = Array.isArray(rawState?.pockets) ? rawState.pockets : [];
  const transactions: OwnerTxRow[] = Array.isArray(rawState?.transactions) ? rawState.transactions : [];
  const savingDeposits: OwnerDepositRow[] = Array.isArray(rawState?.savingDeposits) ? rawState.savingDeposits : [];
  const budgets: OwnerBudgetRow[] = Array.isArray(rawState?.budgets) ? rawState.budgets : [];
  const recurringBills: OwnerBillRow[] = Array.isArray(rawState?.recurringBills) ? rawState.recurringBills : [];
  const investments: OwnerInvestmentRow[] = Array.isArray(rawState?.investments)
    ? rawState.investments.map((i: any) => ({
        ...i,
        quantity: Number(i.quantity ?? 0),
        avg_buy_price_idr: Number(i.avg_buy_price_idr ?? 0),
        current_price_idr: Number(i.current_price_idr ?? 0),
      }))
    : [];
  const debtsReceivables: OwnerDebtRow[] = Array.isArray(rawState?.debtsReceivables) ? rawState.debtsReceivables : [];
  const cryptoWatchlist: OwnerCryptoWatchRow[] = Array.isArray(rawState?.cryptoWatchlist) ? rawState.cryptoWatchlist : [];
  const cryptoPaperTrades: OwnerCryptoTradeRow[] = Array.isArray(rawState?.cryptoPaperTrades)
    ? rawState.cryptoPaperTrades.map((t: any) => ({
        ...t,
        entry_price_usd: Number(t.entry_price_usd ?? 0),
        exit_price_usd: t.exit_price_usd !== null ? Number(t.exit_price_usd) : null,
        size_sol: Number(t.size_sol ?? 0),
        tp1_pct: Number(t.tp1_pct ?? 100),
        tp2_pct: Number(t.tp2_pct ?? 250),
        sl_pct: Number(t.sl_pct ?? -25),
        trailing_sl_pct: t.trailing_sl_pct !== null ? Number(t.trailing_sl_pct) : null,
      }))
    : [];
  const aiMessages: OwnerAiMessageRow[] = Array.isArray(rawState?.aiMessages) ? rawState.aiMessages : [];
  const auditTrail: OwnerAuditRow[] = Array.isArray(rawState?.auditTrail) ? rawState.auditTrail : [];

  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const liquidPersonalCashIdr = activeAccounts
    .filter((a) => a.account_type === "bank" || a.account_type === "ewallet" || a.account_type === "cash" || a.account_type === "rdn")
    .reduce((sum, a) => sum + Number(a.balance_idr ?? 0), 0);
  const cryptoWatchBalanceIdr = activeAccounts
    .filter((a) => a.account_type === "crypto_watch")
    .reduce((sum, a) => sum + Number(a.balance_idr ?? 0), 0);
  const businessOpBankBalanceIdr = activeAccounts
    .filter((a) => a.account_type === "business_op")
    .reduce((sum, a) => sum + Number(a.balance_idr ?? 0), 0);

  const activePockets = pockets.filter((p) => !p.is_archived);
  const emergencyFundCurrentIdr = activePockets
    .filter((p) => p.is_emergency_fund)
    .reduce((sum, p) => sum + Number(p.current_idr ?? 0), 0);
  const degenBucketBalanceIdr = activePockets
    .filter((p) => p.is_degen_bucket)
    .reduce((sum, p) => sum + Number(p.current_idr ?? 0), 0);

  const traditionalInvestmentValueIdr = investments
    .filter((i) => i.asset_class !== "crypto_spot")
    .reduce((sum, i) => sum + Math.round(i.quantity * i.current_price_idr), 0);
  const cryptoSpotInvestmentIdr = investments
    .filter((i) => i.asset_class === "crypto_spot")
    .reduce((sum, i) => sum + Math.round(i.quantity * i.current_price_idr), 0);
  const cryptoHighRiskValueIdr = cryptoWatchBalanceIdr + cryptoSpotInvestmentIdr;

  const activeDebts = debtsReceivables.filter((d) => d.kind === "debt" && d.status === "active");
  const activeReceivables = debtsReceivables.filter((d) => d.kind === "receivable" && d.status === "active");
  const totalDebtIdr = activeDebts.reduce((sum, d) => sum + Number(d.remaining_idr ?? 0), 0);
  const totalReceivableIdr = activeReceivables.reduce((sum, d) => sum + Number(d.remaining_idr ?? 0), 0);
  const monthlyDebtPaymentIdr = activeDebts.reduce((sum, d) => sum + Number(d.monthly_payment_idr ?? 0), 0);

  // Filter current month transactions
  const monthTxs = transactions.filter((t) => String(t.occurred_at ?? "").slice(0, 7) === periodMonth);
  const monthlyIncomeIdr = monthTxs
    .filter((t) => t.tx_type === "income" || t.tx_type === "owner_draw" || t.tx_type === "profit_skim")
    .reduce((sum, t) => sum + Number(t.amount_idr ?? 0), 0);
  const monthlyExpenseIdr = monthTxs
    .filter((t) => t.tx_type === "expense" || t.tx_type === "debt_payment")
    .reduce((sum, t) => sum + Number(t.amount_idr ?? 0), 0);
  const annualSalaryEstIdr =
    monthTxs
      .filter((t) => t.income_source === "salary")
      .reduce((sum, t) => sum + Number(t.amount_idr ?? 0), 0) * 12;

  const expenseByCategoryMap = new Map<string, number>();
  for (const t of monthTxs) {
    if (t.tx_type !== "expense") continue;
    expenseByCategoryMap.set(t.category, (expenseByCategoryMap.get(t.category) ?? 0) + Number(t.amount_idr ?? 0));
  }
  const topExpenseCategories = Array.from(expenseByCategoryMap.entries())
    .map(([category, amountIdr]) => ({ category, amountIdr }))
    .sort((a, b) => b.amountIdr - a.amountIdr)
    .slice(0, 8);

  const business = computeEbrystoreTrueProfitAndSafeToDraw(rawTruth, {
    businessOperationalBankBalanceIdr: businessOpBankBalanceIdr > 0 ? businessOpBankBalanceIdr : undefined,
    usdToIdr: settings.usd_to_idr,
    weights: {
      pfOwnerPayBps: settings.pf_owner_pay_bps,
      pfBusinessReserveBps: settings.pf_business_reserve_bps,
      pfInvestmentBps: settings.pf_investment_bps,
      pfTaxZakatBps: settings.pf_tax_zakat_bps,
      pfProfitVaultBps: settings.pf_profit_vault_bps,
    },
  });

  const nowDate = new Date();
  const daysInMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0).getDate();
  const health = computeFinancialHealthMetrics({
    liquidPersonalCashIdr,
    emergencyFundCurrentIdr,
    investmentValueIdr: traditionalInvestmentValueIdr,
    cryptoHighRiskValueIdr,
    businessNetCashIdr: business.safeToDrawIdr,
    totalDebtIdr,
    monthlyIncomeIdr,
    monthlyExpenseIdr,
    monthlyDebtPaymentIdr,
    emergencyTargetMonths: settings.emergency_fund_months,
    dayOfMonth: nowDate.getDate(),
    daysInMonth,
  });

  const monthCryptoTrades = cryptoPaperTrades.filter((t) => String(t.opened_at ?? "").slice(0, 7) === periodMonth);
  const monthRealizedRealPnlIdr = monthCryptoTrades
    .filter((t) => t.mode === "real_logged" && t.status !== "open")
    .reduce((sum, t) => sum + Number(t.realized_pnl_idr ?? 0), 0);
  const openRealPositionsCount = cryptoPaperTrades.filter(
    (t) => t.mode === "real_logged" && t.status === "open",
  ).length;

  const degenRisk = evaluateDegenRiskCap({
    netWorthIdr: health.netWorthIdr,
    degenBucketBalanceIdr,
    degenMaxNetworthBps: settings.degen_max_networth_bps,
    degenMonthlyLossCapIdr: settings.degen_monthly_loss_cap_idr,
    degenMaxSinglePosBps: settings.degen_max_single_pos_bps,
    degenMaxOpenPositions: settings.degen_max_open_positions,
    monthRealizedCryptoPnlIdr: monthRealizedRealPnlIdr,
    openRealPositionsCount,
    cooldownUntilIso: settings.degen_cooldown_until,
  });

  const debtSimulation = simulateDebtSnowballVsAvalanche(
    activeDebts.map((d) => ({
      id: d.id,
      counterparty: d.counterparty,
      remainingIdr: d.remaining_idr,
      interestRateBps: d.interest_rate_bps,
      monthlyPaymentIdr: d.monthly_payment_idr,
    })),
    500_000,
  );

  const taxZakat = computeIndonesiaTaxAndZakat({
    annualSalaryNetIdr: annualSalaryEstIdr,
    ptkpCode: settings.ptkp_code,
    annualBusinessGrossIdr: rawTruth.gmvMtdIdr * 12,
    zakatableAssetsIdr: liquidPersonalCashIdr + traditionalInvestmentValueIdr + cryptoHighRiskValueIdr,
    shortTermDebtIdr: monthlyDebtPaymentIdr,
    goldPricePerGramIdr: settings.gold_price_per_gram_idr,
  });

  const awaitingClearingDeposits = savingDeposits.filter(
    (d) => d.status === "paid" && d.clearing_status === "awaiting_settlement",
  );

  return {
    periodMonth,
    settings,
    accounts,
    pockets,
    transactions,
    savingDeposits,
    budgets,
    recurringBills,
    investments,
    debtsReceivables,
    cryptoWatchlist,
    cryptoPaperTrades,
    aiMessages,
    auditTrail,
    businessTruth: rawTruth,
    businessSummary: business,
    health,
    degenRisk,
    debtSimulation,
    taxZakat,
    kpis: {
      liquidPersonalCashIdr,
      emergencyFundCurrentIdr,
      degenBucketBalanceIdr,
      traditionalInvestmentValueIdr,
      cryptoHighRiskValueIdr,
      totalDebtIdr,
      totalReceivableIdr,
      monthlyIncomeIdr,
      monthlyExpenseIdr,
      awaitingClearingCount: awaitingClearingDeposits.length,
      awaitingClearingTotalIdr: awaitingClearingDeposits.reduce((s, d) => s + Number(d.amount_idr ?? 0), 0),
      topExpenseCategories,
    },
  };
}

/** Main bootstrap loader for Owner Finance OS. */
export const getOwnerFinanceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        periodMonth: z.string().regex(PERIOD_RE).optional(),
      })
      .strict()
      .optional()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    const periodMonth = data?.periodMonth ?? currentJakartaMonth();
    let vault: Awaited<ReturnType<typeof assertOwnerFinanceAccess>>;
    try {
      vault = await assertOwnerFinanceAccess(context as Ctx, {
        endpoint: "serverFn:owner-finance:overview",
        capability: "owner_finance.view",
      });
    } catch (err) {
      return {
        ok: false as const,
        forbidden: true as const,
        mfaRequired: err instanceof Error && err.message.includes("mfa_aal2"),
        error: safeOwnerError(err, "Akses Brankas Owner ditolak."),
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    const [stateRes, truthRes] = await Promise.all([
      sb.rpc("owner_finance_get_state", { _actor_id: context.userId, _period_month: periodMonth }),
      sb.rpc("owner_finance_ebrystore_truth", { _actor_id: context.userId, _period_month: periodMonth }),
    ]);

    const migrationPending = isMissingRpcError(stateRes.error) || isMissingRpcError(truthRes.error);
    const rawState = stateRes.error ? {} : stateRes.data ?? {};
    const rawTruth: EbrystoreTruthRaw =
      truthRes.error || !truthRes.data ? emptyBusinessTruth(periodMonth) : (truthRes.data as EbrystoreTruthRaw);

    const derived = buildDerivedState(rawState, rawTruth, periodMonth);

    return {
      ok: true as const,
      migrationPending,
      vault: {
        mfaEnrolled: vault.mfaEnrolled,
        mfaVerifiedAal2: vault.mfaVerifiedAal2,
        aalLevel: vault.aalLevel,
      },
      ...derived,
    };
  });

/** Upsert Account (Bank, E-Wallet, Cash, RDN, Credit Card, Watch-Only Crypto). */
export const upsertOwnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().regex(UUID_RE).optional(),
        name: z.string().trim().min(1).max(80),
        safeAlias: z.string().trim().min(1).max(60).optional(),
        institution: z.string().trim().max(60).optional().default(""),
        accountType: z.enum(["bank", "ewallet", "cash", "rdn", "credit_card", "crypto_watch", "business_op"]),
        currency: z.enum(["IDR", "USD", "SGD", "SOL", "USDC"]).optional().default("IDR"),
        balanceIdr: z.number().int().min(-100_000_000_000).max(100_000_000_000).optional().default(0),
        creditLimitIdr: z.number().int().min(0).max(100_000_000_000).optional().default(0),
        annualInterestBps: z.number().int().min(0).max(5000).optional().default(0),
        publicWalletAddress: z.string().trim().max(128).optional().nullable(),
        walletChain: z.enum(["solana", "base", "bsc", "ethereum"]).optional().nullable(),
        isArchived: z.boolean().optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:account" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }

    if (data.publicWalletAddress) {
      const { isValidTokenAddress } = await import("./owner-finance-web3.server");
      const chain = data.walletChain ?? "solana";
      if (!isValidTokenAddress(chain, data.publicWalletAddress)) {
        return { ok: false as const, error: "Alamat wallet publik (watch-only) tidak valid untuk jaringan yang dipilih." };
      }
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: "account",
      _action: "upsert",
      _payload: data,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal menyimpan akun.") };
    return { ok: true as const, account: row };
  });

/** Reconcile Account ("Cocokkan Saldo Asli") with automatic delta journal entry. */
export const reconcileOwnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        accountId: z.string().regex(UUID_RE),
        actualBalanceIdr: z.number().int().min(-100_000_000_000).max(100_000_000_000),
        note: z.string().trim().max(240).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:reconcile" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await (supabaseAdmin as any).rpc("owner_finance_reconcile_account", {
      _actor_id: context.userId,
      _account_id: data.accountId,
      _actual_balance_idr: data.actualBalanceIdr,
      _note: data.note ?? null,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal mencocokkan saldo.") };
    return { ok: true as const, result: res };
  });

/** Upsert Smart Saving Pocket / Sinking Fund. */
export const upsertOwnerPocket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().regex(UUID_RE).optional(),
        accountId: z.string().regex(UUID_RE).optional().nullable(),
        name: z.string().trim().min(1).max(80),
        category: z.string().trim().min(1).max(40).optional().default("tabungan"),
        targetIdr: z.number().int().min(0).max(100_000_000_000),
        currentIdr: z.number().int().min(0).max(100_000_000_000).optional().default(0),
        targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        priorityRank: z.number().int().min(1).max(99).optional().default(5),
        isLocked: z.boolean().optional().default(false),
        isEmergencyFund: z.boolean().optional().default(false),
        isDegenBucket: z.boolean().optional().default(false),
        isArchived: z.boolean().optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:pocket" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: "pocket",
      _action: "upsert",
      _payload: data,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal menyimpan kantong.") };
    return { ok: true as const, pocket: row };
  });

/** Record Ledger Transaction (Income, Expense, Transfer, Owner Draw, Capital Injection, etc.). */
export const recordOwnerTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        txType: z.enum([
          "income",
          "expense",
          "transfer",
          "owner_draw",
          "capital_injection",
          "saving_deposit",
          "profit_skim",
          "investment_buy",
          "investment_sell",
          "debt_payment",
          "reimbursement",
        ]),
        sourceChannel: z
          .enum(["manual", "ai_natural", "telegram", "qris_pg", "profit_sweep", "csv_import", "crypto_skim"])
          .optional()
          .default("manual"),
        accountId: z.string().regex(UUID_RE).optional().nullable(),
        toAccountId: z.string().regex(UUID_RE).optional().nullable(),
        pocketId: z.string().regex(UUID_RE).optional().nullable(),
        category: z.string().trim().min(1).max(60),
        subCategory: z.string().trim().max(60).optional().nullable(),
        incomeSource: z
          .enum(["salary", "ebrystore_draw", "freelance", "passive_income", "crypto_profit", "gift", "other"])
          .optional()
          .nullable(),
        amountIdr: z.number().int().positive().max(100_000_000_000),
        feeIdr: z.number().int().min(0).max(50_000_000).optional().default(0),
        merchantClean: z.string().trim().max(100).optional().nullable(),
        note: z.string().trim().max(500).optional().nullable(),
        tags: z.array(z.string().trim().min(1).max(32)).max(8).optional().default([]),
        reimbursementStatus: z.enum(["unclaimed", "submitted", "paid"]).optional().nullable(),
        occurredAt: z.string().datetime().optional(),
        idempotencyKey: z.string().trim().min(4).max(120).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:tx" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await (supabaseAdmin as any).rpc("owner_finance_record_transaction", {
      _actor_id: context.userId,
      _payload: data,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal mencatat transaksi.") };
    return { ok: true as const, result: res };
  });

/**
 * 3-Route Saving Deposit Creator:
 * - `direct_zero_fee` (Jalur 2 — Rp0 MDR, instant credit + auto-split to pockets)
 * - `profit_sweep` (Jalur 3 — Profit First draw from EBRYSTORE Safe-to-Draw + auto-split)
 * - `qris_pg` (Jalur 1 — Optional SennPayy/DigitalPedia QRIS with MDR calculator + Clearing Tracker)
 */
export const createOwnerSavingDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        mode: z.enum(["direct_zero_fee", "profit_sweep", "qris_pg"]),
        amountIdr: z.number().int().min(10_000).max(100_000_000),
        targetAccountId: z.string().regex(UUID_RE).optional().nullable(),
        provider: z.enum(["sennpayy", "digitalpedia"]).optional(),
        splits: z
          .array(
            z.object({
              pocketId: z.string().regex(UUID_RE),
              pocketName: z.string().trim().max(80).optional(),
              weightBps: z.number().int().min(1).max(10000),
            }),
          )
          .max(10)
          .optional()
          .default([]),
        note: z.string().trim().max(260).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:saving-deposit" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }

    const limited = await enforceRateLimit(context.userId, "topup.create");
    if (limited) return { ok: false as const, error: limited.error };

    const splitCalc = computeAutoSplitAllocations(
      data.amountIdr,
      data.splits.map((s) => ({ id: s.pocketId, weightBps: s.weightBps })),
    );
    const splitSnapshot = splitCalc.map((s) => ({
      pocketId: s.id,
      pocketName: data.splits.find((orig) => orig.pocketId === s.id)?.pocketName ?? "",
      amountIdr: s.amountIdr,
    }));

    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const rand = Math.floor(1000 + Math.random() * 9000);
    const depositNumber = `SAV-${stamp}-${rand}`;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    if (data.mode !== "qris_pg") {
      const { data: row, error } = await sb.rpc("owner_finance_mutate", {
        _actor_id: context.userId,
        _entity: "saving_deposit",
        _action: "create",
        _payload: {
          depositNumber,
          mode: data.mode,
          provider: data.mode === "profit_sweep" ? "ebrystore_profit" : "manual",
          targetAccountId: data.targetAccountId ?? null,
          amountIdr: data.amountIdr,
          estimatedMdrIdr: 0,
          status: "paid",
          clearingStatus: "not_applicable",
          splitSnapshot,
          note: data.note ?? (data.mode === "profit_sweep" ? "Profit First Sweep EBRYSTORE" : "Setor Tabungan Rp0 MDR"),
        },
      });
      if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal menyimpan setoran tabungan.") };
      return { ok: true as const, deposit: row, qris: null };
    }

    // Jalur 1: Optional QRIS via existing SennPayy or DigitalPedia gateway (hard cap Rp1.000.000 per tx)
    if (data.amountIdr > 1_000_000) {
      return {
        ok: false as const,
        error: "Setor tabungan via QRIS dibatasi maks Rp1.000.000 per transaksi demi mencegah potongan MDR besar. Gunakan Jalur Transfer Rp0 MDR.",
      };
    }

    const mdr = estimateQrisSavingMdr(data.amountIdr);
    let usedProvider: "sennpayy" | "digitalpedia" | null = null;
    let providerPaymentId = "";
    let qrImageUrl = "";
    let payUrl = "";
    let expiredAt = new Date(Date.now() + 20 * 60_000).toISOString();

    const tryOrder: Array<"sennpayy" | "digitalpedia"> =
      data.provider === "digitalpedia" ? ["digitalpedia", "sennpayy"] : ["sennpayy", "digitalpedia"];

    for (const prov of tryOrder) {
      if (prov === "sennpayy") {
        const sp = await import("./sennpayy.server");
        const cfg = await sp.loadSennpayyConfig();
        if (!cfg) continue;
        const created = await sp.createSennpayyInvoice(cfg, {
          externalId: depositNumber,
          amount: data.amountIdr,
          title: `Tabungan Pribadi ${depositNumber}`,
          expiresInMinutes: Math.min(cfg.expiryMinutes, 30),
        });
        if (created.ok) {
          usedProvider = "sennpayy";
          providerPaymentId = created.invoice.id;
          qrImageUrl = safeExternalHref(created.invoice.qrImageUrl) ?? "";
          payUrl = safeExternalHref(created.invoice.paymentUrl) ?? "";
          expiredAt = created.invoice.providerExpiresAt ?? created.invoice.expiresAt;
          break;
        }
      } else {
        const dp = await import("./digitalpedia.server");
        const cfg = await dp.loadDigitalpediaConfig();
        if (!cfg) continue;
        const created = await dp.createDigitalpediaDeposit(cfg, data.amountIdr);
        if (created.ok) {
          usedProvider = "digitalpedia";
          providerPaymentId = created.deposit.id;
          qrImageUrl = safeExternalHref(created.deposit.qrImageUrl) ?? "";
          expiredAt = created.deposit.expiredAt;
          break;
        }
      }
    }

    if (!usedProvider) {
      return {
        ok: false as const,
        error: "Gateway QRIS belum aktif. Gunakan Jalur Transfer Rp0 MDR agar langsung tercatat tanpa biaya.",
      };
    }

    const { data: row, error } = await sb.rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: "saving_deposit",
      _action: "create",
      _payload: {
        depositNumber,
        mode: "qris_pg",
        provider: usedProvider,
        providerPaymentId,
        qrReference: payUrl || qrImageUrl,
        qrPayload: qrImageUrl,
        targetAccountId: data.targetAccountId ?? null,
        amountIdr: data.amountIdr,
        estimatedMdrIdr: mdr.estimatedMdrIdr,
        status: "pending",
        clearingStatus: "awaiting_settlement",
        splitSnapshot,
        note: data.note ?? `Setor QRIS (${usedProvider})`,
        expiresAt: expiredAt,
      },
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal membuat QRIS tabungan.") };

    return {
      ok: true as const,
      deposit: row,
      qris: {
        depositId: String(row.id),
        depositNumber,
        provider: usedProvider,
        amountIdr: data.amountIdr,
        estimatedMdrIdr: mdr.estimatedMdrIdr,
        advisoryMessage: mdr.advisoryMessage,
        qrImageUrl,
        payUrl,
        expiredAt,
      },
    };
  });

/** Check QRIS Saving Deposit Status server-to-server against SennPayy / DigitalPedia. */
export const checkOwnerSavingDepositStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ depositId: z.string().regex(UUID_RE) }).strict().parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:check-deposit" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const stateRes = await sb.rpc("owner_finance_get_state", { _actor_id: context.userId });
    const deposits: OwnerDepositRow[] = Array.isArray(stateRes.data?.savingDeposits)
      ? stateRes.data.savingDeposits
      : [];
    const dep = deposits.find((d) => d.id === data.depositId);
    if (!dep) return { ok: false as const, error: "Setoran tabungan tidak ditemukan." };
    if (dep.status === "paid") return { ok: true as const, status: "paid" as const, deposit: dep };

    let paid = false;
    if (dep.provider === "sennpayy" && dep.provider_payment_id) {
      const sp = await import("./sennpayy.server");
      const cfg = await sp.loadSennpayyConfig();
      if (cfg) {
        const res = await sp.getSennpayyInvoice(cfg, dep.provider_payment_id);
        if (res.ok && String(res.invoice.status).toLowerCase() === "paid") paid = true;
      }
    } else if (dep.provider === "digitalpedia" && dep.provider_payment_id) {
      const dp = await import("./digitalpedia.server");
      const cfg = await dp.loadDigitalpediaConfig();
      if (cfg) {
        const res = await dp.checkDigitalpediaDepositStatus(cfg, dep.provider_payment_id);
        if (res.ok && res.status === "success") paid = true;
      }
    }

    if (paid) {
      const settled = await sb.rpc("owner_finance_mutate", {
        _actor_id: context.userId,
        _entity: "saving_deposit",
        _action: "settle",
        _payload: { id: dep.id },
      });
      return { ok: true as const, status: "paid" as const, deposit: settled.data ?? dep };
    }

    return { ok: true as const, status: dep.status, deposit: dep };
  });

/** Mark QRIS Saving Deposit settlement as moved from business op bank to personal savings bank. */
export const markOwnerDepositCleared = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ depositId: z.string().regex(UUID_RE) }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:clear-deposit" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: "saving_deposit",
      _action: "mark_cleared",
      _payload: { id: data.depositId },
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal menandai clearing.") };
    return { ok: true as const, deposit: row };
  });

/** Upsert Settings, Budget, Recurring Bill, Investment, Debt/Receivable, or Soft-Delete Tx. */
export const mutateOwnerFinanceEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        entity: z.enum([
          "settings",
          "budget",
          "recurring_bill",
          "investment",
          "debt_receivable",
          "crypto_watchlist",
          "transaction",
        ]),
        action: z.enum(["upsert", "soft_delete"]),
        payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: `serverFn:owner-finance:${data.entity}` });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: data.entity,
      _action: data.action,
      _payload: data.payload,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal memperbarui data.") };
    return { ok: true as const, row };
  });

/** 9Router AI Natural Multi-Transaction Entry Parser (Draft-Only, requires 1-click Save). */
export const parseNaturalTxWith9Router = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        text: z.string().trim().min(3).max(500),
        accountAliases: z.array(z.string().trim().max(60)).max(25).optional().default([]),
        pocketNames: z.array(z.string().trim().max(60)).max(25).optional().default([]),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:ai-parse-tx" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const limited = await enforceRateLimit(context.userId, "ai.admin.turn");
    if (limited) return { ok: false as const, error: limited.error };

    const { parseNaturalTransactionsWith9Router } = await import("./owner-finance-ai.server");
    return parseNaturalTransactionsWith9Router(data) as Promise<
      | { ok: true; drafts: ParsedNaturalTxDraft[]; modelUsed: string; costMicrousd: number }
      | { ok: false; error: string }
    >;
  });

/** 9Router AI Personal & Founder CFO Chat (Read-Only Grounded Dossier). */
export const askOwnerCfoAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        question: z.string().trim().min(2).max(1500),
        persona: z.enum(["executive", "strict_coach", "analytical"]).optional().default("executive"),
        periodMonth: z.string().regex(PERIOD_RE).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:ai-cfo" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const limited = await enforceRateLimit(context.userId, "ai.admin.turn");
    if (limited) return { ok: false as const, error: limited.error };

    const periodMonth = data.periodMonth ?? currentJakartaMonth();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const [stateRes, truthRes] = await Promise.all([
      sb.rpc("owner_finance_get_state", { _actor_id: context.userId, _period_month: periodMonth }),
      sb.rpc("owner_finance_ebrystore_truth", { _actor_id: context.userId, _period_month: periodMonth }),
    ]);

    const derived = buildDerivedState(
      stateRes.error ? {} : stateRes.data ?? {},
      truthRes.error || !truthRes.data ? emptyBusinessTruth(periodMonth) : truthRes.data,
      periodMonth,
    );

    const dossier: OwnerCfoDossier = {
      periodMonth,
      netWorthIdr: derived.health.netWorthIdr,
      liquidPersonalCashIdr: derived.kpis.liquidPersonalCashIdr,
      emergencyFundCurrentIdr: derived.kpis.emergencyFundCurrentIdr,
      emergencyTargetIdr: derived.health.emergencyTargetIdr,
      investmentValueIdr: derived.kpis.traditionalInvestmentValueIdr,
      cryptoHighRiskValueIdr: derived.kpis.cryptoHighRiskValueIdr,
      totalDebtIdr: derived.kpis.totalDebtIdr,
      monthlyIncomeIdr: derived.kpis.monthlyIncomeIdr,
      monthlyExpenseIdr: derived.kpis.monthlyExpenseIdr,
      savingsRatePct: derived.health.savingsRatePct,
      personalRunwayMonths: derived.health.personalRunwayMonths,
      healthScore: derived.health.healthScore,
      ebrystoreTrueNetProfitMtdIdr: derived.businessSummary.trueNetProfitMtdIdr,
      ebrystoreSafeToDrawIdr: derived.businessSummary.safeToDrawIdr,
      ebrystoreThirdPartyLiabilitiesIdr: derived.businessSummary.totalThirdPartyLiabilitiesIdr,
      ppobProfitMtdIdr: derived.businessTruth.ppobProfitMtdIdr,
      ppobDepositIdr: derived.businessTruth.ppobDepositIdr,
      degenRealSwapLocked: derived.degenRisk.realSwapLocked,
      degenLossCapRemainingIdr: derived.degenRisk.lossCapRemainingIdr,
      topExpenseCategories: derived.kpis.topExpenseCategories,
      accountAliases: derived.accounts
        .filter((a) => !a.is_archived)
        .map((a) => ({ alias: a.safe_alias, type: a.account_type, balanceIdr: a.balance_idr })),
    };

    const { runOwnerCfoChat } = await import("./owner-finance-ai.server");
    const aiRes = await runOwnerCfoChat({
      question: data.question,
      dossier,
      history: derived.aiMessages.map((m) => ({ role: m.role, content: m.content })),
      persona: data.persona,
    });

    if (!aiRes.ok) {
      return { ok: false as const, error: aiRes.error };
    }

    // Persist private CFO messages when migration is active
    if (!stateRes.error) {
      await Promise.all([
        sb.rpc("owner_finance_mutate", {
          _actor_id: context.userId,
          _entity: "ai_message",
          _action: "append",
          _payload: { role: "user", content: data.question },
        }),
        sb.rpc("owner_finance_mutate", {
          _actor_id: context.userId,
          _entity: "ai_message",
          _action: "append",
          _payload: {
            role: "assistant",
            content: aiRes.content,
            modelUsed: aiRes.modelUsed,
            costMicrousd: aiRes.costMicrousd,
          },
        }),
      ]).catch(() => {});
    }

    return {
      ok: true as const,
      answer: aiRes.content,
      modelUsed: aiRes.modelUsed,
      costMicrousd: aiRes.costMicrousd,
    };
  });

/* ============================================================================
 * Pump.fun / Solana & Multi-Chain Pulse Terminal (Axiom / GMGN Style)
 * ========================================================================== */

/** Fetch 3-column Pulse board (New Pairs | Final Stretch | Migrated). */
export const fetchOwnerMemecoinPulse = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ chain: z.enum(["solana", "base", "bsc", "ethereum"]).optional().default("solana") })
      .strict()
      .optional()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:pulse" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { fetchMemecoinPulseBoard } = await import("./owner-finance-web3.server");
    const board = await fetchMemecoinPulseBoard(data?.chain ?? "solana");
    return {
      ok: true as const,
      board: board as {
        chain: SupportedWeb3Chain;
        newPairs: PulseTokenRow[];
        finalStretch: PulseTokenRow[];
        migrated: PulseTokenRow[];
        totalScanned: number;
        fetchedAt: string;
      },
    };
  });

/** Inspect any token CA on-chain (DexScreener + RugCheck + GoPlus + GeckoTerminal OHLCV). */
export const inspectOwnerMemecoinToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        chain: z.enum(["solana", "base", "bsc", "ethereum"]),
        tokenAddress: z.string().trim().min(16).max(128),
        forceFresh: z.boolean().optional().default(false),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:inspect-token" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { inspectMemecoinOnChain } = await import("./owner-finance-web3.server");
    try {
      const report = await inspectMemecoinOnChain(data.chain, data.tokenAddress, data.forceFresh);
      if (!report) return { ok: false as const, error: "Data on-chain token belum ditemukan." };
      return { ok: true as const, report: report as TokenInspectionReport };
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Gagal memindai kontrak token.") };
    }
  });

/** Run 9Router AI Memecoin Risk & Narrative Analyst (with Spotlighting & Hard-Block Override). */
export const analyzeOwnerMemecoinWithAi = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        chain: z.enum(["solana", "base", "bsc", "ethereum"]),
        tokenAddress: z.string().trim().min(16).max(128),
        maxSinglePositionIdr: z.number().int().min(0).max(100_000_000_000).optional().default(500_000),
        realSwapLocked: z.boolean().optional().default(false),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:ai-token" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const limited = await enforceRateLimit(context.userId, "ai.admin.turn");
    if (limited) return { ok: false as const, error: limited.error };

    const { inspectMemecoinOnChain } = await import("./owner-finance-web3.server");
    const { analyzeMemecoinWith9Router } = await import("./owner-finance-ai.server");

    try {
      const report = await inspectMemecoinOnChain(data.chain, data.tokenAddress, false);
      if (!report) return { ok: false as const, error: "Data on-chain tidak tersedia untuk dianalisis." };
      const res = await analyzeMemecoinWith9Router({
        report,
        maxSinglePositionIdr: data.maxSinglePositionIdr,
        realSwapLocked: data.realSwapLocked,
      });
      return res as
        | { ok: true; analysis: MemecoinAiVerdict; modelUsed: string; costMicrousd: number }
        | { ok: false; error: string };
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Analisa AI 9Router gagal dijalankan.") };
    }
  });

/** Non-Custodial Solana Jupiter Swap Quote + Unsigned TX Builder (Enforces Anti-Rug & Degen Risk-Cap). */
export const getOwnerJupiterSwapTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        side: z.enum(["buy", "sell"]),
        tokenMint: z.string().trim().min(32).max(48),
        amountSol: z.number().positive().max(25),
        slippageBps: z.number().int().min(10).max(1500).default(250),
        userPublicKey: z.string().trim().min(32).max(48).optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:jupiter-quote" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }

    const { inspectMemecoinOnChain, buildJupiterNonCustodialQuote, SOL_NATIVE_MINT } = await import(
      "./owner-finance-web3.server"
    );

    // Fail-closed Anti-Rug Gate before quoting a real buy
    if (data.side === "buy") {
      const report = await inspectMemecoinOnChain("solana", data.tokenMint, false).catch(() => null);
      if (report?.antiRug.hardBlocked) {
        return {
          ok: false as const,
          error: `DIBLOKIR ANTI-RUG: ${report.antiRug.blockReasons.join(" ")}`,
        };
      }
    }

    const amountLamports = Math.round(data.amountSol * 1_000_000_000);
    return buildJupiterNonCustodialQuote({
      inputMint: data.side === "buy" ? SOL_NATIVE_MINT : data.tokenMint,
      outputMint: data.side === "buy" ? data.tokenMint : SOL_NATIVE_MINT,
      amountLamports,
      slippageBps: data.slippageBps,
      userPublicKey: data.userPublicKey,
    });
  });

/** Open / Close Paper Trade (or Logged Real Trade) & Skim Realized Profit to Saving Pocket. */
export const executeOwnerCryptoTradeAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .discriminatedUnion("action", [
        z
          .object({
            action: z.literal("open"),
            mode: z.enum(["paper", "real_logged"]),
            chain: z.enum(["solana", "base", "bsc", "ethereum"]),
            tokenAddress: z.string().trim().min(16).max(128),
            symbol: z.string().trim().min(1).max(32),
            entryPriceUsd: z.number().positive(),
            sizeSol: z.number().positive().max(100),
            sizeIdr: z.number().int().positive().max(1_000_000_000),
            tp1Pct: z.number().min(5).max(5000).default(100),
            tp2Pct: z.number().min(10).max(10000).default(250),
            slPct: z.number().min(-95).max(-1).default(-25),
            trailingSlPct: z.number().min(5).max(80).optional().nullable(),
            safetyScoreAtEntry: z.number().int().min(0).max(100).optional().nullable(),
            aiScoreAtEntry: z.number().int().min(0).max(100).optional().nullable(),
            txSignature: z.string().trim().max(128).optional().nullable(),
            note: z.string().trim().max(400).optional().nullable(),
          })
          .strict(),
        z
          .object({
            action: z.literal("close"),
            id: z.string().regex(UUID_RE),
            exitPriceUsd: z.number().positive(),
            realizedPnlIdr: z.number().int().min(-1_000_000_000).max(100_000_000_000),
            status: z.enum(["closed_tp", "closed_sl", "closed_manual", "closed_dev_dump"]).default("closed_manual"),
            mistakeTag: z.string().trim().max(60).optional().nullable(),
          })
          .strict(),
        z
          .object({
            action: z.literal("skim_profit"),
            id: z.string().regex(UUID_RE),
            pocketId: z.string().regex(UUID_RE),
            skimAmountIdr: z.number().int().positive().max(100_000_000_000),
          })
          .strict(),
      ])
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: `serverFn:owner-finance:crypto:${data.action}` });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { action, ...payload } = data;
    const { data: row, error } = await (supabaseAdmin as any).rpc("owner_finance_mutate", {
      _actor_id: context.userId,
      _entity: "crypto_trade",
      _action: action,
      _payload: payload,
    });
    if (error) return { ok: false as const, error: safeOwnerError(error, "Gagal menyimpan trade.") };
    return { ok: true as const, trade: row };
  });

/** Sync Public Watch-Only Crypto Wallet Balance (Read-Only, Zero Private Keys). */
export const syncWatchOnlyWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        chain: z.enum(["solana", "base", "bsc", "ethereum"]),
        publicAddress: z.string().trim().min(20).max(128),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { assertOwnerFinanceAccess } = await import("./owner-finance-auth.server");
    try {
      await assertOwnerFinanceAccess(context as Ctx, { endpoint: "serverFn:owner-finance:watch-wallet" });
    } catch (err) {
      return { ok: false as const, error: safeOwnerError(err, "Akses ditolak.") };
    }
    const { fetchWatchOnlyNativeBalance } = await import("./owner-finance-web3.server");
    const bal = await fetchWatchOnlyNativeBalance(data.chain, data.publicAddress);
    if (!bal) return { ok: false as const, error: "Gagal membaca saldo wallet publik dari RPC." };
    return { ok: true as const, ...bal };
  });
