/**
 * Server Functions Suite — Bagian 1 (Dashboard Utama 3-Zona, Pengguna 5-Segmentasi,
 * Domain 1 Operasional, Domain 2 Katalog & Kesehatan SKU, Domain 3 Keuangan & QRIS,
 * Domain 4 Digiflazz Penuh & Anti-Boncos).
 *
 * Keamanan OWASP:
 * - Seluruh modul `.server` diimpor dinamis di dalam `handler()`.
 * - Validasi input Zod `.strict()` + sanitasi filter PostgREST (`sanitizePostgrestQuery`).
 * - Autentikasi `nata_admin_session` + otorisasi granular `requireNataPermission()`.
 * - Mutasi sensitif memakai RPC atomik (`FOR UPDATE`) anti order tanpa saldo & anti over-refund.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isWithinDigiflazzCutOff } from "../digiflazz";
import {
  maskSensitiveValue,
  sanitizePostgrestQuery,
  type NataCustomPaymentMethod,
} from "./admin-modules";

function isMissingRelationError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? "");
  return msg.includes("does not exist") || msg.includes("Could not find the table") || msg.includes("schema cache");
}

/* -------------------------------------------------------------------------- */
/* 1. DASHBOARD UTAMA 3-ZONA ALA EBRYSTORE (MODUL #1)                         */
/* -------------------------------------------------------------------------- */

export const getNataExecutiveDashboard = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
      })
      .strict()
      .parse(input ?? { days: 30 }),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, { loadNataBrandSettingsServer }, digi, qris, wa] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./brand.server"),
      import("./digiflazz.server"),
      import("./qris.server"),
      import("./whatsapp.server"),
    ]);

    const admin = await auth.readCurrentNataAdmin();
    if (!admin) return { unauthenticated: true as const, forbidden: false as const };
    const canViewDashboard =
      admin.role === "owner" ||
      admin.permissions?.all === true ||
      admin.permissions?.orders === true ||
      admin.permissions?.finance === true;
    if (!canViewDashboard) {
      return {
        unauthenticated: false as const,
        forbidden: true as const,
        error: "Ringkasan keuangan hanya tersedia untuk Owner atau Operator dengan izin Pesanan/Keuangan.",
      };
    }

    const sb = supabaseAdmin as any;
    const sinceIso = new Date(Date.now() - data.days * 86_400_000).toISOString();

    const [
      ordersRes,
      recentOrdersRes,
      refundsRes,
      membersCountRes,
      gamesCountRes,
      auditRes,
      emailCfgRes,
      reconcileRes,
      brand,
      digiState,
      dfzCfg,
      qrisCfg,
      waHealth,
    ] = await Promise.all([
      sb
        .from("nata_orders")
        .select(
          "id, game_slug, game_name, payable_amount_idr, base_price_idr, discount_idr, actual_cost_idr, profit_idr, payment_status, fulfillment_status, guest_whatsapp, created_at",
        )
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(3000),
      sb
        .from("nata_orders")
        .select(
          "id, invoice_number, game_name, product_name, target_combined, guest_whatsapp, payable_amount_idr, profit_idr, payment_status, fulfillment_status, provider_sn, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(8),
      sb.from("nata_refunds").select("id, amount_idr, status").limit(500).then((r: any) => r, () => ({ data: [] })),
      sb.from("nata_members").select("id", { count: "exact", head: true }),
      sb.from("nata_games").select("id", { count: "exact", head: true }).eq("is_active", true),
      sb.from("nata_audit_logs").select("id, admin_email, action, entity_type, created_at").order("created_at", { ascending: false }).limit(8),
      sb.from("nata_email_config").select("enabled, smtp_host, smtp_user").eq("singleton", true).maybeSingle().then((r: any) => r, () => ({ data: null })),
      sb.from("nata_reconcile_runs").select("created_at, summary").order("created_at", { ascending: false }).limit(1).then((r: any) => r, () => ({ data: [] })),
      loadNataBrandSettingsServer(),
      digi.loadNataResolvedCatalog().catch(() => ({
        items: [],
        depositIdr: null,
        depositBlocked: false,
        serviceActive: false,
        sourceMode: "shared_ebrystore" as const,
      })),
      digi.loadNataDigiflazzConfig(),
      qris.loadNataQrisConfig(),
      wa.loadNataWhatsAppStatus().catch(() => ({ health: { ok: false, configured: false, statusText: "Belum aktif" }, config: { enabled: false }, session: null })),
    ]);

    const orders = (ordersRes.data ?? []) as any[];
    const refunds = (refundsRes.data ?? []) as any[];
    const skus = (digiState.items ?? []) as any[];

    let revenue = 0;
    let profit = 0;
    let paidOrders = 0;
    let failedOrReview = 0;
    let pendingOrders = 0;
    let refundedTotal = 0;
    let pendingRefundsCount = 0;

    const guestSet = new Set<string>();
    const dailyMap = new Map<string, { date: string; revenue: number; profit: number; count: number }>();
    const gameMap = new Map<string, { slug: string; name: string; count: number; revenue: number; profit: number }>();

    for (let i = data.days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      dailyMap.set(d, { date: d, revenue: 0, profit: 0, count: 0 });
    }

    for (const o of orders) {
      if (o.guest_whatsapp) guestSet.add(String(o.guest_whatsapp));
      if (o.fulfillment_status === "failed" || o.fulfillment_status === "review") failedOrReview++;
      if (o.fulfillment_status === "pending" || o.fulfillment_status === "dispatching") pendingOrders++;
      if (o.payment_status === "paid") {
        paidOrders++;
        const rev = Number(o.payable_amount_idr ?? 0);
        const prof = Number(o.profit_idr ?? 0);
        revenue += rev;
        profit += prof;
        const dayKey = String(o.created_at ?? "").slice(0, 10);
        const bucket = dailyMap.get(dayKey);
        if (bucket) {
          bucket.revenue += rev;
          bucket.profit += prof;
          bucket.count += 1;
        }
        const gKey = String(o.game_slug || "other");
        const prev = gameMap.get(gKey) ?? { slug: gKey, name: String(o.game_name || gKey), count: 0, revenue: 0, profit: 0 };
        prev.count += 1;
        prev.revenue += rev;
        prev.profit += prof;
        gameMap.set(gKey, prev);
      }
    }

    for (const r of refunds) {
      if (r.status === "completed") refundedTotal += Number(r.amount_idr ?? 0);
      if (r.status === "requested" || r.status === "approved") pendingRefundsCount++;
    }

    const gangguanSkuCount = skus.filter(
      (s) =>
        s.availability === "unavailable" ||
        s.availability === "cutoff" ||
        isWithinDigiflazzCutOff(String(s.start_cut_off ?? ""), String(s.end_cut_off ?? "")),
    ).length;

    const qrisReady = qris.isNataQrisReady(qrisCfg);
    const qrisTokenBad = qrisReady && qrisCfg?.lastTokenValid === false;
    const smtpReady = Boolean(emailCfgRes?.data?.enabled && emailCfgRes?.data?.smtp_host && emailCfgRes?.data?.smtp_user);
    const waReady = Boolean(waHealth?.config?.enabled && waHealth?.session?.status === "ready");
    const lastReconcile = Array.isArray(reconcileRes?.data) && reconcileRes.data[0] ? reconcileRes.data[0] : null;

    const checklist = [
      {
        id: "brand",
        label: "Lengkapi Identitas Brand & Nomor WA CS",
        done: Boolean(brand.brand_name && brand.whatsapp_cs),
        href: "/admin/pengaturan",
      },
      {
        id: "qris",
        label: "Aktifkan QRIS ShopeePay & Token Partner",
        done: qrisReady && !qrisTokenBad,
        href: "/admin/pembayaran",
      },
      {
        id: "digiflazz",
        label: "Pastikan Saldo Modal Digiflazz Aman",
        done: !digiState.depositBlocked && skus.length > 0,
        href: "/admin/digiflazz",
      },
      {
        id: "notif",
        label: "Aktifkan Email SMTP / WhatsApp Gateway Struk",
        done: smtpReady || waReady,
        href: "/admin/m/notifications",
      },
      {
        id: "order",
        label: "Selesaikan Transaksi Uji / Penjualan Pertama",
        done: paidOrders > 0,
        href: "/admin/pesanan",
      },
    ];

    return {
      unauthenticated: false as const,
      forbidden: false as const,
      canMonitor: admin.role==="owner"||admin.permissions?.all===true||admin.permissions?.orders===true,
      days: data.days,
      triage: {
        failedOrReview,
        pendingOrders,
        pendingRefundsCount,
        gangguanSkuCount,
        qrisTokenBad,
        depositBlocked: Boolean(digiState.depositBlocked),
      },
      ledger: {
        revenue,
        netRevenue: Math.max(0, revenue - refundedTotal),
        profit,
        refundedTotal,
        totalOrders: orders.length,
        paidOrders,
        conversionRate: orders.length > 0 ? Math.round((paidOrders / orders.length) * 100) : 0,
        avgOrder: paidOrders > 0 ? Math.round(revenue / paidOrders) : 0,
        daily: Array.from(dailyMap.values()),
      },
      topGames: Array.from(gameMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6),
      recentOrders: recentOrdersRes.data ?? [],
      checklist,
      serviceHealth: {
        qris: {
          ok: qrisReady && !qrisTokenBad,
          label: !qrisReady ? "Belum dikonfigurasi" : qrisTokenBad ? "Token Shopee kedaluwarsa" : "Aktif · Siap terima dana",
          href: "/admin/pembayaran",
        },
        digiflazz: {
          ok: !digiState.depositBlocked,
          label: digiState.depositIdr != null
            ? `Deposit Rp${Number(digiState.depositIdr).toLocaleString("id-ID")}`
            : "Saldo belum dicek",
          href: "/admin/digiflazz",
        },
        smtp: {
          ok: smtpReady,
          label: smtpReady ? `Aktif (${emailCfgRes.data.smtp_host})` : "Belum diaktifkan",
          href: "/admin/m/notifications",
        },
        whatsapp: {
          ok: waReady,
          label: waReady ? "Sesi OpenWA terhubung" : waHealth?.health?.configured ? "Menunggu scan QR / pairing" : "Belum dikonfigurasi",
          href: "/admin/m/notifications",
        },
        reconcile: {
          ok: true,
          label: lastReconcile?.created_at
            ? `Terakhir ${new Date(lastReconcile.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`
            : "Cron otomatis aktif (:37)",
          href: "/admin/m/reconcile-monitor",
        },
      },
      counts: {
        activeGames: Number(gamesCountRes.count ?? 0),
        activeSkus: skus.length,
        customProfitSkus: Object.keys(dfzCfg.profitStore.skuRules).length,
        customBrandRules: Object.keys(dfzCfg.profitStore.brandRules).length,
        registeredMembers: Number(membersCountRes.count ?? 0),
        uniqueGuests: guestSet.size,
      },
      depositIdr: digiState.depositIdr,
      depositSourceMode: digiState.sourceMode,
      recentAudits: auditRes.data ?? [],
    };
  });

