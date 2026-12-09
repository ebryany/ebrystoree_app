import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Access } from "./authz.server";
import { enforceRateLimit } from "./rate-limit.server";
import { marketplaceOverviewSchema, marketplaceSellerSchema } from "./marketplace-report";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");

async function guard<T>(
  context: Ctx,
  permission: string,
  run: (access: Access) => Promise<T>,
): Promise<T | { forbidden: true; permission: string }> {
  const helpers = await authz();
  let access: Access;
  try {
    access = await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run(access);
}

function maskBankNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^0-9A-Za-z]/g, "");
  if (!digits) return null;
  return `****${digits.slice(-4)}`;
}

/** Pesan ramah untuk error RPC seller. */
function sellerError(message: string) {
  const clean = message.replace(/^.*?:\s*/, "").trim();
  const map: Record<string, string> = {
    FORBIDDEN: "Anda tidak punya izin untuk aksi ini.",
    NOT_FOUND: "Data tidak ditemukan.",
    INVALID_STATE: "Status saat ini tidak mengizinkan aksi ini.",
    REASON_REQUIRED: "Alasan minimal 5 karakter.",
    INVALID_DECISION: "Keputusan tidak valid.",
    UNAUTHENTICATED: "Sesi berakhir. Masuk ulang.",
    SELF_APPROVAL_FORBIDDEN: "Anda tidak dapat memoderasi toko atau produk milik sendiri.",
    STORE_INACTIVE: "Toko harus berstatus aktif sebelum aksi ini dapat diproses.",
    PRODUCT_DELETED: "Produk sudah dihapus sehingga tidak dapat dimoderasi.",
  };
  if (map[clean]) return map[clean];
  console.error("[admin-seller] RPC error:", message);
  return "Aksi gagal diproses. Muat ulang halaman lalu coba lagi.";
}

/* ---------------- Antrean & daftar seller ---------------- */

export type AdminStoreCounts = {
  all: number;
  pending: number;
  active: number;
  suspended: number;
  rejected: number;
};

/** Daftar toko untuk admin. `status='pending'` = antrean pengajuan. */
export const listStoresForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        status: z.enum(["all", "pending", "active", "suspended", "rejected"]).default("all"),
        search: z.string().trim().max(120).default(""),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const sb = (context as Ctx).supabase;
      const [listRes, statusRes] = await Promise.all([
        sb.rpc("admin_list_stores", {
          _status: data.status,
          _search: data.search || null,
        }),
        sb.from("stores").select("status"),
      ]);
      const counts: AdminStoreCounts = {
        all: 0,
        pending: 0,
        active: 0,
        suspended: 0,
        rejected: 0,
      };
      if (!statusRes.error && Array.isArray(statusRes.data)) {
        for (const row of statusRes.data as Array<{ status?: string | null }>) {
          counts.all += 1;
          if (row.status === "pending") counts.pending += 1;
          else if (row.status === "active") counts.active += 1;
          else if (row.status === "suspended") counts.suspended += 1;
          else if (row.status === "rejected") counts.rejected += 1;
        }
      }
      if (listRes.error) {
        return { items: [], counts, error: "Daftar seller tidak dapat dimuat." };
      }
      return { items: listRes.data ?? [], counts, error: null };
    }),
  );

/** Drill-down satu toko: profil, owner, agregat produk/order/saldo/rating. */
export const getStoreForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const sb = (context as Ctx).supabase;
      const { data: summary, error } = await sb.rpc("admin_store_summary", {
        _store_id: data.storeId,
      });
      if (error) return { summary: null, error: sellerError(error.message) };
      return { summary, error: null };
    }),
  );

/** Transaksi seller (read-only, kolom aman tanpa PII pembeli). */
export const listStoreOrdersForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ storeId: z.string().uuid(), limit: z.number().int().min(1).max(200).default(50) })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const sb = (context as Ctx).supabase;
      const { data: rows, error } = await sb.rpc("admin_store_orders", {
        _store_id: data.storeId,
        _limit: data.limit,
      });
      if (error) return { items: [], error: "Transaksi tidak dapat dimuat." };
      return { items: rows ?? [], error: null };
    }),
  );

/** Riwayat ledger seller (read-only). */
export const listStoreLedgerForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ storeId: z.string().uuid(), limit: z.number().int().min(1).max(200).default(50) })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const sb = (context as Ctx).supabase;
      const { data: rows, error } = await sb.rpc("admin_store_ledger", {
        _store_id: data.storeId,
        _limit: data.limit,
      });
      if (error) return { items: [], error: "Riwayat saldo tidak dapat dimuat." };
      return { items: rows ?? [], error: null };
    }),
  );

