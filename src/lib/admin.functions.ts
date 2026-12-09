import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  CATEGORY_ICON_KEYS,
  CATEGORY_TONE_KEYS,
  type CategoryIconKey,
  type CategoryTone,
} from "@/lib/category-icons";
import { sanitizeSearchTerm } from "@/lib/utils";

const authz = () => import("./authz.server");

type Ctx = { supabase: any; userId: string };

/** Wrapper: jalankan handler dengan permission check, kembalikan payload forbidden bila ditolak. */
async function guard<T>(
  context: Ctx,
  permission: string,
  run: (helpers: Awaited<ReturnType<typeof authz>>) => Promise<T>,
): Promise<T | { forbidden: true; permission: string }> {
  const helpers = await authz();
  try {
    await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run(helpers);
}

/** Map error PostgREST/Postgres ke pesan ramah pengguna tanpa membocorkan detail SQL/skema. */
function safeDbErrorMessage(
  error: { code?: string | null; message?: string | null },
  fallback: string,
): string {
  const code = error.code ?? "";
  const msg = error.message ?? "";
  if (code === "23505" || /duplicate key/i.test(msg)) {
    return "Nama atau slug sudah digunakan. Gunakan nama lain.";
  }
  if (code === "23503" || /foreign key/i.test(msg)) {
    return "Data masih dipakai oleh pesanan atau relasi lain sehingga tidak dapat diubah atau dihapus.";
  }
  if (code === "42501" || /row-level security|permission denied/i.test(msg)) {
    return "Izin tidak mencukupi untuk mengubah data ini.";
  }
  if (/image_url/.test(msg)) {
    return "Gambar kategori belum aktif di database. Hubungi admin teknis.";
  }
  console.error("[admin-functions] DB error:", code, msg);
  return fallback;
}

/** Hapus cache katalog publik agar perubahan admin langsung terlihat oleh pembeli. */
async function clearCatalogCaches(
  namespaces: Array<
    | "catalog:categories"
    | "catalog:products"
    | "catalog:product"
    | "catalog:home"
    | "catalog:platform-services"
    | "catalog:marketplace-services"
  >,
) {
  try {
    const { clearServerCache } = await import("./server-cache.server");
    for (const ns of namespaces) clearServerCache(ns);
  } catch {
    /* non-blocking */
  }
}

/* ------------------------------------------------------------------ */
/* Akses & identitas                                                    */
/* ------------------------------------------------------------------ */

export const getMyAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const helpers = await authz();
    const { readAdminPortalState } = await import("./admin-portal.server");
    try {
      await context.supabase.rpc("sync_my_profile_email");
    } catch {
      /* fallback sync tidak boleh memblokir */
    }
    const access = await helpers.loadAccess(context as Ctx);
    const portal = readAdminPortalState((context as Ctx).userId);
    return {
      ...access,
      adminPortalVerified: portal.adminVerified,
      seePortalVerified: portal.seeVerified,
      adminPortalExpiresAt: portal.expiresAt,
    };
  });

/** @deprecated dipertahankan untuk kompatibilitas komponen lama */
export const getMyRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const helpers = await authz();
    const access = await helpers.loadAccess(context as Ctx);
    return { roles: access.roles, isAdmin: access.isAdmin };
  });

/* ------------------------------------------------------------------ */
/* Ringkasan                                                            */
/* ------------------------------------------------------------------ */

