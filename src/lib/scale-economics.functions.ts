import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toSafeUiErrorMessage } from "@/lib/utils";
import {
  DEFAULT_GATEWAY_PROFILES,
  DEFAULT_SCALE_PRICING_POLICY,
  computeBreakEvenMetrics,
  computeGatewayFee,
  currentYearMonth,
  evaluateGuardrailTiers,
  type BuyerFeeMode,
  type GatewayFeeProfile,
  type GatewayProviderKey,
  type OpexCategoryKey,
  type ScalePricingPolicy,
} from "@/lib/scale-economics";

type Ctx = { supabase: any; userId: string };

const SCALE_SETTING_KEYS = [
  "admin_fee",
  "admin_fee_mode",
  "admin_fee_percent_bps",
  "admin_fee_min",
  "admin_fee_max",
  "marketplace_digital_fee_bps",
  "marketplace_service_fee_bps",
  "marketplace_min_order_subtotal",
  "marketplace_withdrawal_fee_bps",
  "marketplace_withdrawal_fee_flat",
  "marketplace_min_payout",
  "marketplace_disbursement_cost_default",
] as const;

function parseSettingInt(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === "string") {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return Math.round(n);
  }
  return fallback;
}

function parseSettingMode(raw: unknown): BuyerFeeMode {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "percent" || s === "hybrid" || s === "flat") return s;
  return "flat";
}

async function assertScalePortalAccess(
  ctx: Ctx,
  mode: "view" | "manage",
): Promise<
  | { ok: true; access: Awaited<ReturnType<(typeof import("./authz.server"))["loadAccess"]>> }
  | { ok: false; error: string; forbidden?: true }
> {
  const { readAdminPortalState } = await import("./admin-portal.server");
  const { loadAccess } = await import("./authz.server");

  const portalState = readAdminPortalState(ctx.userId);
  if (!portalState.adminVerified) {
    return {
      ok: false,
      forbidden: true,
      error: "Sesi Portal Admin terverifikasi dibutuhkan untuk mengakses Scale Produk.",
    };
  }

  const access = await loadAccess(ctx);
  if (access.isSuperAdmin) return { ok: true, access };

  const allowed =
    mode === "manage"
      ? access.permissions.includes("scale.manage") ||
        access.permissions.includes("settings.manage")
      : access.permissions.includes("scale.view") ||
        access.permissions.includes("scale.manage") ||
        access.permissions.includes("reports.view") ||
        access.permissions.includes("settings.manage");

  if (!allowed) {
    return {
      ok: false,
      forbidden: true,
      error:
        mode === "manage"
          ? "Izin scale.manage atau settings.manage dibutuhkan untuk mengubah konfigurasi ekonomi."
          : "Izin scale.view atau reports.view dibutuhkan untuk melihat portal Scale Produk.",
    };
  }
  return { ok: true, access };
}

