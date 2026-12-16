/**
 * Pure deterministic financial, tax, zakat, and anti-rug math engine for EBRYSTORE Owner Finance OS.
 *
 * Security & Accuracy Invariant:
 * - ALL financial numbers, balances, Safe-to-Draw formulas, tax/zakat calculations,
 *   anti-rug hard-blocks, and Degen Risk-Cap locks are computed deterministically here (NEVER by an LLM).
 * - Uses integer IDR arithmetic to avoid floating-point rounding drift.
 */

export type EbrystoreTruthRaw = {
  periodMonth: string;
  gmvMtdIdr: number;
  paidOrdersMtd: number;
  feeLedgerMtdIdr: number;
  feeLedger30dIdr: number;
  feeBreakdownMtd: Record<string, number>;
  ppobGrossMtdIdr: number;
  ppobCostMtdIdr: number;
  ppobProfitMtdIdr: number;
  ppobProfit30dIdr: number;
  ppobDepositIdr: number;
  lhieGrossMtdIdr: number;
  lhieCostMtdIdr: number;
  lhieProfitMtdIdr: number;
  lhieProfit30dIdr: number;
  servicePlatformMtdIdr: number;
  servicePlatform30dIdr: number;
  poVerifiedMtdIdr: number;
  dpPendingFinalIdr: number;
  gatewayMdrMtdIdr: number;
  topupMdrMtdIdr: number;
  disbursementCostMtdIdr: number;
  opexMtdIdr: number;
  aiCostMicrousdMtd: number;
  buyerCreditLiabilityIdr: number;
  sellerBalanceLiabilityIdr: number;
  heldDigitalEscrowIdr: number;
  heldServiceEscrowIdr: number;
  pendingPayoutNetIdr: number;
};

export type EbrystoreComputedSummary = {
  grossRealizedRevenueMtdIdr: number;
  totalVariableCostsMtdIdr: number;
  aiCostMtdIdr: number;
  trueNetProfitMtdIdr: number;
  trueNetProfit30dEstIdr: number;
  totalThirdPartyLiabilitiesIdr: number;
  workingCapitalBufferIdr: number;
  safeToDrawIdr: number;
  profitFirstPlan: {
    ownerPayIdr: number;
    businessReserveIdr: number;
    investmentIdr: number;
    taxZakatIdr: number;
    profitVaultIdr: number;
  };
};

export type ProfitFirstWeights = {
  pfOwnerPayBps: number;
  pfBusinessReserveBps: number;
  pfInvestmentBps: number;
  pfTaxZakatBps: number;
  pfProfitVaultBps: number;
};

/** Exact integer rupiah split with remainder routed to the highest-priority non-zero item. */
export function computeAutoSplitAllocations<T extends { id: string; weightBps: number }>(
  totalIdr: number,
  items: readonly T[],
): Array<{ id: string; amountIdr: number; weightBps: number }> {
  const safeTotal = Math.max(0, Math.round(totalIdr));
  const valid = items.filter((i) => i.weightBps > 0);
  if (safeTotal === 0 || valid.length === 0) {
    return items.map((i) => ({ id: i.id, amountIdr: 0, weightBps: Math.max(0, i.weightBps) }));
  }

  const weightSum = valid.reduce((acc, i) => acc + i.weightBps, 0);
  const raw = items.map((i) => {
    const w = Math.max(0, i.weightBps);
    const amountIdr = w > 0 ? Math.floor((safeTotal * w) / weightSum) : 0;
    return { id: i.id, amountIdr, weightBps: w };
  });

  const allocated = raw.reduce((acc, r) => acc + r.amountIdr, 0);
  const remainder = safeTotal - allocated;
  if (remainder > 0) {
    const firstActive = raw.find((r) => r.weightBps > 0);
    if (firstActive) firstActive.amountIdr += remainder;
  }
  return raw;
}

/**
 * Compute True Unified Net Profit & Fail-Safe Safe-to-Draw Owner amount.
 * Closes the legacy gap between `/admin/reports` (gross direct sales) and `/as/scale` (fees only).
 */