/* -------------------------------------------------------------------------- */
/* 2. HALAMAN PENGGUNA 5-SEGMENTASI (MODUL #31)                               */
/* -------------------------------------------------------------------------- */

export const listNataAdminUsers = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        segment: z.enum(["all", "active", "buyers", "guest", "registered"]).default("all"),
        search: z.string().trim().max(80).default(""),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataPermission("community");
    } catch (err) {
      return {
        ok: false as const,
        forbidden: true as const,
        error: err instanceof auth.NataForbiddenError ? err.message : "Sesi admin diperlukan.",
        counts: { all: 0, active: 0, buyers: 0, guest: 0, registered: 0 },
        totalMemberBalanceIdr: 0,
        users: [] as Array<{
          key: string;
          memberId: string | null;
          type: "registered" | "guest";
          displayName: string;
          whatsapp: string;
          email: string;
          points: number;
          balanceIdr: number;
          isActive: boolean;
          orderCount: number;
          paidCount: number;
          totalSpent: number;
          lastActivityAt: string;
          joinedAt: string;
        }>,
      };
    }
    const sb = supabaseAdmin as any;

    let membersRes = await sb
      .from("nata_members")
      .select("id, whatsapp, email, display_name, points, balance_idr, is_active, last_login_at, created_at")
      .order("created_at", { ascending: false })
      .limit(500);

    if (membersRes.error && /balance_idr/i.test(String(membersRes.error.message ?? ""))) {
      membersRes = await sb
        .from("nata_members")
        .select("id, whatsapp, email, display_name, points, is_active, last_login_at, created_at")
        .order("created_at", { ascending: false })
        .limit(500);
    }

    const ordersRes = await sb
      .from("nata_orders")
      .select("guest_whatsapp, guest_email, payable_amount_idr, payment_status, created_at")
      .order("created_at", { ascending: false })
      .limit(3000);

    const members = (membersRes.data ?? []) as any[];
    const orders = (ordersRes.data ?? []) as any[];

    const orderStatsByWa = new Map<
      string,
      { orderCount: number; paidCount: number; totalSpent: number; lastOrderAt: string; email: string | null }
    >();

    for (const o of orders) {
      const wa = String(o.guest_whatsapp || "").trim();
      if (!wa) continue;
      const cur = orderStatsByWa.get(wa) ?? {
        orderCount: 0,
        paidCount: 0,
        totalSpent: 0,
        lastOrderAt: String(o.created_at),
        email: o.guest_email ?? null,
      };
      cur.orderCount += 1;
      if (o.payment_status === "paid") {
        cur.paidCount += 1;
        cur.totalSpent += Number(o.payable_amount_idr ?? 0);
      }
      if (!cur.email && o.guest_email) cur.email = String(o.guest_email);
      orderStatsByWa.set(wa, cur);
    }

    const memberWaSet = new Set<string>();
    const combined: Array<{
      key: string;
      memberId: string | null;
      type: "registered" | "guest";
      displayName: string;
      whatsapp: string;
      email: string;
      points: number;
      balanceIdr: number;
      isActive: boolean;
      orderCount: number;
      paidCount: number;
      totalSpent: number;
      lastActivityAt: string;
      joinedAt: string;
    }> = [];

    for (const m of members) {
      const wa = String(m.whatsapp || "").trim();
      if (wa) memberWaSet.add(wa);
      const st = orderStatsByWa.get(wa);
      combined.push({
        key: `member:${m.id}`,
        memberId: String(m.id),
        type: "registered",
        displayName: String(m.display_name || "Member"),
        whatsapp: wa,
        email: String(m.email || st?.email || ""),
        points: Number(m.points ?? 0),
        balanceIdr: Math.max(0, Number(m.balance_idr ?? 0)),
        isActive: Boolean(m.is_active),
        orderCount: st?.orderCount ?? 0,
        paidCount: st?.paidCount ?? 0,
        totalSpent: st?.totalSpent ?? 0,
        lastActivityAt: String(st?.lastOrderAt || m.last_login_at || m.created_at),
        joinedAt: String(m.created_at),
      });
    }

    for (const [wa, st] of orderStatsByWa.entries()) {
      if (memberWaSet.has(wa)) continue;
      combined.push({
        key: `guest:${wa}`,
        memberId: null,
        type: "guest",
        displayName: `Tamu (${wa.slice(-4)})`,
        whatsapp: wa,
        email: st.email ?? "",
        points: 0,
        balanceIdr: 0,
        isActive: true,
        orderCount: st.orderCount,
        paidCount: st.paidCount,
        totalSpent: st.totalSpent,
        lastActivityAt: st.lastOrderAt,
        joinedAt: st.lastOrderAt,
      });
    }

    const counts = {
      all: combined.length,
      active: combined.filter((u) => u.isActive && (u.orderCount > 0 || u.type === "registered")).length,
      buyers: combined.filter((u) => u.paidCount > 0).length,
      guest: combined.filter((u) => u.type === "guest").length,
      registered: combined.filter((u) => u.type === "registered").length,
    };

    const q = sanitizePostgrestQuery(data.search).toLowerCase();
    const filtered = combined
      .filter((u) => {
        if (data.segment === "active" && !(u.isActive && (u.orderCount > 0 || u.type === "registered"))) return false;
        if (data.segment === "buyers" && u.paidCount === 0) return false;
        if (data.segment === "guest" && u.type !== "guest") return false;
        if (data.segment === "registered" && u.type !== "registered") return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.whatsapp.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.totalSpent - a.totalSpent || b.lastActivityAt.localeCompare(a.lastActivityAt));

    const totalMemberBalanceIdr = combined.reduce((sum, u) => sum + u.balanceIdr, 0);

    return { ok: true as const, counts, totalMemberBalanceIdr, users: filtered.slice(0, 200) };
  });