async function loadLivePolicyAndProfiles(sb: any): Promise<{
  policy: ScalePricingPolicy;
  profiles: GatewayFeeProfile[];
  profilesTableReady: boolean;
}> {
  const [settingsRes, profilesRes] = await Promise.all([
    sb.from("system_settings").select("key, value").in("key", [...SCALE_SETTING_KEYS]),
    sb.from("gateway_fee_profiles").select("*").order("provider"),
  ]);

  const map = new Map<string, unknown>();
  if (!settingsRes.error && Array.isArray(settingsRes.data)) {
    for (const row of settingsRes.data as Array<{ key: string; value: unknown }>) {
      map.set(row.key, row.value);
    }
  }

  const policy: ScalePricingPolicy = {
    adminFeeMode: parseSettingMode(map.get("admin_fee_mode")),
    adminFeeFlat: parseSettingInt(map.get("admin_fee"), DEFAULT_SCALE_PRICING_POLICY.adminFeeFlat),
    adminFeePercentBps: parseSettingInt(map.get("admin_fee_percent_bps"), 0),
    adminFeeMin: parseSettingInt(map.get("admin_fee_min"), 0),
    adminFeeMax: parseSettingInt(map.get("admin_fee_max"), 0),
    digitalCommissionBps: parseSettingInt(map.get("marketplace_digital_fee_bps"), 0),
    serviceCommissionBps: parseSettingInt(map.get("marketplace_service_fee_bps"), 0),
    minOrderSubtotal: parseSettingInt(map.get("marketplace_min_order_subtotal"), 0),
    withdrawalFeeBps: parseSettingInt(
      map.get("marketplace_withdrawal_fee_bps"),
      DEFAULT_SCALE_PRICING_POLICY.withdrawalFeeBps,
    ),
    withdrawalFeeFlat: parseSettingInt(map.get("marketplace_withdrawal_fee_flat"), 0),
    withdrawalMinPayout: parseSettingInt(
      map.get("marketplace_min_payout"),
      DEFAULT_SCALE_PRICING_POLICY.withdrawalMinPayout,
    ),
    disbursementCostDefault: parseSettingInt(
      map.get("marketplace_disbursement_cost_default"),
      DEFAULT_SCALE_PRICING_POLICY.disbursementCostDefault,
    ),
  };

  let profiles = DEFAULT_GATEWAY_PROFILES;
  let profilesTableReady = false;
  if (!profilesRes.error && Array.isArray(profilesRes.data) && profilesRes.data.length > 0) {
    profilesTableReady = true;
    profiles = (profilesRes.data as Array<Record<string, unknown>>).map((r) => ({
      provider: String(r.provider) as GatewayProviderKey,
      displayName: String(r.display_name ?? r.provider),
      isActive: Boolean(r.is_active),
      tierThresholdIdr: Number(r.tier_threshold_idr ?? 0),
      belowThresholdBps: Number(r.below_threshold_bps ?? 0),
      belowThresholdFlatIdr: Number(r.below_threshold_flat_idr ?? 0),
      aboveThresholdBps: Number(r.above_threshold_bps ?? 0),
      aboveThresholdFlatIdr: Number(r.above_threshold_flat_idr ?? 0),
      settlementDays: Number(r.settlement_days ?? 1),
      feeBearer: r.fee_bearer === "customer" ? "customer" : "merchant",
      notes: typeof r.notes === "string" ? r.notes : null,
      updatedAt: typeof r.updated_at === "string" ? r.updated_at : undefined,
    }));
  }

  return { policy, profiles, profilesTableReady };
}

const overviewQuerySchema = z
  .object({
    days: z.number().int().min(1).max(365).optional(),
    periodMonth: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
  })
  .strict()
  .optional();

export interface OpexRow {
  id: string;
  periodMonth: string;
  category: OpexCategoryKey;
  label: string;
  amountIdr: number;
  isRecurring: boolean;
  note: string | null;
  updatedAt: string;
}

export interface NegativeMarginOrderItem {
  orderId: string;
  orderNumber: string;
  orderType: string;
  subtotal: number;
  adminFee: number;
  total: number;
  provider: string;
  estimatedGatewayFee: number;
  estimatedNetProfit: number;
  createdAt: string;
}

