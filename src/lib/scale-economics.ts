/**
 * Mesin Perhitungan Ekonomi Marketplace & Anti-Boncos (Pure TypeScript).
 *
 * Seluruh rumus pembulatan integer diselaraskan 1:1 dengan fungsi PostgreSQL
 * `public.compute_buyer_service_fee`, `public.credit_seller_earnings`, dan
 * `public.request_withdrawal` sehingga pratinjau simulator identik dengan
 * hasil eksekusi server/database.
 */

export type BuyerFeeMode = "flat" | "percent" | "hybrid";
export type GatewayProviderKey = "sennpayy" | "midtrans" | "sumopod" | "shopeepay" | "manual";
export type SimulationOrderKind = "digital_seller" | "service_marketplace";

export type OpexCategoryKey =
  | "vps_server"
  | "database_supabase"
  | "domain_cloudflare"
  | "maintainer_dev"
  | "support_ops"
  | "marketing_ads"
  | "payment_misc"
  | "other";

export interface ScalePricingPolicy {
  adminFeeMode: BuyerFeeMode;
  adminFeeFlat: number;
  adminFeePercentBps: number;
  adminFeeMin: number;
  adminFeeMax: number;
  digitalCommissionBps: number;
  serviceCommissionBps: number;
  minOrderSubtotal: number;
  withdrawalFeeBps: number;
  withdrawalFeeFlat: number;
  withdrawalMinPayout: number;
  disbursementCostDefault: number;
}

export interface GatewayFeeProfile {
  provider: GatewayProviderKey;
  displayName: string;
  isActive: boolean;
  tierThresholdIdr: number;
  belowThresholdBps: number;
  belowThresholdFlatIdr: number;
  aboveThresholdBps: number;
  aboveThresholdFlatIdr: number;
  settlementDays: number;
  feeBearer: "merchant" | "customer";
  notes: string | null;
  updatedAt?: string;
}

export interface PricingSimulationPoint {
  price: number;
  buyerFee: number;
  buyerTotal: number;
  rawGatewayFee: number;
  merchantGatewayFee: number;
  commissionFee: number;
  sellerReceives: number;
  platformGross: number;
  platformNet: number;
  netMarginPercent: number;
  isLoss: boolean;
  isThin: boolean;
  blockedByMinOrder: boolean;
}

export interface GuardrailEvaluation {
  points: PricingSimulationPoint[];
  lossCount: number;
  thinCount: number;
  hasAnyLoss: boolean;
  worstNetProfit: number;
  worstPricePoint: number;
  avgTakeRatePercent: number;
}

export interface BreakEvenMetrics {
  totalOpexIdr: number;
  currentNetContributionIdr: number;
  netProfitIdr: number;
  coveragePercent: number;
  remainingOpexIdr: number;
  estimatedGmvNeededIdr: number;
  estimatedOrdersNeeded: number;
  isProfitable: boolean;
}

export const STANDARD_SIMULATION_PRICES = [
  10_000,
  25_000,
  50_000,
  99_000,
  100_000,
  250_000,
  500_000,
  1_000_000,
] as const;

export const DEFAULT_SCALE_PRICING_POLICY: ScalePricingPolicy = {
  adminFeeMode: "flat",
  adminFeeFlat: 2_500,
  adminFeePercentBps: 0,
  adminFeeMin: 0,
  adminFeeMax: 0,
  digitalCommissionBps: 0,
  serviceCommissionBps: 0,
  minOrderSubtotal: 0,
  withdrawalFeeBps: 1_500,
  withdrawalFeeFlat: 0,
  withdrawalMinPayout: 5_000,
  disbursementCostDefault: 2_500,
};

export const RECOMMENDED_ANTI_BONCOS_POLICY: ScalePricingPolicy = {
  adminFeeMode: "hybrid",
  adminFeeFlat: 1_000,
  adminFeePercentBps: 150,
  adminFeeMin: 1_500,
  adminFeeMax: 10_000,
  digitalCommissionBps: 500,
  serviceCommissionBps: 1_000,
  minOrderSubtotal: 10_000,
  withdrawalFeeBps: 0,
  withdrawalFeeFlat: 4_000,
  withdrawalMinPayout: 25_000,
  disbursementCostDefault: 2_500,
};