export const getAdminOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "admin.dashboard.view", async (helpers) => {
      const sb = (context as Ctx).supabase;
      const access = await helpers.loadAccess(context as Ctx);
      const can = (permission: string) =>
        access.isSuperAdmin || access.permissions.includes(permission);
      const queueTasks: Array<
        Promise<{ label: string; to: string; count: number | null; error: string | null }>
      > = [];

      const pushQueue = (
        allowed: boolean,
        label: string,
        to: string,
        run: () => Promise<{ count: number | null; error: unknown }>,
      ) => {
        if (!allowed) return;
        queueTasks.push(
          run()
            .then((result) => ({
              label,
              to,
              count: result.error ? null : Math.max(0, Number(result.count ?? 0)),
              error: result.error ? "Jumlah belum dapat dimuat." : null,
            }))
            .catch(() => ({
              label,
              to,
              count: null,
              error: "Jumlah belum dapat dimuat.",
            })),
        );
      };

      pushQueue(can("payments.view"), "Pembayaran verifikasi", "/admin/payments", () =>
        sb
          .from("payments")
          .select("id", { count: "exact", head: true })
          .eq("status", "waiting_verification"),
      );
      pushQueue(can("payments.view"), "Top up saldo manual", "/admin/topups", () =>
        sb
          .from("credit_topups")
          .select("id", { count: "exact", head: true })
          .eq("provider", "manual")
          .eq("status", "waiting_payment")
          .not("proof_submitted_at", "is", null),
      );
      pushQueue(can("payouts.view"), "Payout & rekonsiliasi", "/admin/payouts", () =>
        sb
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .in("status", ["requested", "approved", "transferred", "needs_reconciliation"]),
      );
      pushQueue(can("refunds.view"), "Refund ditinjau & diproses", "/admin/refunds", () =>
        sb
          .from("refunds")
          .select("id", { count: "exact", head: true })
          .in("status", [
            "requested",
            "under_review",
            "information_requested",
            "approved",
            "processing",
          ]),
      );
      pushQueue(can("sellers.view"), "Pengajuan toko", "/admin/seller", () =>
        sb
          .from("stores")
          .select("id", { count: "exact", head: true })
          .eq("is_platform", false)
          .eq("status", "pending"),
      );
      pushQueue(can("products.view"), "Moderasi produk", "/admin/seller/produk", () =>
        sb
          .from("digital_products")
          .select("id", { count: "exact", head: true })
          .eq("moderation_status", "pending")
          .is("deleted_at", null),
      );
      if (can("services.view")) {
        queueTasks.push(
          Promise.all([
            sb
              .from("marketplace_services")
              .select("id", { count: "exact", head: true })
              .eq("status", "in_review"),
            sb
              .from("marketplace_service_orders")
              .select("order_id", { count: "exact", head: true })
              .eq("complaint_open", true)
              .is("accepted_delivery_id", null),
          ])
            .then(([rev, cmp]) => ({
              label: "Moderasi jasa & komplain",
              to: "/admin/seller/jasa",
              count:
                rev.error && cmp.error
                  ? null
                  : Math.max(0, Number(rev.count ?? 0)) + Math.max(0, Number(cmp.count ?? 0)),
              error: rev.error && cmp.error ? "Jumlah belum dapat dimuat." : null,
            }))
            .catch(() => ({
              label: "Moderasi jasa & komplain",
              to: "/admin/seller/jasa",
              count: null,
              error: "Jumlah belum dapat dimuat.",
            })),
        );
      }
      pushQueue(
        can("settings.view") || can("security.alerts.read"),
        "Alert keamanan aktif",
        "/admin/settings/security",
        () =>
          sb
            .from("security_alerts")
            .select("id", { count: "exact", head: true })
            .in("status", ["OPEN", "INVESTIGATING"]),
      );

      const queues = await Promise.all(queueTasks);
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [
        products,
        published,
        services,
        publishedServices,
        categories,
        roleAssignments,
        users,
        audits,
        settingsRes,
        emailFailRes,
        lhieStateRes,
        jobsRes,
      ] = await Promise.all([
        sb
          .from("digital_products")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null),
        sb
          .from("digital_products")
          .select("id", { count: "exact", head: true })
          .eq("status", "published")
          .is("deleted_at", null),
        sb.from("services").select("id", { count: "exact", head: true }).is("deleted_at", null),
        sb
          .from("services")
          .select("id", { count: "exact", head: true })
          .eq("status", "published")
          .is("deleted_at", null),
        sb.from("categories").select("id", { count: "exact", head: true }).is("deleted_at", null),
        sb.from("user_roles").select("id", { count: "exact", head: true }),
        sb.from("profiles").select("id", { count: "exact", head: true }),
        sb
          .from("audit_logs")
          .select("id, action, entity_type, created_at, actor_role")
          .order("created_at", { ascending: false })
          .limit(8),
        can("settings.view") || can("settings.website.view") || can("settings.manage")
          ? sb
              .from("system_settings")
              .select("key, value")
              .in("key", [
                "digitalpedia_enabled",
                "sennpayy_enabled",
                "payment_qris_enabled",
                "smtp_host",
              ])
          : Promise.resolve({ data: null, error: null }),
        can("settings.website.view") || can("settings.view")
          ? (supabaseAdmin as any)
              .from("email_dispatch_log")
              .select("id", { count: "exact", head: true })
              .eq("status", "failed")
              .gte("created_at", since24h)
          : Promise.resolve({ count: null, error: null }),
        can("settings.manage") && can("payments.verify")
          ? (supabaseAdmin as any).rpc("lhie_admin_state", { _actor_id: (context as Ctx).userId })
          : Promise.resolve({ data: null, error: null }),
        can("audit_logs.view")
          ? sb
              .from("scheduled_job_runs")
              .select("job_name, status, started_at")
              .order("started_at", { ascending: false })
              .limit(10)
          : Promise.resolve({ data: null, error: null }),
      ]);

      const settingsMap = new Map<string, unknown>();
      if (!settingsRes.error && Array.isArray(settingsRes.data)) {
        for (const row of settingsRes.data as Array<{ key: string; value: unknown }>) {
          settingsMap.set(row.key, row.value);
        }
      }

      const systemHealth: Array<{
        key: string;
        label: string;
        status: "ok" | "warn" | "error" | "muted";
        detail: string;
        to: string;
      }> = [];

      if (can("settings.website.view") || can("settings.view")) {
        const dpSetting = settingsMap.get("digitalpedia_enabled");
        const spSetting = settingsMap.get("sennpayy_enabled");
        const digitalpediaOn =
          dpSetting === undefined
            ? Boolean(process.env.DIGITALPEDIA_API_KEY)
            : dpSetting === true || dpSetting === "true";
        const sennpayyOn =
          spSetting === undefined
            ? Boolean(process.env.SENNPAYY_API_KEY)
            : spSetting === true || spSetting === "true";
        const activeGateways = [
          ...(digitalpediaOn ? ["DigitalPedia"] : []),
          ...(sennpayyOn ? ["SennPayy"] : []),
        ];
        systemHealth.push({
          key: "gateway",
          label: activeGateways.length ? activeGateways.join(" & ") : "Payment Gateway",
          status: activeGateways.length > 0 ? "ok" : "muted",
          detail: activeGateways.length > 0 ? "Aktif" : "Nonaktif",
          to: "/admin/settings/transactions",
        });

        const smtpHost =
          (typeof settingsMap.get("smtp_host") === "string" &&
            String(settingsMap.get("smtp_host")).trim()) ||
          process.env.SMTP_HOST;
        const emailQueryFailed = Boolean(emailFailRes.error);
        const failedEmails = !emailQueryFailed ? Number(emailFailRes.count ?? 0) : 0;
        systemHealth.push({
          key: "smtp",
          label: "SMTP Email",
          status: !smtpHost
            ? "warn"
            : emailQueryFailed
              ? "warn"
              : failedEmails > 0
                ? "warn"
                : "ok",
          detail: !smtpHost
            ? "Belum diatur"
            : emailQueryFailed
              ? "Log tidak terbaca"
              : failedEmails > 0
                ? `${failedEmails} gagal (24j)`
                : "Normal",
          to: "/admin/settings/website",
        });
      }

      if (can("settings.manage") && can("payments.verify")) {
        const lhieState =
          !lhieStateRes.error && lhieStateRes.data && typeof lhieStateRes.data === "object"
            ? (lhieStateRes.data as { paused?: boolean; auto_approve?: boolean })
            : null;
        const lhieAuto = Boolean(lhieState?.auto_approve);
        const lhiePaused = Boolean(lhieState?.paused);
        systemHealth.push({
          key: "lhie",
          label: "Supplier Lhie",
          status: !lhieState ? "warn" : lhiePaused ? "warn" : lhieAuto ? "ok" : "muted",
          detail: !lhieState
            ? "Status belum terbaca"
            : lhiePaused
              ? "Dijeda"
              : lhieAuto
                ? "Auto-Buy aktif"
                : "Mode manual",
          to: "/admin/settings/supplier",
        });
      }

      if (can("audit_logs.view")) {
        const jobRows = !jobsRes.error && Array.isArray(jobsRes.data) ? (jobsRes.data as Array<{ job_name: string; status: string }>) : [];
        const failedJobs = jobRows.filter((j) => j.status === "error").length;
        systemHealth.push({
          key: "jobs",
          label: "Job Terjadwal",
          status: failedJobs > 0 ? "error" : jobRows.length > 0 ? "ok" : "muted",
          detail:
            failedJobs > 0
              ? `${failedJobs} eksekusi gagal`
              : jobRows.length > 0
                ? "Semua berjalan"
                : "Belum ada log",
          to: "/admin/jobs",
        });
      }

      const countValue = (result: { count: number | null; error: unknown }) =>
        result.error ? null : result.count;
      return {
        forbidden: false as const,
        queues,
        systemHealth,
        auditError: audits.error ? "Aktivitas belum dapat dimuat." : null,
        counts: {
          products: countValue(products),
          publishedProducts: countValue(published),
          services: countValue(services),
          publishedServices: countValue(publishedServices),
          categories: countValue(categories),
          roleAssignments: countValue(roleAssignments),
          users: countValue(users),
        },
        recentAudits: audits.data ?? [],
      };
    }),
  );

export type AdminBadges = {
  sellers: number;
  productModeration: number;
  serviceModeration: number;
  orders: number;
  chats: number;
  payments: number;
  topups: number;
  refunds: number;
  payouts: number;
  tasks: number;
  fulfillment: number;
  po: number;
  security: number;
  socialReports: number;
};

const EMPTY_ADMIN_BADGES: AdminBadges = {
  sellers: 0,
  productModeration: 0,
  serviceModeration: 0,
  orders: 0,
  chats: 0,
  payments: 0,
  topups: 0,
  refunds: 0,
  payouts: 0,
  tasks: 0,
  fulfillment: 0,
  po: 0,
  security: 0,
  socialReports: 0,
};