export const getScalePulseOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => overviewQuerySchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "view");
    if (!guard.ok) return { ok: false as const, forbidden: guard.forbidden, error: guard.error };

    const days = data?.days ?? 30;
    const periodMonth = data?.periodMonth ?? currentYearMonth();
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;

      const [
        policyPack,
        ordersRes,
        paymentsRes,
        refundsRes,
        revLedgerRes,
        withdrawalsRes,
        creditRowsRes,
        sellerRowsRes,
        opexRes,
        profilesCountRes,
      ] = await Promise.all([
        loadLivePolicyAndProfiles(sb),
        sb
          .from("orders")
          .select("id, order_number, user_id, status, order_type, subtotal, admin_fee, total, paid_at, created_at")
          .eq("is_test_data", false)
          .gte("created_at", since),
        sb
          .from("payments")
          .select("id, order_id, provider, method, status, expected_amount, paid_amount, paid_at, gateway_fee_actual, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", since),
        sb
          .from("refunds")
          .select("id, order_id, status, amount, created_at, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", since),
        sb
          .from("platform_revenue_ledger")
          .select("source_type, amount, order_id")
          .gte("created_at", since),
        sb
          .from("withdrawals")
          .select("id, status, gross_amount, fee_amount, net_amount, disbursement_fee_actual, completed_at")
          .eq("status", "completed")
          .gte("completed_at", since),
        sb.from("credit_ledger").select("direction, amount"),
        sb.from("seller_ledger").select("store_id, direction, amount"),
        sb
          .from("platform_operating_expenses")
          .select("id, period_month, category, label, amount_idr, is_recurring, note, updated_at")
          .eq("period_month", periodMonth)
          .order("amount_idr", { ascending: false }),
        sb.from("profiles").select("id", { count: "exact", head: true }),
      ]);

      const { policy, profiles, profilesTableReady } = policyPack;
      const profileByProvider = new Map<string, GatewayFeeProfile>(
        profiles.map((p) => [p.provider, p]),
      );
      const activeGatewayProfile =
        profiles.find((p) => p.isActive) ??
        profileByProvider.get("sennpayy") ??
        DEFAULT_GATEWAY_PROFILES[0];

      const orders = (ordersRes.data ?? []) as Array<{
        id: string;
        order_number: string;
        user_id: string;
        status: string;
        order_type: string;
        subtotal: number;
        admin_fee: number;
        total: number;
        paid_at: string | null;
        created_at: string;
      }>;
      const paidOrders = orders.filter((o) => Boolean(o.paid_at));
      const gmv = paidOrders.reduce((s, o) => s + Number(o.total ?? 0), 0);
      const aov = paidOrders.length > 0 ? Math.round(gmv / paidOrders.length) : 0;

      // Fallback aman bila migrasi kolom baru belum diterapkan di lingkungan tertentu
      let rawPayments = !paymentsRes.error && Array.isArray(paymentsRes.data) ? paymentsRes.data : null;
      if (!rawPayments) {
        const fbPay = await sb
          .from("payments")
          .select("id, order_id, provider, method, status, expected_amount, paid_amount, paid_at, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", since);
        rawPayments = !fbPay.error && Array.isArray(fbPay.data) ? fbPay.data : [];
      }

      let rawWithdrawals =
        !withdrawalsRes.error && Array.isArray(withdrawalsRes.data) ? withdrawalsRes.data : null;
      if (!rawWithdrawals) {
        const fbWdr = await sb
          .from("withdrawals")
          .select("id, status, gross_amount, fee_amount, net_amount, completed_at")
          .eq("status", "completed")
          .gte("completed_at", since);
        rawWithdrawals = !fbWdr.error && Array.isArray(fbWdr.data) ? fbWdr.data : [];
      }

      // Pembayaran lunas & estimasi/realisasi biaya payment gateway
      const payments = rawPayments as Array<{
        id: string;
        order_id: string;
        provider: string;
        method: string;
        status: string;
        expected_amount: number;
        paid_amount: number | null;
        paid_at: string | null;
        gateway_fee_actual?: number | null;
      }>;
      const paidPayments = payments.filter((p) => Boolean(p.paid_at) || p.status === "paid");

      const paymentByOrderId = new Map<string, (typeof paidPayments)[number]>();
      let gatewayCostTotal = 0;
      let gatewayActualRecordedCount = 0;
      const gatewayByProvider: Record<string, { count: number; volume: number; fee: number }> = {};

      for (const p of paidPayments) {
        paymentByOrderId.set(p.order_id, p);
        const amount = Number(p.paid_amount ?? p.expected_amount ?? 0);
        const prof = profileByProvider.get(p.provider) ?? activeGatewayProfile;
        const actualFee =
          typeof p.gateway_fee_actual === "number" && Number.isFinite(p.gateway_fee_actual)
            ? p.gateway_fee_actual
            : null;
        if (actualFee !== null) gatewayActualRecordedCount += 1;
        const fee =
          actualFee !== null
            ? actualFee
            : p.provider === "manual" || p.provider === "credit"
              ? 0
              : computeGatewayFee(amount, prof);
        gatewayCostTotal += fee;

        const bucket = gatewayByProvider[p.provider] ?? { count: 0, volume: 0, fee: 0 };
        bucket.count += 1;
        bucket.volume += amount;
        bucket.fee += fee;
        gatewayByProvider[p.provider] = bucket;
      }

      // Breakdown pendapatan platform dari platform_revenue_ledger
      const revenueBreakdown: Record<string, number> = {
        admin_fee: 0,
        digital_commission: 0,
        service_commission: 0,
        withdrawal_fee: 0,
        reseller_spread: 0,
        adjustment: 0,
      };
      const commissionByOrder = new Map<string, number>();
      if (!revLedgerRes.error && Array.isArray(revLedgerRes.data)) {
        for (const row of revLedgerRes.data as Array<{
          source_type: string;
          amount: number;
          order_id?: string | null;
        }>) {
          const amt = Number(row.amount ?? 0);
          revenueBreakdown[row.source_type] = (revenueBreakdown[row.source_type] ?? 0) + amt;
          if (row.order_id && row.source_type !== "withdrawal_fee") {
            commissionByOrder.set(row.order_id, (commissionByOrder.get(row.order_id) ?? 0) + amt);
          }
        }
      }
      const platformGrossRevenue = Object.values(revenueBreakdown).reduce((a, b) => a + b, 0);

      // Biaya transfer bank payout aktual/estimasi
      const completedWithdrawals = rawWithdrawals as Array<{
        gross_amount: number;
        fee_amount: number;
        disbursement_fee_actual?: number | null;
      }>;
      const disbursementCostTotal = completedWithdrawals.reduce((sum, w) => {
        const actual =
          typeof w.disbursement_fee_actual === "number" && Number.isFinite(w.disbursement_fee_actual)
            ? w.disbursement_fee_actual
            : policy.disbursementCostDefault;
        return sum + actual;
      }, 0);

      // Refund selesai
      const completedRefunds = ((refundsRes.data ?? []) as Array<{
        status: string;
        amount: number;
      }>).filter((r) => r.status === "completed");
      const refundedGmv = completedRefunds.reduce((s, r) => s + Number(r.amount ?? 0), 0);

      // Liabilitas pihak ketiga & saldo negatif seller
      const buyerCreditLiability = (!creditRowsRes.error && Array.isArray(creditRowsRes.data)
        ? (creditRowsRes.data as Array<{ direction: string; amount: number }>)
        : []
      ).reduce(
        (sum, r) => sum + (r.direction === "credit" ? Number(r.amount ?? 0) : -Number(r.amount ?? 0)),
        0,
      );

      const storeBalanceMap = new Map<string, number>();
      if (!sellerRowsRes.error && Array.isArray(sellerRowsRes.data)) {
        for (const row of sellerRowsRes.data as Array<{
          store_id: string;
          direction: string;
          amount: number;
        }>) {
          const cur = storeBalanceMap.get(row.store_id) ?? 0;
          storeBalanceMap.set(
            row.store_id,
            cur + (row.direction === "credit" ? Number(row.amount ?? 0) : -Number(row.amount ?? 0)),
          );
        }
      }
      let sellerBalanceLiability = 0;
      let negativeSellerBalanceTotal = 0;
      let negativeSellerCount = 0;
      for (const bal of storeBalanceMap.values()) {
        if (bal >= 0) {
          sellerBalanceLiability += bal;
        } else {
          negativeSellerBalanceTotal += Math.abs(bal);
          negativeSellerCount += 1;
        }
      }

      // OPEX bulanan (pro-rata bila periode != 30 hari tidak diubah, tetap tampilkan angka bulan terpilih)
      const opexTableReady = !opexRes.error;
      const opexItems: OpexRow[] =
        !opexRes.error && Array.isArray(opexRes.data)
          ? (opexRes.data as Array<Record<string, unknown>>).map((row) => ({
              id: String(row.id),
              periodMonth: String(row.period_month),
              category: String(row.category) as OpexCategoryKey,
              label: String(row.label),
              amountIdr: Number(row.amount_idr ?? 0),
              isRecurring: Boolean(row.is_recurring),
              note: typeof row.note === "string" ? row.note : null,
              updatedAt: String(row.updated_at ?? ""),
            }))
          : [];
      const totalOpexIdr = opexItems.reduce((sum, item) => sum + item.amountIdr, 0);

      // Deteksi order aktual bermargin negatif (F-045)
      const negativeMarginOrders: NegativeMarginOrderItem[] = [];
      for (const o of paidOrders) {
        if (o.status === "refunded") continue;
        const pay = paymentByOrderId.get(o.id);
        if (!pay || pay.provider === "manual" || pay.provider === "credit") continue;
        const prof = profileByProvider.get(pay.provider) ?? activeGatewayProfile;
        const gwFee =
          typeof pay.gateway_fee_actual === "number" && Number.isFinite(pay.gateway_fee_actual)
            ? pay.gateway_fee_actual
            : computeGatewayFee(Number(pay.paid_amount ?? pay.expected_amount ?? o.total), prof);
        const orderRev = Math.max(Number(o.admin_fee ?? 0), commissionByOrder.get(o.id) ?? 0);
        const net = orderRev - gwFee;
        if (net < 0) {
          negativeMarginOrders.push({
            orderId: o.id,
            orderNumber: o.order_number,
            orderType: o.order_type,
            subtotal: Number(o.subtotal ?? 0),
            adminFee: Number(o.admin_fee ?? 0),
            total: Number(o.total ?? 0),
            provider: pay.provider,
            estimatedGatewayFee: gwFee,
            estimatedNetProfit: net,
            createdAt: o.created_at,
          });
        }
      }
      negativeMarginOrders.sort((a, b) => a.estimatedNetProfit - b.estimatedNetProfit);

      // User & unit economics
      const registeredUsers = Number(profilesCountRes.count ?? 0);
      const uniquePayingUsers = new Set(paidOrders.map((o) => o.user_id)).size;
      const uniqueOrderingUsers = new Set(orders.map((o) => o.user_id)).size;
      const payingRatePercent =
        registeredUsers > 0
          ? Number(((uniquePayingUsers / registeredUsers) * 100).toFixed(2))
          : 0;
      const checkoutConversionPercent =
        orders.length > 0 ? Math.round((paidOrders.length / orders.length) * 100) : 0;

      // Net contribution & Break-even
      const netTransactionContribution =
        platformGrossRevenue - gatewayCostTotal - disbursementCostTotal;
      const realizedTakeRate = gmv > 0 ? netTransactionContribution / gmv : 0;
      const guardrailDigital = evaluateGuardrailTiers("digital_seller", policy, activeGatewayProfile);
      const guardrailService = evaluateGuardrailTiers(
        "service_marketplace",
        policy,
        activeGatewayProfile,
      );
      const breakEven = computeBreakEvenMetrics({
        totalOpexIdr,
        currentNetContributionIdr: netTransactionContribution,
        avgNetTakeRateRatio:
          realizedTakeRate > 0.005 ? realizedTakeRate : guardrailDigital.avgTakeRatePercent / 100,
        avgOrderValueIdr: aov,
      });

      const canManage =
        guard.access.isSuperAdmin ||
        guard.access.permissions.includes("scale.manage") ||
        guard.access.permissions.includes("settings.manage");

      return {
        ok: true as const,
        canManage,
        days,
        periodMonth,
        migrationReady: profilesTableReady && opexTableReady,
        policy,
        profiles,
        activeGatewayProvider: activeGatewayProfile.provider,
        metrics: {
          totalOrders: orders.length,
          paidOrders: paidOrders.length,
          gmv,
          aov,
          refundedGmv,
          refundCount: completedRefunds.length,
          platformGrossRevenue,
          revenueBreakdown,
          gatewayCostTotal,
          gatewayActualRecordedCount,
          paidPaymentCount: paidPayments.length,
          disbursementCostTotal,
          completedWithdrawalCount: completedWithdrawals.length,
          netTransactionContribution,
          totalOpexIdr,
          netProfitIdr: breakEven.netProfitIdr,
          breakEven,
          buyerCreditLiability,
          sellerBalanceLiability,
          totalThirdPartyLiability: buyerCreditLiability + sellerBalanceLiability,
          negativeSellerBalanceTotal,
          negativeSellerCount,
          registeredUsers,
          uniqueOrderingUsers,
          uniquePayingUsers,
          payingRatePercent,
          checkoutConversionPercent,
        },
        gatewayByProvider,
        guardrailDigital,
        guardrailService,
        negativeMarginOrders: negativeMarginOrders.slice(0, 25),
        negativeMarginTotalCount: negativeMarginOrders.length,
        opexItems,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Ringkasan Portal Scale Produk tidak dapat dimuat."),
      };
    }
  });