export const DEFAULT_GATEWAY_PROFILES: GatewayFeeProfile[] = [
  {
    provider: "sennpayy",
    displayName: "SennPayy QRIS",
    isActive: true,
    tierThresholdIdr: 100_000,
    belowThresholdBps: 70,
    belowThresholdFlatIdr: 500,
    aboveThresholdBps: 100,
    aboveThresholdFlatIdr: 0,
    settlementDays: 1,
    feeBearer: "merchant",
    notes: "Tarif default QRIS berjenjang. Sesuaikan dengan kontrak aktif SennPayy.",
  },
  {
    provider: "midtrans",
    displayName: "Midtrans Connect QRIS",
    isActive: false,
    tierThresholdIdr: 100_000,
    belowThresholdBps: 70,
    belowThresholdFlatIdr: 500,
    aboveThresholdBps: 100,
    aboveThresholdFlatIdr: 0,
    settlementDays: 2,
    feeBearer: "merchant",
    notes: "Midtrans Connect: 0,7% + Rp500 di bawah Rp100.000, 1% mulai Rp100.000.",
  },
  {
    provider: "sumopod",
    displayName: "SumoPod QRIS",
    isActive: false,
    tierThresholdIdr: 0,
    belowThresholdBps: 70,
    belowThresholdFlatIdr: 0,
    aboveThresholdBps: 70,
    aboveThresholdFlatIdr: 0,
    settlementDays: 1,
    feeBearer: "merchant",
    notes: "MDR QRIS standar 0,7%.",
  },
  {
    provider: "shopeepay",
    displayName: "ShopeePay Direct QRIS",
    isActive: false,
    tierThresholdIdr: 0,
    belowThresholdBps: 70,
    belowThresholdFlatIdr: 0,
    aboveThresholdBps: 70,
    aboveThresholdFlatIdr: 0,
    settlementDays: 1,
    feeBearer: "merchant",
    notes: "MDR QRIS standar 0,7%.",
  },
  {
    provider: "manual",
    displayName: "Transfer Manual Bank / E-Wallet",
    isActive: false,
    tierThresholdIdr: 0,
    belowThresholdBps: 0,
    belowThresholdFlatIdr: 0,
    aboveThresholdBps: 0,
    aboveThresholdFlatIdr: 0,
    settlementDays: 0,
    feeBearer: "merchant",
    notes: "Tanpa biaya gateway otomatis; verifikasi manual finance.",
  },
];

export const OPEX_CATEGORIES: Array<{
  key: OpexCategoryKey;
  label: string;
  hint: string;
}> = [
  { key: "vps_server", label: "VPS & Server", hint: "Cloud VPS, backup, monitoring" },
  { key: "database_supabase", label: "Database & Storage", hint: "Supabase Pro, egress, storage" },
  { key: "domain_cloudflare", label: "Domain & Cloudflare", hint: "DNS, WAF, email/SMTP" },
  { key: "maintainer_dev", label: "Maintainer & Engineering", hint: "Pemeliharaan kode & fitur" },
  { key: "support_ops", label: "Operasional & CS", hint: "Admin transaksi, finance, moderasi" },
  { key: "marketing_ads", label: "Iklan & Promosi", hint: "Ads, kreator, subsidi promo" },
  { key: "payment_misc", label: "Biaya Bank & Administrasi", hint: "Biaya rekening giro, transfer lain" },
  { key: "other", label: "Biaya Lainnya", hint: "Lisensi, legal, keperluan tak terduga" },
];

export const OPEX_CATEGORY_LABEL: Record<OpexCategoryKey, string> = Object.fromEntries(
  OPEX_CATEGORIES.map((c) => [c.key, c.label]),
) as Record<OpexCategoryKey, string>;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Hitung biaya layanan pembeli, identik 1:1 dengan SQL `public.compute_buyer_service_fee`. */
export function computeBuyerServiceFee(subtotal: number, policy: ScalePricingPolicy): number {
  const sub = Math.max(0, Math.round(Number.isFinite(subtotal) ? subtotal : 0));
  const flat = clampInt(policy.adminFeeFlat, 0, 1_000_000);
  const bps = clampInt(policy.adminFeePercentBps, 0, 2_000);
  const min = clampInt(policy.adminFeeMin, 0, 1_000_000);
  const max = clampInt(policy.adminFeeMax, 0, 10_000_000);

  if (policy.adminFeeMode === "flat") {
    return flat;
  }

  let fee =
    policy.adminFeeMode === "percent"
      ? Math.floor((sub * bps + 5_000) / 10_000)
      : flat + Math.floor((sub * bps + 5_000) / 10_000);

  if (min > 0 && fee < min) fee = min;
  if (max > 0 && fee > max) fee = max;
  return Math.max(0, fee);
}