async function safeCount(
  allowed: boolean,
  run: () => Promise<{ count: number | null; error: unknown }>,
): Promise<number> {
  if (!allowed) return 0;
  try {
    const res = await run();
    if (res.error) return 0;
    return Math.max(0, Number(res.count ?? 0));
  } catch {
    return 0;
  }
}

const ADMIN_BADGE_KEY_LIST = [
  "sellers",
  "productModeration",
  "serviceModeration",
  "orders",
  "chats",
  "payments",
  "topups",
  "refunds",
  "payouts",
  "tasks",
  "fulfillment",
  "po",
  "security",
  "socialReports",
] as const;

type AdminBadgeKeyName = (typeof ADMIN_BADGE_KEY_LIST)[number];

/** Catat bahwa admin saat ini sudah membuka halaman menu tertentu sehingga badge merahnya hilang hingga ada item baru. */
export const markAdminBadgeSeen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ badgeKey: z.enum(ADMIN_BADGE_KEY_LIST) }).parse(data),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "admin.dashboard.view", async () => {
      const ctx = context as Ctx;
      const { data: res, error } = await ctx.supabase.rpc("mark_admin_badge_seen", {
        _badge_key: data.badgeKey,
      });
      if (error) {
        console.error("[admin-badges] mark_admin_badge_seen gagal:", error.message);
        return { forbidden: false as const, ok: false as const, seenAt: null as string | null };
      }
      return {
        forbidden: false as const,
        ok: true as const,
        seenAt: ((res as { seen_at?: string } | null)?.seen_at ?? null) as string | null,
      };
    }),
  );

/** Ringkasan angka notifikasi & antrean baru untuk badge sidebar admin (permission-scoped & seen-aware). */
export const getAdminSidebarBadges = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "admin.dashboard.view", async (helpers) => {
      const ctx = context as Ctx;
      const sb = ctx.supabase;
      const access = await helpers.loadAccess(ctx);
      const can = (permission: string) =>
        access.isSuperAdmin || access.permissions.includes(permission);

      // Baca timestamp terakhir dilihat per menu untuk akun admin ini (fail-safe bila migrasi belum diterapkan).
      const seenMap = new Map<AdminBadgeKeyName, string>();
      try {
        const { data: reads, error: readsErr } = await sb
          .from("admin_badge_reads")
          .select("badge_key, seen_at")
          .eq("user_id", ctx.userId);
        if (!readsErr && Array.isArray(reads)) {
          for (const row of reads as Array<{ badge_key: string; seen_at: string }>) {
            if (row.badge_key && row.seen_at) {
              seenMap.set(row.badge_key as AdminBadgeKeyName, String(row.seen_at));
            }
          }
        }
      } catch {
        /* fallback tanpa filter seen_at bila tabel belum ada */
      }

      const seenAt = (key: AdminBadgeKeyName) => seenMap.get(key) ?? null;

      const sellersSeen = seenAt("sellers");
      const sellersPromise = can("sellers.view")
        ? Promise.all([
            (async () => {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              let q = (supabaseAdmin as any)
                .from("stores")
                .select("id")
                .eq("is_platform", false)
                .eq("status", "pending");
              if (sellersSeen) q = q.gt("updated_at", sellersSeen);
              return q;
            })(),
            (() => {
              let q = sb
                .from("notifications")
                .select("id, related_id")
                .eq("recipient_id", ctx.userId)
                .like("type", "admin_seller.%")
                .is("read_at", null);
              if (sellersSeen) q = q.gt("created_at", sellersSeen);
              return q;
            })(),
          ])
            .then(([pendingRes, notifRes]) => {
              const pendingIds = new Set<string>(
                !pendingRes.error && Array.isArray(pendingRes.data)
                  ? pendingRes.data.map((r: any) => String(r.id))
                  : [],
              );
              const extraUnread =
                !notifRes.error && Array.isArray(notifRes.data)
                  ? notifRes.data.filter(
                      (n: any) => !n.related_id || !pendingIds.has(String(n.related_id)),
                    ).length
                  : 0;
              return pendingIds.size + extraUnread;
            })
            .catch(() => 0)
        : Promise.resolve(0);

      const productSeen = seenAt("productModeration");
      const serviceSeen = seenAt("serviceModeration");
      const ordersSeen = seenAt("orders");
      const chatsSeen = seenAt("chats");
      const paymentsSeen = seenAt("payments");
      const topupsSeen = seenAt("topups");
      const refundsSeen = seenAt("refunds");
      const payoutsSeen = seenAt("payouts");
      const tasksSeen = seenAt("tasks");
      const fulfillmentSeen = seenAt("fulfillment");
      const poSeen = seenAt("po");
      const securitySeen = seenAt("security");
      const socialSeen = seenAt("socialReports");

      const socialQueuePromise = access.isSuperAdmin
        ? (async () => {
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const adminSb = supabaseAdmin as any;
              const [reportsRes, verifyRes, reviewRes] = await Promise.all([
                (() => {
                  let q = adminSb
                    .from("social_post_reports")
                    .select("id", { count: "exact", head: true })
                    .in("status", ["open", "reviewing"]);
                  if (socialSeen) q = q.gt("created_at", socialSeen);
                  return q;
                })(),
                (() => {
                  let q = adminSb
                    .from("social_verification_requests")
                    .select("id", { count: "exact", head: true })
                    .in("status", ["pending", "info_requested"]);
                  if (socialSeen) q = q.gt("created_at", socialSeen);
                  return q;
                })(),
                (() => {
                  let q = adminSb
                    .from("social_profiles")
                    .select("user_id", { count: "exact", head: true })
                    .eq("verification_review_required", true);
                  if (socialSeen) q = q.gt("updated_at", socialSeen);
                  return q;
                })(),
              ]);
              const rCount = reportsRes.error ? 0 : Math.max(0, Number(reportsRes.count ?? 0));
              const vCount = verifyRes.error ? 0 : Math.max(0, Number(verifyRes.count ?? 0));
              const revCount = reviewRes.error ? 0 : Math.max(0, Number(reviewRes.count ?? 0));
              return rCount + vCount + revCount;
            } catch {
              return 0;
            }
          })()
        : Promise.resolve(0);

      const [
        sellers,
        productModeration,
        serviceReview,
        serviceComplaints,
        orders,
        chats,
        payments,
        topups,
        refunds,
        payouts,
        tasks,
        fulfillment,
        poSubmitted,
        poPaymentsWaiting,
        security,
        socialReports,
      ] = await Promise.all([
        sellersPromise,
        safeCount(can("products.view"), () => {
          let q = sb
            .from("digital_products")
            .select("id", { count: "exact", head: true })
            .eq("moderation_status", "pending")
            .is("deleted_at", null);
          if (productSeen) q = q.gt("updated_at", productSeen);
          return q;
        }),
        safeCount(can("services.view"), () => {
          let q = sb
            .from("marketplace_services")
            .select("id", { count: "exact", head: true })
            .eq("status", "in_review");
          if (serviceSeen) q = q.gt("updated_at", serviceSeen);
          return q;
        }),
        safeCount(can("orders.view"), () => {
          let q = sb
            .from("marketplace_service_orders")
            .select("order_id", { count: "exact", head: true })
            .eq("complaint_open", true)
            .is("accepted_delivery_id", null);
          if (serviceSeen) q = q.gt("updated_at", serviceSeen);
          return q;
        }),
        safeCount(can("orders.view"), () => {
          let q = sb
            .from("orders")
            .select("id", { count: "exact", head: true })
            .in("status", ["payment_under_review", "refund_requested", "refund_processing", "disputed"]);
          if (ordersSeen) q = q.gt("updated_at", ordersSeen);
          return q;
        }),
        safeCount(can("orders.view"), () => {
          let q = sb
            .from("product_inquiries")
            .select("id", { count: "exact", head: true })
            .eq("status", "open");
          if (chatsSeen) q = q.or(`last_message_at.gt.${chatsSeen},updated_at.gt.${chatsSeen}`);
          return q;
        }),
        safeCount(can("payments.view"), () => {
          let q = sb
            .from("payments")
            .select("id", { count: "exact", head: true })
            .eq("status", "waiting_verification");
          if (paymentsSeen) q = q.gt("updated_at", paymentsSeen);
          return q;
        }),
        safeCount(can("payments.view"), () => {
          let q = sb
            .from("credit_topups")
            .select("id", { count: "exact", head: true })
            .eq("provider", "manual")
            .eq("status", "waiting_payment")
            .not("proof_submitted_at", "is", null);
          if (topupsSeen) q = q.gt("proof_submitted_at", topupsSeen);
          return q;
        }),
        safeCount(can("refunds.view"), () => {
          let q = sb
            .from("refunds")
            .select("id", { count: "exact", head: true })
            .in("status", [
              "requested",
              "under_review",
              "information_requested",
              "approved",
              "processing",
            ]);
          if (refundsSeen) q = q.gt("updated_at", refundsSeen);
          return q;
        }),
        safeCount(can("payouts.view"), () => {
          let q = sb
            .from("withdrawals")
            .select("id", { count: "exact", head: true })
            .in("status", ["requested", "approved", "transferred", "needs_reconciliation"]);
          if (payoutsSeen) q = q.gt("updated_at", payoutsSeen);
          return q;
        }),
        safeCount(can("tasks.view"), () => {
          let q = sb
            .from("admin_tasks")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "in_progress", "blocked"]);
          if (tasksSeen) q = q.gt("updated_at", tasksSeen);
          return q;
        }),
        safeCount(can("orders.fulfill"), () => {
          let q = sb
            .from("orders")
            .select("id", { count: "exact", head: true })
            .eq("order_type", "service")
            .in("status", [
              "paid",
              "waiting_assignment",
              "academic_review",
              "in_progress",
              "revision_requested",
            ]);
          if (fulfillmentSeen) q = q.gt("updated_at", fulfillmentSeen);
          return q;
        }),
        safeCount(can("orders.view"), () => {
          let q = sb
            .from("custom_orders")
            .select("id", { count: "exact", head: true })
            .eq("status", "submitted");
          if (poSeen) q = q.gt("updated_at", poSeen);
          return q;
        }),
        safeCount(can("orders.view"), () => {
          let q = sb
            .from("po_payments")
            .select("id", { count: "exact", head: true })
            .eq("status", "submitted");
          if (poSeen) q = q.gt("updated_at", poSeen);
          return q;
        }),
        safeCount(can("security.alerts.read") || can("settings.view"), () => {
          let q = sb
            .from("security_alerts")
            .select("id", { count: "exact", head: true })
            .in("status", ["OPEN", "INVESTIGATING"]);
          if (securitySeen) q = q.gt("last_triggered_at", securitySeen);
          return q;
        }),
        socialQueuePromise,
      ]);

      return {
        forbidden: false as const,
        badges: {
          ...EMPTY_ADMIN_BADGES,
          sellers,
          productModeration,
          serviceModeration: serviceReview + serviceComplaints,
          orders,
          chats,
          payments,
          topups,
          refunds,
          payouts,
          tasks,
          fulfillment,
          po: poSubmitted + poPaymentsWaiting,
          security,
          socialReports,
        } satisfies AdminBadges,
      };
    }),
  );