export const manageNataMemberAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        memberId: z.string().uuid(),
        action: z.enum(["toggle_active", "adjust_points"]),
        isActive: z.boolean().optional(),
        pointsDelta: z.number().int().min(-1_000_000).max(1_000_000).optional(),
        reason: z.string().trim().min(3).max(200),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    const sb = supabaseAdmin as any;

    const { data: mem } = await sb.from("nata_members").select("id, points, is_active, whatsapp").eq("id", data.memberId).maybeSingle();
    if (!mem) return { ok: false as const, error: "Akun member tidak ditemukan." };

    if (data.action === "toggle_active") {
      const next = Boolean(data.isActive);
      await sb.from("nata_members").update({ is_active: next, updated_at: new Date().toISOString() }).eq("id", data.memberId);
      await auth.writeNataAuditLog({
        admin,
        action: next ? "nata.member.activate" : "nata.member.suspend",
        entityType: "nata_members",
        entityId: data.memberId,
        afterData: { is_active: next, reason: data.reason },
      });
      return { ok: true as const, message: next ? "Member diaktifkan kembali." : "Member dinonaktifkan." };
    }

    const delta = Number(data.pointsDelta ?? 0);
    const nextPoints = Number(mem.points ?? 0) + delta;
    if (nextPoints < 0) {
      return { ok: false as const, error: "Saldo poin tidak boleh menjadi negatif." };
    }
    await sb.from("nata_members").update({ points: nextPoints, updated_at: new Date().toISOString() }).eq("id", data.memberId);
    await auth.writeNataAuditLog({
      admin,
      action: "nata.member.adjust_points",
      entityType: "nata_members",
      entityId: data.memberId,
      beforeData: { points: mem.points },
      afterData: { points: nextPoints, delta, reason: data.reason },
    });
    return { ok: true as const, message: `Saldo poin diperbarui menjadi ${nextPoints.toLocaleString("id-ID")} poin.` };
  });

/** Penyesuaian Saldo Dompet Member oleh Admin NataGamestore (Atomik FOR UPDATE + Ledger + Audit Log). */
export const adjustNataMemberBalanceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        memberId: z.string().uuid(),
        deltaIdr: z
          .number()
          .int()
          .refine((n) => n !== 0 && Math.abs(n) <= 100_000_000, "Nominal tidak valid."),
        reason: z.string().trim().min(3, "Alasan penyesuaian minimal 3 karakter.").max(240),
        idempotencyKey: z.string().trim().min(8).max(80),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("finance");
    const sb = supabaseAdmin as any;

    const { data: rpcRes, error } = await sb.rpc("nata_admin_adjust_member_balance", {
      _member_id: data.memberId,
      _delta_idr: data.deltaIdr,
      _reason: data.reason,
      _admin_id: admin.id,
      _idempotency_key: data.idempotencyKey,
    });

    if (error || !rpcRes) {
      return {
        ok: false as const,
        error: "Gagal mengubah saldo member. Pastikan migrasi dompet member sudah diterapkan.",
      };
    }
    if (!rpcRes.ok) {
      return { ok: false as const, error: String(rpcRes.error || "Penyesuaian saldo ditolak.") };
    }

    if (!rpcRes.reused) {
      await auth.writeNataAuditLog({
        admin,
        action: data.deltaIdr > 0 ? "nata.member.balance_credit" : "nata.member.balance_debit",
        entityType: "nata_members",
        entityId: data.memberId,
        beforeData: { balance_idr: rpcRes.balance_before_idr },
        afterData: {
          balance_idr: rpcRes.balance_after_idr,
          delta_idr: data.deltaIdr,
          reason: data.reason,
        },
      });
    }

    const nextBal = Number(rpcRes.balance_after_idr ?? 0);
    return {
      ok: true as const,
      balanceAfterIdr: nextBal,
      message: `Saldo member diperbarui menjadi Rp${nextBal.toLocaleString("id-ID")}.`,
    };
  });