const savePricingSchema = z
  .object({
    adminFeeMode: z.enum(["flat", "percent", "hybrid"]),
    adminFeeFlat: z.number().int().min(0).max(1_000_000),
    adminFeePercentBps: z.number().int().min(0).max(2_000),
    adminFeeMin: z.number().int().min(0).max(1_000_000),
    adminFeeMax: z.number().int().min(0).max(10_000_000),
    digitalCommissionBps: z.number().int().min(0).max(5_000),
    serviceCommissionBps: z.number().int().min(0).max(5_000),
    minOrderSubtotal: z.number().int().min(0).max(10_000_000),
    withdrawalFeeBps: z.number().int().min(0).max(5_000),
    withdrawalFeeFlat: z.number().int().min(0).max(100_000),
    withdrawalMinPayout: z.number().int().min(1_000).max(10_000_000),
    disbursementCostDefault: z.number().int().min(0).max(100_000),
    confirmLossOverride: z.boolean().optional(),
    overrideReason: z.string().trim().max(300).optional(),
  })
  .strict()
  .refine((d) => d.adminFeeMax === 0 || d.adminFeeMax >= d.adminFeeMin, {
    message: "Batas maksimum biaya layanan harus lebih besar atau sama dengan batas minimum.",
  })
  .refine(
    (d) => {
      const sampleNet =
        d.withdrawalMinPayout -
        (d.withdrawalFeeFlat + Math.floor((d.withdrawalMinPayout * d.withdrawalFeeBps + 5_000) / 10_000));
      return sampleNet > 0;
    },
    {
      message:
        "Minimum penarikan harus lebih besar dari total biaya penarikan agar seller menerima nominal positif.",
    },
  );