/* ---------------- Keputusan admin (aksi berisiko) ---------------- */

/** Setujui / tolak pengajuan seller. Wajib alasan (dipaksa RPC juga). */
export const decideSellerApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storeId: z.string().uuid(),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.approve", async () => {
      const sb = (context as Ctx).supabase;
      const limited = await enforceRateLimit((context as Ctx).userId, "admin.seller.decision");
      if (limited) return { ok: false as const, error: limited.error };

      const { error } = await sb.rpc("review_seller", {
        _store_id: data.storeId,
        _decision: data.decision,
        _reason: data.reason,
      });
      if (error) return { ok: false as const, error: sellerError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

/** Suspend / aktifkan kembali toko. Wajib alasan. */
export const setSellerSuspended = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storeId: z.string().uuid(),
        suspend: z.boolean(),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.manage", async () => {
      const sb = (context as Ctx).supabase;
      const { error } = await sb.rpc("set_seller_suspended", {
        _store_id: data.storeId,
        _suspend: data.suspend,
        _reason: data.reason,
      });
      if (error) return { ok: false as const, error: sellerError(error.message) };
      return { ok: true as const, error: null };
    }),
  );

/** Status izin reseller otomatis untuk satu toko (dibaca staff). */
export const getStoreResellerStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: store, error } = await (supabaseAdmin as any)
        .from("stores")
        .select("reseller_enabled, reseller_enabled_at")
        .eq("id", data.storeId)
        .maybeSingle();
      if (error) {
        const missingCol =
          error.code === "42703" || /reseller_enabled/i.test(String(error.message ?? ""));
        if (missingCol) {
          return {
            supported: false as const,
            enabled: false,
            enabledAt: null,
            products: 0,
            error: null as string | null,
          };
        }
        console.error("[admin-seller] getStoreResellerStatus error:", error.message);
        return {
          supported: true as const,
          enabled: false,
          enabledAt: null,
          products: 0,
          error: "Status reseller tidak dapat dimuat.",
        };
      }
      const { count, error: countError } = await (supabaseAdmin as any)
        .from("digital_products")
        .select("id", { count: "exact", head: true })
        .eq("store_id", data.storeId)
        .not("reseller_catalog_id", "is", null)
        .is("deleted_at", null);
      return {
        supported: true as const,
        enabled: Boolean(store?.reseller_enabled),
        enabledAt: (store?.reseller_enabled_at as string | null) ?? null,
        products: countError ? 0 : (count ?? 0),
        error: null as string | null,
      };
    }),
  );

/** Nyalakan / matikan izin reseller otomatis untuk toko. Wajib alasan. */
export const setStoreReseller = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storeId: z.string().uuid(),
        enabled: z.boolean(),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.manage", async () => {
      const sb = (context as Ctx).supabase;
      const limited = await enforceRateLimit((context as Ctx).userId, "admin.seller.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const { error } = await sb.rpc("admin_set_store_reseller", {
        _store_id: data.storeId,
        _enabled: data.enabled,
        _reason: data.reason,
      });
      if (error) {
        const clean = error.message.replace(/^.*?:\s*/, "").trim();
        const map: Record<string, string> = {
          STORE_INACTIVE: "Toko harus aktif sebelum diizinkan menjadi reseller.",
          SELF_APPROVAL_FORBIDDEN: "Anda tidak boleh mengubah izin reseller toko milik sendiri.",
          INVALID_STATE: "Toko platform tidak memakai izin reseller.",
        };
        return { ok: false as const, error: map[clean] ?? sellerError(error.message) };
      }
      return { ok: true as const, error: null };
    }),
  );

/** Setujui / tolak produk seller (moderasi). Wajib alasan. */
export const decideProductModeration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "products.update", async () => {
      const sb = (context as Ctx).supabase;
      const limited = await enforceRateLimit((context as Ctx).userId, "admin.seller.decision");
      if (limited) return { ok: false as const, error: limited.error };
      const { error } = await sb.rpc("review_product", {
        _product_id: data.productId,
        _decision: data.decision,
        _reason: data.reason,
      });
      if (error) return { ok: false as const, error: sellerError(error.message) };
      try {
        const { clearServerCache } = await import("./server-cache.server");
        clearServerCache("catalog:products");
        clearServerCache("catalog:product");
        clearServerCache("catalog:home");
      } catch {
        /* non-blocking */
      }
      return { ok: true as const, error: null };
    }),
  );