/** Riwayat mutasi ledger & top-up QRIS dompet member untuk panel Admin NataGamestore. */
export const listNataMemberWalletActivityFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        memberId: z.string().uuid().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataPermission("community");
    } catch {
      return {
        ok: false as const,
        forbidden: true as const,
        ledger: [] as Array<{
          id: string;
          member_id: string;
          entry_type: string;
          amount_idr: number;
          balance_before_idr: number;
          balance_after_idr: number;
          note: string;
          created_at: string;
        }>,
        topups: [] as Array<{
          id: string;
          member_id: string;
          topup_number: string;
          base_amount_idr: number;
          unique_code: number;
          payable_amount_idr: number;
          status: string;
          paid_at: string | null;
          created_at: string;
        }>,
      };
    }
    const sb = supabaseAdmin as any;

    let ledgerQ = sb
      .from("nata_member_wallet_ledger")
      .select("id, member_id, entry_type, amount_idr, balance_before_idr, balance_after_idr, note, created_at")
      .order("created_at", { ascending: false })
      .limit(30);
    let topupsQ = sb
      .from("nata_member_topups")
      .select("id, member_id, topup_number, base_amount_idr, unique_code, payable_amount_idr, status, paid_at, created_at")
      .order("created_at", { ascending: false })
      .limit(20);

    if (data.memberId) {
      ledgerQ = ledgerQ.eq("member_id", data.memberId);
      topupsQ = topupsQ.eq("member_id", data.memberId);
    }

    const [ledgerRes, topupsRes] = await Promise.all([
      ledgerQ.then((r: any) => r, () => ({ data: [] })),
      topupsQ.then((r: any) => r, () => ({ data: [] })),
    ]);

    const ledger: Array<{
      id: string;
      member_id: string;
      entry_type: string;
      amount_idr: number;
      balance_before_idr: number;
      balance_after_idr: number;
      note: string;
      created_at: string;
    }> = (ledgerRes?.data ?? []).map((row: any) => ({
      id: String(row.id),
      member_id: String(row.member_id),
      entry_type: String(row.entry_type),
      amount_idr: Number(row.amount_idr ?? 0),
      balance_before_idr: Number(row.balance_before_idr ?? 0),
      balance_after_idr: Number(row.balance_after_idr ?? 0),
      note: String(row.note ?? ""),
      created_at: String(row.created_at),
    }));

    const topups: Array<{
      id: string;
      member_id: string;
      topup_number: string;
      base_amount_idr: number;
      unique_code: number;
      payable_amount_idr: number;
      status: string;
      paid_at: string | null;
      created_at: string;
    }> = (topupsRes?.data ?? []).map((row: any) => ({
      id: String(row.id),
      member_id: String(row.member_id),
      topup_number: String(row.topup_number),
      base_amount_idr: Number(row.base_amount_idr ?? 0),
      unique_code: Number(row.unique_code ?? 0),
      payable_amount_idr: Number(row.payable_amount_idr ?? 0),
      status: String(row.status),
      paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
      created_at: String(row.created_at),
    }));

    return {
      ok: true as const,
      ledger,
      topups,
    };
  });

/* -------------------------------------------------------------------------- */
/* 3. DOMAIN 1 — ANTREAN GAGAL, REFUND, SN, BLACKLIST, REKONSILIASI (#3–#7)   */
/* -------------------------------------------------------------------------- */

export const getNataOrderQueue = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("orders");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pesanan diperlukan.",
      items: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const { data } = await sb
    .from("nata_orders")
    .select(
      "id, invoice_number, game_name, product_name, buyer_sku_code, target_combined, guest_whatsapp, payable_amount_idr, payment_status, fulfillment_status, provider_rc, provider_message, provider_sn, created_at, updated_at",
    )
    .in("fulfillment_status", ["failed", "review", "pending", "dispatching"])
    .order("updated_at", { ascending: false })
    .limit(100);
  return { ok: true as const, forbidden: false as const, items: data ?? [] };
});

export const listNataRefunds = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  let admin;
  try {
    admin = await auth.requireNataPermission("orders");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pesanan diperlukan.",
      currentRole: "operator" as const,
      migrationPending: false,
      items: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const { data, error } = await sb.from("nata_refunds").select("*").order("created_at", { ascending: false }).limit(100);
  if (error && isMissingRelationError(error)) {
    return { ok: true as const, forbidden: false as const, currentRole: admin.role, migrationPending: true, items: [] };
  }
  return { ok: true as const, forbidden: false as const, currentRole: admin.role, migrationPending: false, items: data ?? [] };
});

export const createNataRefund = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        invoiceNumber: z.string().trim().min(4).max(60),
        amountIdr: z.number().int().min(1).max(100_000_000),
        method: z.enum(["transfer_bank", "ewallet", "qris_manual", "poin_member"]),
        destination: z.string().trim().min(3).max(120),
        reason: z.string().trim().min(3).max(400),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("orders");
    const sb = supabaseAdmin as any;

    const { data: ord } = await sb
      .from("nata_orders")
      .select("id, invoice_number")
      .eq("invoice_number", data.invoiceNumber.toUpperCase())
      .maybeSingle();
    if (!ord) return { ok: false as const, error: "Nomor invoice tidak ditemukan." };

    const { data: rpcRes, error } = await sb.rpc("nata_create_refund_atomic", {
      p_order_id: ord.id,
      p_amount_idr: data.amountIdr,
      p_method: data.method,
      p_destination: maskSensitiveValue(data.destination, 4),
      p_reason: data.reason,
      p_admin_id: admin.id,
    });
    if (error) {
      return { ok: false as const, error: isMissingRelationError(error) ? "Jalankan migrasi DB 20261220180000 terlebih dahulu." : "Gagal membuat refund." };
    }
    const row = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    if (!row?.ok) {
      const map: Record<string, string> = {
        ORDER_NOT_PAID: "Ditolak: pesanan ini belum berstatus lunas (anti refund tanpa bayar).",
        EXCEEDS_PAID_AMOUNT: "Ditolak: total refund melebihi nominal yang dibayar pembeli (anti over-refund).",
        INVALID_AMOUNT: "Nominal refund tidak valid.",
      };
      return { ok: false as const, error: map[String(row?.reason_code)] || "Permintaan refund ditolak server." };
    }
    await auth.writeNataAuditLog({
      admin,
      action: "nata.refund.create",
      entityType: "nata_refunds",
      entityId: String(row.refund_id),
      afterData: { invoice: ord.invoice_number, amountIdr: data.amountIdr, method: data.method },
    });
    return { ok: true as const, message: "Pengajuan refund tercatat aman (terverifikasi terhadap total bayar)." };
  });

export const updateNataRefundStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        refundId: z.string().uuid(),
        status: z.enum(["approved", "completed", "rejected"]),
        proofReference: z.string().trim().max(160).default(""),
        adminNote: z.string().trim().max(300).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;
    const { data: refRow } = await sb.from("nata_refunds").select("id, order_id, status").eq("id", data.refundId).maybeSingle();
    if (!refRow) return { ok: false as const, error: "Data refund tidak ditemukan." };

    const { data: changed } = await sb
      .from("nata_refunds")
      .update({
        status: data.status,
        proof_reference: data.proofReference,
        admin_note: data.adminNote,
        resolved_by_admin_id: admin.id,
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.refundId)
      .eq("status", refRow.status)
      .select("id").maybeSingle();
    if (!changed) return { ok: false as const, error: "Status berubah atau refund telah selesai. Muat ulang daftar." };

    if (data.status === "completed") {
      await sb
        .from("nata_orders")
        .update({ fulfillment_status: "refunded", updated_at: new Date().toISOString() })
        .eq("id", refRow.order_id);
    }

    await auth.writeNataAuditLog({
      admin,
      action: `nata.refund.${data.status}`,
      entityType: "nata_refunds",
      entityId: data.refundId,
      afterData: { status: data.status, proofReference: data.proofReference },
    });
    return { ok: true as const, message: `Status refund diubah ke ${data.status}.` };
  });

export const searchNataSnReceipts = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ query: z.string().trim().max(80).default("") }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataPermission("orders");
    } catch (err) {
      return {
        ok: false as const,
        forbidden: true as const,
        error: err instanceof auth.NataForbiddenError ? err.message : "Izin pesanan diperlukan.",
        items: [] as any[],
      };
    }
    const sb = supabaseAdmin as any;
    const safeQ = sanitizePostgrestQuery(data.query);
    let q = sb
      .from("nata_orders")
      .select(
        "id, invoice_number, game_name, product_name, target_combined, guest_whatsapp, payable_amount_idr, provider_sn, completed_at, created_at, fulfillment_status",
      )
      .eq("fulfillment_status", "succeeded")
      .order("completed_at", { ascending: false })
      .limit(60);
    if (safeQ) {
      q = q.or(
        `invoice_number.ilike.%${safeQ}%,guest_whatsapp.ilike.%${safeQ}%,provider_sn.ilike.%${safeQ}%,target_combined.ilike.%${safeQ}%`,
      );
    }
    const { data: rows } = await q;
    return { ok: true as const, forbidden: false as const, items: rows ?? [] };
  });