export const saveScalePricingPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => savePricingSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "manage");
    if (!guard.ok) return { ok: false as const, error: guard.error };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { writeAudit } = await import("./authz.server");
      const sb = supabaseAdmin as any;

      const { policy: beforePolicy, profiles } = await loadLivePolicyAndProfiles(sb);
      const activeGateway =
        profiles.find((p) => p.isActive) ??
        profiles.find((p) => p.provider === "sennpayy") ??
        DEFAULT_GATEWAY_PROFILES[0];

      const nextPolicy: ScalePricingPolicy = {
        adminFeeMode: data.adminFeeMode,
        adminFeeFlat: data.adminFeeFlat,
        adminFeePercentBps: data.adminFeePercentBps,
        adminFeeMin: data.adminFeeMin,
        adminFeeMax: data.adminFeeMax,
        digitalCommissionBps: data.digitalCommissionBps,
        serviceCommissionBps: data.serviceCommissionBps,
        minOrderSubtotal: data.minOrderSubtotal,
        withdrawalFeeBps: data.withdrawalFeeBps,
        withdrawalFeeFlat: data.withdrawalFeeFlat,
        withdrawalMinPayout: data.withdrawalMinPayout,
        disbursementCostDefault: data.disbursementCostDefault,
      };

      // Guardrail anti-boncos sisi server: wajib konfirmasi eksplisit + alasan bila masih ada titik rugi
      const digitalEval = evaluateGuardrailTiers("digital_seller", nextPolicy, activeGateway);
      const serviceEval = evaluateGuardrailTiers("service_marketplace", nextPolicy, activeGateway);
      if ((digitalEval.hasAnyLoss || serviceEval.hasAnyLoss) && !data.confirmLossOverride) {
        return {
          ok: false as const,
          lossBlocked: true as const,
          error:
            "Konfigurasi tarif masih menghasilkan laba negatif pada sebagian titik harga. Sesuaikan tarif atau centang konfirmasi override dengan alasan.",
        };
      }
      if (
        (digitalEval.hasAnyLoss || serviceEval.hasAnyLoss) &&
        data.confirmLossOverride &&
        (!data.overrideReason || data.overrideReason.length < 10)
      ) {
        return {
          ok: false as const,
          error: "Alasan override tarif bermargin negatif minimal 10 karakter.",
        };
      }

      const now = new Date().toISOString();
      const rows = [
        { key: "admin_fee_mode", value: nextPolicy.adminFeeMode, is_public: true },
        { key: "admin_fee", value: nextPolicy.adminFeeFlat, is_public: true },
        { key: "admin_fee_percent_bps", value: nextPolicy.adminFeePercentBps, is_public: true },
        { key: "admin_fee_min", value: nextPolicy.adminFeeMin, is_public: true },
        { key: "admin_fee_max", value: nextPolicy.adminFeeMax, is_public: true },
        { key: "marketplace_digital_fee_bps", value: nextPolicy.digitalCommissionBps, is_public: true },
        { key: "marketplace_service_fee_bps", value: nextPolicy.serviceCommissionBps, is_public: true },
        { key: "marketplace_min_order_subtotal", value: nextPolicy.minOrderSubtotal, is_public: true },
        { key: "marketplace_withdrawal_fee_bps", value: nextPolicy.withdrawalFeeBps, is_public: true },
        { key: "marketplace_withdrawal_fee_flat", value: nextPolicy.withdrawalFeeFlat, is_public: true },
        { key: "marketplace_min_payout", value: nextPolicy.withdrawalMinPayout, is_public: true },
        {
          key: "marketplace_disbursement_cost_default",
          value: nextPolicy.disbursementCostDefault,
          is_public: false,
        },
      ].map((r) => ({
        ...r,
        updated_by: ctx.userId,
        updated_at: now,
      }));

      const { error } = await sb.from("system_settings").upsert(rows, { onConflict: "key" });
      if (error) {
        return { ok: false as const, error: "Gagal menyimpan kebijakan tarif ke database." };
      }

      await writeAudit(ctx, {
        action: "scale.pricing.update",
        entityType: "system_settings",
        before: beforePolicy as unknown as Record<string, unknown>,
        after: nextPolicy as unknown as Record<string, unknown>,
        reason:
          data.overrideReason?.trim() ||
          "Pembaruan kebijakan tarif & komisi melalui Portal Scale Produk",
      });

      return { ok: true as const, policy: nextPolicy };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Gagal menyimpan kebijakan tarif."),
      };
    }
  });