/** Ringkasan marketplace untuk laporan admin (dari sumber transaksi nyata). */
export const getMarketplaceOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const sb = (context as Ctx).supabase;
      const { data: overview, error } = await sb.rpc("admin_marketplace_overview");
      const parsedOverview = marketplaceOverviewSchema.safeParse(overview);
      if (error || !parsedOverview.success) {
        return {
          overview: null,
          leaderboard: [],
          leaderboardError: null,
          error: "Laporan tidak dapat dimuat. Silakan coba lagi.",
        };
      }

      const { data: leaderboard, error: leaderboardError } = await sb.rpc(
        "admin_seller_leaderboard",
        { _limit: 10 },
      );
      const parsedLeaderboard = z.array(marketplaceSellerSchema).safeParse(leaderboard);
      return {
        overview: parsedOverview.data,
        leaderboard: !leaderboardError && parsedLeaderboard.success ? parsedLeaderboard.data : [],
        leaderboardError:
          leaderboardError || !parsedLeaderboard.success
            ? "Performa seller belum dapat dimuat. Silakan perbarui data."
            : null,
        error: null,
      };
    }),
  );

/** Produk yang menunggu moderasi, lintas seller. */
export const listPendingProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "products.view", async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: rows, count, error } = await (supabaseAdmin as any)
        .from("digital_products")
        .select(
          "id, name, slug, short_description, description, delivery_mode, price, discount_price, thumbnail_url, status, moderation_status, created_at, store_id, categories(name), stores(name, slug, status)",
          { count: "exact" },
        )
        .eq("moderation_status", "pending")
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) return { items: [], total: 0, error: "Antrean moderasi tidak dapat dimuat." };
      return { items: rows ?? [], total: Number(count ?? (rows?.length ?? 0)), error: null };
    }),
  );

/* ---------------- Cockpit Detail Seller (Approved / Active Ops) ---------------- */

export type StoreWorkbenchDTO = {
  presence: { online: boolean; lastSeenAt: string | null };
  followersCount: number;
  branding: {
    logoUrl: string | null;
    bannerUrl: string | null;
    resellerEnabled: boolean;
    resellerEnabledAt: string | null;
  };
  ownerMeta: {
    email: string | null;
    avatarUrl: string | null;
    roles: string[];
    createdAt: string | null;
  };
  bankAccount: {
    configured: boolean;
    bankName: string | null;
    holderName: string | null;
    maskedNumber: string | null;
    updatedAt: string | null;
  };
  serviceStats: {
    total: number;
    approved: number;
    inReview: number;
    rejected: number;
    suspended: number;
    ordersTotal: number;
    activeOrders: number;
    openComplaints: number;
  };
  serviceRating: {
    average: number;
    total: number;
  };
  inquiries: {
    total: number;
    unreadBySeller: number;
    recent: Array<{
      id: string;
      subject: string | null;
      status: string;
      lastMessageAt: string | null;
      lastMessageRole: string | null;
    }>;
  };
  payoutSummary: {
    total: number;
    pendingCount: number;
    transferredCount: number;
  } | null;
  canViewPayouts: boolean;
  canViewAudits: boolean;
  auditsCount: number;
  recentAudits: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorName: string | null;
    reason: string | null;
    createdAt: string;
  }>;
};