export function computeEbrystoreTrueProfitAndSafeToDraw(
  truth: EbrystoreTruthRaw,
  opts: {
    businessOperationalBankBalanceIdr?: number;
    usdToIdr?: number;
    minPpobWorkingBufferIdr?: number;
    weights?: ProfitFirstWeights;
  } = {},
): EbrystoreComputedSummary {
  const usdToIdr = Math.max(1000, Math.round(opts.usdToIdr ?? 16200));
  const aiCostMtdIdr = Math.round((Math.max(0, truth.aiCostMicrousdMtd) / 1_000_000) * usdToIdr);

  // Realized platform income: fees + net PPOB + net Lhie + Bantuan Tugas Platform + verified PO
  const grossRealizedRevenueMtdIdr = Math.round(
    truth.feeLedgerMtdIdr +
      truth.ppobProfitMtdIdr +
      truth.lhieProfitMtdIdr +
      truth.servicePlatformMtdIdr +
      truth.poVerifiedMtdIdr,
  );

  const totalVariableCostsMtdIdr = Math.round(
    Math.max(0, truth.gatewayMdrMtdIdr) +
      Math.max(0, truth.topupMdrMtdIdr) +
      Math.max(0, truth.disbursementCostMtdIdr) +
      aiCostMtdIdr,
  );

  const trueNetProfitMtdIdr = grossRealizedRevenueMtdIdr - totalVariableCostsMtdIdr - Math.max(0, truth.opexMtdIdr);

  const trueNetProfit30dEstIdr =
    Math.round(
      truth.feeLedger30dIdr +
        truth.ppobProfit30dIdr +
        truth.lhieProfit30dIdr +
        truth.servicePlatform30dIdr,
    ) -
    totalVariableCostsMtdIdr -
    Math.max(0, truth.opexMtdIdr);

  // Third-party obligations ("Zone Larang Pakai")
  const totalThirdPartyLiabilitiesIdr = Math.round(
    Math.max(0, truth.buyerCreditLiabilityIdr) +
      Math.max(0, truth.sellerBalanceLiabilityIdr) +
      Math.max(0, truth.heldDigitalEscrowIdr) +
      Math.max(0, truth.heldServiceEscrowIdr) +
      Math.max(0, truth.pendingPayoutNetIdr),
  );

  // Protect working capital: 1x monthly OPEX + PPOB deposit refill headroom if below threshold
  const minPpobBuffer = Math.max(0, opts.minPpobWorkingBufferIdr ?? 500_000);
  const ppobShortfall = Math.max(0, minPpobBuffer - Math.max(0, truth.ppobDepositIdr));
  const workingCapitalBufferIdr = Math.max(0, truth.opexMtdIdr) + ppobShortfall;

  // Fail-closed Safe-to-Draw:
  // If owner tracks their business operational bank balance in Finance OS, use exact bank balance minus liabilities & buffer;
  // otherwise cap conservatively at positive trueNetProfitMtdIdr minus workingCapitalBufferIdr.
  const hasBankOp =
    typeof opts.businessOperationalBankBalanceIdr === "number" && opts.businessOperationalBankBalanceIdr > 0;
  const safeToDrawIdr = hasBankOp
    ? Math.max(
        0,
        Math.round(opts.businessOperationalBankBalanceIdr!) -
          totalThirdPartyLiabilitiesIdr -
          workingCapitalBufferIdr,
      )
    : Math.max(0, trueNetProfitMtdIdr - ppobShortfall);

  const w: ProfitFirstWeights = opts.weights ?? {
    pfOwnerPayBps: 4000,
    pfBusinessReserveBps: 2000,
    pfInvestmentBps: 2000,
    pfTaxZakatBps: 1000,
    pfProfitVaultBps: 1000,
  };

  const split = computeAutoSplitAllocations(safeToDrawIdr, [
    { id: "ownerPay", weightBps: w.pfOwnerPayBps },
    { id: "businessReserve", weightBps: w.pfBusinessReserveBps },
    { id: "investment", weightBps: w.pfInvestmentBps },
    { id: "taxZakat", weightBps: w.pfTaxZakatBps },
    { id: "profitVault", weightBps: w.pfProfitVaultBps },
  ]);
  const byId = new Map(split.map((s) => [s.id, s.amountIdr]));

  return {
    grossRealizedRevenueMtdIdr,
    totalVariableCostsMtdIdr,
    aiCostMtdIdr,
    trueNetProfitMtdIdr,
    trueNetProfit30dEstIdr,
    totalThirdPartyLiabilitiesIdr,
    workingCapitalBufferIdr,
    safeToDrawIdr,
    profitFirstPlan: {
      ownerPayIdr: byId.get("ownerPay") ?? 0,
      businessReserveIdr: byId.get("businessReserve") ?? 0,
      investmentIdr: byId.get("investment") ?? 0,
      taxZakatIdr: byId.get("taxZakat") ?? 0,
      profitVaultIdr: byId.get("profitVault") ?? 0,
    },
  };
}

