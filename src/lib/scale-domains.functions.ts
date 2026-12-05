import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toSafeUiErrorMessage } from "@/lib/utils";
import {
  DEFAULT_GATEWAY_PROFILES,
  DEFAULT_SCALE_PRICING_POLICY,
  RECOMMENDED_ANTI_BONCOS_POLICY,
  computeBuyerServiceFee,
  computeGatewayFee,
  type BuyerFeeMode,
  type GatewayFeeProfile,
  type GatewayProviderKey,
  type ScalePricingPolicy,
} from "@/lib/scale-economics";

type Ctx = { supabase: any; userId: string };

const daysSchema = z
  .object({
    days: z.number().int().min(1).max(365).optional(),
  })
  .strict()
  .optional();

async function assertScaleReadAccess(
  ctx: Ctx,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { readAdminPortalState } = await import("./admin-portal.server");
  const { loadAccess } = await import("./authz.server");

  const portalState = readAdminPortalState(ctx.userId);
  if (!portalState.adminVerified) {
    return {
      ok: false,
      error: "Sesi Portal Admin terverifikasi dibutuhkan untuk mengakses Scale Produk.",
    };
  }
  const access = await loadAccess(ctx);
  if (
    access.isSuperAdmin ||
    access.permissions.includes("scale.view") ||
    access.permissions.includes("scale.manage") ||
    access.permissions.includes("reports.view") ||
    access.permissions.includes("settings.manage")
  ) {
    return { ok: true };
  }
  return { ok: false, error: "Izin scale.view atau reports.view dibutuhkan." };
}

function toInt(raw: unknown, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === "string") {
    const n = Number(raw.trim());
    if (Number.isFinite(n)) return Math.round(n);
  }
  return fallback;
}

async function loadPolicyAndProfiles(sb: any): Promise<{
  policy: ScalePricingPolicy;
  profiles: GatewayFeeProfile[];
}> {
  const [settingsRes, profilesRes] = await Promise.all([
    sb
      .from("system_settings")
      .select("key, value")
      .in("key", [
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
      ]),
    sb.from("gateway_fee_profiles").select("*").order("provider"),
  ]);

  const map = new Map<string, unknown>();
  if (!settingsRes.error && Array.isArray(settingsRes.data)) {
    for (const r of settingsRes.data as Array<{ key: string; value: unknown }>) {
      map.set(r.key, r.value);
    }
  }
  const modeRaw = String(map.get("admin_fee_mode") ?? "flat").trim().toLowerCase();
  const adminFeeMode: BuyerFeeMode =
    modeRaw === "percent" || modeRaw === "hybrid" ? modeRaw : "flat";

  const policy: ScalePricingPolicy = {
    adminFeeMode,
    adminFeeFlat: toInt(map.get("admin_fee"), DEFAULT_SCALE_PRICING_POLICY.adminFeeFlat),
    adminFeePercentBps: toInt(map.get("admin_fee_percent_bps"), 0),
    adminFeeMin: toInt(map.get("admin_fee_min"), 0),
    adminFeeMax: toInt(map.get("admin_fee_max"), 0),
    digitalCommissionBps: toInt(map.get("marketplace_digital_fee_bps"), 0),
    serviceCommissionBps: toInt(map.get("marketplace_service_fee_bps"), 0),
    minOrderSubtotal: toInt(map.get("marketplace_min_order_subtotal"), 0),
    withdrawalFeeBps: toInt(
      map.get("marketplace_withdrawal_fee_bps"),
      DEFAULT_SCALE_PRICING_POLICY.withdrawalFeeBps,
    ),
    withdrawalFeeFlat: toInt(map.get("marketplace_withdrawal_fee_flat"), 0),
    withdrawalMinPayout: toInt(
      map.get("marketplace_min_payout"),
      DEFAULT_SCALE_PRICING_POLICY.withdrawalMinPayout,
    ),
    disbursementCostDefault: toInt(
      map.get("marketplace_disbursement_cost_default"),
      DEFAULT_SCALE_PRICING_POLICY.disbursementCostDefault,
    ),
  };

  let profiles = DEFAULT_GATEWAY_PROFILES;
  if (!profilesRes.error && Array.isArray(profilesRes.data) && profilesRes.data.length > 0) {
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
    }));
  }

  return { policy, profiles };
}

/* ---------------- Domain 2 & 3: Gateway Analytics + 30d Backtest ---------------- */

