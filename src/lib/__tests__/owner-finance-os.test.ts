import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  computeAutoSplitAllocations,
  computeEbrystoreTrueProfitAndSafeToDraw,
  computeFinancialHealthMetrics,
  computeIndonesiaTaxAndZakat,
  estimateQrisSavingMdr,
  evaluateDegenRiskCap,
  evaluateMemecoinAntiRug,
  simulateDebtSnowballVsAvalanche,
  type EbrystoreTruthRaw,
} from "../owner-finance-math";
import { assertAllowedWeb3Url, isValidTokenAddress } from "../owner-finance-web3.server";
import {
  computePortalHostRedirect,
  isAdminPortalPath,
  isFinancePortalPath,
  isTrencesPortalPath,
} from "../portal-domains";
import { adminNav, canAccessAdminNavItem } from "../admin-nav";

describe("Owner Finance OS — Deterministic Math, Anti-Rug & Security Invariants", () => {
  it("computes True Unified Net Profit & Safe-to-Draw strictly protecting escrow & working capital", () => {
    const truth: EbrystoreTruthRaw = {
      periodMonth: "2026-12",
      gmvMtdIdr: 50_000_000,
      paidOrdersMtd: 120,
      feeLedgerMtdIdr: 2_500_000,
      feeLedger30dIdr: 2_500_000,
      feeBreakdownMtd: { admin_fee: 1_500_000, service_commission: 1_000_000 },
      ppobGrossMtdIdr: 10_000_000,
      ppobCostMtdIdr: 9_300_000,
      ppobProfitMtdIdr: 700_000,
      ppobProfit30dIdr: 700_000,
      ppobDepositIdr: 300_000, // below 500k min buffer -> 200k shortfall
      lhieGrossMtdIdr: 4_000_000,
      lhieCostMtdIdr: 3_100_000,
      lhieProfitMtdIdr: 900_000,
      lhieProfit30dIdr: 900_000,
      servicePlatformMtdIdr: 1_500_000,
      servicePlatform30dIdr: 1_500_000,
      poVerifiedMtdIdr: 400_000,
      dpPendingFinalIdr: 2_000_000,
      gatewayMdrMtdIdr: 250_000,
      topupMdrMtdIdr: 50_000,
      disbursementCostMtdIdr: 100_000,
      opexMtdIdr: 600_000,
      aiCostMicrousdMtd: 1_000_000, // $1 -> Rp16.200
      buyerCreditLiabilityIdr: 3_000_000,
      sellerBalanceLiabilityIdr: 4_000_000,
      heldDigitalEscrowIdr: 1_000_000,
      heldServiceEscrowIdr: 1_500_000,
      pendingPayoutNetIdr: 500_000,
    };

    const res = computeEbrystoreTrueProfitAndSafeToDraw(truth, {
      businessOperationalBankBalanceIdr: 14_000_000,
      usdToIdr: 16_200,
    });

    // Gross realized = 2.5M + 0.7M + 0.9M + 1.5M + 0.4M = 6.0M
    expect(res.grossRealizedRevenueMtdIdr).toBe(6_000_000);
    // Variable costs = 250k + 50k + 100k + 16.2k = 416.2k
    expect(res.totalVariableCostsMtdIdr).toBe(416_200);
    // True Net Profit = 6.0M - 416.2k - 600k = 4_983_800
    expect(res.trueNetProfitMtdIdr).toBe(4_983_800);
    // Escrow liabilities = 3M + 4M + 1M + 1.5M + 0.5M = 10M
    expect(res.totalThirdPartyLiabilitiesIdr).toBe(10_000_000);
    // Working capital buffer = 600k OPEX + 200k PPOB shortfall = 800k
    expect(res.workingCapitalBufferIdr).toBe(800_000);
    // Safe-to-draw = 14M - 10M - 0.8M = 3.2M (escrow untouched!)
    expect(res.safeToDrawIdr).toBe(3_200_000);
    // Profit First exact sum equals Safe-to-Draw
    const pfSum =
      res.profitFirstPlan.ownerPayIdr +
      res.profitFirstPlan.businessReserveIdr +
      res.profitFirstPlan.investmentIdr +
      res.profitFirstPlan.taxZakatIdr +
      res.profitFirstPlan.profitVaultIdr;
    expect(pfSum).toBe(res.safeToDrawIdr);
  });

  it("allocates integer rupiah splits with zero rounding drift", () => {
    const splits = computeAutoSplitAllocations(100_001, [
      { id: "darurat", weightBps: 3333 },
      { id: "invest", weightBps: 3333 },
      { id: "impian", weightBps: 3334 },
    ]);
    const total = splits.reduce((acc, s) => acc + s.amountIdr, 0);
    expect(total).toBe(100_001);
  });

  it("warns transparently about BI QRIS MDR 0.7% above Rp100k and 0% <= Rp100k", () => {
    const small = estimateQrisSavingMdr(100_000);
    expect(small.estimatedMdrIdr).toBe(0);
    expect(small.recommendZeroFeeAlternative).toBe(false);

    const big = estimateQrisSavingMdr(1_000_000);
    expect(big.estimatedMdrIdr).toBe(7_000);
    expect(big.recommendZeroFeeAlternative).toBe(true);
  });

  it("computes Indonesian Tax (PP 55 Rp500M exemption) & Zakat Maal 2.5% (85g Nishab)", () => {
    const below = computeIndonesiaTaxAndZakat({
      annualSalaryNetIdr: 96_000_000,
      ptkpCode: "TK/0",
      annualBusinessGrossIdr: 400_000_000,
      zakatableAssetsIdr: 100_000_000,
      shortTermDebtIdr: 0,
      goldPricePerGramIdr: 1_750_000,
    });
    expect(below.pphUmkmAnnualIdr).toBe(0); // <= 500M exempt
    expect(below.reachesNishab).toBe(false);
    expect(below.zakatMaalAnnualIdr).toBe(0);

    const above = computeIndonesiaTaxAndZakat({
      annualSalaryNetIdr: 120_000_000,
      ptkpCode: "TK/0",
      annualBusinessGrossIdr: 700_000_000, // 200M taxable * 0.5% = 1M
      zakatableAssetsIdr: 200_000_000,
      shortTermDebtIdr: 0,
      goldPricePerGramIdr: 1_750_000, // nishab 148.75M
    });
    expect(above.pphUmkmAnnualIdr).toBe(1_000_000);
    expect(above.reachesNishab).toBe(true);
    expect(above.zakatMaalAnnualIdr).toBe(5_000_000);
  });

  it("proves Avalanche saves interest vs Snowball on high-APR debts", () => {
    const sim = simulateDebtSnowballVsAvalanche(
      [
        { id: "1", counterparty: "Cicilan Kecil 0%", remainingIdr: 3_000_000, interestRateBps: 0, monthlyPaymentIdr: 500_000 },
        { id: "2", counterparty: "Kartu Kredit 24%", remainingIdr: 10_000_000, interestRateBps: 2400, monthlyPaymentIdr: 800_000 },
      ],
      500_000,
    );
    expect(sim.avalanche.totalInterestIdr).toBeLessThan(sim.snowball.totalInterestIdr);
    expect(sim.interestSavedByAvalancheIdr).toBeGreaterThan(0);
  });

  it("hard-blocks honeypots, active freeze authority, high tax, and >45% top-10 concentration", () => {
    const rug = evaluateMemecoinAntiRug({
      isHoneypot: true,
      mintAuthorityActive: true,
      freezeAuthorityActive: true,
      buyTaxPct: 0,
      sellTaxPct: 45,
      lpBurnedOrLockedPct: 0,
      top10HolderPct: 72,
      devHoldingPct: 25,
      bundlerPct: 40,
      insiderPct: 30,
      liquidityUsd: 2000,
    });
    expect(rug.hardBlocked).toBe(true);
    expect(rug.riskTier).toBe("BLOCKED");
    expect(rug.safetyScore).toBeLessThanOrEqual(15);

    const healthy = evaluateMemecoinAntiRug({
      isHoneypot: false,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      buyTaxPct: 0,
      sellTaxPct: 0,
      lpBurnedOrLockedPct: 100,
      top10HolderPct: 18,
      devHoldingPct: 0,
      bundlerPct: 5,
      insiderPct: 2,
      liquidityUsd: 45_000,
    });
    expect(healthy.hardBlocked).toBe(false);
    expect(healthy.riskTier).toBe("SAFE_ISH");
    expect(healthy.safetyScore).toBeGreaterThanOrEqual(85);
  });

  it("locks real swaps automatically when monthly Degen Loss-Cap or Cooldown is triggered", () => {
    const locked = evaluateDegenRiskCap({
      netWorthIdr: 100_000_000,
      degenBucketBalanceIdr: 3_000_000,
      degenMaxNetworthBps: 500, // 5% = 5M
      degenMonthlyLossCapIdr: 1_000_000,
      degenMaxSinglePosBps: 2000,
      degenMaxOpenPositions: 3,
      monthRealizedCryptoPnlIdr: -1_200_000, // exceeded 1M loss cap!
      openRealPositionsCount: 1,
      cooldownUntilIso: null,
    });
    expect(locked.realSwapLocked).toBe(true);
    expect(locked.lossCapRemainingIdr).toBe(0);
    expect(locked.lockReason).toContain("Paper Mode Only");
  });

  it("enforces strict SSRF host allowlist & valid Solana/EVM address formats", () => {
    expect(() => assertAllowedWeb3Url("https://api.dexscreener.com/latest/dex/tokens/abc")).not.toThrow();
    expect(() => assertAllowedWeb3Url("http://169.254.169.254/latest/meta-data")).toThrow();
    expect(() => assertAllowedWeb3Url("https://evil.attacker.invalid/swap")).toThrow();
    expect(isValidTokenAddress("solana", "So11111111111111111111111111111111111111112")).toBe(true);
    expect(isValidTokenAddress("solana", "not-a-mint; DROP TABLE")).toBe(false);
    expect(isValidTokenAddress("base", "0x4200000000000000000000000000000000000006")).toBe(true);
  });

  it("isolates /as/finance-os strictly to as-finance-system & /as/trences to trences-system (super_admin nav only)", () => {
    expect(isFinancePortalPath("/as/finance-os")).toBe(true);
    expect(isFinancePortalPath("/as/finance-os/dompet")).toBe(true);
    expect(isAdminPortalPath("/as/finance-os")).toBe(false);
    expect(isTrencesPortalPath("/as/trences")).toBe(true);
    expect(isTrencesPortalPath("/as/trences/sniper")).toBe(true);
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/finance-os")).toBe(
      "https://as-finance-system.ebrystore.my.id/as/finance-os",
    );
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/as/finance-os")).toBe(
      "https://as-finance-system.ebrystore.my.id/as/finance-os",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/trences")).toBe(
      "https://trences-system.ebrystore.my.id/as/trences",
    );

    const financeNav = adminNav.flatMap((g) => g.items).find((i) => i.to === "/as/finance-os");
    expect(financeNav).toBeDefined();
    expect(financeNav?.superAdminOnly).toBe(true);
    expect(financeNav?.targetPortal).toBe("finance");
    expect(canAccessAdminNavItem(financeNav!, { isSuperAdmin: false, permissions: ["reports.view", "admin.dashboard.view"] })).toBe(false);
    expect(canAccessAdminNavItem(financeNav!, { isSuperAdmin: true, permissions: [] })).toBe(true);

    const trencesNav = adminNav.flatMap((g) => g.items).find((i) => i.to === "/as/trences");
    expect(trencesNav).toBeDefined();
    expect(trencesNav?.superAdminOnly).toBe(true);
    expect(trencesNav?.targetPortal).toBe("trences");
    expect(canAccessAdminNavItem(trencesNav!, { isSuperAdmin: false, permissions: ["reports.view", "admin.dashboard.view"] })).toBe(false);
    expect(canAccessAdminNavItem(trencesNav!, { isSuperAdmin: true, permissions: [] })).toBe(true);
  });

  it("enforces SQL isolation, RLS FORCE, zero anon grants, and zero private keys in migration", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261216140000_owner_finance_os.sql"),
      "utf8",
    );
    expect(sql).toContain("CREATE SCHEMA IF NOT EXISTS owner_finance_private");
    expect(sql).toContain("REVOKE ALL ON SCHEMA owner_finance_private FROM PUBLIC");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN");
    expect(sql).toContain("public_wallet_address");
    expect(sql.toLowerCase()).not.toContain("private_key text");
    expect(sql.toLowerCase()).not.toContain("seed_phrase text");
  });

  it("computes health metrics cleanly without NaN or negative runaway", () => {
    const h = computeFinancialHealthMetrics({
      liquidPersonalCashIdr: 30_000_000,
      emergencyFundCurrentIdr: 18_000_000,
      investmentValueIdr: 20_000_000,
      cryptoHighRiskValueIdr: 2_000_000,
      businessNetCashIdr: 5_000_000,
      totalDebtIdr: 5_000_000,
      monthlyIncomeIdr: 12_000_000,
      monthlyExpenseIdr: 6_000_000,
      monthlyDebtPaymentIdr: 1_000_000,
      emergencyTargetMonths: 6,
      dayOfMonth: 16,
      daysInMonth: 31,
    });
    expect(h.netWorthIdr).toBe(52_000_000);
    expect(h.savingsRatePct).toBe(50);
    expect(h.healthScore).toBeGreaterThanOrEqual(70);
    expect(h.highRiskExposurePct).toBeLessThan(5);
  });
});