/** Hitung biaya payment gateway berjenjang dari total yang dibayar pembeli. */
export function computeGatewayFee(buyerTotal: number, profile: GatewayFeeProfile): number {
  const total = Math.max(0, Math.round(Number.isFinite(buyerTotal) ? buyerTotal : 0));
  if (total <= 0) return 0;

  const threshold = clampInt(profile.tierThresholdIdr, 0, 1_000_000_000);
  if (threshold > 0 && total < threshold) {
    const bps = clampInt(profile.belowThresholdBps, 0, 2_000);
    const flat = clampInt(profile.belowThresholdFlatIdr, 0, 100_000);
    return flat + Math.floor((total * bps + 5_000) / 10_000);
  }

  const bps = clampInt(profile.aboveThresholdBps, 0, 2_000);
  const flat = clampInt(profile.aboveThresholdFlatIdr, 0, 100_000);
  return flat + Math.floor((total * bps + 5_000) / 10_000);
}

/** Hitung biaya penarikan seller hybrid (flat + bps), identik 1:1 dengan SQL `request_withdrawal`. */
export function computeHybridWithdrawalFee(
  grossAmount: number,
  feeBps: number,
  feeFlat: number,
): { fee: number; net: number } {
  const gross = Math.max(0, Math.round(Number.isFinite(grossAmount) ? grossAmount : 0));
  const bps = clampInt(feeBps, 0, 5_000);
  const flat = clampInt(feeFlat, 0, 100_000);
  const fee = flat + Math.floor((gross * bps + 5_000) / 10_000);
  return { fee, net: Math.max(0, gross - fee) };
}

/** Simulasikan 1 titik harga untuk produk digital seller atau jasa marketplace. */
export function simulatePricingPoint(
  rawPrice: number,
  kind: SimulationOrderKind,
  policy: ScalePricingPolicy,
  gateway: GatewayFeeProfile,
): PricingSimulationPoint {
  const price = Math.max(0, Math.round(Number.isFinite(rawPrice) ? rawPrice : 0));
  const blockedByMinOrder = policy.minOrderSubtotal > 0 && price < policy.minOrderSubtotal;
  const buyerFee = computeBuyerServiceFee(price, policy);
  const buyerTotal = price + buyerFee;
  const rawGatewayFee = computeGatewayFee(buyerTotal, gateway);
  const merchantGatewayFee = gateway.feeBearer === "customer" ? 0 : rawGatewayFee;
  const commissionBps =
    kind === "service_marketplace"
      ? clampInt(policy.serviceCommissionBps, 0, 5_000)
      : clampInt(policy.digitalCommissionBps, 0, 5_000);
  const commissionFee =
    price <= 1 ? 0 : Math.min(Math.floor((price * commissionBps) / 10_000), price - 1);
  const sellerReceives = Math.max(0, price - commissionFee);
  const platformGross = buyerFee + commissionFee;
  const platformNet = platformGross - merchantGatewayFee;
  const netMarginPercent = price > 0 ? Number(((platformNet / price) * 100).toFixed(2)) : 0;

  return {
    price,
    buyerFee,
    buyerTotal,
    rawGatewayFee,
    merchantGatewayFee,
    commissionFee,
    sellerReceives,
    platformGross,
    platformNet,
    netMarginPercent,
    isLoss: platformNet < 0,
    isThin: platformNet >= 0 && netMarginPercent < 2.5,
    blockedByMinOrder,
  };
}