/** Ringkasan operasional lanjutan satu toko untuk cockpit detail seller. */
export const getStoreDetailWorkbench = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async (access) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sbAdmin = supabaseAdmin as any;
      const canViewPayouts = access.isSuperAdmin || access.permissions.includes("payouts.view");
      const canViewAudits =
        access.isSuperAdmin ||
        access.permissions.includes("audit_logs.view") ||
        access.permissions.includes("sellers.manage");

      const { data: storeRow, error: storeErr } = await sbAdmin
        .from("stores")
        .select("id, owner_id, logo_url, banner_url, reseller_enabled, reseller_enabled_at")
        .eq("id", data.storeId)
        .maybeSingle();

      if (storeErr || !storeRow) {
        return { workbench: null as StoreWorkbenchDTO | null, error: "Data toko tidak ditemukan." };
      }

      const [
        presenceRes,
        followersRes,
        ownerProfileRes,
        ownerRolesRes,
        bankRes,
        servicesRes,
        serviceOrdersRes,
        serviceReviewsRes,
        inquiriesCountRes,
        inquiriesRecentRes,
        payoutsRes,
        auditsCountRes,
        auditsRecentRes,
      ] = await Promise.all([
        sbAdmin
          .from("store_presence")
          .select("online, last_seen_at")
          .eq("store_id", data.storeId)
          .maybeSingle(),
        sbAdmin
          .from("store_follows")
          .select("user_id", { count: "exact", head: true })
          .eq("store_id", data.storeId),
        sbAdmin
          .from("profiles")
          .select("email, avatar_url, created_at")
          .eq("id", storeRow.owner_id)
          .maybeSingle(),
        sbAdmin.from("user_roles").select("role").eq("user_id", storeRow.owner_id),
        sbAdmin
          .from("seller_bank_accounts")
          .select("bank_name, account_holder_name, account_number, updated_at")
          .eq("store_id", data.storeId)
          .maybeSingle(),
        sbAdmin.from("marketplace_services").select("status").eq("store_id", data.storeId),
        sbAdmin
          .from("marketplace_service_orders")
          .select("work_state, complaint_open")
          .eq("store_id", data.storeId),
        sbAdmin
          .from("marketplace_service_reviews")
          .select("rating")
          .eq("store_id", data.storeId)
          .eq("is_visible", true),
        sbAdmin
          .from("product_inquiries")
          .select("id", { count: "exact", head: true })
          .eq("store_id", data.storeId),
        sbAdmin
          .from("product_inquiries")
          .select("id, subject, status, last_message_at, last_message_role, merchant_read_at")
          .eq("store_id", data.storeId)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(12),
        canViewPayouts
          ? sbAdmin.from("withdrawals").select("status").eq("store_id", data.storeId)
          : Promise.resolve({ data: null, error: null }),
        canViewAudits
          ? sbAdmin
              .from("audit_logs")
              .select("id", { count: "exact", head: true })
              .eq("entity_id", data.storeId)
          : Promise.resolve({ count: 0, error: null }),
        canViewAudits
          ? sbAdmin
              .from("audit_logs")
              .select("id, action, actor_id, actor_role, reason, created_at")
              .eq("entity_id", data.storeId)
              .order("created_at", { ascending: false })
              .limit(6)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const serviceRows = Array.isArray(servicesRes.data) ? servicesRes.data : [];
      const svcOrderRows = Array.isArray(serviceOrdersRes.data) ? serviceOrdersRes.data : [];
      const svcReviewRows = Array.isArray(serviceReviewsRes.data) ? serviceReviewsRes.data : [];
      const svcRatingTotal = svcReviewRows.length;
      const svcRatingAvg =
        svcRatingTotal > 0
          ? Math.round(
              (svcReviewRows.reduce((acc: number, r: any) => acc + Number(r.rating ?? 0), 0) /
                svcRatingTotal) *
                100,
            ) / 100
          : 0;

      const inquiryRows = Array.isArray(inquiriesRecentRes.data) ? inquiriesRecentRes.data : [];
      const unreadBySeller = inquiryRows.filter(
        (q: any) =>
          q.last_message_role === "customer" &&
          q.last_message_at &&
          (!q.merchant_read_at || new Date(q.last_message_at) > new Date(q.merchant_read_at)),
      ).length;

      let payoutSummary: StoreWorkbenchDTO["payoutSummary"] = null;
      if (canViewPayouts && Array.isArray(payoutsRes.data)) {
        const wRows = payoutsRes.data as Array<{ status?: string | null }>;
        payoutSummary = {
          total: wRows.length,
          pendingCount: wRows.filter((w) =>
            ["requested", "approved", "needs_reconciliation"].includes(String(w.status ?? "")),
          ).length,
          transferredCount: wRows.filter((w) => w.status === "transferred").length,
        };
      }

      const rawAudits = Array.isArray(auditsRecentRes.data) ? auditsRecentRes.data : [];
      const actorIds = Array.from(
        new Set(rawAudits.map((a: any) => a.actor_id).filter(Boolean)),
      ) as string[];
      const actorNames = new Map<string, string>();
      if (actorIds.length > 0) {
        const { data: actorRows } = await sbAdmin
          .from("profiles")
          .select("id, full_name")
          .in("id", actorIds);
        for (const row of actorRows ?? []) {
          if (row?.id && row?.full_name) actorNames.set(row.id, row.full_name);
        }
      }

      const workbench: StoreWorkbenchDTO = {
        presence: {
          online: Boolean(presenceRes.data?.online),
          lastSeenAt: (presenceRes.data?.last_seen_at as string | null) ?? null,
        },
        followersCount: Number(followersRes.count ?? 0),
        branding: {
          logoUrl: (storeRow.logo_url as string | null) ?? null,
          bannerUrl: (storeRow.banner_url as string | null) ?? null,
          resellerEnabled: Boolean(storeRow.reseller_enabled),
          resellerEnabledAt: (storeRow.reseller_enabled_at as string | null) ?? null,
        },
        ownerMeta: {
          email: (ownerProfileRes.data?.email as string | null) ?? null,
          avatarUrl: (ownerProfileRes.data?.avatar_url as string | null) ?? null,
          roles: Array.isArray(ownerRolesRes.data)
            ? ownerRolesRes.data.map((r: any) => String(r.role))
            : [],
          createdAt: (ownerProfileRes.data?.created_at as string | null) ?? null,
        },
        bankAccount: bankRes.data
          ? {
              configured: true,
              bankName: (bankRes.data.bank_name as string | null) ?? null,
              holderName: (bankRes.data.account_holder_name as string | null) ?? null,
              maskedNumber: maskBankNumber(bankRes.data.account_number),
              updatedAt: (bankRes.data.updated_at as string | null) ?? null,
            }
          : {
              configured: false,
              bankName: null,
              holderName: null,
              maskedNumber: null,
              updatedAt: null,
            },
        serviceStats: {
          total: serviceRows.length,
          approved: serviceRows.filter((s: any) => s.status === "approved").length,
          inReview: serviceRows.filter((s: any) => s.status === "in_review").length,
          rejected: serviceRows.filter((s: any) => s.status === "rejected").length,
          suspended: serviceRows.filter((s: any) => s.status === "suspended").length,
          ordersTotal: svcOrderRows.length,
          activeOrders: svcOrderRows.filter(
            (o: any) => !["accepted", "refunded", "cancelled"].includes(String(o.work_state ?? "")),
          ).length,
          openComplaints: svcOrderRows.filter((o: any) => Boolean(o.complaint_open)).length,
        },
        serviceRating: {
          average: svcRatingAvg,
          total: svcRatingTotal,
        },
        inquiries: {
          total: Number(inquiriesCountRes.count ?? 0),
          unreadBySeller,
          recent: inquiryRows.slice(0, 6).map((q: any) => ({
            id: String(q.id),
            subject: (q.subject as string | null) ?? null,
            status: String(q.status ?? "open"),
            lastMessageAt: (q.last_message_at as string | null) ?? null,
            lastMessageRole: (q.last_message_role as string | null) ?? null,
          })),
        },
        payoutSummary,
        canViewPayouts,
        canViewAudits,
        auditsCount: Number(auditsCountRes.count ?? 0),
        recentAudits: rawAudits.map((a: any) => ({
          id: String(a.id),
          action: String(a.action ?? ""),
          actorRole: (a.actor_role as string | null) ?? null,
          actorName: a.actor_id ? (actorNames.get(a.actor_id) ?? null) : null,
          reason: (a.reason as string | null) ?? null,
          createdAt: String(a.created_at),
        })),
      };

      return { workbench, error: null as string | null };
    }),
  );