/** Bank Indonesia QRIS MDR transparent calculator for Owner Saving Deposit Jalur 1. */
export function estimateQrisSavingMdr(amountIdr: number): {
  estimatedMdrIdr: number;
  ratePct: number;
  recommendZeroFeeAlternative: boolean;
  advisoryMessage: string;
} {
  const safeAmt = Math.max(0, Math.round(amountIdr));
  // BI Regular Merchant QRIS rule: 0% <= Rp100.000, 0.7% > Rp100.000
  const ratePct = safeAmt > 100_000 ? 0.7 : 0;
  const estimatedMdrIdr = safeAmt > 100_000 ? Math.ceil(safeAmt * 0.007) : 0;
  const recommendZeroFeeAlternative = safeAmt > 100_000;
  const advisoryMessage = recommendZeroFeeAlternative
    ? `Setor Rp${safeAmt.toLocaleString("id-ID")} lewat QRIS PG kena estimasi MDR 0,7% (±Rp${estimatedMdrIdr.toLocaleString("id-ID")}) dan cair ke rekening operasional dulu. Untuk nominal besar, pakai Jalur Transfer Rp0 MDR agar bebas potongan.`
    : "Nominal ≤Rp100.000 mengikuti ketentuan QRIS MDR 0% (tetap catat Clearing Settlement agar terpisah dari kas operasional).";

  return {
    estimatedMdrIdr,
    ratePct,
    recommendZeroFeeAlternative,
    advisoryMessage,
  };
}

export type HealthMetricsInput = {
  liquidPersonalCashIdr: number;
  emergencyFundCurrentIdr: number;
  investmentValueIdr: number;
  cryptoHighRiskValueIdr: number;
  businessNetCashIdr: number;
  totalDebtIdr: number;
  monthlyIncomeIdr: number;
  monthlyExpenseIdr: number;
  monthlyDebtPaymentIdr: number;
  emergencyTargetMonths: number;
  dayOfMonth: number;
  daysInMonth: number;
};