const gatewayProfileSchema = z
  .object({
    provider: z.enum(["sennpayy", "midtrans", "sumopod", "shopeepay", "manual"]),
    displayName: z.string().trim().min(2).max(80),
    isActive: z.boolean(),
    tierThresholdIdr: z.number().int().min(0).max(1_000_000_000),
    belowThresholdBps: z.number().int().min(0).max(2_000),
    belowThresholdFlatIdr: z.number().int().min(0).max(100_000),
    aboveThresholdBps: z.number().int().min(0).max(2_000),
    aboveThresholdFlatIdr: z.number().int().min(0).max(100_000),
    settlementDays: z.number().int().min(0).max(30),
    feeBearer: z.enum(["merchant", "customer"]),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .strict();

export const saveGatewayFeeProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => gatewayProfileSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "manage");
    if (!guard.ok) return { ok: false as const, error: guard.error };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { writeAudit } = await import("./authz.server");
      const sb = supabaseAdmin as any;

      const { data: before } = await sb
        .from("gateway_fee_profiles")
        .select("*")
        .eq("provider", data.provider)
        .maybeSingle();

      const now = new Date().toISOString();
      if (data.isActive) {
        await sb
          .from("gateway_fee_profiles")
          .update({ is_active: false, updated_at: now })
          .neq("provider", data.provider);
      }

      const payload = {
        provider: data.provider,
        display_name: data.displayName,
        is_active: data.isActive,
        tier_threshold_idr: data.tierThresholdIdr,
        below_threshold_bps: data.belowThresholdBps,
        below_threshold_flat_idr: data.belowThresholdFlatIdr,
        above_threshold_bps: data.aboveThresholdBps,
        above_threshold_flat_idr: data.aboveThresholdFlatIdr,
        settlement_days: data.settlementDays,
        fee_bearer: data.feeBearer,
        notes: data.notes ?? null,
        updated_by: ctx.userId,
        updated_at: now,
      };

      const { error } = await sb
        .from("gateway_fee_profiles")
        .upsert(payload, { onConflict: "provider" });
      if (error) {
        return {
          ok: false as const,
          error:
            "Profil gateway gagal disimpan. Pastikan migrasi database Scale Produk sudah diterapkan.",
        };
      }

      await writeAudit(ctx, {
        action: "scale.gateway_profile.update",
        entityType: "gateway_fee_profiles",
        before: before ?? undefined,
        after: payload,
        reason: `Pembaruan profil tarif gateway ${data.provider}`,
      });

      return { ok: true as const };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Profil gateway gagal disimpan."),
      };
    }
  });