/* ------------------------------------------------------------------ */
/* Kategori                                                             */
/* ------------------------------------------------------------------ */

export const listCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    const helpers = await authz();
    const canRead =
      (await helpers
        .assertPermission(ctx, "products.view")
        .then(() => true)
        .catch(() => false)) ||
      (await helpers
        .assertPermission(ctx, "services.view")
        .then(() => true)
        .catch(() => false));
    if (!canRead) return { forbidden: true as const, permission: "products.view", items: [] };

    const query = (columns: string) =>
      (ctx.supabase as any)
        .from("categories")
        .select(columns)
        .is("deleted_at", null)
        .order("sort_order");
    let { data, error } = await query("id, name, slug, kind, is_active, icon, tone, image_url");
    // Sebelum migrasi image_url diterapkan, daftar tetap bisa dimuat.
    if (error && /image_url/.test(error.message)) {
      ({ data } = await query("id, name, slug, kind, is_active, icon, tone"));
    }
    return { forbidden: false as const, items: data ?? [] };
  });

const categoryInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(80),
  kind: z.enum(["product", "service"]),
  isActive: z.boolean().default(true),
  icon: z
    .enum(CATEGORY_ICON_KEYS as [CategoryIconKey, ...CategoryIconKey[]])
    .nullable()
    .optional(),
  tone: z
    .enum(CATEGORY_TONE_KEYS as [CategoryTone, ...CategoryTone[]])
    .nullable()
    .optional(),
  /** Gambar ikon hasil unggah admin; hanya path bucket kategori yang diterima. */
  imageUrl: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/api\/public\/catalog-image\/categories\/[A-Za-z0-9._-]+$/, "Gambar tidak valid.")
    .nullable()
    .optional(),
});

export const saveCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => categoryInput.parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "categories.manage", async (helpers) => {
      const basePayload = {
        name: data.name,
        kind: data.kind,
        is_active: data.isActive,
        ...(data.icon !== undefined ? { icon: data.icon } : {}),
        ...(data.tone !== undefined ? { tone: data.tone } : {}),
        ...(data.imageUrl !== undefined ? { image_url: data.imageUrl } : {}),
      };
      const failure = (err: { code?: string | null; message?: string | null }) => ({
        forbidden: false as const,
        ok: false,
        message: safeDbErrorMessage(err, "Kategori gagal disimpan."),
      });

      if (data.id) {
        const { data: before } = await context.supabase
          .from("categories")
          .select("*")
          .eq("id", data.id)
          .maybeSingle();
        if (!before) {
          return { forbidden: false as const, ok: false, message: "Kategori tidak ditemukan." };
        }
        // Pertahankan slug eksisting pada update agar URL katalog publik dan bookmark tidak rusak.
        const { data: after, error } = await context.supabase
          .from("categories")
          .update(basePayload)
          .eq("id", data.id)
          .select()
          .maybeSingle();
        if (error) return failure(error);
        if (!after) {
          return {
            forbidden: false as const,
            ok: false,
            message: "Kategori tidak dapat diperbarui atau akses ditolak.",
          };
        }
        await helpers.writeAudit(context as Ctx, {
          action: "category.update",
          entityType: "categories",
          entityId: data.id,
          before,
          after,
        });
        await clearCatalogCaches(["catalog:categories", "catalog:home"]);
        return { forbidden: false as const, ok: true, message: "Kategori diperbarui." };
      }

      const { data: after, error } = await context.supabase
        .from("categories")
        .insert({ ...basePayload, slug: helpers.slugify(data.name) })
        .select()
        .maybeSingle();
      if (error) return failure(error);
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Kategori gagal dibuat atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "category.create",
        entityType: "categories",
        entityId: after.id,
        after,
      });
      await clearCatalogCaches(["catalog:categories", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: "Kategori dibuat." };
    }),
  );