export function computeFinancialHealthMetrics(input: HealthMetricsInput) {
  const netWorthIdr =
    input.liquidPersonalCashIdr +
    input.investmentValueIdr +
    input.cryptoHighRiskValueIdr +
    Math.max(0, input.businessNetCashIdr) -
    Math.max(0, input.totalDebtIdr);

  const avgExpense = Math.max(1, input.monthlyExpenseIdr);
  const emergencyTargetIdr = Math.max(1, input.emergencyTargetMonths) * input.monthlyExpenseIdr;
  const emergencyCoverageRatio = emergencyTargetIdr > 0 ? Math.min(1.5, input.emergencyFundCurrentIdr / emergencyTargetIdr) : 0;

  // Virtual pockets live inside liquidPersonalCashIdr; if accounts aren't entered yet, fall back to emergency pocket
  const effectiveLiquidIdr = Math.max(input.liquidPersonalCashIdr, input.emergencyFundCurrentIdr);
  const personalRunwayMonths =
    input.monthlyExpenseIdr > 0
      ? Number((effectiveLiquidIdr / avgExpense).toFixed(1))
      : 0;

  const monthlyNetSavingsIdr = input.monthlyIncomeIdr - input.monthlyExpenseIdr;
  const savingsRatePct =
    input.monthlyIncomeIdr > 0
      ? Number(((monthlyNetSavingsIdr / input.monthlyIncomeIdr) * 100).toFixed(1))
      : 0;

  const debtToIncomePct =
    input.monthlyIncomeIdr > 0
      ? Number(((input.monthlyDebtPaymentIdr / input.monthlyIncomeIdr) * 100).toFixed(1))
      : 0;

  const highRiskExposurePct =
    netWorthIdr > 0 ? Number(((input.cryptoHighRiskValueIdr / netWorthIdr) * 100).toFixed(2)) : 0;

  const remainingDays = Math.max(1, input.daysInMonth - input.dayOfMonth + 1);
  const safeToSpendTodayIdr = Math.max(
    0,
    Math.floor(Math.max(0, input.monthlyIncomeIdr * 0.7 - input.monthlyExpenseIdr) / remainingDays),
  );

  // Transparent 0-100 health score (25 pts savings, 25 pts emergency, 25 pts low debt, 25 pts risk discipline)
  const sSavings = Math.min(25, Math.max(0, (savingsRatePct / 30) * 25));
  const sEmergency = Math.min(25, Math.max(0, emergencyCoverageRatio * 25));
  const sDebt = debtToIncomePct <= 10 ? 25 : debtToIncomePct >= 45 ? 0 : Math.round(((45 - debtToIncomePct) / 35) * 25);
  const sRisk = highRiskExposurePct <= 5 ? 25 : highRiskExposurePct >= 30 ? 5 : Math.round(25 - ((highRiskExposurePct - 5) / 25) * 20);
  const healthScore = Math.min(100, Math.max(0, Math.round(sSavings + sEmergency + sDebt + sRisk)));

  return {
    netWorthIdr,
    emergencyTargetIdr,
    emergencyCoveragePct: Number(Math.min(100, emergencyCoverageRatio * 100).toFixed(1)),
    personalRunwayMonths,
    savingsRatePct,
    debtToIncomePct,
    highRiskExposurePct,
    safeToSpendTodayIdr,
    healthScore,
  };
}

export type DebtItem = {
  id: string;
  counterparty: string;
  remainingIdr: number;
  interestRateBps: number;
  monthlyPaymentIdr: number;
};