export const getScaleGatewayAndBacktest = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => daysSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScaleReadAccess(ctx);
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const days = data?.days ?? 30;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;

      const [pack, paymentsRes, ordersRes, topupsRes, tasksRes] = await Promise.all([
        loadPolicyAndProfiles(sb),
        sb
          .from("payments")
          .select("id, order_id, provider, method, status, expected_amount, paid_amount, paid_at, created_at, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", since),
        sb
          .from("orders")
          .select("id, order_type, subtotal, admin_fee, total, paid_at, status")
          .eq("is_test_data", false)
          .not("paid_at", "is", null)
          .neq("status", "refunded")
          .gte("created_at", since),
        sb
          .from("credit_topups")
          .select("id, amount, paid_amount, status, provider, paid_at, created_at")
          .gte("created_at", since),
        sb
          .from("admin_tasks")
          .select("id, task_number, task_type, status, priority, title, created_at")
          .in("task_type", ["late_payment_reconciliation", "review_payout"])
          .in("status", ["open", "in_progress", "blocked"])
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      const { policy, profiles } = pack;
      const profMap = new Map(profiles.map((p) => [p.provider, p]));
      const activeProfile =
        profiles.find((p) => p.isActive) ?? profMap.get("sennpayy") ?? DEFAULT_GATEWAY_PROFILES[0];

      const payments = (!paymentsRes.error && Array.isArray(paymentsRes.data)
        ? paymentsRes.data
        : []) as Array<{
        order_id: string;
        provider: string;
        method: string;
        status: string;
        expected_amount: number;
        paid_amount: number | null;
        paid_at: string | null;
      }>;

      const providerStatsMap = new Map<
        string,
        {
          provider: string;
          total: number;
          paid: number;
          expired: number;
          failed: number;
          volume: number;
          estGatewayFee: number;
        }
      >();
      const payByOrder = new Map<string, string>();
      let qrisTotal = 0;
      let qrisPaid = 0;
      let qrisExpired = 0;

      for (const p of payments) {
        const key = p.provider || "unknown";
        const cur = providerStatsMap.get(key) ?? {
          provider: key,
          total: 0,
          paid: 0,
          expired: 0,
          failed: 0,
          volume: 0,
          estGatewayFee: 0,
        };
        cur.total += 1;
        const isPaid = Boolean(p.paid_at) || p.status === "paid";
        if (isPaid) {
          cur.paid += 1;
          payByOrder.set(p.order_id, key);
          const amt = Number(p.paid_amount ?? p.expected_amount ?? 0);
          cur.volume += amt;
          const prof = profMap.get(key as GatewayProviderKey) ?? activeProfile;
          cur.estGatewayFee += key === "manual" || key === "credit" ? 0 : computeGatewayFee(amt, prof);
        } else if (p.status === "expired") {
          cur.expired += 1;
        } else if (p.status === "failed" || p.status === "rejected") {
          cur.failed += 1;
        }
        providerStatsMap.set(key, cur);

        if (p.method === "qris") {
          qrisTotal += 1;
          if (isPaid) qrisPaid += 1;
          if (p.status === "expired") qrisExpired += 1;
        }
      }

      const providerStats = Array.from(providerStatsMap.values())
        .map((s) => ({
          ...s,
          successRate: s.total > 0 ? Math.round((s.paid / s.total) * 100) : 0,
          effectiveFeePct: s.volume > 0 ? Number(((s.estGatewayFee / s.volume) * 100).toFixed(2)) : 0,
        }))
        .sort((a, b) => b.volume - a.volume);

      // Biaya top-up Saldo Ebrystore
      const topups = (!topupsRes.error && Array.isArray(topupsRes.data)
        ? topupsRes.data
        : []) as Array<{
        amount: number;
        paid_amount: number | null;
        status: string;
        provider: string | null;
        paid_at: string | null;
      }>;
      const paidTopups = topups.filter((t) => Boolean(t.paid_at) || t.status === "paid");
      let topupVolume = 0;
      let topupEstGatewayFee = 0;
      for (const t of paidTopups) {
        const amt = Number(t.paid_amount ?? t.amount ?? 0);
        topupVolume += amt;
        const prof = profMap.get((t.provider ?? "sennpayy") as GatewayProviderKey) ?? activeProfile;
        topupEstGatewayFee += computeGatewayFee(amt, prof);
      }

      // Backtesting 30h pada order aktual: Aktual vs Kebijakan Live vs Preset Anti-Boncos (F-050)
      const paidOrders = (!ordersRes.error && Array.isArray(ordersRes.data)
        ? ordersRes.data
        : []) as Array<{
        id: string;
        order_type: string;
        subtotal: number;
        admin_fee: number;
        total: number;
      }>;

      let actualAdminFee = 0;
      let actualGatewayCost = 0;
      let recommendedPlatformGross = 0;
      let recommendedGatewayCost = 0;
      let livePolicyPlatformGross = 0;
      let livePolicyGatewayCost = 0;
      let microOrderCount = 0;

      for (const o of paidOrders) {
        const sub = Number(o.subtotal ?? 0);
        if (sub > 0 && sub < 15_000) microOrderCount += 1;
        const prov = payByOrder.get(o.id) ?? activeProfile.provider;
        const prof = profMap.get(prov as GatewayProviderKey) ?? activeProfile;
        const isGw = prov !== "manual" && prov !== "credit";

        actualAdminFee += Number(o.admin_fee ?? 0);
        actualGatewayCost += isGw ? computeGatewayFee(Number(o.total ?? 0), prof) : 0;

        const isService = o.order_type === "marketplace_service" || o.order_type === "service";

        const liveBuyerFee = computeBuyerServiceFee(sub, policy);
        const liveBps = isService ? policy.serviceCommissionBps : policy.digitalCommissionBps;
        const liveComm = Math.floor((sub * liveBps) / 10_000);
        livePolicyPlatformGross += liveBuyerFee + liveComm;
        livePolicyGatewayCost += isGw ? computeGatewayFee(sub + liveBuyerFee, prof) : 0;

        const recBuyerFee = computeBuyerServiceFee(sub, RECOMMENDED_ANTI_BONCOS_POLICY);
        const recBps = isService
          ? RECOMMENDED_ANTI_BONCOS_POLICY.serviceCommissionBps
          : RECOMMENDED_ANTI_BONCOS_POLICY.digitalCommissionBps;
        const recComm = Math.floor((sub * recBps) / 10_000);
        recommendedPlatformGross += recBuyerFee + recComm;
        recommendedGatewayCost += isGw ? computeGatewayFee(sub + recBuyerFee, prof) : 0;
      }

      const actualNet = actualAdminFee - actualGatewayCost;
      const liveNet = livePolicyPlatformGross - livePolicyGatewayCost;
      const recommendedNet = recommendedPlatformGross - recommendedGatewayCost;

      const openTasks = (!tasksRes.error && Array.isArray(tasksRes.data)
        ? tasksRes.data
        : []) as Array<{
        id: string;
        task_number: string;
        task_type: string;
        status: string;
        priority: string;
        title: string;
        created_at: string;
      }>;

      return {
        ok: true as const,
        days,
        profiles,
        providerStats,
        qris: {
          total: qrisTotal,
          paid: qrisPaid,
          expired: qrisExpired,
          conversionPct: qrisTotal > 0 ? Math.round((qrisPaid / qrisTotal) * 100) : 0,
        },
        topup: {
          totalAttempts: topups.length,
          paidCount: paidTopups.length,
          volume: topupVolume,
          estGatewayFee: topupEstGatewayFee,
        },
        backtest: {
          orderCount: paidOrders.length,
          microOrderCount,
          actualNet,
          liveNet,
          recommendedNet,
          deltaRecommendedVsActual: recommendedNet - actualNet,
        },
        openTasks,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Data analitik gateway tidak dapat dimuat."),
      };
    }
  });