export type StoreCatalogProductDTO = {
  id: string;
  name: string;
  slug: string;
  thumbnailUrl: string | null;
  categoryName: string | null;
  price: number;
  discountPrice: number | null;
  deliveryMode: string;
  availableStock: number | null;
  soldCount: number;
  status: string;
  moderationStatus: string;
  moderationNote: string | null;
  isReseller: boolean;
  createdAt: string;
};

export type StoreCatalogServiceDTO = {
  id: string;
  name: string;
  categoryName: string | null;
  price: number;
  status: string;
  version: number;
  moderationNote: string | null;
  mediaCount: number;
  ordersCount: number;
  createdAt: string;
  updatedAt: string;
};

/** Katalog lengkap produk digital & jasa marketplace milik satu toko (read-only). */
export const listStoreCatalogForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sbAdmin = supabaseAdmin as any;

      const [productsRes, servicesRes, svcOrderCountsRes] = await Promise.all([
        sbAdmin
          .from("digital_products")
          .select(
            "id, name, slug, thumbnail_url, price, discount_price, delivery_mode, available_stock, sold_count, status, moderation_status, moderation_note, reseller_catalog_id, created_at, categories(name)",
          )
          .eq("store_id", data.storeId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(100),
        sbAdmin
          .from("marketplace_services")
          .select(
            "id, name, price, status, version, moderation_note, media, created_at, updated_at, categories(name)",
          )
          .eq("store_id", data.storeId)
          .order("created_at", { ascending: false })
          .limit(100),
        sbAdmin
          .from("marketplace_service_orders")
          .select("service_id")
          .eq("store_id", data.storeId),
      ]);

      if (productsRes.error || servicesRes.error) {
        return {
          products: [] as StoreCatalogProductDTO[],
          services: [] as StoreCatalogServiceDTO[],
          error: "Katalog toko tidak dapat dimuat.",
        };
      }

      const svcOrderMap = new Map<string, number>();
      for (const row of svcOrderCountsRes.data ?? []) {
        const sid = String(row.service_id ?? "");
        if (sid) svcOrderMap.set(sid, (svcOrderMap.get(sid) ?? 0) + 1);
      }

      const products: StoreCatalogProductDTO[] = (productsRes.data ?? []).map((p: any) => ({
        id: String(p.id),
        name: String(p.name ?? ""),
        slug: String(p.slug ?? ""),
        thumbnailUrl: (p.thumbnail_url as string | null) ?? null,
        categoryName: (p.categories?.name as string | null) ?? null,
        price: Number(p.price ?? 0),
        discountPrice: p.discount_price != null ? Number(p.discount_price) : null,
        deliveryMode: String(p.delivery_mode ?? "file"),
        availableStock: p.available_stock != null ? Number(p.available_stock) : null,
        soldCount: Number(p.sold_count ?? 0),
        status: String(p.status ?? "draft"),
        moderationStatus: String(p.moderation_status ?? "pending"),
        moderationNote: (p.moderation_note as string | null) ?? null,
        isReseller: p.reseller_catalog_id != null,
        createdAt: String(p.created_at),
      }));

      const services: StoreCatalogServiceDTO[] = (servicesRes.data ?? []).map((s: any) => ({
        id: String(s.id),
        name: String(s.name ?? ""),
        categoryName: (s.categories?.name as string | null) ?? null,
        price: Number(s.price ?? 0),
        status: String(s.status ?? "draft"),
        version: Number(s.version ?? 1),
        moderationNote: (s.moderation_note as string | null) ?? null,
        mediaCount: Array.isArray(s.media) ? s.media.length : 0,
        ordersCount: svcOrderMap.get(String(s.id)) ?? 0,
        createdAt: String(s.created_at),
        updatedAt: String(s.updated_at ?? s.created_at),
      }));

      return { products, services, error: null as string | null };
    }),
  );