/** Evaluasi guardrail anti-boncos pada 8 titik harga standar sekaligus. */
export function evaluateGuardrailTiers(
  kind: SimulationOrderKind,
  policy: ScalePricingPolicy,
  gateway: GatewayFeeProfile,
  prices: readonly number[] = STANDARD_SIMULATION_PRICES,
): GuardrailEvaluation {
  const points = prices.map((p) => simulatePricingPoint(p, kind, policy, gateway));
  const activePoints = points.filter((p) => !p.blockedByMinOrder);
  const checkPoints = activePoints.length > 0 ? activePoints : points;
  const lossCount = checkPoints.filter((p) => p.isLoss).length;
  const thinCount = checkPoints.filter((p) => p.isThin).length;

  let worst = checkPoints[0];
  for (const pt of checkPoints) {
    if (pt.platformNet < worst.platformNet) worst = pt;
  }

  const avgTakeRatePercent =
    checkPoints.length > 0
      ? Number(
          (
            checkPoints.reduce((acc, pt) => acc + pt.netMarginPercent, 0) / checkPoints.length
          ).toFixed(2),
        )
      : 0;

  return {
    points,
    lossCount,
    thinCount,
    hasAnyLoss: lossCount > 0,
    worstNetProfit: worst ? worst.platformNet : 0,
    worstPricePoint: worst ? worst.price : 0,
    avgTakeRatePercent,
  };
}

/** Hitung metrik titik impas (break-even) dari OPEX dan kontribusi margin transaksi. */
export function computeBreakEvenMetrics(input: {
  totalOpexIdr: number;
  currentNetContributionIdr: number;
  avgNetTakeRateRatio: number;
  avgOrderValueIdr: number;
}): BreakEvenMetrics {
  const opex = Math.max(0, Math.round(input.totalOpexIdr));
  const contribution = Math.round(input.currentNetContributionIdr);
  const netProfitIdr = contribution - opex;
  const remainingOpexIdr = Math.max(0, opex - Math.max(0, contribution));
  const coveragePercent =
    opex <= 0
      ? contribution > 0
        ? 100
        : 0
      : Math.min(100, Math.max(0, Math.round((Math.max(0, contribution) / opex) * 100)));

  const effectiveRate = input.avgNetTakeRateRatio > 0.005 ? input.avgNetTakeRateRatio : 0.07;
  const estimatedGmvNeededIdr =
    remainingOpexIdr > 0 ? Math.ceil(remainingOpexIdr / effectiveRate) : 0;
  const safeAov = input.avgOrderValueIdr >= 5_000 ? input.avgOrderValueIdr : 50_000;
  const estimatedOrdersNeeded =
    estimatedGmvNeededIdr > 0 ? Math.ceil(estimatedGmvNeededIdr / safeAov) : 0;

  return {
    totalOpexIdr: opex,
    currentNetContributionIdr: contribution,
    netProfitIdr,
    coveragePercent,
    remainingOpexIdr,
    estimatedGmvNeededIdr,
    estimatedOrdersNeeded,
    isProfitable: netProfitIdr >= 0,
  };
}