const upsertOpexSchema = z
  .object({
    id: z.string().uuid().optional(),
    periodMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Format bulan harus YYYY-MM."),
    category: z.enum([
      "vps_server",
      "database_supabase",
      "domain_cloudflare",
      "maintainer_dev",
      "support_ops",
      "marketing_ads",
      "payment_misc",
      "other",
    ]),
    label: z.string().trim().min(2).max(120),
    amountIdr: z.number().int().min(1).max(10_000_000_000),
    isRecurring: z.boolean(),
    note: z.string().trim().max(400).nullable().optional(),
  })
  .strict();

export const upsertOperatingExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => upsertOpexSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "manage");
    if (!guard.ok) return { ok: false as const, error: guard.error };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { writeAudit } = await import("./authz.server");
      const sb = supabaseAdmin as any;
      const now = new Date().toISOString();

      if (data.id) {
        const { data: before } = await sb
          .from("platform_operating_expenses")
          .select("*")
          .eq("id", data.id)
          .maybeSingle();

        const { error } = await sb
          .from("platform_operating_expenses")
          .update({
            period_month: data.periodMonth,
            category: data.category,
            label: data.label,
            amount_idr: data.amountIdr,
            is_recurring: data.isRecurring,
            note: data.note ?? null,
            updated_by: ctx.userId,
            updated_at: now,
          })
          .eq("id", data.id);
        if (error) return { ok: false as const, error: "Gagal memperbarui pos OPEX." };

        await writeAudit(ctx, {
          action: "scale.opex.update",
          entityType: "platform_operating_expenses",
          entityId: data.id,
          before: before ?? undefined,
          after: data as unknown as Record<string, unknown>,
          reason: `Pembaruan OPEX ${data.periodMonth}: ${data.label}`,
        });
        return { ok: true as const };
      }

      const { data: inserted, error } = await sb
        .from("platform_operating_expenses")
        .insert({
          period_month: data.periodMonth,
          category: data.category,
          label: data.label,
          amount_idr: data.amountIdr,
          is_recurring: data.isRecurring,
          note: data.note ?? null,
          created_by: ctx.userId,
          updated_by: ctx.userId,
        })
        .select("id")
        .single();
      if (error) {
        return {
          ok: false as const,
          error:
            "Gagal menambah pos OPEX. Pastikan migrasi database Scale Produk sudah diterapkan.",
        };
      }

      await writeAudit(ctx, {
        action: "scale.opex.create",
        entityType: "platform_operating_expenses",
        entityId: inserted?.id,
        after: data as unknown as Record<string, unknown>,
        reason: `Tambah OPEX ${data.periodMonth}: ${data.label}`,
      });
      return { ok: true as const, id: inserted?.id as string };
    } catch (err) {
      return { ok: false as const, error: toSafeUiErrorMessage(err, "Gagal menyimpan OPEX.") };
    }
  });