/** Deterministic Snowball (smallest balance first) vs Avalanche (highest APR first) payoff comparison. */
export function simulateDebtSnowballVsAvalanche(
  debts: readonly DebtItem[],
  extraMonthlyIdr = 0,
): {
  avalanche: { months: number; totalInterestIdr: number; order: string[] };
  snowball: { months: number; totalInterestIdr: number; order: string[] };
  interestSavedByAvalancheIdr: number;
} {
  const active = debts.filter((d) => d.remainingIdr > 0);
  if (active.length === 0) {
    return {
      avalanche: { months: 0, totalInterestIdr: 0, order: [] },
      snowball: { months: 0, totalInterestIdr: 0, order: [] },
      interestSavedByAvalancheIdr: 0,
    };
  }

  const run = (mode: "avalanche" | "snowball") => {
    const sorted = [...active].sort((a, b) =>
      mode === "avalanche"
        ? b.interestRateBps - a.interestRateBps || a.remainingIdr - b.remainingIdr
        : a.remainingIdr - b.remainingIdr || b.interestRateBps - a.interestRateBps,
    );
    const balances = sorted.map((d) => ({
      ...d,
      bal: d.remainingIdr,
      minPay: Math.max(100_000, d.monthlyPaymentIdr || Math.ceil(d.remainingIdr / 12)),
    }));
    let months = 0;
    let totalInterestIdr = 0;
    const maxMonths = 360;

    while (months < maxMonths && balances.some((b) => b.bal > 0)) {
      months += 1;
      let extraPool = Math.max(0, Math.round(extraMonthlyIdr));
      for (const b of balances) {
        if (b.bal <= 0) {
          extraPool += b.minPay;
          continue;
        }
        const monthlyRate = b.interestRateBps / 10000 / 12;
        const interest = Math.round(b.bal * monthlyRate);
        totalInterestIdr += interest;
        b.bal += interest;
        const pay = Math.min(b.bal, b.minPay);
        b.bal -= pay;
        if (b.bal === 0 && pay < b.minPay) {
          extraPool += b.minPay - pay;
        }
      }
      for (const b of balances) {
        if (extraPool <= 0) break;
        if (b.bal <= 0) continue;
        const extraPay = Math.min(b.bal, extraPool);
        b.bal -= extraPay;
        extraPool -= extraPay;
      }
    }

    return {
      months,
      totalInterestIdr,
      order: sorted.map((s) => s.counterparty),
    };
  };

  const avalanche = run("avalanche");
  const snowball = run("snowball");
  return {
    avalanche,
    snowball,
    interestSavedByAvalancheIdr: Math.max(0, snowball.totalInterestIdr - avalanche.totalInterestIdr),
  };
}

const PTKP_MAP: Record<string, number> = {
  "TK/0": 54_000_000,
  "TK/1": 58_500_000,
  "TK/2": 63_000_000,
  "TK/3": 67_500_000,
  "K/0": 58_500_000,
  "K/1": 63_000_000,
  "K/2": 67_500_000,
  "K/3": 72_000_000,
};

/** Indonesian Tax (PPh 21 UU HPP + UMKM 0.5% PP 55/2022 Rp500M threshold) & Zakat Maal 2.5% (85g Gold). */
export function computeIndonesiaTaxAndZakat(input: {
  annualSalaryNetIdr: number;
  ptkpCode: string;
  annualBusinessGrossIdr: number;
  zakatableAssetsIdr: number;
  shortTermDebtIdr: number;
  goldPricePerGramIdr: number;
}) {
  const ptkpIdr = PTKP_MAP[input.ptkpCode] ?? 54_000_000;
  const pkpIdr = Math.max(0, Math.floor((input.annualSalaryNetIdr - ptkpIdr) / 1000) * 1000);

  // UU HPP progressive brackets: 5% <=60M, 15% <=250M, 25% <=500M, 30% <=5B, 35% >5B
  let rem = pkpIdr;
  let pph21AnnualIdr = 0;
  const brackets: Array<[number, number]> = [
    [60_000_000, 0.05],
    [190_000_000, 0.15],
    [250_000_000, 0.25],
    [4_500_000_000, 0.3],
    [Number.MAX_SAFE_INTEGER, 0.35],
  ];
  for (const [cap, rate] of brackets) {
    if (rem <= 0) break;
    const chunk = Math.min(rem, cap);
    pph21AnnualIdr += Math.round(chunk * rate);
    rem -= chunk;
  }

  // PP 55/2022 WP Orang Pribadi UMKM: Rp500.000.000 first gross turnover exempt (0%), excess taxed 0.5%
  const umkmExemptThresholdIdr = 500_000_000;
  const umkmTaxableTurnoverIdr = Math.max(0, input.annualBusinessGrossIdr - umkmExemptThresholdIdr);
  const pphUmkmAnnualIdr = Math.round(umkmTaxableTurnoverIdr * 0.005);

  // Zakat Maal: 2.5% if net zakatable assets >= 85 grams gold
  const nishabIdr = Math.max(1, input.goldPricePerGramIdr) * 85;
  const netZakatableIdr = Math.max(0, input.zakatableAssetsIdr - Math.max(0, input.shortTermDebtIdr));
  const reachesNishab = netZakatableIdr >= nishabIdr;
  const zakatMaalAnnualIdr = reachesNishab ? Math.round(netZakatableIdr * 0.025) : 0;

  return {
    ptkpIdr,
    pkpIdr,
    pph21AnnualIdr,
    pph21MonthlyEstIdr: Math.round(pph21AnnualIdr / 12),
    umkmExemptThresholdIdr,
    umkmTaxableTurnoverIdr,
    pphUmkmAnnualIdr,
    nishabIdr,
    netZakatableIdr,
    reachesNishab,
    zakatMaalAnnualIdr,
  };
}