/* ---------------- Domain 5: Escrow & Treasury ---------------- */

export const getScaleEscrowAndTreasury = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => daysSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScaleReadAccess(ctx);
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const days = data?.days ?? 30;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;

      const [
        creditRes,
        sellerLedgerRes,
        storesRes,
        receiptsRes,
        serviceOrdersRes,
        withdrawalsRes,
        poPayRes,
      ] = await Promise.all([
        sb.from("credit_ledger").select("user_id, direction, amount"),
        sb.from("seller_ledger").select("store_id, direction, amount"),
        sb.from("stores").select("id, name, slug, status"),
        sb
          .from("digital_order_receipts")
          .select("order_id, status, created_at, orders!inner(order_number, total, status, is_test_data)")
          .eq("status", "pending")
          .eq("orders.is_test_data", false),
        sb
          .from("marketplace_service_orders")
          .select("order_id, store_id, work_state, complaint_open, created_at, orders!inner(order_number, total, status, is_test_data)")
          .not("work_state", "in", '("accepted","refunded","cancelled")')
          .eq("orders.is_test_data", false),
        sb
          .from("withdrawals")
          .select("id, withdrawal_number, store_id, gross_amount, fee_amount, net_amount, status, created_at, completed_at")
          .order("created_at", { ascending: false })
          .limit(200),
        sb
          .from("po_payments")
          .select("amount, status, verified_at")
          .eq("status", "verified")
          .gte("verified_at", since),
      ]);

      const storeNameById = new Map<string, string>(
        ((storesRes.data ?? []) as Array<{ id: string; name: string }>).map((s) => [s.id, s.name]),
      );

      // Liabilitas Saldo Pembeli
      const creditByUser = new Map<string, number>();
      let buyerCreditLiability = 0;
      for (const r of (creditRes.data ?? []) as Array<{
        user_id: string;
        direction: string;
        amount: number;
      }>) {
        const delta = r.direction === "credit" ? Number(r.amount ?? 0) : -Number(r.amount ?? 0);
        buyerCreditLiability += delta;
        creditByUser.set(r.user_id, (creditByUser.get(r.user_id) ?? 0) + delta);
      }
      const activeBuyerCreditHolders = Array.from(creditByUser.values()).filter((b) => b > 0).length;

      // Liabilitas Saldo Seller & Saldo Negatif (Clawback)
      const sellerBalMap = new Map<string, number>();
      for (const r of (sellerLedgerRes.data ?? []) as Array<{
        store_id: string;
        direction: string;
        amount: number;
      }>) {
        const delta = r.direction === "credit" ? Number(r.amount ?? 0) : -Number(r.amount ?? 0);
        sellerBalMap.set(r.store_id, (sellerBalMap.get(r.store_id) ?? 0) + delta);
      }
      let sellerAvailableLiability = 0;
      const negativeStores: Array<{ storeId: string; storeName: string; deficitIdr: number }> = [];
      for (const [storeId, bal] of sellerBalMap.entries()) {
        if (bal >= 0) sellerAvailableLiability += bal;
        else {
          negativeStores.push({
            storeId,
            storeName: storeNameById.get(storeId) ?? storeId.slice(0, 8),
            deficitIdr: Math.abs(bal),
          });
        }
      }
      negativeStores.sort((a, b) => b.deficitIdr - a.deficitIdr);

      // Aging Escrow (Digital + Jasa)
      const nowMs = Date.now();
      const aging = {
        d0_3: { count: 0, amount: 0 },
        d4_7: { count: 0, amount: 0 },
        d8_14: { count: 0, amount: 0 },
        d15_plus: { count: 0, amount: 0 },
      };
      const addAging = (createdAt: string, amt: number) => {
        const ageDays = Math.max(0, (nowMs - new Date(createdAt).getTime()) / 86_400_000);
        if (ageDays <= 3) {
          aging.d0_3.count += 1;
          aging.d0_3.amount += amt;
        } else if (ageDays <= 7) {
          aging.d4_7.count += 1;
          aging.d4_7.amount += amt;
        } else if (ageDays <= 14) {
          aging.d8_14.count += 1;
          aging.d8_14.amount += amt;
        } else {
          aging.d15_plus.count += 1;
          aging.d15_plus.amount += amt;
        }
      };

      let heldDigitalAmount = 0;
      let heldDigitalCount = 0;
      for (const r of (receiptsRes.data ?? []) as Array<{
        created_at: string;
        orders: { total: number; status: string } | null;
      }>) {
        if (!r.orders || !["paid", "refund_requested", "refund_processing"].includes(r.orders.status)) {
          continue;
        }
        const amt = Number(r.orders.total ?? 0);
        heldDigitalAmount += amt;
        heldDigitalCount += 1;
        addAging(r.created_at, amt);
      }

      let heldServiceAmount = 0;
      let heldServiceCount = 0;
      let disputedEscrowAmount = 0;
      let disputedEscrowCount = 0;
      for (const s of (serviceOrdersRes.data ?? []) as Array<{
        created_at: string;
        complaint_open: boolean;
        orders: { total: number; status: string } | null;
      }>) {
        if (!s.orders || !["paid", "refund_requested", "refund_processing"].includes(s.orders.status)) {
          continue;
        }
        const amt = Number(s.orders.total ?? 0);
        heldServiceAmount += amt;
        heldServiceCount += 1;
        addAging(s.created_at, amt);
        if (s.complaint_open) {
          disputedEscrowAmount += amt;
          disputedEscrowCount += 1;
        }
      }

      const poVerifiedTotal = ((poPayRes.data ?? []) as Array<{ amount: number }>).reduce(
        (sum, p) => sum + Number(p.amount ?? 0),
        0,
      );

      // Antrean & SLA Payout
      const withdrawals = (withdrawalsRes.data ?? []) as Array<{
        id: string;
        withdrawal_number: string;
        store_id: string;
        gross_amount: number;
        fee_amount: number;
        net_amount: number;
        status: string;
        created_at: string;
        completed_at: string | null;
      }>;
      const pendingPayouts = withdrawals.filter((w) =>
        ["requested", "approved", "transferred", "needs_reconciliation"].includes(w.status),
      );
      const pendingPayoutNet = pendingPayouts.reduce((s, w) => s + Number(w.net_amount ?? 0), 0);
      const completedPayouts = withdrawals.filter((w) => w.status === "completed" && w.completed_at);
      const avgPayoutHours =
        completedPayouts.length > 0
          ? Number(
              (
                completedPayouts.reduce((sum, w) => {
                  const hrs =
                    (new Date(w.completed_at!).getTime() - new Date(w.created_at).getTime()) /
                    3_600_000;
                  return sum + Math.max(0, hrs);
                }, 0) / completedPayouts.length
              ).toFixed(1),
            )
          : 0;

      const totalHeldEscrow = heldDigitalAmount + heldServiceAmount;
      const totalObligations =
        buyerCreditLiability + sellerAvailableLiability + totalHeldEscrow + pendingPayoutNet;

      return {
        ok: true as const,
        days,
        buyerCreditLiability,
        activeBuyerCreditHolders,
        sellerAvailableLiability,
        heldDigitalAmount,
        heldDigitalCount,
        heldServiceAmount,
        heldServiceCount,
        totalHeldEscrow,
        disputedEscrowAmount,
        disputedEscrowCount,
        poVerifiedTotal,
        pendingPayoutCount: pendingPayouts.length,
        pendingPayoutNet,
        completedPayoutCount: completedPayouts.length,
        avgPayoutHours,
        totalObligations,
        aging,
        negativeStores,
        recentPendingPayouts: pendingPayouts.slice(0, 12).map((w) => ({
          id: w.id,
          withdrawalNumber: w.withdrawal_number,
          storeName: storeNameById.get(w.store_id) ?? w.store_id.slice(0, 8),
          grossAmount: Number(w.gross_amount ?? 0),
          netAmount: Number(w.net_amount ?? 0),
          status: w.status,
          createdAt: w.created_at,
        })),
      };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Data Escrow & Treasury tidak dapat dimuat."),
      };
    }
  });