/* ------------------------------------------------------------------ */
/* Produk digital                                                       */
/* ------------------------------------------------------------------ */

const listQuery = z.object({
  search: z.string().trim().max(120).optional().default(""),
  status: z.enum(["all", "draft", "published", "archived"]).optional().default("all"),
  page: z.number().int().min(1).optional().default(1),
  pageSize: z.number().int().min(5).max(50).optional().default(10),
});

export const listAdminProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => listQuery.parse(d ?? {}))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "products.view", async () => {
      const from = (data.page - 1) * data.pageSize;
      let q = context.supabase
        .from("digital_products")
        .select(
          "id, name, slug, status, price, discount_price, sold_count, updated_at, category_id, short_description, description, thumbnail_url, download_limit, validity_days, delivery_mode",
          {
            count: "exact",
          },
        )
        .is("deleted_at", null)
        // Halaman ini khusus Produk Platform Store; produk seller dikelola lewat
        // moderasi (admin/seller.produk.tsx), bukan form umum ini.
        .is("store_id", null);

      const term = sanitizeSearchTerm(data.search ?? "");
      if (term) q = q.ilike("name", `%${term}%`);
      if (data.status !== "all") q = q.eq("status", data.status);

      const {
        data: items,
        count,
        error,
      } = await q.order("updated_at", { ascending: false }).range(from, from + data.pageSize - 1);

      if (error)
        return {
          forbidden: false as const,
          items: [],
          total: 0,
          error: "Data produk tidak dapat dimuat.",
        };
      return { forbidden: false as const, items: items ?? [], total: count ?? 0, error: null };
    }),
  );

const thumbnailInput = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https?:\/\//.test(v) || v.startsWith("/api/public/catalog-image/"), {
    message: "Gambar tidak valid",
  });

const productInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(3, "Nama minimal 3 karakter").max(120),
  categoryId: z.string().uuid().nullable().optional(),
  shortDescription: z.string().trim().max(240).optional().default(""),
  description: z.string().trim().max(5000).optional().default(""),
  thumbnailUrl: thumbnailInput.optional(),
  price: z.number().int().min(0).max(1_000_000_000),
  discountPrice: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  downloadLimit: z.number().int().min(1).max(100).default(5),
  validityDays: z.number().int().min(1).max(3650).default(365),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
});

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => productInput.parse(d))
  .handler(async ({ context, data }) => {
    const permission = data.id ? "products.update" : "products.create";
    return guard(context as Ctx, permission, async (helpers) => {
      if (data.discountPrice != null && data.discountPrice >= data.price) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Harga diskon harus lebih kecil dari harga normal.",
        };
      }

      const basePayload = {
        name: data.name,
        category_id: data.categoryId ?? null,
        short_description: data.shortDescription || null,
        description: data.description || null,
        thumbnail_url: data.thumbnailUrl || null,
        price: data.price,
        discount_price: data.discountPrice ?? null,
        download_limit: data.downloadLimit,
        validity_days: data.validityDays,
        status: data.status,
      };

      if (data.id) {
        const { data: before } = await context.supabase
          .from("digital_products")
          .select("*")
          .eq("id", data.id)
          .maybeSingle();
        if (!before) {
          return { forbidden: false as const, ok: false, message: "Produk tidak ditemukan." };
        }
        if (before?.store_id != null) {
          return {
            forbidden: false as const,
            ok: false,
            message: "Produk seller dikelola lewat Moderasi Produk, bukan form ini.",
          };
        }
        // Pertahankan slug eksisting pada update agar tautan produk publik dan SEO tidak putus.
        const { data: after, error } = await context.supabase
          .from("digital_products")
          .update(basePayload)
          .eq("id", data.id)
          .is("store_id", null)
          .select()
          .maybeSingle();
        if (error) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Produk gagal diperbarui."),
          };
        }
        if (!after) {
          return {
            forbidden: false as const,
            ok: false,
            message: "Produk tidak dapat diperbarui atau akses ditolak.",
          };
        }
        await helpers.writeAudit(context as Ctx, {
          action: "product.update",
          entityType: "digital_products",
          entityId: data.id,
          before,
          after,
        });
        await clearCatalogCaches(["catalog:products", "catalog:product", "catalog:home"]);
        return { forbidden: false as const, ok: true, message: "Produk diperbarui." };
      }

      const { data: after, error } = await context.supabase
        .from("digital_products")
        .insert({ ...basePayload, slug: helpers.slugify(data.name) })
        .select()
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Produk gagal dibuat."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Produk gagal dibuat atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "product.create",
        entityType: "digital_products",
        entityId: after.id,
        after,
      });
      await clearCatalogCaches(["catalog:products", "catalog:product", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: "Produk dibuat." };
    });
  });

export const setProductStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ id: z.string().uuid(), status: z.enum(["draft", "published", "archived"]) })
      .parse(d),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "products.update", async (helpers) => {
      const { data: before } = await context.supabase
        .from("digital_products")
        .select("id, status, store_id")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) return { forbidden: false as const, ok: false, message: "Produk tidak ditemukan." };
      if (before.store_id != null) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Produk seller dikelola lewat Moderasi Produk, bukan halaman ini.",
        };
      }
      const { data: after, error } = await context.supabase
        .from("digital_products")
        .update({ status: data.status })
        .eq("id", data.id)
        .is("store_id", null)
        .select("id, status")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Status produk gagal diperbarui."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Status produk tidak dapat diperbarui atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: data.status === "published" ? "product.publish" : "product.unpublish",
        entityType: "digital_products",
        entityId: data.id,
        before,
        after: { status: data.status },
      });
      await clearCatalogCaches(["catalog:products", "catalog:product", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: `Status produk: ${data.status}.` };
    }),
  );

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "products.delete", async (helpers) => {
      const { data: before } = await context.supabase
        .from("digital_products")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) {
        return { forbidden: false as const, ok: false, message: "Produk tidak ditemukan." };
      }
      if (before?.store_id != null) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Produk seller diarsipkan lewat Moderasi Produk, bukan form ini.",
        };
      }
      const deletedAt = new Date().toISOString();
      const { data: after, error } = await context.supabase
        .from("digital_products")
        .update({ deleted_at: deletedAt, status: "archived" })
        .eq("id", data.id)
        .is("store_id", null)
        .select("id")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Produk gagal dihapus."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Produk tidak dapat dihapus atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "product.delete",
        entityType: "digital_products",
        entityId: data.id,
        before,
        after: { deleted_at: deletedAt },
        reason: "Soft delete dari dashboard admin",
      });
      await clearCatalogCaches(["catalog:products", "catalog:product", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: "Produk dihapus (soft delete)." };
    }),
  );