export const listNataTargetRules = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("security");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin keamanan diperlukan.",
      migrationPending: false,
      items: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const { data, error } = await sb.from("nata_target_rules").select("*").order("created_at", { ascending: false }).limit(150);
  if (error && isMissingRelationError(error)) return { ok: true as const, forbidden: false as const, migrationPending: true, items: [] };
  return { ok: true as const, forbidden: false as const, migrationPending: false, items: data ?? [] };
});

export const upsertNataTargetRule = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        ruleType: z.enum(["blacklist", "whitelist"]),
        targetKind: z.enum(["user_id", "whatsapp", "ip"]),
        targetValue: z.string().trim().min(3).max(120),
        reason: z.string().trim().max(300).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("security");
    const sb = supabaseAdmin as any;
    const { error } = await sb.from("nata_target_rules").upsert(
      {
        rule_type: data.ruleType,
        target_kind: data.targetKind,
        target_value: data.targetValue,
        reason: data.reason,
        is_active: true,
        created_by_admin_id: admin.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "rule_type,target_kind,target_value" },
    );
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menyimpan aturan." };
    await auth.writeNataAuditLog({
      admin,
      action: "nata.target_rule.upsert",
      entityType: "nata_target_rules",
      afterData: data,
    });
    return { ok: true as const, message: "Aturan target tersimpan dan langsung aktif di checkout." };
  });

export const deleteNataTargetRule = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("security");
    await (supabaseAdmin as any).from("nata_target_rules").delete().eq("id", data.id);
    await auth.writeNataAuditLog({ admin, action: "nata.target_rule.delete", entityType: "nata_target_rules", entityId: data.id });
    return { ok: true as const };
  });

export const getNataReconcileMonitor = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("orders");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pesanan diperlukan.",
      migrationPending: false,
      runs: [] as any[],
      waitingPaymentCount: 0,
      pendingFulfillmentCount: 0,
    };
  }
  const sb = supabaseAdmin as any;
  const [runsRes, waitingRes, pendingRes] = await Promise.all([
    sb.from("nata_reconcile_runs").select("*").order("created_at", { ascending: false }).limit(25),
    sb.from("nata_orders").select("id", { count: "exact", head: true }).eq("payment_status", "waiting_payment"),
    sb.from("nata_orders").select("id", { count: "exact", head: true }).in("fulfillment_status", ["queued", "pending", "dispatching"]),
  ]);
  return {
    ok: true as const,
    forbidden: false as const,
    migrationPending: Boolean(runsRes.error && isMissingRelationError(runsRes.error)),
    runs: runsRes.data ?? [],
    waitingPaymentCount: Number(waitingRes.count ?? 0),
    pendingFulfillmentCount: Number(pendingRes.count ?? 0),
  };
});

export const triggerNataManualReconcile = createServerFn({ method: "POST" }).handler(async () => {
  const [{ supabaseAdmin }, auth, digi, qris] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./digiflazz.server"),
    import("./qris.server"),
  ]);
  const admin = await auth.requireNataPermission("orders");
  const sb = supabaseAdmin as any;
  const started = Date.now();
  const sinceIso = new Date(Date.now() - 4 * 3600_000).toISOString();
  const stuckBeforeIso = new Date(Date.now() - 2 * 60_000).toISOString();

  const [{ data: waitingOrders }, { data: pendingTopups }, { data: stuckRows }, { data: pendingOrders }] =
    await Promise.all([
      sb
        .from("nata_orders")
        .select("id, qr_reservation_id, payable_amount_idr, created_at, expired_at")
        .eq("payment_status", "waiting_payment")
        .gte("created_at", sinceIso)
        .order("updated_at", { ascending: true })
        .limit(8),
      sb
        .from("nata_member_topups")
        .select("id, payable_amount_idr, created_at, expires_at")
        .eq("status", "pending")
        .gte("created_at", sinceIso)
        .limit(6)
        .then((r: any) => r, () => ({ data: [] })),
      sb
        .from("nata_orders")
        .select("id, digiflazz_ref_id")
        .eq("payment_status", "paid")
        .eq("fulfillment_status", "dispatching")
        .lt("updated_at", stuckBeforeIso)
        .limit(5),
      sb
        .from("nata_orders")
        .select("id, fulfillment_status")
        .eq("payment_status", "paid")
        .in("fulfillment_status", ["pending", "queued"])
        .limit(15),
    ]);

  let checkedQris = 0;
  let matchedQris = 0;
  let completed = 0;
  let failed = 0;
  let recovered = 0;

  for (const row of stuckRows ?? []) {
    const nextStatus = row.digiflazz_ref_id ? "pending" : "queued";
    await sb
      .from("nata_orders")
      .update({ fulfillment_status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("fulfillment_status", "dispatching");
    recovered++;
    const p = await digi.pollNataPendingDigiflazzOrder(String(row.id), { bypassCooldown: true }).catch(() => null);
    if (p?.status === "succeeded") completed++;
    else if (p?.status === "failed") failed++;
  }

  for (const row of waitingOrders ?? []) {
    if (!row.qr_reservation_id) continue;
    checkedQris++;
    const res = await qris
      .checkAndSettleNataOrderQris({
        orderId: String(row.id),
        reservationId: String(row.qr_reservation_id),
        payableAmountIdr: Number(row.payable_amount_idr),
        createdAtIso: String(row.created_at),
        bypassCooldown: true,
      })
      .catch(() => ({ checked: false, paid: false }));
    if (res.paid) {
      matchedQris++;
      const disp = await digi.dispatchNataOrderToDigiflazz(String(row.id)).catch(() => null);
      if (disp?.status === "succeeded") completed++;
      else if (disp?.status === "failed") failed++;
    } else if (Date.parse(String(row.expired_at)) <= Date.now()) {
      await sb
        .from("nata_orders")
        .update({ payment_status: "expired", updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("payment_status", "waiting_payment");
    }
  }

  for (const topup of pendingTopups ?? []) {
    checkedQris++;
    const res = await qris
      .checkAndSettleNataMemberTopupQris({
        topupId: String(topup.id),
        payableAmountIdr: Number(topup.payable_amount_idr),
        createdAtIso: String(topup.created_at),
        bypassCooldown: true,
      })
      .catch(() => ({ checked: false, paid: false }));
    if (res.paid) matchedQris++;
    else if (Date.parse(String(topup.expires_at)) <= Date.now()) {
      await sb
        .from("nata_member_topups")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("id", topup.id)
        .eq("status", "pending");
    }
  }

  for (const ord of pendingOrders ?? []) {
    if (ord.fulfillment_status === "queued") {
      const res = await digi.dispatchNataOrderToDigiflazz(String(ord.id)).catch(() => null);
      if (res?.status === "succeeded") completed++;
      else if (res?.status === "failed") failed++;
    } else {
      const p = await digi.pollNataPendingDigiflazzOrder(String(ord.id), { bypassCooldown: true }).catch(() => null);
      if (p?.status === "succeeded") completed++;
      else if (p?.status === "failed") failed++;
    }
  }

  const durationMs = Date.now() - started;
  const summary = `Cek ${checkedQris} QRIS (${matchedQris} lunas) · ${(pendingOrders ?? []).length + recovered} Digiflazz · ${completed} sukses · ${failed} gagal (${durationMs} ms)`;
  await sb
    .from("nata_reconcile_runs")
    .insert({
      trigger_source: "manual_admin",
      checked_qris: checkedQris,
      matched_qris: matchedQris,
      polled_digiflazz: (pendingOrders ?? []).length + recovered,
      completed_orders: completed,
      failed_orders: failed,
      duration_ms: durationMs,
      summary,
      actor_admin_id: admin.id,
    })
    .then(() => {}, () => {});

  return { ok: true as const, message: summary };
});

/** Kirim langsung struk SN ke WhatsApp pembeli via OpenWA dari Modul #5 (Cari Bukti SN). */
export const sendNataSnReceiptViaWa = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ orderId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, waSrv, { loadNataBrandSettingsServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./whatsapp.server"),
      import("./brand.server"),
    ]);
    const admin = await auth.requireNataPermission("orders");
    const sb = supabaseAdmin as any;
    const { data: ord } = await sb.from("nata_orders").select("*").eq("id", data.orderId).maybeSingle();
    if (!ord) return { ok: false as const, error: "Pesanan tidak ditemukan." };
    if (!ord.guest_whatsapp) return { ok: false as const, error: "Nomor WhatsApp pembeli tidak tersedia." };
    const brand = await loadNataBrandSettingsServer();
    const message = [
      `*Struk Resmi ${brand.brand_name}*`,
      `Invoice: ${ord.invoice_number}`,
      `Produk: ${ord.game_name} - ${ord.product_name}`,
      `Tujuan: ${ord.target_combined}`,
      `Total: Rp${Math.round(Number(ord.payable_amount_idr || 0)).toLocaleString("id-ID")}`,
      `SN / Token: ${ord.provider_sn || "-"}`,
      `Status: SUKSES`,
    ].join("\n");
    const res = await waSrv.sendNataWhatsAppMessage({
      phone: String(ord.guest_whatsapp),
      message,
      eventKey: "order_completed_resend",
      orderInvoice: String(ord.invoice_number),
    });
    if (res.ok) {
      await auth.writeNataAuditLog({
        admin,
        action: "nata.sn.resend_wa",
        entityType: "nata_orders",
        entityId: String(ord.id),
      });
      return { ok: true as const, message: "Struk resmi berhasil dikirim ke WhatsApp pembeli." };
    }
    return { ok: false as const, error: res.error || "Gagal mengirim WhatsApp." };
  });