const deleteOpexSchema = z.object({ id: z.string().uuid() }).strict();

export const deleteOperatingExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => deleteOpexSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "manage");
    if (!guard.ok) return { ok: false as const, error: guard.error };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { writeAudit } = await import("./authz.server");
      const sb = supabaseAdmin as any;

      const { data: before } = await sb
        .from("platform_operating_expenses")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) return { ok: false as const, error: "Pos OPEX tidak ditemukan." };

      const { error } = await sb.from("platform_operating_expenses").delete().eq("id", data.id);
      if (error) return { ok: false as const, error: "Gagal menghapus pos OPEX." };

      await writeAudit(ctx, {
        action: "scale.opex.delete",
        entityType: "platform_operating_expenses",
        entityId: data.id,
        before,
        reason: `Hapus OPEX ${before.period_month}: ${before.label}`,
      });
      return { ok: true as const };
    } catch (err) {
      return { ok: false as const, error: toSafeUiErrorMessage(err, "Gagal menghapus pos OPEX.") };
    }
  });

export interface ScaleAuditLogRow {
  id: string;
  action: string;
  entity_type: string;
  actor_role: string | null;
  reason: string | null;
  created_at: string;
}

export const listScaleAuditLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ limit: z.number().int().min(5).max(100).optional() }).strict().optional().parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScalePortalAccess(ctx, "view");
    if (!guard.ok) return { ok: false as const, items: [] as ScaleAuditLogRow[], error: guard.error };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;
      const { data: rows, error } = await sb
        .from("audit_logs")
        .select("id, action, entity_type, actor_role, reason, created_at")
        .or("action.like.scale.%,action.like.payout.%,action.eq.setting.update")
        .order("created_at", { ascending: false })
        .limit(data?.limit ?? 30);

      if (error) {
        return {
          ok: false as const,
          items: [] as ScaleAuditLogRow[],
          error: "Audit log tidak dapat dimuat.",
        };
      }
      return {
        ok: true as const,
        items: (rows ?? []) as ScaleAuditLogRow[],
        error: null,
      };
    } catch (err) {
      return {
        ok: false as const,
        items: [] as ScaleAuditLogRow[],
        error: toSafeUiErrorMessage(err, "Audit log tidak dapat dimuat."),
      };
    }
  });