/* ------------------------------------------------------------------ */
/* Layanan akademik                                                     */
/* ------------------------------------------------------------------ */

const SERVICE_SORTS = {
  updated_desc: { column: "updated_at", ascending: false },
  created_desc: { column: "created_at", ascending: false },
  name_asc: { column: "name", ascending: true },
  name_desc: { column: "name", ascending: false },
} as const;

const adminServiceListQuery = listQuery.extend({
  categoryId: z.string().uuid().nullable().optional().default(null),
  sort: z
    .enum(Object.keys(SERVICE_SORTS) as [keyof typeof SERVICE_SORTS])
    .optional()
    .default("updated_desc"),
});

export const listAdminServices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => adminServiceListQuery.parse(d ?? {}))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.view", async () => {
      const from = (data.page - 1) * data.pageSize;
      let q = context.supabase
        .from("services")
        .select(
          "id, name, slug, status, order_capacity, created_at, updated_at, category_id, short_description, description, thumbnail_url, requirements_note, category:categories!services_category_id_fkey(id, name), service_packages(id, name, price, estimated_days, is_active)",
          { count: "exact" },
        )
        .is("deleted_at", null);

      const term = sanitizeSearchTerm(data.search ?? "");
      if (term) q = q.ilike("name", `%${term}%`);
      if (data.status !== "all") q = q.eq("status", data.status);
      if (data.categoryId) q = q.eq("category_id", data.categoryId);

      const sort = SERVICE_SORTS[data.sort];
      const {
        data: items,
        count,
        error,
      } = await q
        .order(sort.column, { ascending: sort.ascending })
        .order("id", { ascending: true })
        .range(from, from + data.pageSize - 1);

      if (error)
        return {
          forbidden: false as const,
          items: [],
          total: 0,
          error: "Data layanan tidak dapat dimuat.",
        };
      return { forbidden: false as const, items: items ?? [], total: count ?? 0, error: null };
    }),
  );

/** Angka ringkasan dari database; null bila hitungan gagal (jangan ditebak). */
export const getAdminServiceStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "services.view", async () => {
      const sb = (context as Ctx).supabase;
      const count = (status?: string) => {
        let q = sb.from("services").select("id", { count: "exact", head: true });
        q = q.is("deleted_at", null);
        return status ? q.eq("status", status) : q;
      };
      const [total, published, draft, archived, moderation] = await Promise.all([
        count(),
        count("published"),
        count("draft"),
        count("archived"),
        sb
          .from("marketplace_services")
          .select("id", { count: "exact", head: true })
          .eq("status", "in_review"),
      ]);
      const value = (r: { count: number | null; error: unknown }) => (r.error ? null : r.count);
      return {
        forbidden: false as const,
        total: value(total),
        published: value(published),
        draft: value(draft),
        archived: value(archived),
        pendingModeration: value(moderation),
      };
    }),
  );

const serviceInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(3, "Nama minimal 3 karakter").max(120),
  categoryId: z.string().uuid().nullable().optional(),
  shortDescription: z.string().trim().max(240).optional().default(""),
  description: z.string().trim().max(5000).optional().default(""),
  thumbnailUrl: thumbnailInput.optional(),
  requirementsNote: z.string().trim().max(2000).optional().default(""),
  orderCapacity: z.number().int().min(0).max(10000).nullable().optional(),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
});

export const saveService = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => serviceInput.parse(d))
  .handler(async ({ context, data }) => {
    const permission = data.id ? "services.update" : "services.create";
    return guard(context as Ctx, permission, async (helpers) => {
      let academicCategoryId: string | null = null;
      if (data.categoryId) {
        const { data: cat } = await context.supabase
          .from("categories")
          .select("slug")
          .eq("id", data.categoryId)
          .maybeSingle();
        const { isAcademicCategorySlug } = await import("./service-types");
        if (isAcademicCategorySlug(cat?.slug)) academicCategoryId = data.categoryId;
      }
      const basePayload = {
        name: data.name,
        category_id: data.categoryId ?? null,
        short_description: data.shortDescription || null,
        description: data.description || null,
        thumbnail_url: data.thumbnailUrl || null,
        requirements_note: data.requirementsNote || null,
        order_capacity: data.orderCapacity ?? null,
        status: data.status,
        academic_category_id: academicCategoryId,
      };

      if (data.id) {
        const { data: before } = await context.supabase
          .from("services")
          .select("*")
          .eq("id", data.id)
          .maybeSingle();
        if (!before) {
          return { forbidden: false as const, ok: false, message: "Layanan tidak ditemukan." };
        }
        // Pertahankan slug eksisting pada update agar URL halaman layanan tidak berubah.
        const { data: after, error } = await context.supabase
          .from("services")
          .update(basePayload)
          .eq("id", data.id)
          .select()
          .maybeSingle();
        if (error) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Layanan gagal diperbarui."),
          };
        }
        if (!after) {
          return {
            forbidden: false as const,
            ok: false,
            message: "Layanan tidak dapat diperbarui atau akses ditolak.",
          };
        }
        await helpers.writeAudit(context as Ctx, {
          action: "service.update",
          entityType: "services",
          entityId: data.id,
          before,
          after,
        });
        await clearCatalogCaches(["catalog:platform-services", "catalog:home"]);
        return { forbidden: false as const, ok: true, message: "Layanan diperbarui." };
      }

      const { data: after, error } = await context.supabase
        .from("services")
        .insert({ ...basePayload, slug: helpers.slugify(data.name) })
        .select()
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Layanan gagal dibuat."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Layanan gagal dibuat atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "service.create",
        entityType: "services",
        entityId: after.id,
        after,
      });
      await clearCatalogCaches(["catalog:platform-services", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: "Layanan dibuat." };
    });
  });

export const setServiceStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ id: z.string().uuid(), status: z.enum(["draft", "published", "archived"]) })
      .parse(d),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.update", async (helpers) => {
      const { data: before } = await context.supabase
        .from("services")
        .select("id, status")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) {
        return { forbidden: false as const, ok: false, message: "Layanan tidak ditemukan." };
      }
      const { data: after, error } = await context.supabase
        .from("services")
        .update({ status: data.status })
        .eq("id", data.id)
        .select("id, status")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Status layanan gagal diperbarui."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Status layanan tidak dapat diperbarui atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action:
          data.status === "published"
            ? "service.publish"
            : data.status === "archived"
              ? "service.archive"
              : "service.unpublish",
        entityType: "services",
        entityId: data.id,
        before,
        after: { status: data.status },
      });
      await clearCatalogCaches(["catalog:platform-services", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: `Status layanan: ${data.status}.` };
    }),
  );