export type MemecoinSecurityTelemetry = {
  isHoneypot: boolean;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  buyTaxPct: number;
  sellTaxPct: number;
  lpBurnedOrLockedPct: number;
  top10HolderPct: number;
  devHoldingPct: number;
  bundlerPct: number;
  insiderPct: number;
  liquidityUsd: number;
  hasHiddenOwnerOrProxy?: boolean;
};

export type MemecoinAntiRugVerdict = {
  safetyScore: number;
  riskTier: "SAFE_ISH" | "SPECULATIVE" | "EXTREME" | "BLOCKED";
  hardBlocked: boolean;
  blockReasons: string[];
  warnings: string[];
  greenFlags: string[];
};

/**
 * Deterministic Anti-Rug & Honeypot Gate (100% server-side code — NEVER bypassed by LLM!).
 */
export function evaluateMemecoinAntiRug(t: MemecoinSecurityTelemetry): MemecoinAntiRugVerdict {
  const blockReasons: string[] = [];
  const warnings: string[] = [];
  const greenFlags: string[] = [];
  let score = 100;

  if (t.isHoneypot) {
    blockReasons.push("HONEYPOT terdeteksi: token berisiko tidak dapat dijual kembali.");
    score = 0;
  }
  if (t.freezeAuthorityActive) {
    blockReasons.push("Freeze Authority masih AKTIF: dev dapat membekukan dompet holder.");
    score = Math.min(score, 10);
  } else {
    greenFlags.push("Freeze Authority nonaktif (revoked).");
  }
  if (t.sellTaxPct > 10 || t.buyTaxPct > 10) {
    blockReasons.push(`Pajak transaksi ekstrem (Beli ${t.buyTaxPct}% / Jual ${t.sellTaxPct}%).`);
    score = Math.min(score, 15);
  } else if (t.sellTaxPct === 0 && t.buyTaxPct === 0) {
    greenFlags.push("Pajak beli/jual 0%.");
  }
  if (t.hasHiddenOwnerOrProxy) {
    blockReasons.push("Kontrak proxy / hidden owner berbahaya terdeteksi.");
    score = Math.min(score, 15);
  }
  if (t.mintAuthorityActive) {
    warnings.push("Mint Authority masih aktif (suplai bisa dicetak ulang).");
    score -= 30;
  } else {
    greenFlags.push("Mint Authority nonaktif (suplai tetap).");
  }
  if (t.top10HolderPct > 45) {
    blockReasons.push(`Konsentrasi Top-10 Holder terlalu tinggi (${t.top10HolderPct.toFixed(1)}% > 45%).`);
    score -= 35;
  } else if (t.top10HolderPct > 28) {
    warnings.push(`Top-10 Holder agak terpusat (${t.top10HolderPct.toFixed(1)}%).`);
    score -= 15;
  } else {
    greenFlags.push(`Distribusi Top-10 sehat (${t.top10HolderPct.toFixed(1)}%).`);
  }
  if (t.devHoldingPct > 15) {
    warnings.push(`Dev Holding tinggi (${t.devHoldingPct.toFixed(1)}%) — risiko guyuran dev.`);
    score -= 22;
  } else if (t.devHoldingPct === 0) {
    greenFlags.push("Dev Sold All (0% pegangan dev).");
  }
  if (t.bundlerPct > 25) {
    warnings.push(`Bundler 1-blok tinggi (${t.bundlerPct.toFixed(1)}%) — indikasi pembelian terkoordinasi.`);
    score -= 20;
  }
  if (t.insiderPct > 15) {
    warnings.push(`Insider / Rat Wallet tinggi (${t.insiderPct.toFixed(1)}%).`);
    score -= 15;
  }
  if (t.lpBurnedOrLockedPct >= 95) {
    greenFlags.push(`Likuiditas terkunci/dibakar ${t.lpBurnedOrLockedPct.toFixed(0)}%.`);
  } else if (t.lpBurnedOrLockedPct < 50 && t.liquidityUsd > 0) {
    warnings.push(`LP terkunci/dibakar rendah (${t.lpBurnedOrLockedPct.toFixed(0)}%).`);
    score -= 18;
  }
  if (t.liquidityUsd < 5000) {
    warnings.push(`Likuiditas sangat tipis ($${Math.round(t.liquidityUsd).toLocaleString("en-US")}) — slippage ekstrem.`);
    score -= 15;
  }

  const safetyScore = Math.max(0, Math.min(100, Math.round(score)));
  const hardBlocked = blockReasons.length > 0;
  const riskTier: MemecoinAntiRugVerdict["riskTier"] = hardBlocked
    ? "BLOCKED"
    : safetyScore >= 75
      ? "SAFE_ISH"
      : safetyScore >= 50
        ? "SPECULATIVE"
        : "EXTREME";

  return { safetyScore, riskTier, hardBlocked, blockReasons, warnings, greenFlags };
}