/* -------------------------------------------------------------------------- */
/* 4. DOMAIN 2 — KESEHATAN SKU, CUT-OFF WIB & RIWAYAT MODAL (#11 & #14)       */
/* -------------------------------------------------------------------------- */

export const getNataCatalogHealthAndCost = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, digi] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./digiflazz.server"),
  ]);
  try {
    await auth.requireNataPermission("catalog");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin katalog diperlukan.",
      sourceMode: "shared_ebrystore" as const,
      skus: [] as any[],
      brandRules: {} as Record<string, any>,
      defaultMargin: {
        mode: "percent" as const,
        value: 4,
        roundTo: 100 as const,
        minProfitIdr: 0,
      },
      summary: { total: 0, ready: 0, cutoff: 0, gangguan: 0, lowMargin: 0, customProfit: 0, inactive: 0 },
      costHistory: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;

  const [cat, dfzCfg, costHistRes] = await Promise.all([
    digi.loadNataResolvedCatalog({ includeInactive: true }),
    digi.loadNataDigiflazzConfig(),
    sb.from("nata_cost_history").select("*").order("recorded_at", { ascending: false }).limit(80),
  ]);

  const skus = (cat.items ?? []).map((s: any) => {
    const cutoff = isWithinDigiflazzCutOff(String(s.start_cut_off ?? ""), String(s.end_cut_off ?? ""));
    const baseRef = s.cost_known && Number(s.cost_idr ?? 0) > 0
      ? Number(s.cost_idr)
      : Number(s.base_catalog_price_idr ?? 0);
    const estProfit = Number(s.selling_price_idr ?? 0) - baseRef;
    let health: "ready" | "cutoff" | "buyer_off" | "seller_off" | "low_margin" = "ready";
    if (s.availability === "outage" || s.availability === "unavailable") health = "seller_off";
    else if (cutoff || s.availability === "cutoff") health = "cutoff";
    else if (
      (s.cost_known && estProfit <= 0) ||
      (dfzCfg.minProfitIdr > 0 && estProfit < dfzCfg.minProfitIdr && s.profit_source !== "global_default") ||
      estProfit < 0
    ) {
      health = "low_margin";
    }
    return { ...s, health, isCutoffNow: cutoff };
  });

  return {
    ok: true as const,
    forbidden: false as const,
    sourceMode: cat.sourceMode,
    skus,
    brandRules: dfzCfg.profitStore.brandRules,
    defaultMargin: {
      mode: dfzCfg.defaultMarginMode,
      value: dfzCfg.defaultMarginValue,
      roundTo: dfzCfg.defaultRoundTo,
      minProfitIdr: dfzCfg.minProfitIdr,
    },
    summary: {
      total: skus.length,
      ready: skus.filter((s: any) => s.active && s.health === "ready").length,
      cutoff: skus.filter((s: any) => s.health === "cutoff").length,
      gangguan: skus.filter((s: any) => s.health === "seller_off" || s.health === "buyer_off").length,
      lowMargin: skus.filter((s: any) => s.health === "low_margin").length,
      customProfit: skus.filter(
        (s: any) => s.profit_source === "sku_custom" || s.profit_source === "brand_custom" || s.profit_source === "override_legacy",
      ).length,
      inactive: skus.filter((s: any) => s.active === false).length,
    },
    costHistory: costHistRes.data ?? [],
  };
});

/* -------------------------------------------------------------------------- */
/* 5. DOMAIN 3 — KEUANGAN, QRIS POOL, P&L, REKONSILIASI, FEE TIERS (#15–#20)  */
/* -------------------------------------------------------------------------- */