export function formatBpsAsPercent(bps: number): string {
  const pct = bps / 100;
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(2).replace(/0$/, "").replace(".", ",")}%`;
}

export function currentYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export interface ScaleRoadmapDomain {
  id: string;
  range: string;
  title: string;
  summary: string;
  activeP0: number;
  plannedP1: number;
  plannedP2: number;
  highlights: Array<{
    code: string;
    label: string;
    priority: "P0" | "P1" | "P2";
    live: boolean;
  }>;
}

/** Ringkasan 10 Domain x 20 Fitur = 200 Fitur Peta Jalan Portal Scale Produk. */
export const SCALE_ROADMAP_200: ScaleRoadmapDomain[] = [
  {
    id: "pricing",
    range: "F-001 - F-020",
    title: "Pricing, Take Rate & Komisi Marketplace",
    summary: "Biaya layanan dinamis, komisi produk digital & jasa, minimum order, dan withdraw hybrid.",
    activeP0: 8,
    plannedP1: 7,
    plannedP2: 5,
    highlights: [
      { code: "F-001", label: "Biaya layanan pembeli dinamis (flat / persen / hybrid + min/max)", priority: "P0", live: true },
      { code: "F-002", label: "Komisi produk digital seller berbasis basis poin", priority: "P0", live: true },
      { code: "F-003", label: "Komisi jasa marketplace terhubung ke simulator & P&L", priority: "P0", live: true },
      { code: "F-004", label: "Batas minimum subtotal pesanan (anti order receh boncos)", priority: "P0", live: true },
      { code: "F-005", label: "Biaya penarikan seller hybrid (flat bank + opsional persen)", priority: "P0", live: true },
      { code: "F-007", label: "Override komisi khusus per kategori produk & jasa", priority: "P1", live: false },
      { code: "F-010", label: "Paket langganan Seller Pro dengan komisi lebih ringan", priority: "P2", live: false },
    ],
  },
  {
    id: "gateway",
    range: "F-021 - F-040",
    title: "Payment Gateway, Disbursement & Routing Biaya",
    summary: "Profil tarif berjenjang per provider, pencatatan biaya gateway & bank aktual, serta smart routing.",
    activeP0: 7,
    plannedP1: 11,
    plannedP2: 2,
    highlights: [
      { code: "F-021", label: "Profil tarif berjenjang per provider (< Rp100rb vs >= Rp100rb)", priority: "P0", live: true },
      { code: "F-022", label: "Kolom & pencatatan biaya gateway aktual per transaksi", priority: "P0", live: true },
      { code: "F-023", label: "Biaya transfer bank/disbursement per payout selesai", priority: "P0", live: true },
      { code: "F-027", label: "Kontrol fee_bearer disertai pengingat kepatuhan BI QRIS", priority: "P0", live: true },
      { code: "F-025", label: "Smart routing otomatis ke gateway termurah per rentang nominal", priority: "P1", live: false },
      { code: "F-035", label: "Disbursement API otomatis untuk pencairan payout seller", priority: "P2", live: false },
    ],
  },
  {
    id: "simulator",
    range: "F-041 - F-060",
    title: "Simulator Anti-Boncos & Guardrail Margin",
    summary: "Uji 8 titik harga real-time sebelum simpan tarif, deteksi order rugi, dan pembanding provider.",
    activeP0: 6,
    plannedP1: 10,
    plannedP2: 4,
    highlights: [
      { code: "F-041", label: "Simulator otomatis 8 titik harga (Rp10rb - Rp1jt) live", priority: "P0", live: true },
      { code: "F-042", label: "Kalkulator bebas Produk Digital, Jasa, & Withdraw", priority: "P0", live: true },
      { code: "F-043", label: "Peringatan merah & konfirmasi wajib bila ada skenario boncos", priority: "P0", live: true },
      { code: "F-045", label: "Deteksi daftar order aktual bermargin negatif", priority: "P0", live: true },
      { code: "F-051", label: "Komparasi what-if antar-provider (SennPayy vs Midtrans Connect)", priority: "P1", live: true },
      { code: "F-048", label: "Auto-repricing produk reseller saat HPP supplier naik", priority: "P2", live: false },
    ],
  },
  {
    id: "pnl",
    range: "F-061 - F-080",
    title: "Laporan Laba Rugi (P&L), OPEX & Arus Kas",
    summary: "Waterfall laba rugi bersih, pencatatan OPEX bulanan, meteran titik impas, dan arus kas.",
    activeP0: 7,
    plannedP1: 8,
    plannedP2: 5,
    highlights: [
      { code: "F-061", label: "Waterfall P&L lengkap (GMV hingga Laba Bersih pasca OPEX)", priority: "P0", live: true },
      { code: "F-062", label: "Manajemen OPEX bulanan (VPS, Supabase, Maintainer, Ads)", priority: "P0", live: true },
      { code: "F-063", label: "Break-Even Meter bulanan real-time + estimasi sisa order", priority: "P0", live: true },
      { code: "F-064", label: "Pemisahan tegas Kas Perusahaan vs Liabilitas User & Seller", priority: "P0", live: true },
      { code: "F-076", label: "Ekspor jurnal akuntansi standar ke Excel / Accurate / Jurnal", priority: "P2", live: false },
    ],
  },
  {
    id: "treasury",
    range: "F-081 - F-100",
    title: "Escrow, Treasury & Kontrol Liabilitas Dana",
    summary: "Kesehatan saldo escrow, cek keseimbangan kas vs liabilitas, limit payout, dan likuiditas.",
    activeP0: 2,
    plannedP1: 11,
    plannedP2: 7,
    highlights: [
      { code: "F-081", label: "Snapshot dana liabilitas Saldo Pembeli & Saldo Seller", priority: "P0", live: true },
      { code: "F-082", label: "Cek kesehatan liabilitas & pemulihan saldo negatif seller", priority: "P0", live: true },
      { code: "F-083", label: "Aging report escrow menggantung (> 7/14/30 hari)", priority: "P1", live: false },
      { code: "F-098", label: "Simulasi stres likuiditas lonjakan withdraw serentak", priority: "P2", live: false },
    ],
  },
  {
    id: "promo",
    range: "F-101 - F-120",
    title: "Promo, Voucher & Guardrail Subsidi",
    summary: "Voucher berbatas anggaran subsidi, cashback Saldo Ebrystore, dan proteksi anti promo-abuse.",
    activeP0: 0,
    plannedP1: 13,
    plannedP2: 7,
    highlights: [
      { code: "F-101", label: "Pemisahan penanggung voucher: Platform vs Seller vs Patungan", priority: "P1", live: false },
      { code: "F-102", label: "Hard budget cap kampanye (mati otomatis saat kuota rupiah habis)", priority: "P1", live: false },
      { code: "F-105", label: "Cashback ke Saldo Ebrystore untuk dongkrak repeat order", priority: "P1", live: false },
      { code: "F-119", label: "Kill-switch darurat 1-klik hentikan seluruh promo aktif", priority: "P1", live: false },
    ],
  },
  {
    id: "analytics",
    range: "F-121 - F-140",
    title: "Analitik Pertumbuhan, Retensi & Unit Economics",
    summary: "MAU/DAU, paying user rate, kohort retensi 30/60/90 hari, LTV vs CAC, dan atribusi Teras.",
    activeP0: 2,
    plannedP1: 10,
    plannedP2: 8,
    highlights: [
      { code: "F-122", label: "Pemantauan User Terdaftar, Pembeli Aktif, & AOV periode", priority: "P1", live: true },
      { code: "F-123", label: "Rasio Paying User terhadap total akun terdaftar", priority: "P1", live: true },
      { code: "F-124", label: "Analisis Kohort Retensi 30/60/90 hari", priority: "P1", live: false },
      { code: "F-129", label: "Atribusi GMV yang lahir dari konten Social Media Teras", priority: "P1", live: false },
    ],
  },
  {
    id: "scale_ops",
    range: "F-141 - F-160",
    title: "Skala Seller, Katalog & Biaya Infrastruktur",
    summary: "Scorecard kesehatan seller, kuota storage gratis vs berbayar, dan monitor biaya server.",
    activeP0: 0,
    plannedP1: 9,
    plannedP2: 11,
    highlights: [
      { code: "F-141", label: "Scorecard seller (rating, rasio batal, rasio refund)", priority: "P1", live: false },
      { code: "F-149", label: "Kuota produk & storage per toko untuk hemat disk server", priority: "P1", live: false },
      { code: "F-158", label: "Dashboard kuota VPS, ukuran DB, egress, & kuota email", priority: "P1", live: false },
      { code: "F-160", label: "Metrik cost-to-serve per 1.000 user aktif", priority: "P2", live: false },
    ],
  },
  {
    id: "fraud",
    range: "F-161 - F-180",
    title: "Pencegahan Fraud Ekonomi, Anomali & Kebocoran",
    summary: "Anti wash-trading, deteksi penyalahgunaan refund digital, cooling-off rekening, dan audit ledger.",
    activeP0: 2,
    plannedP1: 13,
    plannedP2: 5,
    highlights: [
      { code: "F-166", label: "Verifikasi idempotensi settlement, refund, & payout", priority: "P0", live: true },
      { code: "F-167", label: "Bukti konsumsi digital saat review refund", priority: "P0", live: true },
      { code: "F-174", label: "Audit otomatis konsistensi seller_ledger & credit_ledger harian", priority: "P1", live: false },
      { code: "F-180", label: "Integrasi sinyal risiko akun dari Security SOC", priority: "P2", live: false },
    ],
  },
  {
    id: "governance",
    range: "F-181 - F-200",
    title: "Governance, Pajak, Kepatuhan & Forecasting",
    summary: "Dual-control, RBAC Owner/Finance, audit trail permanen, checklist BI QRIS, dan Owner Pulse.",
    activeP0: 4,
    plannedP1: 4,
    plannedP2: 12,
    highlights: [
      { code: "F-181", label: "Dual-control perubahan tarif & persetujuan payout", priority: "P0", live: true },
      { code: "F-182", label: "Isolasi portal scaleproduk.ebrystore.my.id + MFA TOTP + RBAC", priority: "P0", live: true },
      { code: "F-183", label: "Audit log permanen untuk setiap perubahan tarif & OPEX", priority: "P0", live: true },
      { code: "F-189", label: "Checklist kepatuhan BI QRIS pada konfigurasi biaya layanan", priority: "P1", live: true },
      { code: "F-200", label: "Halaman Daily Owner Pulse (1 layar ringkas keputusan owner)", priority: "P0", live: true },
    ],
  },
];