/* ---------------- Domain 6, 7 & 8: Growth, Promo, Retention & Seller Ops ---------------- */

export const getScaleGrowthAndSellers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => daysSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScaleReadAccess(ctx);
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const days = data?.days ?? 30;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;

      const [
        usersCountRes,
        ordersRes,
        itemsRes,
        refundsRes,
        storesRes,
        lowStockRes,
        allPaidUsersRes,
      ] = await Promise.all([
        sb.from("profiles").select("id", { count: "exact", head: true }),
        sb
          .from("orders")
          .select("id, user_id, status, order_type, subtotal, discount_total, admin_fee, credit_used, total, paid_at, cancellation_reason, created_at")
          .eq("is_test_data", false)
          .gte("created_at", since),
        sb
          .from("order_items")
          .select("order_id, store_id, store_name_snapshot, name_snapshot, total, orders!inner(paid_at, status, is_test_data, created_at)")
          .eq("orders.is_test_data", false)
          .not("orders.paid_at", "is", null)
          .gte("orders.created_at", since),
        sb
          .from("refunds")
          .select("order_id, status, amount, reason, created_at, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", since),
        sb.from("stores").select("id, name, slug, status, is_platform"),
        sb
          .from("digital_products")
          .select("id, name, store_id, available_stock, delivery_mode, price, sold_count")
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
          .in("delivery_mode", ["unique", "code"])
          .lte("available_stock", 3)
          .order("available_stock", { ascending: true })
          .limit(20),
        sb
          .from("orders")
          .select("user_id, paid_at")
          .eq("is_test_data", false)
          .not("paid_at", "is", null)
          .gte("paid_at", new Date(Date.now() - 90 * 86_400_000).toISOString()),
      ]);

      const registeredUsers = Number(usersCountRes.count ?? 0);
      const orders = (ordersRes.data ?? []) as Array<{
        id: string;
        user_id: string;
        status: string;
        order_type: string;
        subtotal: number;
        discount_total: number;
        admin_fee: number;
        credit_used: number;
        total: number;
        paid_at: string | null;
        cancellation_reason: string | null;
      }>;
      const paidOrders = orders.filter((o) => Boolean(o.paid_at));
      const abandonedOrders = orders.filter((o) =>
        ["awaiting_payment", "expired", "cancelled"].includes(o.status) && !o.paid_at,
      );

      const orderingUsers = new Set(orders.map((o) => o.user_id));
      const buyerOrderCounts = new Map<string, number>();
      let gmv = 0;
      let creditUsedOrders = 0;
      let creditUsedTotal = 0;
      let promoOrders = 0;
      let promoDiscountTotal = 0;
      let promoGmv = 0;
      let organicGmv = 0;
      const cancelReasons = new Map<string, number>();

      for (const o of orders) {
        if (o.cancellation_reason) {
          const r = o.cancellation_reason.trim().slice(0, 80);
          cancelReasons.set(r, (cancelReasons.get(r) ?? 0) + 1);
        }
      }

      for (const o of paidOrders) {
        const tot = Number(o.total ?? 0);
        gmv += tot;
        buyerOrderCounts.set(o.user_id, (buyerOrderCounts.get(o.user_id) ?? 0) + 1);
        if (Number(o.credit_used ?? 0) > 0) {
          creditUsedOrders += 1;
          creditUsedTotal += Number(o.credit_used ?? 0);
        }
        if (Number(o.discount_total ?? 0) > 0) {
          promoOrders += 1;
          promoDiscountTotal += Number(o.discount_total ?? 0);
          promoGmv += tot;
        } else {
          organicGmv += tot;
        }
      }

      const uniqueBuyers = buyerOrderCounts.size;
      const repeatBuyers = Array.from(buyerOrderCounts.values()).filter((c) => c >= 2).length;
      const repeatRatePct = uniqueBuyers > 0 ? Math.round((repeatBuyers / uniqueBuyers) * 100) : 0;
      const payingRatePct =
        registeredUsers > 0 ? Number(((uniqueBuyers / registeredUsers) * 100).toFixed(2)) : 0;
      const abandonmentPct =
        orders.length > 0 ? Math.round((abandonedOrders.length / orders.length) * 100) : 0;
      const aov = paidOrders.length > 0 ? Math.round(gmv / paidOrders.length) : 0;
      const creditAdoptionPct =
        paidOrders.length > 0 ? Math.round((creditUsedOrders / paidOrders.length) * 100) : 0;

      // Retensi 90 hari (repeat buyer lintas bulan)
      const buyerMonths = new Map<string, Set<string>>();
      for (const row of (allPaidUsersRes.data ?? []) as Array<{
        user_id: string;
        paid_at: string | null;
      }>) {
        if (!row.paid_at) continue;
        const ym = row.paid_at.slice(0, 7);
        const set = buyerMonths.get(row.user_id) ?? new Set<string>();
        set.add(ym);
        buyerMonths.set(row.user_id, set);
      }
      const multiMonthBuyers90d = Array.from(buyerMonths.values()).filter((s) => s.size >= 2).length;
      const totalBuyers90d = buyerMonths.size;

      // Pareto & Seller Scorecard
      const stores = (storesRes.data ?? []) as Array<{
        id: string;
        name: string;
        slug: string;
        status: string;
        is_platform: boolean;
      }>;
      const storeMap = new Map(stores.map((s) => [s.id, s]));

      const refundOrderIds = new Set<string>();
      const refundReasons = new Map<string, number>();
      for (const rf of (refundsRes.data ?? []) as Array<{
        order_id: string;
        reason: string | null;
      }>) {
        refundOrderIds.add(rf.order_id);
        if (rf.reason) {
          const r = rf.reason.trim().slice(0, 80);
          refundReasons.set(r, (refundReasons.get(r) ?? 0) + 1);
        }
      }

      const sellerStats = new Map<
        string,
        {
          storeId: string;
          storeName: string;
          status: string;
          orders: Set<string>;
          refundOrders: Set<string>;
          gmv: number;
        }
      >();
      const productStats = new Map<string, { name: string; gmv: number; count: number }>();

      for (const it of (itemsRes.data ?? []) as Array<{
        order_id: string;
        store_id: string | null;
        store_name_snapshot: string | null;
        name_snapshot: string;
        total: number;
      }>) {
        const tot = Number(it.total ?? 0);
        const prod = productStats.get(it.name_snapshot) ?? {
          name: it.name_snapshot,
          gmv: 0,
          count: 0,
        };
        prod.gmv += tot;
        prod.count += 1;
        productStats.set(it.name_snapshot, prod);

        const sid = it.store_id ?? "platform";
        const sInfo = it.store_id ? storeMap.get(it.store_id) : null;
        const cur = sellerStats.get(sid) ?? {
          storeId: sid,
          storeName: sInfo?.name ?? it.store_name_snapshot ?? "Produk Internal Ebrystore",
          status: sInfo?.status ?? "active",
          orders: new Set<string>(),
          refundOrders: new Set<string>(),
          gmv: 0,
        };
        cur.orders.add(it.order_id);
        if (refundOrderIds.has(it.order_id)) cur.refundOrders.add(it.order_id);
        cur.gmv += tot;
        sellerStats.set(sid, cur);
      }

      const sellerScorecard = Array.from(sellerStats.values())
        .map((s) => {
          const orderCount = s.orders.size;
          const refundCount = s.refundOrders.size;
          const refundRatePct =
            orderCount > 0 ? Number(((refundCount / orderCount) * 100).toFixed(1)) : 0;
          const sharePct = gmv > 0 ? Number(((s.gmv / gmv) * 100).toFixed(1)) : 0;
          return {
            storeId: s.storeId,
            storeName: s.storeName,
            status: s.status,
            orderCount,
            refundCount,
            refundRatePct,
            gmv: s.gmv,
            sharePct,
            health:
              refundRatePct >= 15
                ? ("danger" as const)
                : refundRatePct >= 5
                  ? ("warn" as const)
                  : ("ok" as const),
          };
        })
        .sort((a, b) => b.gmv - a.gmv)
        .slice(0, 20);

      const topProducts = Array.from(productStats.values())
        .sort((a, b) => b.gmv - a.gmv)
        .slice(0, 10)
        .map((p) => ({
          ...p,
          sharePct: gmv > 0 ? Number(((p.gmv / gmv) * 100).toFixed(1)) : 0,
        }));

      const lowStockProducts = ((lowStockRes.data ?? []) as Array<{
        id: string;
        name: string;
        store_id: string | null;
        available_stock: number;
        delivery_mode: string;
        price: number;
        sold_count: number;
      }>).map((p) => ({
        id: p.id,
        name: p.name,
        storeName: p.store_id ? (storeMap.get(p.store_id)?.name ?? "Toko Seller") : "Ebrystore",
        stock: Number(p.available_stock ?? 0),
        deliveryMode: p.delivery_mode,
        price: Number(p.price ?? 0),
        soldCount: Number(p.sold_count ?? 0),
      }));

      return {
        ok: true as const,
        days,
        funnel: {
          registeredUsers,
          orderingUsers: orderingUsers.size,
          uniqueBuyers,
          repeatBuyers,
          payingRatePct,
          repeatRatePct,
          abandonmentPct,
          aov,
          avgOrdersPerBuyer:
            uniqueBuyers > 0 ? Number((paidOrders.length / uniqueBuyers).toFixed(2)) : 0,
          multiMonthBuyers90d,
          totalBuyers90d,
        },
        creditAdoption: {
          orders: creditUsedOrders,
          totalUsed: creditUsedTotal,
          adoptionPct: creditAdoptionPct,
        },
        promo: {
          promoOrders,
          organicOrders: paidOrders.length - promoOrders,
          promoDiscountTotal,
          promoGmv,
          organicGmv,
        },
        sellerScorecard,
        topProducts,
        lowStockProducts,
        topReasons: [
          ...Array.from(refundReasons.entries()).map(([reason, count]) => ({
            kind: "refund" as const,
            reason,
            count,
          })),
          ...Array.from(cancelReasons.entries()).map(([reason, count]) => ({
            kind: "cancel" as const,
            reason,
            count,
          })),
        ]
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        totalStoresActive: stores.filter((s) => s.status === "active").length,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Data retensi & performa seller tidak dapat dimuat."),
      };
    }
  });