export const deleteService = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.delete", async (helpers) => {
      const { data: before } = await context.supabase
        .from("services")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) {
        return { forbidden: false as const, ok: false, message: "Layanan tidak ditemukan." };
      }
      const deletedAt = new Date().toISOString();
      const { data: after, error } = await context.supabase
        .from("services")
        .update({ deleted_at: deletedAt, status: "archived" })
        .eq("id", data.id)
        .select("id")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Layanan gagal dihapus."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Layanan tidak dapat dihapus atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "service.delete",
        entityType: "services",
        entityId: data.id,
        before,
        after: { deleted_at: deletedAt },
        reason: "Soft delete dari dashboard admin",
      });
      await clearCatalogCaches(["catalog:platform-services", "catalog:home"]);
      return { forbidden: false as const, ok: true, message: "Layanan dihapus (soft delete)." };
    }),
  );

/* ------------------------------------------------------------------ */
/* Paket & add-on layanan                                               */
/* ------------------------------------------------------------------ */

export const listServiceOptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ serviceId: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.view", async () => {
      const [pkg, addon] = await Promise.all([
        context.supabase
          .from("service_packages")
          .select("*")
          .eq("service_id", data.serviceId)
          .order("sort_order", { ascending: true }),
        context.supabase
          .from("service_addons")
          .select("*")
          .eq("service_id", data.serviceId)
          .order("sort_order", { ascending: true }),
      ]);
      return {
        forbidden: false as const,
        packages: pkg.data ?? [],
        addons: addon.data ?? [],
        error: pkg.error || addon.error ? "Data paket tidak dapat dimuat." : null,
      };
    }),
  );

const packageInput = z.object({
  id: z.string().uuid().optional(),
  serviceId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(""),
  price: z.number().int().min(0).max(1_000_000_000),
  estimatedDays: z.number().int().min(1).max(365).default(1),
  freeRevisions: z.number().int().min(0).max(50).default(0),
  slaHours: z.number().int().min(0).max(8760).nullable().optional(),
  priority: z.enum(["normal", "priority", "express"]).default("normal"),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export const saveServicePackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => packageInput.parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, data.id ? "services.update" : "services.create", async (helpers) => {
      const mutableFields = {
        name: data.name,
        description: data.description || null,
        price: data.price,
        estimated_days: data.estimatedDays,
        free_revisions: data.freeRevisions,
        sla_hours: data.slaHours ?? null,
        priority: data.priority,
        is_active: data.isActive,
        sort_order: data.sortOrder,
      };
      // Kunci service_id saat update agar paket milik layanan lain tidak bisa diambil alih.
      const q = data.id
        ? context.supabase
            .from("service_packages")
            .update(mutableFields)
            .eq("id", data.id)
            .eq("service_id", data.serviceId)
            .select()
            .maybeSingle()
        : context.supabase
            .from("service_packages")
            .insert({ ...mutableFields, service_id: data.serviceId })
            .select()
            .maybeSingle();
      const { data: after, error } = await q;
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Paket layanan gagal disimpan."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Paket tidak ditemukan pada layanan ini atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: data.id ? "service_package.update" : "service_package.create",
        entityType: "service_packages",
        entityId: after.id,
        after,
      });
      await clearCatalogCaches(["catalog:platform-services"]);
      return {
        forbidden: false as const,
        ok: true,
        message: data.id ? "Paket diperbarui." : "Paket ditambahkan.",
      };
    }),
  );

export const deleteServicePackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.delete", async (helpers) => {
      const { data: before } = await context.supabase
        .from("service_packages")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) {
        return { forbidden: false as const, ok: false, message: "Paket tidak ditemukan." };
      }
      const { data: deleted, error } = await context.supabase
        .from("service_packages")
        .delete()
        .eq("id", data.id)
        .select("id")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Paket layanan gagal dihapus."),
        };
      }
      if (!deleted) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Paket tidak dapat dihapus atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "service_package.delete",
        entityType: "service_packages",
        entityId: data.id,
        before,
      });
      await clearCatalogCaches(["catalog:platform-services"]);
      return { forbidden: false as const, ok: true, message: "Paket dihapus." };
    }),
  );

const addonInput = z.object({
  id: z.string().uuid().optional(),
  serviceId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(""),
  price: z.number().int().min(0).max(1_000_000_000),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export const saveServiceAddon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => addonInput.parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, data.id ? "services.update" : "services.create", async (helpers) => {
      const mutableFields = {
        name: data.name,
        description: data.description || null,
        price: data.price,
        is_active: data.isActive,
        sort_order: data.sortOrder,
      };
      // Kunci service_id saat update agar add-on milik layanan lain tidak bisa diambil alih.
      const q = data.id
        ? context.supabase
            .from("service_addons")
            .update(mutableFields)
            .eq("id", data.id)
            .eq("service_id", data.serviceId)
            .select()
            .maybeSingle()
        : context.supabase
            .from("service_addons")
            .insert({ ...mutableFields, service_id: data.serviceId })
            .select()
            .maybeSingle();
      const { data: after, error } = await q;
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Add-on layanan gagal disimpan."),
        };
      }
      if (!after) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Add-on tidak ditemukan pada layanan ini atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: data.id ? "service_addon.update" : "service_addon.create",
        entityType: "service_addons",
        entityId: after.id,
        after,
      });
      await clearCatalogCaches(["catalog:platform-services"]);
      return {
        forbidden: false as const,
        ok: true,
        message: data.id ? "Add-on diperbarui." : "Add-on ditambahkan.",
      };
    }),
  );

export const deleteServiceAddon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "services.delete", async (helpers) => {
      const { data: before } = await context.supabase
        .from("service_addons")
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (!before) {
        return { forbidden: false as const, ok: false, message: "Add-on tidak ditemukan." };
      }
      const { data: deleted, error } = await context.supabase
        .from("service_addons")
        .delete()
        .eq("id", data.id)
        .select("id")
        .maybeSingle();
      if (error) {
        return {
          forbidden: false as const,
          ok: false,
          message: safeDbErrorMessage(error, "Add-on layanan gagal dihapus."),
        };
      }
      if (!deleted) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Add-on tidak dapat dihapus atau akses ditolak.",
        };
      }
      await helpers.writeAudit(context as Ctx, {
        action: "service_addon.delete",
        entityType: "service_addons",
        entityId: data.id,
        before,
      });
      await clearCatalogCaches(["catalog:platform-services"]);
      return { forbidden: false as const, ok: true, message: "Add-on dihapus." };
    }),
  );

/* ------------------------------------------------------------------ */
/* Pengguna, peran, izin                                                */
/* ------------------------------------------------------------------ */

const ALL_ROLES = [
  "customer",
  "seller",
  "operator",
  "support",
  "finance",
  "admin",
  "super_admin",
] as const;