export type StoreServiceOrderDTO = {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  serviceName: string;
  workState: string;
  complaintOpen: boolean;
  dueAt: string | null;
  revisionUsed: number;
  revisionLimit: number;
  total: number;
  createdAt: string;
};

export type StoreWithdrawalDTO = {
  id: string;
  withdrawalNumber: string;
  status: string;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  bankName: string;
  bankAccountHolder: string;
  maskedAccount: string | null;
  createdAt: string;
  completedAt: string | null;
};

/** Pesanan jasa, status escrow produk digital, dan riwayat payout toko. */
export const listStoreFinanceOpsForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async (access) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sbAdmin = supabaseAdmin as any;
      const canViewPayouts = access.isSuperAdmin || access.permissions.includes("payouts.view");

      const [serviceOrdersRes, orderItemIdsRes, withdrawalsRes] = await Promise.all([
        sbAdmin
          .from("marketplace_service_orders")
          .select(
            "order_id, work_state, complaint_open, due_at, revision_used, revision_limit, created_at, orders(order_number, status, total), marketplace_services(name)",
          )
          .eq("store_id", data.storeId)
          .order("created_at", { ascending: false })
          .limit(50),
        sbAdmin
          .from("order_items")
          .select("order_id")
          .eq("store_id", data.storeId)
          .order("created_at", { ascending: false })
          .limit(60),
        canViewPayouts
          ? sbAdmin
              .from("withdrawals")
              .select(
                "id, withdrawal_number, status, gross_amount, fee_amount, net_amount, bank_name, bank_account_holder, bank_account_number, created_at, completed_at",
              )
              .eq("store_id", data.storeId)
              .order("created_at", { ascending: false })
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const receiptStatusByOrderId: Record<string, string> = {};
      const orderIds = Array.from(
        new Set((orderItemIdsRes.data ?? []).map((r: any) => r.order_id).filter(Boolean)),
      ) as string[];
      if (orderIds.length > 0) {
        const { data: receipts } = await sbAdmin
          .from("digital_order_receipts")
          .select("order_id, status")
          .in("order_id", orderIds);
        for (const r of receipts ?? []) {
          if (r?.order_id) receiptStatusByOrderId[String(r.order_id)] = String(r.status ?? "");
        }
      }

      const serviceOrders: StoreServiceOrderDTO[] = (serviceOrdersRes.data ?? []).map((r: any) => ({
        orderId: String(r.order_id),
        orderNumber: String(r.orders?.order_number ?? "-"),
        orderStatus: String(r.orders?.status ?? "pending"),
        serviceName: String(r.marketplace_services?.name ?? "Jasa marketplace"),
        workState: String(r.work_state ?? "awaiting_seller"),
        complaintOpen: Boolean(r.complaint_open),
        dueAt: (r.due_at as string | null) ?? null,
        revisionUsed: Number(r.revision_used ?? 0),
        revisionLimit: Number(r.revision_limit ?? 0),
        total: Number(r.orders?.total ?? 0),
        createdAt: String(r.created_at),
      }));

      const withdrawals: StoreWithdrawalDTO[] = canViewPayouts
        ? (withdrawalsRes.data ?? []).map((w: any) => ({
            id: String(w.id),
            withdrawalNumber: String(w.withdrawal_number ?? ""),
            status: String(w.status ?? "requested"),
            grossAmount: Number(w.gross_amount ?? 0),
            feeAmount: Number(w.fee_amount ?? 0),
            netAmount: Number(w.net_amount ?? 0),
            bankName: String(w.bank_name ?? ""),
            bankAccountHolder: String(w.bank_account_holder ?? ""),
            maskedAccount: maskBankNumber(w.bank_account_number),
            createdAt: String(w.created_at),
            completedAt: (w.completed_at as string | null) ?? null,
          }))
        : [];

      return {
        serviceOrders,
        receiptStatusByOrderId,
        withdrawals,
        canViewPayouts,
        error:
          serviceOrdersRes.error || withdrawalsRes.error
            ? "Sebagian data operasional pesanan/penarikan tidak dapat dimuat."
            : null,
      };
    }),
  );