export const getNataFinanceSuite = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30) }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    try {
      await auth.requireNataPermission("finance");
    } catch (err) {
      return {
        ok: false as const,
        forbidden: true as const,
        error: err instanceof auth.NataForbiddenError ? err.message : "Izin keuangan diperlukan.",
        days: data.days,
        reconcile: {
          qrisInflow: 0,
          totalUniqueCodes: 0,
          totalAdminFees: 0,
          totalDigiflazzCost: 0,
          totalRefunded: 0,
          netCashMargin: 0,
          recordedProfit: 0,
        },
        daily: [] as Array<{ date: string; revenue: number; profit: number; count: number }>,
        byGame: [] as Array<{ game: string; orders: number; revenue: number; cost: number; profit: number }>,
        qrisReservations: [] as any[],
        feeTiers: [] as any[],
        paidOrdersSample: [] as any[],
        refundsSample: [] as any[],
      };
    }
    const sb = supabaseAdmin as any;
    const sinceIso = new Date(Date.now() - data.days * 86_400_000).toISOString();

    const [ordersRes, qrisRes, refundsRes, tiersRes] = await Promise.all([
      sb
        .from("nata_orders")
        .select(
          "id, invoice_number, game_slug, game_name, product_name, base_price_idr, discount_idr, admin_fee_idr, unique_code, payable_amount_idr, actual_cost_idr, profit_idr, payment_status, fulfillment_status, created_at",
        )
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(3000),
      sb.from("nata_qris_reservations").select("*").order("created_at", { ascending: false }).limit(80),
      sb
        .from("nata_refunds")
        .select("id, order_id, amount_idr, method, destination, reason, status, proof_reference, created_at")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(300)
        .then((r: any) => r, () => ({ data: [] })),
      sb.from("nata_fee_tiers").select("*").order("min_amount_idr", { ascending: true }).then((r: any) => r, () => ({ data: [] })),
    ]);

    const orders = (ordersRes.data ?? []) as any[];
    const refunds = (refundsRes.data ?? []) as any[];
    let qrisInflow = 0;
    let totalUniqueCodes = 0;
    let totalAdminFees = 0;
    let totalDigiflazzCost = 0;
    let totalProfit = 0;
    let totalRefunded = 0;
    const byGame = new Map<string, { game: string; orders: number; revenue: number; cost: number; profit: number }>();
    const dailyMap = new Map<string, { date: string; revenue: number; profit: number; count: number }>();
    for (let i = data.days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      dailyMap.set(d, { date: d, revenue: 0, profit: 0, count: 0 });
    }

    for (const o of orders) {
      if (o.payment_status !== "paid") continue;
      const payable = Number(o.payable_amount_idr ?? 0);
      const cost = Number(o.actual_cost_idr ?? 0);
      const prof = Number(o.profit_idr ?? 0);
      qrisInflow += payable;
      totalUniqueCodes += Number(o.unique_code ?? 0);
      totalAdminFees += Number(o.admin_fee_idr ?? 0);
      totalDigiflazzCost += cost;
      totalProfit += prof;
      const dayKey = String(o.created_at ?? "").slice(0, 10);
      const bucket = dailyMap.get(dayKey);
      if (bucket) {
        bucket.revenue += payable;
        bucket.profit += prof;
        bucket.count += 1;
      }
      const g = String(o.game_name || o.game_slug || "Lainnya");
      const cur = byGame.get(g) ?? { game: g, orders: 0, revenue: 0, cost: 0, profit: 0 };
      cur.orders += 1;
      cur.revenue += payable;
      cur.cost += cost;
      cur.profit += prof;
      byGame.set(g, cur);
    }

    for (const r of refunds) {
      if (r.status === "completed") totalRefunded += Number(r.amount_idr ?? 0);
    }

    return {
      ok: true as const,
      forbidden: false as const,
      days: data.days,
      reconcile: {
        qrisInflow,
        totalUniqueCodes,
        totalAdminFees,
        totalDigiflazzCost,
        totalRefunded,
        netCashMargin: qrisInflow - totalDigiflazzCost - totalRefunded,
        recordedProfit: totalProfit,
      },
      daily: Array.from(dailyMap.values()),
      byGame: Array.from(byGame.values()).sort((a, b) => b.revenue - a.revenue),
      qrisReservations: qrisRes.data ?? [],
      feeTiers: tiersRes.data ?? [],
      paidOrdersSample: orders.filter((o) => o.payment_status === "paid").slice(0, 500),
      refundsSample: refunds,
    };
  });

export const upsertNataFeeTier = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        label: z.string().trim().min(2).max(80),
        minAmountIdr: z.number().int().min(0),
        maxAmountIdr: z.number().int().min(1),
        feeFlatIdr: z.number().int().min(0).max(100_000),
        feePercent: z.number().min(0).max(25),
        isActive: z.boolean().default(true),
      })
      .strict()
      .refine((v) => v.maxAmountIdr >= v.minAmountIdr, "Nominal maksimum harus >= minimum.")
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;
    const payload = {
      label: data.label,
      min_amount_idr: data.minAmountIdr,
      max_amount_idr: data.maxAmountIdr,
      fee_flat_idr: data.feeFlatIdr,
      fee_percent: data.feePercent,
      is_active: data.isActive,
      updated_at: new Date().toISOString(),
    };
    const { error } = data.id
      ? await sb.from("nata_fee_tiers").update(payload).eq("id", data.id)
      : await sb.from("nata_fee_tiers").insert(payload);
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menyimpan tier biaya." };
    await auth.writeNataAuditLog({ admin, action: "nata.fee_tier.upsert", entityType: "nata_fee_tiers", afterData: payload });
    return { ok: true as const, message: "Aturan biaya admin berjenjang tersimpan." };
  });

export const deleteNataFeeTier = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    await (supabaseAdmin as any).from("nata_fee_tiers").delete().eq("id", data.id);
    await auth.writeNataAuditLog({ admin, action: "nata.fee_tier.delete", entityType: "nata_fee_tiers", entityId: data.id });
    return { ok: true as const };
  });

export const getNataCustomPaymentMethods = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, { decryptSecret }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("../crypto.server"),
  ]);
  try {
    await auth.requireNataAdmin("owner");
  } catch {
    return { ok: false as const, forbidden: true as const, methods: [] as NataCustomPaymentMethod[] };
  }
  const { data } = await (supabaseAdmin as any)
    .from("nata_payment_configs")
    .select("custom_payment_methods_enc")
    .eq("singleton", true)
    .maybeSingle();
  const raw = decryptSecret(data?.custom_payment_methods_enc);
  let methods: NataCustomPaymentMethod[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) methods = parsed;
    } catch {
      methods = [];
    }
  }
  return { ok: true as const, forbidden: false as const, methods };
});

export const saveNataCustomPaymentMethods = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        methods: z
          .array(
            z
              .object({
                id: z.string().trim().min(1).max(40),
                type: z.enum(["bank", "ewallet", "other"]),
                name: z.string().trim().min(2).max(60),
                account_number: z.string().trim().min(4).max(40),
                account_holder: z.string().trim().min(2).max(80),
                instruction: z.string().trim().max(240).default(""),
                is_active: z.boolean(),
              })
              .strict(),
          )
          .max(12),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, { encryptSecret }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("../crypto.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const enc = encryptSecret(JSON.stringify(data.methods));
    if (!enc) return { ok: false as const, error: "Kunci enkripsi server belum tersedia." };
    const { error } = await (supabaseAdmin as any)
      .from("nata_payment_configs")
      .update({ custom_payment_methods_enc: enc, updated_at: new Date().toISOString() })
      .eq("singleton", true);
    if (error) return { ok: false as const, error: "Gagal menyimpan metode pembayaran manual." };
    await auth.writeNataAuditLog({
      admin,
      action: "nata.payment.custom_methods_update",
      entityType: "nata_payment_configs",
      afterData: { count: data.methods.length },
    });
    return { ok: true as const, message: `${data.methods.length} metode pembayaran manual tersimpan terenkripsi.` };
  });

/* -------------------------------------------------------------------------- */
/* 6. DOMAIN 4 — DIGIFLAZZ ANTI-BONCOS, DEPOSIT LEDGER & SANDBOX (#21–#24)    */
/* -------------------------------------------------------------------------- */