/* ---------------- Domain 9 & 10: Fraud Integrity + MoM Forecast ---------------- */

export const getScaleFraudAndForecast = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => daysSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const guard = await assertScaleReadAccess(ctx);
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const days = data?.days ?? 30;
    const now = Date.now();
    const curSince = new Date(now - days * 86_400_000).toISOString();
    const prevSince = new Date(now - days * 2 * 86_400_000).toISOString();
    const since7d = new Date(now - 7 * 86_400_000).toISOString();

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;

      const [
        paymentsRes,
        creditLedgerRes,
        sellerLedgerRes,
        refundsRes,
        withdrawals7dRes,
        ordersWindowRes,
        revWindowRes,
      ] = await Promise.all([
        sb
          .from("payments")
          .select("id, payment_number, order_id, provider, status, expected_amount, paid_amount, paid_at, created_at, orders!inner(order_number, is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", curSince),
        sb.from("credit_ledger").select("user_id, direction, amount"),
        sb.from("seller_ledger").select("store_id, direction, amount"),
        sb
          .from("refunds")
          .select("id, refund_number, order_id, amount, status, reason, created_at, orders!inner(is_test_data)")
          .eq("orders.is_test_data", false)
          .gte("created_at", curSince),
        sb
          .from("withdrawals")
          .select("id, gross_amount, status, created_at")
          .gte("created_at", since7d),
        sb
          .from("orders")
          .select("total, paid_at, created_at")
          .eq("is_test_data", false)
          .not("paid_at", "is", null)
          .gte("created_at", prevSince),
        sb
          .from("platform_revenue_ledger")
          .select("amount, created_at")
          .gte("created_at", prevSince),
      ]);

      // 1. Anomali nominal bayar (underpay / overpay) + double paid per order
      const payments = (paymentsRes.data ?? []) as Array<{
        id: string;
        payment_number: string;
        order_id: string;
        provider: string;
        status: string;
        expected_amount: number;
        paid_amount: number | null;
        paid_at: string | null;
        created_at: string;
        orders: { order_number: string } | null;
      }>;
      const amountAnomalies: Array<{
        paymentNumber: string;
        orderNumber: string;
        provider: string;
        expected: number;
        paid: number;
        diff: number;
        createdAt: string;
      }> = [];
      const paidPerOrder = new Map<string, number>();

      for (const p of payments) {
        if (Boolean(p.paid_at) || p.status === "paid") {
          paidPerOrder.set(p.order_id, (paidPerOrder.get(p.order_id) ?? 0) + 1);
          const exp = Number(p.expected_amount ?? 0);
          const paid = Number(p.paid_amount ?? exp);
          if (paid !== exp) {
            amountAnomalies.push({
              paymentNumber: p.payment_number,
              orderNumber: p.orders?.order_number ?? p.order_id.slice(0, 8),
              provider: p.provider,
              expected: exp,
              paid,
              diff: paid - exp,
              createdAt: p.created_at,
            });
          }
        }
      }
      const doublePaidOrderCount = Array.from(paidPerOrder.values()).filter((c) => c > 1).length;

      // 2. Audit integritas ledger: cek saldo minus pembeli (HARUS 0) & saldo minus seller
      const creditByUser = new Map<string, number>();
      for (const c of (creditLedgerRes.data ?? []) as Array<{
        user_id: string;
        direction: string;
        amount: number;
      }>) {
        const d = c.direction === "credit" ? Number(c.amount ?? 0) : -Number(c.amount ?? 0);
        creditByUser.set(c.user_id, (creditByUser.get(c.user_id) ?? 0) + d);
      }
      const negativeCreditUsersCount = Array.from(creditByUser.values()).filter((v) => v < 0).length;

      const sellerByStore = new Map<string, number>();
      for (const s of (sellerLedgerRes.data ?? []) as Array<{
        store_id: string;
        direction: string;
        amount: number;
      }>) {
        const d = s.direction === "credit" ? Number(s.amount ?? 0) : -Number(s.amount ?? 0);
        sellerByStore.set(s.store_id, (sellerByStore.get(s.store_id) ?? 0) + d);
      }
      const negativeSellerStoresCount = Array.from(sellerByStore.values()).filter((v) => v < 0).length;

      // 3. Kecepatan payout 7 hari & refund
      const withdrawals7d = (withdrawals7dRes.data ?? []) as Array<{
        gross_amount: number;
        status: string;
      }>;
      const withdrawal7dVolume = withdrawals7d.reduce((s, w) => s + Number(w.gross_amount ?? 0), 0);
      const refunds = (refundsRes.data ?? []) as Array<{
        refund_number: string;
        amount: number;
        status: string;
        reason: string | null;
        created_at: string;
      }>;
      const refundTotalAmount = refunds.reduce((s, r) => s + Number(r.amount ?? 0), 0);

      // 4. Perbandingan Periode (MoM / Period-over-Period) & Baseline Forecast
      let currentGmv = 0;
      let previousGmv = 0;
      for (const o of (ordersWindowRes.data ?? []) as Array<{
        total: number;
        created_at: string;
      }>) {
        const tot = Number(o.total ?? 0);
        if (o.created_at >= curSince) currentGmv += tot;
        else previousGmv += tot;
      }

      let currentPlatformRev = 0;
      let previousPlatformRev = 0;
      for (const r of (revWindowRes.data ?? []) as Array<{
        amount: number;
        created_at: string;
      }>) {
        const amt = Number(r.amount ?? 0);
        if (r.created_at >= curSince) currentPlatformRev += amt;
        else previousPlatformRev += amt;
      }

      const gmvGrowthPct =
        previousGmv > 0
          ? Number((((currentGmv - previousGmv) / previousGmv) * 100).toFixed(1))
          : currentGmv > 0
            ? 100
            : 0;
      const revGrowthPct =
        previousPlatformRev > 0
          ? Number((((currentPlatformRev - previousPlatformRev) / previousPlatformRev) * 100).toFixed(1))
          : currentPlatformRev > 0
            ? 100
            : 0;

      return {
        ok: true as const,
        days,
        integrity: {
          negativeCreditUsersCount,
          negativeSellerStoresCount,
          doublePaidOrderCount,
          amountAnomalyCount: amountAnomalies.length,
          allClean:
            negativeCreditUsersCount === 0 &&
            doublePaidOrderCount === 0 &&
            amountAnomalies.length === 0,
        },
        amountAnomalies: amountAnomalies.slice(0, 15),
        velocity: {
          withdrawals7dCount: withdrawals7d.length,
          withdrawal7dVolume,
          refundCount: refunds.length,
          refundTotalAmount,
        },
        mom: {
          currentGmv,
          previousGmv,
          gmvGrowthPct,
          currentPlatformRev,
          previousPlatformRev,
          revGrowthPct,
        },
      };
    } catch (err) {
      return {
        ok: false as const,
        error: toSafeUiErrorMessage(err, "Data integritas & proyeksi tidak dapat dimuat."),
      };
    }
  });