export type StoreReviewDTO = {
  id: string;
  kind: "product" | "service";
  targetName: string;
  rating: number;
  title: string | null;
  body: string | null;
  reviewerName: string;
  isVerified: boolean;
  isVisible: boolean;
  orderId: string | null;
  createdAt: string;
};

export type StoreAuditEntryDTO = {
  id: string;
  action: string;
  actorRole: string | null;
  actorName: string | null;
  reason: string | null;
  createdAt: string;
};

/** Gabungan ulasan produk/jasa dan jejak audit lengkap satu toko. */
export const listStoreReviewsAndAuditForAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storeId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.view", async (access) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sbAdmin = supabaseAdmin as any;
      const canViewAudits =
        access.isSuperAdmin ||
        access.permissions.includes("audit_logs.view") ||
        access.permissions.includes("sellers.manage");

      const [prodRevRes, svcRevRes, auditsRes] = await Promise.all([
        sbAdmin
          .from("product_reviews")
          .select(
            "id, rating, title, body, reviewer_name, is_verified, is_visible, order_id, created_at, digital_products(name)",
          )
          .eq("store_id", data.storeId)
          .order("created_at", { ascending: false })
          .limit(40),
        sbAdmin
          .from("marketplace_service_reviews")
          .select(
            "id, rating, title, body, reviewer_name, is_verified, is_visible, order_id, created_at, marketplace_services(name)",
          )
          .eq("store_id", data.storeId)
          .order("created_at", { ascending: false })
          .limit(40),
        canViewAudits
          ? sbAdmin
              .from("audit_logs")
              .select("id, action, actor_id, actor_role, reason, created_at")
              .eq("entity_id", data.storeId)
              .order("created_at", { ascending: false })
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const reviews: StoreReviewDTO[] = [
        ...(prodRevRes.data ?? []).map((r: any) => ({
          id: `prod-${r.id}`,
          kind: "product" as const,
          targetName: String(r.digital_products?.name ?? "Produk digital"),
          rating: Number(r.rating ?? 0),
          title: (r.title as string | null) ?? null,
          body: (r.body as string | null) ?? null,
          reviewerName: String(r.reviewer_name ?? "Pembeli"),
          isVerified: Boolean(r.is_verified),
          isVisible: Boolean(r.is_visible),
          orderId: (r.order_id as string | null) ?? null,
          createdAt: String(r.created_at),
        })),
        ...(svcRevRes.data ?? []).map((r: any) => ({
          id: `svc-${r.id}`,
          kind: "service" as const,
          targetName: String(r.marketplace_services?.name ?? "Jasa marketplace"),
          rating: Number(r.rating ?? 0),
          title: (r.title as string | null) ?? null,
          body: (r.body as string | null) ?? null,
          reviewerName: String(r.reviewer_name ?? "Pembeli"),
          isVerified: Boolean(r.is_verified),
          isVisible: Boolean(r.is_visible),
          orderId: (r.order_id as string | null) ?? null,
          createdAt: String(r.created_at),
        })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      const rawAudits = Array.isArray(auditsRes.data) ? auditsRes.data : [];
      const actorIds = Array.from(
        new Set(rawAudits.map((a: any) => a.actor_id).filter(Boolean)),
      ) as string[];
      const actorNames = new Map<string, string>();
      if (actorIds.length > 0) {
        const { data: actorRows } = await sbAdmin
          .from("profiles")
          .select("id, full_name")
          .in("id", actorIds);
        for (const row of actorRows ?? []) {
          if (row?.id && row?.full_name) actorNames.set(row.id, row.full_name);
        }
      }

      const audits: StoreAuditEntryDTO[] = rawAudits.map((a: any) => ({
        id: String(a.id),
        action: String(a.action ?? ""),
        actorRole: (a.actor_role as string | null) ?? null,
        actorName: a.actor_id ? (actorNames.get(a.actor_id) ?? null) : null,
        reason: (a.reason as string | null) ?? null,
        createdAt: String(a.created_at),
      }));

      return {
        reviews,
        audits,
        canViewAudits,
        error:
          prodRevRes.error || svcRevRes.error || auditsRes.error
            ? "Sebagian data ulasan/audit tidak dapat dimuat."
            : null,
      };
    }),
  );

/** Kirim peringatan atau notifikasi operasional langsung ke pemilik toko dari detail seller. */
export const sendSellerNoticeFromAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storeId: z.string().uuid(),
        category: z.enum(["warning", "compliance", "info"]),
        title: z.string().trim().min(4).max(120),
        message: z.string().trim().min(10).max(1000),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    guard(context as Ctx, "sellers.manage", async () => {
      const ctx = context as Ctx;
      const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
      if (limited) return { ok: false as const, error: limited.error };

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sbAdmin = supabaseAdmin as any;

      const { data: storeRow, error: storeErr } = await sbAdmin
        .from("stores")
        .select("id, name, owner_id, is_platform")
        .eq("id", data.storeId)
        .maybeSingle();

      if (storeErr || !storeRow?.owner_id) {
        return { ok: false as const, error: "Toko atau pemilik toko tidak ditemukan." };
      }

      const prefix =
        data.category === "warning"
          ? "[Peringatan] "
          : data.category === "compliance"
            ? "[Kepatuhan] "
            : "";
      const finalTitle = `${prefix}${data.title}`.slice(0, 120);

      const { error: insertErr } = await sbAdmin.from("notifications").insert({
        recipient_id: storeRow.owner_id,
        type: "info",
        title: finalTitle,
        message: data.message,
        related_type: "store",
        related_id: storeRow.id,
        action_url: "/seller",
        metadata: {
          target_url: "/seller",
          store_id: storeRow.id,
          notice_category: data.category,
          sent_by_admin: true,
        },
      });

      if (insertErr) {
        console.error("[admin-seller] sendSellerNoticeFromAdmin insert error:", insertErr.message);
        return { ok: false as const, error: "Notifikasi ke seller gagal dikirim." };
      }

      try {
        await ctx.supabase.rpc("write_audit_log", {
          _action: "seller.admin_notice_sent",
          _entity_type: "store",
          _entity_id: storeRow.id,
          _before: null,
          _after: {
            category: data.category,
            title: finalTitle,
            recipient_id: storeRow.owner_id,
          },
          _reason: data.message.slice(0, 240),
        });
      } catch (auditErr) {
        console.error("[admin-seller] write_audit_log failed:", auditErr);
      }

      return { ok: true as const, error: null };
    }),
  );