/** Deterministic Degen Risk-Cap & Anti-Revenge-Trading Policy Guardrail. */
export function evaluateDegenRiskCap(input: {
  netWorthIdr: number;
  degenBucketBalanceIdr: number;
  degenMaxNetworthBps: number;
  degenMonthlyLossCapIdr: number;
  degenMaxSinglePosBps: number;
  degenMaxOpenPositions: number;
  monthRealizedCryptoPnlIdr: number;
  openRealPositionsCount: number;
  cooldownUntilIso: string | null;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const maxDegenBudgetByNetWorthIdr = Math.max(
    0,
    Math.floor((Math.max(0, input.netWorthIdr) * input.degenMaxNetworthBps) / 10000),
  );
  const effectiveBudgetIdr = Math.max(input.degenBucketBalanceIdr, maxDegenBudgetByNetWorthIdr);
  const maxSinglePositionIdr = Math.max(
    0,
    Math.floor((effectiveBudgetIdr * input.degenMaxSinglePosBps) / 10000),
  );
  const realizedLossThisMonthIdr = Math.max(0, -input.monthRealizedCryptoPnlIdr);
  const lossCapRemainingIdr = Math.max(0, input.degenMonthlyLossCapIdr - realizedLossThisMonthIdr);

  const inCooldown = Boolean(input.cooldownUntilIso && Date.parse(input.cooldownUntilIso) > nowMs);
  const lossCapHit = input.degenMonthlyLossCapIdr > 0 && realizedLossThisMonthIdr >= input.degenMonthlyLossCapIdr;
  const maxPositionsHit = input.openRealPositionsCount >= input.degenMaxOpenPositions;

  const realSwapLocked = inCooldown || lossCapHit || maxPositionsHit;
  const lockReason = inCooldown
    ? "Mode Cooldown aktif untuk mencegah revenge trading. Hanya Paper Trading yang diizinkan."
    : lossCapHit
      ? `Batas rugi koin micin bulan ini (Rp${input.degenMonthlyLossCapIdr.toLocaleString("id-ID")}) sudah tercapai. Swap real dikunci otomatis (Paper Mode Only).`
      : maxPositionsHit
        ? `Maksimal ${input.degenMaxOpenPositions} posisi terbuka bersamaan tercapai. Tutup posisi lama dulu.`
        : null;

  return {
    maxDegenBudgetByNetWorthIdr,
    maxSinglePositionIdr,
    realizedLossThisMonthIdr,
    lossCapRemainingIdr,
    realSwapLocked,
    lockReason,
  };
}