export const listAdminUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        search: z.string().trim().max(120).optional().default(""),
        role: z
          .enum(["all", ...ALL_ROLES])
          .optional()
          .default("all"),
        page: z.number().int().min(1).optional().default(1),
        pageSize: z.number().int().min(5).max(50).optional().default(10),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "users.view", async () => {
      const from = (data.page - 1) * data.pageSize;

      // Filter berdasarkan peran dilakukan SEBELUM pagination agar halaman & total akurat.
      let roleUserIds: string[] | null = null;
      if (data.role !== "all") {
        const { data: matchingRoles, error: roleErr } = await context.supabase
          .from("user_roles")
          .select("user_id")
          .eq("role", data.role);
        if (roleErr) {
          return {
            forbidden: false as const,
            items: [],
            total: 0,
            error: "Data peran pengguna tidak dapat dimuat.",
          };
        }
        roleUserIds = Array.from(
          new Set((matchingRoles ?? []).map((r: { user_id: string }) => r.user_id)),
        );
        if (roleUserIds.length === 0) {
          return { forbidden: false as const, items: [], total: 0, error: null };
        }
      }

      let q = context.supabase
        .from("profiles")
        .select("id, full_name, email, phone, created_at", { count: "exact" });

      if (roleUserIds) q = q.in("id", roleUserIds);

      const s = sanitizeSearchTerm(data.search ?? "");
      if (s) q = q.or(`email.ilike.%${s}%,full_name.ilike.%${s}%`);

      const {
        data: profiles,
        count,
        error,
      } = await q.order("created_at", { ascending: false }).range(from, from + data.pageSize - 1);

      if (error)
        return {
          forbidden: false as const,
          items: [],
          total: 0,
          error: "Data pengguna tidak dapat dimuat.",
        };

      const ids = (profiles ?? []).map((p: { id: string }) => p.id);
      const { data: roleRows } = ids.length
        ? await context.supabase.from("user_roles").select("user_id, role").in("user_id", ids)
        : { data: [] };

      const rolesByUser = new Map<string, string[]>();
      for (const r of roleRows ?? []) {
        const list = rolesByUser.get(r.user_id) ?? [];
        list.push(r.role);
        rolesByUser.set(r.user_id, list);
      }

      const items = (profiles ?? []).map((p: any) => ({
        userId: p.id as string,
        fullName: p.full_name as string | null,
        email: p.email as string | null,
        phone: p.phone as string | null,
        createdAt: p.created_at as string,
        roles: rolesByUser.get(p.id) ?? [],
      }));

      return { forbidden: false as const, items, total: count ?? 0, error: null };
    }),
  );

export const changeUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        role: z.enum(ALL_ROLES),
        action: z.enum(["assign", "remove"]),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "roles.manage", async (helpers) => {
      const ctx = context as Ctx;

      if (data.userId === ctx.userId) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Anda tidak dapat mengubah peran akun sendiri (proteksi privilege escalation).",
        };
      }

      const access = await helpers.loadAccess(ctx);
      if (data.role === "super_admin" && !access.isSuperAdmin) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Hanya super admin yang dapat memberi peran super admin.",
        };
      }

      if (data.action === "remove" && data.role === "super_admin") {
        const { count } = await ctx.supabase
          .from("user_roles")
          .select("id", { count: "exact", head: true })
          .eq("role", "super_admin");
        if ((count ?? 0) <= 1) {
          return {
            forbidden: false as const,
            ok: false,
            message: "Super admin terakhir tidak boleh dihapus.",
          };
        }
      }

      if (data.action === "assign") {
        const { error } = await ctx.supabase
          .from("user_roles")
          .insert({ user_id: data.userId, role: data.role });
        if (error && !error.message.includes("duplicate")) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Peran pengguna gagal ditambahkan."),
          };
        }
      } else {
        const { error } = await ctx.supabase
          .from("user_roles")
          .delete()
          .eq("user_id", data.userId)
          .eq("role", data.role);
        if (error) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Peran pengguna gagal dicabut."),
          };
        }
      }

      await helpers.writeAudit(ctx, {
        action: data.action === "assign" ? "user_role.assign" : "user_role.remove",
        entityType: "user_roles",
        entityId: data.userId,
        after: { role: data.role, action: data.action },
      });

      return {
        forbidden: false as const,
        ok: true,
        message:
          data.action === "assign"
            ? `Peran ${data.role} ditambahkan.`
            : `Peran ${data.role} dicabut.`,
      };
    }),
  );

export const getPermissionMatrix = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "permissions.view", async () => {
      const [{ data: perms }, { data: mapping }] = await Promise.all([
        context.supabase
          .from("permissions")
          .select("key, group_name, description, is_transactional")
          .order("key"),
        context.supabase.from("role_permissions").select("role, permission_key"),
      ]);
      return {
        forbidden: false as const,
        permissions: perms ?? [],
        mapping: mapping ?? [],
        roles: ALL_ROLES as unknown as string[],
      };
    }),
  );

export const setRolePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        role: z.enum(ALL_ROLES),
        permissionKey: z.string().min(3).max(80),
        enabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "permissions.manage", async (helpers) => {
      const ctx = context as Ctx;
      const access = await helpers.loadAccess(ctx);

      if (access.roles.includes(data.role) && !access.isSuperAdmin) {
        return {
          forbidden: false as const,
          ok: false,
          message: "Anda tidak dapat mengubah izin peran milik sendiri.",
        };
      }
      if (data.role === "super_admin") {
        return {
          forbidden: false as const,
          ok: false,
          message: "Izin super admin dikunci oleh sistem.",
        };
      }

      if (data.enabled) {
        const { error } = await ctx.supabase
          .from("role_permissions")
          .insert({ role: data.role, permission_key: data.permissionKey, granted_by: ctx.userId });
        if (error && !error.message.includes("duplicate")) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Izin peran gagal diaktifkan."),
          };
        }
      } else {
        const { error } = await ctx.supabase
          .from("role_permissions")
          .delete()
          .eq("role", data.role)
          .eq("permission_key", data.permissionKey);
        if (error) {
          return {
            forbidden: false as const,
            ok: false,
            message: safeDbErrorMessage(error, "Izin peran gagal dicabut."),
          };
        }
      }

      await helpers.writeAudit(ctx, {
        action: "role_permission.update",
        entityType: "role_permissions",
        after: { role: data.role, permission: data.permissionKey, enabled: data.enabled },
      });

      return { forbidden: false as const, ok: true, message: "Izin peran diperbarui." };
    }),
  );

/* ------------------------------------------------------------------ */
/* Audit log                                                            */
/* ------------------------------------------------------------------ */

export const listAuditLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        search: z.string().trim().max(120).optional().default(""),
        entityType: z.string().trim().max(60).optional().default(""),
        page: z.number().int().min(1).optional().default(1),
        pageSize: z.number().int().min(5).max(50).optional().default(15),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "audit_logs.view", async () => {
      const from = (data.page - 1) * data.pageSize;
      let q = context.supabase
        .from("audit_logs")
        .select(
          "id, action, entity_type, entity_id, actor_id, actor_role, reason, ip, created_at, before_json, after_json",
          {
            count: "exact",
          },
        );
      const term = sanitizeSearchTerm(data.search ?? "");
      if (term) q = q.ilike("action", `%${term}%`);
      if (data.entityType && data.entityType !== "all") {
        q = q.eq("entity_type", data.entityType);
      }

      const {
        data: items,
        count,
        error,
      } = await q.order("created_at", { ascending: false }).range(from, from + data.pageSize - 1);

      if (error)
        return {
          forbidden: false as const,
          items: [],
          total: 0,
          error: "Audit log tidak dapat dimuat.",
        };
      return { forbidden: false as const, items: items ?? [], total: count ?? 0, error: null };
    }),
  );