export const getNataDigiflazzAntiBoncos = createServerFn({ method: "GET" }).handler(async () => {
  const [auth, dfz] = await Promise.all([import("./auth.server"), import("./digiflazz.server")]);
  try {
    await auth.requireNataPermission("digiflazz");
  } catch {
    return { ok: false as const, forbidden: true as const };
  }
  const cfg = await dfz.loadNataDigiflazzConfig();
  return {
    ok: true as const,
    forbidden: false as const,
    config: {
      minProfitIdr: cfg.minProfitIdr,
      maxAutoSkuCostIdr: cfg.maxAutoSkuCostIdr,
      enforceDepositGuard: cfg.enforceDepositGuard,
      depositAlertThresholdIdr: cfg.depositAlertThresholdIdr,
      depositCriticalFloorIdr: cfg.depositCriticalFloorIdr,
      enforcePriceSpikeGuard: cfg.enforcePriceSpikeGuard,
      priceSpikeThresholdPercent: cfg.priceSpikeThresholdPercent,
      costBufferPercent: cfg.costBufferPercent,
      enforceNonMultiGuard: cfg.enforceNonMultiGuard,
      autoSyncEnabled: cfg.autoSyncEnabled,
      autoRepriceOnSync: cfg.autoRepriceOnSync,
    },
  };
});

export const saveNataDigiflazzAntiBoncos = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        minProfitIdr: z.number().int().min(0).max(500_000),
        maxAutoSkuCostIdr: z.number().int().min(0).max(50_000_000),
        enforceDepositGuard: z.boolean(),
        depositAlertThresholdIdr: z.number().int().min(0),
        depositCriticalFloorIdr: z.number().int().min(0),
        enforcePriceSpikeGuard: z.boolean(),
        priceSpikeThresholdPercent: z.number().min(1).max(200),
        costBufferPercent: z.number().min(0).max(50),
        enforceNonMultiGuard: z.boolean(),
        autoSyncEnabled: z.boolean(),
        autoRepriceOnSync: z.boolean(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;
    const { error } = await sb
      .from("nata_digiflazz_config")
      .update({
        min_profit_idr: data.minProfitIdr,
        max_auto_sku_cost_idr: data.maxAutoSkuCostIdr,
        enforce_deposit_guard: data.enforceDepositGuard,
        deposit_alert_threshold_idr: data.depositAlertThresholdIdr,
        deposit_critical_floor_idr: data.depositCriticalFloorIdr,
        enforce_price_spike_guard: data.enforcePriceSpikeGuard,
        price_spike_threshold_percent: data.priceSpikeThresholdPercent,
        cost_buffer_percent: data.costBufferPercent,
        enforce_non_multi_guard: data.enforceNonMultiGuard,
        auto_sync_enabled: data.autoSyncEnabled,
        auto_reprice_on_sync: data.autoRepriceOnSync,
        updated_at: new Date().toISOString(),
      })
      .eq("singleton", true);
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Jalankan migrasi DB 20261220180000 terlebih dahulu." : "Gagal menyimpan pengaman anti-rugi." };
    await auth.writeNataAuditLog({ admin, action: "nata.digiflazz.anti_boncos_update", entityType: "nata_digiflazz_config", afterData: data });
    return { ok: true as const, message: "Pengaman Anti-Rugi & Deposit Guard berhasil disimpan." };
  });

export const listNataDepositLedger = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("digiflazz");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin Digiflazz diperlukan.",
      migrationPending: false,
      currentDeposit: null as number | null,
      dailyBurnRate: 0,
      estimatedDaysLeft: null as number | null,
      entries: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [entriesRes, cfgRes, cost7dRes] = await Promise.all([
    sb.from("nata_deposit_ledger").select("*").order("created_at", { ascending: false }).limit(60),
    sb.from("nata_digiflazz_config").select("last_deposit_idr, deposit_alert_threshold_idr, deposit_critical_floor_idr").eq("singleton", true).maybeSingle(),
    sb
      .from("nata_orders")
      .select("actual_cost_idr")
      .eq("payment_status", "paid")
      .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString()),
  ]);
  const totalCost7d = (cost7dRes.data ?? []).reduce((acc: number, r: any) => acc + Number(r.actual_cost_idr ?? 0), 0);
  const dailyBurnRate = Math.round(totalCost7d / 7);
  const currentDeposit = cfgRes.data?.last_deposit_idr != null ? Number(cfgRes.data.last_deposit_idr) : null;
  const estimatedDaysLeft =
    currentDeposit != null && dailyBurnRate > 0 ? Math.floor(currentDeposit / dailyBurnRate) : null;

  return {
    ok: true as const,
    forbidden: false as const,
    migrationPending: Boolean(entriesRes.error && isMissingRelationError(entriesRes.error)),
    currentDeposit,
    dailyBurnRate,
    estimatedDaysLeft,
    entries: entriesRes.data ?? [],
  };
});

export const addNataDepositLedgerEntry = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        entryType: z.enum(["topup_manual", "snapshot_api", "adjustment"]),
        amountIdr: z.number().int().min(-100_000_000).max(500_000_000),
        balanceAfterIdr: z.number().int().min(0).max(1_000_000_000),
        referenceNo: z.string().trim().max(120).default(""),
        note: z.string().trim().max(300).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;
    const { error } = await sb.from("nata_deposit_ledger").insert({
      entry_type: data.entryType,
      amount_idr: data.amountIdr,
      balance_after_idr: data.balanceAfterIdr,
      reference_no: data.referenceNo,
      note: data.note,
      created_by_admin_id: admin.id,
    });
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal mencatat buku besar." };
    await auth.writeNataAuditLog({ admin, action: "nata.deposit_ledger.add", entityType: "nata_deposit_ledger", afterData: data });
    return { ok: true as const, message: "Catatan saldo deposit Digiflazz berhasil ditambahkan." };
  });

export const listNataSupplierLogs = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("digiflazz");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin Digiflazz diperlukan.",
      migrationPending: false,
      logs: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const { data, error } = await sb.from("nata_supplier_logs").select("*").order("created_at", { ascending: false }).limit(80);
  return {
    ok: true as const,
    forbidden: false as const,
    migrationPending: Boolean(error && isMissingRelationError(error)),
    logs: data ?? [],
  };
});

export const runNataDigiflazzSandbox = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        preset: z.enum(["success", "fail", "pending_success", "pending_fail"]),
        skuCode: z.string().trim().min(1).max(60).default("xld10"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;
    const presetMap = {
      success: { customer: "087800001230", rc: "00", status: "Sukses", msg: "Transaksi Sandbox Berhasil (simulasi tanpa potong saldo)" },
      fail: { customer: "087800001232", rc: "02", status: "Gagal", msg: "Transaksi Sandbox Gagal Permanen (aman auto-refund)" },
      pending_success: { customer: "087800001233", rc: "03", status: "Pending", msg: "Transaksi Sandbox Pending -> simulasi webhook Sukses" },
      pending_fail: { customer: "087800001234", rc: "03", status: "Pending", msg: "Transaksi Sandbox Pending -> simulasi webhook Gagal" },
    }[data.preset];

    const refId = `SBX-NTG-${Date.now().toString(36).toUpperCase()}`;
    await sb
      .from("nata_supplier_logs")
      .insert({
        log_kind: "sandbox",
        ref_id: refId,
        buyer_sku_code: data.skuCode,
        customer_no_masked: `${presetMap.customer.slice(0, 4)}****${presetMap.customer.slice(-4)}`,
        provider_rc: presetMap.rc,
        provider_status: presetMap.status,
        provider_message: presetMap.msg,
        signature_valid: true,
        latency_ms: 42,
      })
      .then(() => {}, () => {});

    await auth.writeNataAuditLog({ admin, action: "nata.digiflazz.sandbox", entityType: "nata_supplier_logs", afterData: { refId, preset: data.preset } });
    return { ok: true as const, refId, ...presetMap };
  });
