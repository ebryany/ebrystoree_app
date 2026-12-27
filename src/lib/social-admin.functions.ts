/**
 * Server functions khusus Dashboard Social Media Command Center (`/see/as/socialadmin`).
 *
 * Keamanan ketat:
 * - Seluruh endpoint WAJIB melewati `assertSuperAdmin()` (mewajibkan cookie HMAC `adminVerified`
 *   dari `/as/feb/auth/admin` DAN role `super_admin` di `user_roles`).
 * - Seluruh mutasi dilindungi rate-limit `admin.social.decision` dan wajib menulis jejak
 *   audit (`writeAudit`) berprefiks `social.admin.*`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sanitizeSearchTerm } from "@/lib/utils";
import {
  DEFAULT_SOCIAL_GOVERNANCE_FLAGS,
  extractUrlHostname,
  isHostnameBlocked,
  isSocialTableMissingError,
  normalizeHandle,
  resolveEffectiveVerificationTier,
  type SocialCustomBadge,
  type SocialGovernanceFlags,
  type SocialModerationRuleType,
  type SocialReportStatus,
  type SocialSanctionType,
  type SocialVerificationCategory,
  type SocialVerificationRequestStatus,
  type SocialVerificationTier,
  type ThreadReportReason,
} from "./social-threads.shared";

type Ctx = { supabase: any; userId: string };

const authzMod = () => import("./authz.server");

async function getAdminDb(): Promise<any> {
  const mod = await import("@/integrations/supabase/client.server");
  return mod.supabaseAdmin as any;
}

function isMissingColumnError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null | undefined;
  return (
    String(e?.code ?? "") === "42703" ||
    String(e?.code ?? "") === "42P01" ||
    String(e?.code ?? "") === "PGRST205" ||
    String(e?.message ?? "").includes("does not exist") ||
    String(e?.message ?? "").includes("schema cache")
  );
}

async function superAdminGuard<T>(
  context: Ctx,
  capability: string,
  run: (helpers: Awaited<ReturnType<typeof authzMod>>, adminDb: any) => Promise<T>,
  opts?: { mutate?: boolean },
): Promise<T | { forbidden: true; permission: string } | { ok: false; error: string }> {
  const helpers = await authzMod();
  try {
    await helpers.assertSuperAdmin(context, {
      capability,
      endpoint: `serverFn:social-admin:${capability}`,
      routeTemplate: "/see/as/socialadmin/*",
    });
  } catch {
    return { forbidden: true as const, permission: "super_admin.required" };
  }

  if (opts?.mutate) {
    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(context.userId, "admin.social.decision");
    if (limited) return { ok: false as const, error: limited.error };
  }

  const adminDb = await getAdminDb();
  return run(helpers, adminDb);
}

type HydratedUserMini = {
  id: string;
  handle: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
  followersCount: number;
  verificationTier: SocialVerificationTier;
  verificationLabel: string | null;
  verificationExpiresAt: string | null;
  verificationLockHandle: boolean;
  verificationReviewRequired: boolean;
  customBadges: SocialCustomBadge[];
  store: { id: string; name: string; slug: string; status: string } | null;
};

async function hydrateUsersMini(
  adminDb: any,
  userIds: string[],
): Promise<Map<string, HydratedUserMini>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, HydratedUserMini>();
  if (!unique.length) return map;

  const [socialRes, profileRes, storeRes] = await Promise.all([
    (async () => {
      const v2 = await adminDb
        .from("social_profiles")
        .select(
          "user_id, handle, display_name, followers_count, verification_tier, verification_label, verification_expires_at, verification_lock_handle, verification_review_required, custom_badges",
        )
        .in("user_id", unique);
      if (v2.error && isMissingColumnError(v2.error)) {
        return adminDb
          .from("social_profiles")
          .select("user_id, handle, display_name, followers_count")
          .in("user_id", unique);
      }
      return v2;
    })(),
    adminDb.from("profiles").select("id, full_name, email, avatar_url").in("id", unique),
    adminDb
      .from("stores")
      .select("id, owner_id, name, slug, status, is_platform")
      .in("owner_id", unique)
      .eq("is_platform", false),
  ]);

  const spMap = new Map<string, any>((socialRes.data ?? []).map((r: any) => [r.user_id, r]));
  const prMap = new Map<string, any>((profileRes.data ?? []).map((r: any) => [r.id, r]));
  const stMap = new Map<string, any>((storeRes.data ?? []).map((s: any) => [s.owner_id, s]));

  for (const uid of unique) {
    const sp = spMap.get(uid);
    const pr = prMap.get(uid);
    const st = stMap.get(uid);
    const effectiveTier = resolveEffectiveVerificationTier(
      sp?.verification_tier,
      sp?.verification_expires_at,
    );
    map.set(uid, {
      id: uid,
      handle: String(sp?.handle ?? uid.slice(0, 8)),
      displayName: String(sp?.display_name ?? pr?.full_name ?? st?.name ?? "Pengguna Ebrystore"),
      email: pr?.email ? String(pr.email) : null,
      avatarUrl: pr?.avatar_url ? String(pr.avatar_url) : null,
      followersCount: Number(sp?.followers_count ?? 0),
      verificationTier: effectiveTier,
      verificationLabel: sp?.verification_label ? String(sp.verification_label) : null,
      verificationExpiresAt: sp?.verification_expires_at
        ? String(sp.verification_expires_at)
        : null,
      verificationLockHandle: Boolean(sp?.verification_lock_handle),
      verificationReviewRequired: Boolean(sp?.verification_review_required),
      customBadges: Array.isArray(sp?.custom_badges)
        ? (sp.custom_badges as SocialCustomBadge[])
        : [],
      store: st
        ? {
            id: String(st.id),
            name: String(st.name),
            slug: String(st.slug),
            status: String(st.status),
          }
        : null,
    });
  }

  return map;
}

async function notifyUserSafe(
  adminDb: any,
  payload: {
    recipientId: string;
    type: string;
    title: string;
    message: string;
    relatedType?: string;
    relatedId?: string | null;
  },
) {
  try {
    await adminDb.from("notifications").insert({
      recipient_id: payload.recipientId,
      type: payload.type,
      title: payload.title.slice(0, 120),
      message: payload.message.slice(0, 260),
      related_type: payload.relatedType ?? "social_governance",
      related_id: payload.relatedId ?? null,
    });
  } catch {
    /* notifikasi tidak boleh memblokir aksi utama */
  }
}

/* ------------------------------------------------------------------ */
/* 1. Ringkasan Eksekutif & Pulse Teras                                */
/* ------------------------------------------------------------------ */

export const getSocialAdminOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    superAdminGuard(context as Ctx, "social.overview.view", async (_helpers, adminDb) => {
      const { loadSocialGovernanceFlags } = await import("./social-governance.server");
      const now = Date.now();
      const iso24h = new Date(now - 24 * 3_600_000).toISOString();
      const iso7d = new Date(now - 7 * 24 * 3_600_000).toISOString();
      const iso30d = new Date(now - 30 * 24 * 3_600_000).toISOString();

      let migrationPending = false;

      const [
        flags,
        posts24hRes,
        posts7dRes,
        posts30dRes,
        reelsTotalRes,
        commercePostsRes,
        autoDmTotalRes,
        freebiesTotalRes,
        profilesTotalRes,
        openReportsRes,
        oldestReportRes,
        pendingVerifRes,
        verifiedUsersRes,
        reviewFlaggedRes,
        activeSanctionsRes,
        recentPosts7dRes,
        recentAuditsRes,
        onlinePresenceRes,
      ] = await Promise.all([
        loadSocialGovernanceFlags(adminDb),
        adminDb
          .from("social_posts")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .gte("created_at", iso24h),
        adminDb
          .from("social_posts")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .gte("created_at", iso7d),
        adminDb
          .from("social_posts")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .gte("created_at", iso30d),
        adminDb
          .from("social_posts")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .eq("post_kind", "reel"),
        adminDb
          .from("social_posts")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .or("attached_product_id.not.is.null,attached_service_id.not.is.null"),
        adminDb.from("social_post_auto_dm_deliveries").select("post_id", { count: "exact", head: true }),
        adminDb.from("social_post_freebies").select("post_id", { count: "exact", head: true }),
        adminDb.from("social_profiles").select("user_id", { count: "exact", head: true }),
        (async () => {
          const r = await adminDb
            .from("social_post_reports")
            .select("id, reason", { count: "exact" })
            .in("status", ["open", "reviewing"])
            .limit(200);
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return adminDb
              .from("social_post_reports")
              .select("id, reason", { count: "exact" })
              .limit(200);
          }
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_post_reports")
            .select("created_at")
            .in("status", ["open", "reviewing"])
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { data: null };
          }
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_verification_requests")
            .select("id", { count: "exact", head: true })
            .in("status", ["pending", "info_requested"]);
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { count: 0 };
          }
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_profiles")
            .select("user_id", { count: "exact", head: true })
            .neq("verification_tier", "none");
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { count: 0 };
          }
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_profiles")
            .select("user_id", { count: "exact", head: true })
            .eq("verification_review_required", true);
          if (r.error && isMissingColumnError(r.error)) return { count: 0 };
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_user_sanctions")
            .select("id, expires_at")
            .is("revoked_at", null)
            .limit(300);
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { data: [] };
          }
          return r;
        })(),
        adminDb
          .from("social_posts")
          .select(
            "author_id, post_kind, hashtags, likes_count, replies_count, reposts_count, created_at",
          )
          .is("deleted_at", null)
          .gte("created_at", iso7d)
          .order("created_at", { ascending: false })
          .limit(600),
        adminDb
          .from("audit_logs")
          .select("id, action, entity_type, entity_id, reason, actor_role, created_at")
          .like("action", "social.admin.%")
          .order("created_at", { ascending: false })
          .limit(12),
        (async () => {
          try {
            const { count } = await adminDb
              .schema("threads_presence_private")
              .from("members")
              .select("user_id", { count: "exact", head: true })
              .eq("sharing", true)
              .gt("active_until", new Date().toISOString());
            return Number(count ?? 0);
          } catch {
            return 0;
          }
        })(),
      ]);

      const recentPosts = (recentPosts7dRes.data ?? []) as Array<{
        author_id: string;
        post_kind?: string;
        hashtags?: string[] | null;
        likes_count?: number;
        replies_count?: number;
        reposts_count?: number;
        created_at: string;
      }>;

      const activeAuthors7d = new Set<string>();
      const tagFreq = new Map<string, number>();
      const dailyMap = new Map<string, { date: string; threads: number; reels: number }>();

      for (let i = 6; i >= 0; i--) {
        const d = new Date(now - i * 24 * 3_600_000).toISOString().slice(0, 10);
        dailyMap.set(d, { date: d, threads: 0, reels: 0 });
      }

      let engagementSum7d = 0;
      for (const row of recentPosts) {
        activeAuthors7d.add(row.author_id);
        engagementSum7d +=
          Number(row.likes_count ?? 0) +
          Number(row.replies_count ?? 0) +
          Number(row.reposts_count ?? 0);
        const dayKey = String(row.created_at ?? "").slice(0, 10);
        const bucket = dailyMap.get(dayKey);
        if (bucket) {
          if (row.post_kind === "reel") bucket.reels += 1;
          else bucket.threads += 1;
        }
        for (const tag of row.hashtags ?? []) {
          const clean = String(tag).toLowerCase();
          if (clean) tagFreq.set(clean, (tagFreq.get(clean) ?? 0) + 1);
        }
      }

      const reasonBreakdown: Record<ThreadReportReason, number> = {
        scam: 0,
        harassment: 0,
        inappropriate: 0,
        spam: 0,
        other: 0,
      };
      for (const rep of (openReportsRes.data ?? []) as Array<{ reason?: string }>) {
        const r = rep.reason as ThreadReportReason | undefined;
        if (r && r in reasonBreakdown) reasonBreakdown[r] += 1;
      }

      const activeSanctionsCount = (
        (activeSanctionsRes.data ?? []) as Array<{ expires_at?: string | null }>
      ).filter((s) => !s.expires_at || Date.parse(s.expires_at) > now).length;

      const topHashtags = Array.from(tagFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([tag, count]) => ({ tag, count }));

      const oldestOpenAt = (oldestReportRes as any)?.data?.created_at ?? null;
      const oldestOpenHours = oldestOpenAt
        ? Math.max(0, Math.round((now - Date.parse(String(oldestOpenAt))) / 3_600_000))
        : 0;

      const recentAudits: Array<{
        id: string;
        action: string;
        entityType: string;
        entityId: string | null;
        reason: string | null;
        createdAt: string;
      }> = (recentAuditsRes.data ?? []).map((a: any) => ({
        id: String(a.id),
        action: String(a.action),
        entityType: String(a.entity_type ?? ""),
        entityId: a.entity_id ? String(a.entity_id) : null,
        reason: a.reason ? String(a.reason) : null,
        createdAt: String(a.created_at),
      }));

      return {
        forbidden: false as const,
        migrationPending,
        flags,
        kpis: {
          posts24h: Number(posts24hRes.count ?? 0),
          posts7d: Number(posts7dRes.count ?? 0),
          posts30d: Number(posts30dRes.count ?? 0),
          reelsTotal: Number(reelsTotalRes.count ?? 0),
          commercePostsTotal: Number(commercePostsRes.count ?? 0),
          autoDmDeliveriesTotal: Number(autoDmTotalRes.count ?? 0),
          freebiesTotal: Number(freebiesTotalRes.count ?? 0),
          profilesTotal: Number(profilesTotalRes.count ?? 0),
          activeAuthors7d: activeAuthors7d.size,
          avgEngagement7d: recentPosts.length
            ? Number((engagementSum7d / recentPosts.length).toFixed(1))
            : 0,
          openReports: Number(openReportsRes.count ?? 0),
          oldestOpenHours,
          pendingVerifications: Number((pendingVerifRes as any)?.count ?? 0),
          verifiedCreators: Number((verifiedUsersRes as any)?.count ?? 0),
          verificationReviewFlagged: Number((reviewFlaggedRes as any)?.count ?? 0),
          activeSanctions: activeSanctionsCount,
          onlineOptInCount: onlinePresenceRes,
        },
        reasonBreakdown,
        dailyTrend: Array.from(dailyMap.values()),
        topHashtags,
        recentAudits,
      };
    }),
  );

/* ------------------------------------------------------------------ */
/* 2. Antrean Moderasi Laporan (Trust & Safety Queue)                  */
/* ------------------------------------------------------------------ */

export const listSocialReportsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        status: z
          .enum(["open", "reviewing", "resolved_removed", "resolved_dismissed", "all"])
          .default("open"),
        reason: z
          .enum(["all", "scam", "harassment", "inappropriate", "spam", "other"])
          .default("all"),
        limit: z.number().int().min(10).max(100).default(40),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(context as Ctx, "social.reports.moderate", async (_helpers, adminDb) => {
      let migrationPending = false;
      let query = adminDb
        .from("social_post_reports")
        .select(
          "id, post_id, reporter_id, reason, details, status, priority, reviewed_by, reviewed_at, resolution_action, resolution_note, created_at",
        )
        .order("priority", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(data.limit);

      if (data.status === "open") {
        query = query.in("status", ["open", "reviewing"]);
      } else if (data.status !== "all") {
        query = query.eq("status", data.status);
      }
      if (data.reason !== "all") {
        query = query.eq("reason", data.reason);
      }

      let { data: rows, error } = await query;
      if (error && isMissingColumnError(error)) {
        migrationPending = true;
        let fallback = adminDb
          .from("social_post_reports")
          .select("id, post_id, reporter_id, reason, details, created_at")
          .order("created_at", { ascending: false })
          .limit(data.limit);
        if (data.reason !== "all") fallback = fallback.eq("reason", data.reason);
        const fbRes = await fallback;
        rows = (fbRes.data ?? []).map((r: any) => ({
          ...r,
          status: "open",
          priority: r.reason === "scam" || r.reason === "harassment" ? 3 : 2,
        }));
        error = fbRes.error;
      }

      if (error || !Array.isArray(rows)) {
        return { forbidden: false as const, migrationPending, items: [] };
      }

      const postIds = Array.from(new Set(rows.map((r: any) => String(r.post_id))));
      const reporterIds = rows.map((r: any) => String(r.reporter_id));

      const { data: posts } = postIds.length
        ? await adminDb
            .from("social_posts")
            .select(
              "id, author_id, parent_id, post_kind, body, media, video_url, has_freebie, auto_dm_keyword, deleted_at, created_at",
            )
            .in("id", postIds)
        : { data: [] };

      const postMap = new Map<string, any>((posts ?? []).map((p: any) => [String(p.id), p]));
      const authorIds = (posts ?? []).map((p: any) => String(p.author_id));
      const usersMap = await hydrateUsersMini(adminDb, [...reporterIds, ...authorIds]);

      // Count how many reports target each post in this result set
      const reportCountByPost = new Map<string, number>();
      for (const r of rows) {
        const pid = String(r.post_id);
        reportCountByPost.set(pid, (reportCountByPost.get(pid) ?? 0) + 1);
      }

      const items = rows.map((r: any) => {
        const post = postMap.get(String(r.post_id));
        const reporter = usersMap.get(String(r.reporter_id));
        const author = post ? usersMap.get(String(post.author_id)) : undefined;
        return {
          id: String(r.id),
          postId: String(r.post_id),
          reason: String(r.reason) as ThreadReportReason,
          details: String(r.details ?? ""),
          status: String(r.status ?? "open") as SocialReportStatus,
          priority: Number(r.priority ?? 2),
          createdAt: String(r.created_at),
          reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
          resolutionAction: r.resolution_action ? String(r.resolution_action) : null,
          resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
          reportCountForPost: reportCountByPost.get(String(r.post_id)) ?? 1,
          reporter: reporter
            ? { id: reporter.id, handle: reporter.handle, displayName: reporter.displayName }
            : { id: String(r.reporter_id), handle: "pengguna", displayName: "Pengguna" },
          post: post
            ? {
                id: String(post.id),
                postKind: post.post_kind === "reel" ? ("reel" as const) : ("thread" as const),
                isReply: Boolean(post.parent_id),
                body: String(post.body ?? ""),
                hasMedia: Array.isArray(post.media) && post.media.length > 0,
                hasVideo: Boolean(post.video_url),
                hasFreebie: Boolean(post.has_freebie),
                hasAutoDm: Boolean(post.auto_dm_keyword),
                deletedAt: post.deleted_at ? String(post.deleted_at) : null,
                createdAt: String(post.created_at),
                author: author ?? null,
              }
            : null,
        };
      });

      return { forbidden: false as const, migrationPending, items };
    }),
  );

export const getSocialReportDetailAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ reportId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) =>
    superAdminGuard(context as Ctx, "social.reports.moderate", async (_helpers, adminDb) => {
      const { getActiveUserSanctions } = await import("./social-governance.server");
      const { data: rep, error: repErr } = await adminDb
        .from("social_post_reports")
        .select("*")
        .eq("id", data.reportId)
        .maybeSingle();

      if (repErr || !rep) {
        return { forbidden: false as const, detail: null };
      }

      const [postRes, allReportsRes, freebieRes] = await Promise.all([
        adminDb.from("social_posts").select("*").eq("id", rep.post_id).maybeSingle(),
        adminDb
          .from("social_post_reports")
          .select("id, reporter_id, reason, details, status, created_at")
          .eq("post_id", rep.post_id)
          .order("created_at", { ascending: false })
          .limit(30),
        adminDb
          .from("social_post_freebies")
          .select("title, url, requires_follow, created_at")
          .eq("post_id", rep.post_id)
          .maybeSingle(),
      ]);

      const post = postRes.data;
      let parentPost: any = null;
      if (post?.parent_id) {
        const { data: pRow } = await adminDb
          .from("social_posts")
          .select("id, author_id, body, created_at, deleted_at")
          .eq("id", post.parent_id)
          .maybeSingle();
        parentPost = pRow ?? null;
      }

      const reporterIds = (allReportsRes.data ?? []).map((r: any) => String(r.reporter_id));
      const userIds = [
        ...reporterIds,
        post?.author_id ? String(post.author_id) : "",
        parentPost?.author_id ? String(parentPost.author_id) : "",
      ].filter(Boolean);

      const [usersMap, authorSanctions, authorReportHistoryRes] = await Promise.all([
        hydrateUsersMini(adminDb, userIds),
        post?.author_id
          ? getActiveUserSanctions(adminDb, String(post.author_id))
          : Promise.resolve([]),
        post?.author_id
          ? adminDb.from("social_posts").select("id").eq("author_id", post.author_id).limit(100)
          : Promise.resolve({ data: [] }),
      ]);

      let priorReportsOnAuthor = 0;
      const authorPostIds = (authorReportHistoryRes.data ?? []).map((x: any) => String(x.id));
      if (authorPostIds.length) {
        const { count } = await adminDb
          .from("social_post_reports")
          .select("id", { count: "exact", head: true })
          .in("post_id", authorPostIds);
        priorReportsOnAuthor = Number(count ?? 0);
      }

      // Generate short-lived (60s) admin preview URL for Reel videos even after takedown
      let adminSignedVideoUrl: string | null = null;
      if (post?.video_url && String(post.video_url).startsWith("/api/public/social-reel/")) {
        const storagePath = String(post.video_url).slice("/api/public/social-reel/".length);
        // SEC-014: Validasi regex UUID ketat sebelum memanggil createSignedUrl
        if (
          !storagePath.includes("..") &&
          /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:mp4|webm)$/i.test(storagePath)
        ) {
          try {
            const { data: signed } = await adminDb.storage
              .from("social-reels")
              .createSignedUrl(storagePath, 60);
            adminSignedVideoUrl = signed?.signedUrl ? String(signed.signedUrl) : null;
          } catch {
            adminSignedVideoUrl = null;
          }
        }
      }

      const allReports: Array<{
        id: string;
        reason: ThreadReportReason;
        details: string;
        status: string;
        createdAt: string;
        reporter: { id: string; handle: string; displayName: string };
      }> = (allReportsRes.data ?? []).map((r: any) => {
        const u = usersMap.get(String(r.reporter_id));
        return {
          id: String(r.id),
          reason: String(r.reason) as ThreadReportReason,
          details: String(r.details ?? ""),
          status: String(r.status ?? "open"),
          createdAt: String(r.created_at),
          reporter: u
            ? { id: u.id, handle: u.handle, displayName: u.displayName }
            : { id: String(r.reporter_id), handle: "pengguna", displayName: "Pengguna" },
        };
      });

      return {
        forbidden: false as const,
        detail: {
          report: {
            id: String(rep.id),
            postId: String(rep.post_id),
            reason: String(rep.reason) as ThreadReportReason,
            details: String(rep.details ?? ""),
            status: String(rep.status ?? "open") as SocialReportStatus,
            priority: Number(rep.priority ?? 2),
            createdAt: String(rep.created_at),
            resolutionNote: rep.resolution_note ? String(rep.resolution_note) : null,
          },
          allReports,
          post: post
            ? {
                id: String(post.id),
                postKind: post.post_kind === "reel" ? ("reel" as const) : ("thread" as const),
                body: String(post.body ?? ""),
                media: Array.isArray(post.media) ? post.media : [],
                videoUrl: post.video_url ? String(post.video_url) : null,
                adminSignedVideoUrl,
                videoDurationSec: post.video_duration_sec ? Number(post.video_duration_sec) : null,
                autoDmKeyword: post.auto_dm_keyword ? String(post.auto_dm_keyword) : null,
                autoDmMessage: post.auto_dm_message ? String(post.auto_dm_message) : null,
                deletedAt: post.deleted_at ? String(post.deleted_at) : null,
                moderationReason: post.moderation_reason ? String(post.moderation_reason) : null,
                createdAt: String(post.created_at),
                likesCount: Number(post.likes_count ?? 0),
                repliesCount: Number(post.replies_count ?? 0),
                viewsCount: Number(post.views_count ?? 0),
                author: usersMap.get(String(post.author_id)) ?? null,
              }
            : null,
          parentPost: parentPost
            ? {
                id: String(parentPost.id),
                body: String(parentPost.body ?? ""),
                createdAt: String(parentPost.created_at),
                author: usersMap.get(String(parentPost.author_id)) ?? null,
              }
            : null,
          freebie: freebieRes.data
            ? {
                title: String(freebieRes.data.title),
                url: String(freebieRes.data.url),
                domain: extractUrlHostname(String(freebieRes.data.url)),
                requiresFollow: Boolean(freebieRes.data.requires_follow),
              }
            : null,
          authorRisk: {
            priorReportsOnAuthor,
            activeSanctions: authorSanctions,
          },
        },
      };
    }),
  );

export const resolveSocialReportAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        reportId: z.string().uuid(),
        action: z.enum(["mark_reviewing", "dismiss", "remove_post", "remove_and_sanction"]),
        note: z.string().trim().min(8, "Catatan moderasi minimal 8 karakter.").max(500),
        sanctionType: z
          .enum(["warning", "mute_post", "ban_reel", "ban_autodm", "ban_freebie", "social_suspend"])
          .optional(),
        sanctionDurationHours: z.number().int().min(1).max(8760).nullable().optional(),
      })
      .superRefine((val, ctx) => {
        if (val.action === "remove_and_sanction" && !val.sanctionType) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["sanctionType"],
            message: "Jenis sanksi wajib dipilih untuk tindakan hapus + sanksi.",
          });
        }
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.reports.moderate",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { data: rep, error: repErr } = await adminDb
          .from("social_post_reports")
          .select("id, post_id, status, reason")
          .eq("id", data.reportId)
          .maybeSingle();

        if (repErr || !rep) {
          return { ok: false as const, error: "Tiket laporan tidak ditemukan." };
        }

        const nowIso = new Date().toISOString();

        if (data.action === "mark_reviewing") {
          const { error: updErr } = await adminDb
            .from("social_post_reports")
            .update({ status: "reviewing", reviewed_by: ctx.userId, resolution_note: data.note })
            .eq("id", data.reportId);
          if (updErr) {
            return {
              ok: false as const,
              error: "Gagal memperbarui status (pastikan migrasi SQL terbaru sudah diterapkan).",
            };
          }
          await helpers.writeAudit(ctx, {
            action: "social.admin.report.reviewing",
            entityType: "social_post_reports",
            entityId: data.reportId,
            before: { status: rep.status },
            after: { status: "reviewing" },
            reason: data.note,
          });
          return { ok: true as const, message: "Laporan ditandai sedang ditinjau." };
        }

        const { data: post } = await adminDb
          .from("social_posts")
          .select("id, author_id, deleted_at, body, media, video_poster_url, interactive_payload")
          .eq("id", rep.post_id)
          .maybeSingle();

        const nextStatus: SocialReportStatus =
          data.action === "dismiss" ? "resolved_dismissed" : "resolved_removed";

        if (data.action === "remove_post" || data.action === "remove_and_sanction") {
          const updPost = await adminDb
            .from("social_posts")
            .update({
              deleted_at: nowIso,
              moderated_by: ctx.userId,
              moderated_at: nowIso,
              moderation_reason: data.note.slice(0, 300),
            })
            .eq("id", rep.post_id);
          if (updPost.error && isMissingColumnError(updPost.error)) {
            await adminDb.from("social_posts").update({ deleted_at: nowIso }).eq("id", rep.post_id);
          }

          // SEC-013: Bersihkan gambar thread pada bucket catalog-images/social/* saat moderasi takedown
          const imgPathsToRemove: string[] = [];
          const IMG_PREFIX = "/api/public/catalog-image/";
          if (Array.isArray(post?.media)) {
            for (const m of post.media as Array<{ url?: string }>) {
              if (typeof m?.url === "string" && m.url.startsWith(`${IMG_PREFIX}social/`)) {
                const rel = m.url.slice(IMG_PREFIX.length);
                if (!rel.includes("..") && /^social\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|avif)$/i.test(rel)) {
                  imgPathsToRemove.push(rel);
                }
              }
            }
          }
          if (typeof post?.video_poster_url === "string" && post.video_poster_url.startsWith(`${IMG_PREFIX}social/`)) {
            const rel = post.video_poster_url.slice(IMG_PREFIX.length);
            if (!rel.includes("..") && /^social\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|avif)$/i.test(rel)) {
              imgPathsToRemove.push(rel);
            }
          }
          const ba = (post as any)?.interactive_payload?.beforeAfter;
          for (const rawUrl of [ba?.beforeUrl, ba?.afterUrl]) {
            if (typeof rawUrl === "string" && rawUrl.startsWith(`${IMG_PREFIX}social/`)) {
              const rel = rawUrl.slice(IMG_PREFIX.length);
              if (!rel.includes("..") && /^social\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|avif)$/i.test(rel)) {
                imgPathsToRemove.push(rel);
              }
            }
          }
          if (imgPathsToRemove.length) {
            try {
              await adminDb.storage.from("catalog-images").remove(Array.from(new Set(imgPathsToRemove)));
            } catch {
              /* non-blocking storage purge */
            }
          }

          if (post?.author_id) {
            await notifyUserSafe(adminDb, {
              recipientId: String(post.author_id),
              type: "social_moderation",
              title: "Kiriman Teras Anda diturunkan oleh moderator",
              message: `Kiriman Anda diturunkan karena melanggar pedoman komunitas. Alasan: ${data.note}`,
              relatedType: "social_post",
              relatedId: String(rep.post_id),
            });
          }
        }

        if (data.action === "remove_and_sanction" && post?.author_id && data.sanctionType) {
          const expiresAt = data.sanctionDurationHours
            ? new Date(Date.now() + data.sanctionDurationHours * 3_600_000).toISOString()
            : null;
          const { error: sancErr } = await adminDb.from("social_user_sanctions").insert({
            user_id: String(post.author_id),
            sanction_type: data.sanctionType,
            reason: data.note,
            issued_by: ctx.userId,
            expires_at: expiresAt,
          });
          if (sancErr) {
            return { ok: false as const, error: "Kiriman diturunkan, namun sanksi gagal dicatat." };
          }
        }

        // Resolve all open/reviewing reports targeting the same post atomically
        const { error: resErr } = await adminDb
          .from("social_post_reports")
          .update({
            status: nextStatus,
            reviewed_by: ctx.userId,
            reviewed_at: nowIso,
            resolution_action: data.action,
            resolution_note: data.note,
          })
          .eq("post_id", rep.post_id)
          .in("status", ["open", "reviewing"]);

        if (resErr && isMissingColumnError(resErr)) {
          return {
            ok: false as const,
            error: "Kolom moderasi laporan belum tersedia di database. Jalankan migrasi terbaru.",
          };
        }

        await helpers.writeAudit(ctx, {
          action: `social.admin.report.${data.action}`,
          entityType: "social_post_reports",
          entityId: data.reportId,
          before: { status: rep.status, postId: rep.post_id },
          after: {
            status: nextStatus,
            postId: rep.post_id,
            sanctionType: data.sanctionType ?? null,
          },
          reason: data.note,
        });

        return {
          ok: true as const,
          message:
            data.action === "dismiss"
              ? "Laporan diabaikan dan ditutup."
              : data.action === "remove_and_sanction"
                ? "Konten diturunkan dan sanksi sosial diterapkan."
                : "Konten berhasil diturunkan dari Teras & Klip.",
        };
      },
      { mutate: true },
    ),
  );

/* ------------------------------------------------------------------ */
/* 3. Verifikasi Centang Biru, Centang Emas & Lencana Resmi            */
/* ------------------------------------------------------------------ */

export const listSocialVerificationsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        status: z
          .enum(["pending", "info_requested", "approved", "rejected", "all"])
          .default("pending"),
        search: z.string().trim().max(80).default(""),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(context as Ctx, "social.verifications.manage", async (_helpers, adminDb) => {
      let migrationPending = false;

      const [reqRes, verifiedRes, reviewFlaggedRes] = await Promise.all([
        (async () => {
          let q = adminDb
            .from("social_verification_requests")
            .select(
              "id, user_id, requested_tier, category, evidence_url, note, status, reviewed_by, reviewed_at, review_note, cooldown_until, created_at",
            )
            .order("created_at", { ascending: true })
            .limit(80);
          if (data.status === "pending") {
            q = q.in("status", ["pending", "info_requested"]);
          } else if (data.status !== "all") {
            q = q.eq("status", data.status);
          }
          const r = await q;
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { data: [] };
          }
          return r;
        })(),
        (async () => {
          let q = adminDb
            .from("social_profiles")
            .select(
              "user_id, handle, display_name, followers_count, verification_tier, verification_label, verified_at, verification_expires_at, verification_lock_handle, verification_review_required, custom_badges",
            )
            .neq("verification_tier", "none")
            .order("verified_at", { ascending: false })
            .limit(100);
          if (data.search) {
            const safe = sanitizeSearchTerm(data.search);
            if (safe) q = q.or(`handle.ilike.%${safe}%,display_name.ilike.%${safe}%`);
          }
          const r = await q;
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { data: [] };
          }
          return r;
        })(),
        (async () => {
          const r = await adminDb
            .from("social_profiles")
            .select("user_id")
            .eq("verification_review_required", true)
            .limit(50);
          if (r.error && isMissingColumnError(r.error)) return { data: [] };
          return r;
        })(),
      ]);

      const requests = (reqRes.data ?? []) as any[];
      const verifiedRows = (verifiedRes.data ?? []) as any[];
      const flaggedIds = (reviewFlaggedRes.data ?? []).map((r: any) => String(r.user_id));

      const allUserIds = [
        ...requests.map((r) => String(r.user_id)),
        ...verifiedRows.map((v) => String(v.user_id)),
        ...flaggedIds,
      ];
      const usersMap = await hydrateUsersMini(adminDb, allUserIds);

      // Post counts for applicants to aid eligibility review
      const applicantIds = Array.from(new Set(requests.map((r) => String(r.user_id))));
      const postCountByApplicant = new Map<string, number>();
      if (applicantIds.length) {
        const { data: applicantPosts } = await adminDb
          .from("social_posts")
          .select("author_id")
          .in("author_id", applicantIds)
          .is("deleted_at", null)
          .is("parent_id", null)
          .limit(500);
        for (const p of applicantPosts ?? []) {
          const uid = String(p.author_id);
          postCountByApplicant.set(uid, (postCountByApplicant.get(uid) ?? 0) + 1);
        }
      }

      return {
        forbidden: false as const,
        migrationPending,
        requests: requests.map((r) => {
          const u = usersMap.get(String(r.user_id));
          return {
            id: String(r.id),
            userId: String(r.user_id),
            requestedTier: String(r.requested_tier) as "verified_blue" | "official_brand",
            category: String(r.category) as SocialVerificationCategory,
            evidenceUrl: String(r.evidence_url),
            note: String(r.note ?? ""),
            status: String(r.status) as SocialVerificationRequestStatus,
            reviewNote: r.review_note ? String(r.review_note) : null,
            cooldownUntil: r.cooldown_until ? String(r.cooldown_until) : null,
            createdAt: String(r.created_at),
            reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
            postsCount: postCountByApplicant.get(String(r.user_id)) ?? 0,
            user: u ?? null,
          };
        }),
        verifiedAccounts: verifiedRows.map((v) => {
          const u = usersMap.get(String(v.user_id));
          return {
            userId: String(v.user_id),
            handle: String(v.handle),
            displayName: String(v.display_name),
            email: u?.email ?? null,
            followersCount: Number(v.followers_count ?? 0),
            verificationTier: resolveEffectiveVerificationTier(
              v.verification_tier,
              v.verification_expires_at,
            ),
            rawTier: String(v.verification_tier) as SocialVerificationTier,
            verificationLabel: v.verification_label ? String(v.verification_label) : null,
            verifiedAt: v.verified_at ? String(v.verified_at) : null,
            verificationExpiresAt: v.verification_expires_at
              ? String(v.verification_expires_at)
              : null,
            verificationLockHandle: Boolean(v.verification_lock_handle),
            verificationReviewRequired: Boolean(v.verification_review_required),
            customBadges: Array.isArray(v.custom_badges)
              ? (v.custom_badges as SocialCustomBadge[])
              : [],
            store: u?.store ?? null,
          };
        }),
        flaggedCount: flaggedIds.length,
      };
    }),
  );

export const reviewSocialVerificationAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        decision: z.enum(["approve", "request_info", "reject"]),
        grantTier: z.enum(["verified_blue", "official_brand", "ebrystore_official"]).optional(),
        verificationLabel: z.string().trim().max(60).nullable().optional(),
        expiresInDays: z.number().int().min(7).max(3650).nullable().optional(),
        lockHandle: z.boolean().default(true),
        cooldownDays: z.number().int().min(0).max(180).default(30),
        note: z.string().trim().min(4, "Catatan keputusan minimal 4 karakter.").max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.verifications.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { data: reqRow, error: reqErr } = await adminDb
          .from("social_verification_requests")
          .select("*")
          .eq("id", data.requestId)
          .maybeSingle();

        if (reqErr || !reqRow) {
          return { ok: false as const, error: "Pengajuan verifikasi tidak ditemukan." };
        }
        if (reqRow.status !== "pending" && reqRow.status !== "info_requested") {
          return {
            ok: false as const,
            error: "Pengajuan verifikasi ini sudah diputuskan sebelumnya.",
          };
        }

        const nowIso = new Date().toISOString();
        const nextStatus: SocialVerificationRequestStatus =
          data.decision === "approve"
            ? "approved"
            : data.decision === "request_info"
              ? "info_requested"
              : "rejected";

        const cooldownUntil =
          data.decision === "reject" && data.cooldownDays > 0
            ? new Date(Date.now() + data.cooldownDays * 24 * 3_600_000).toISOString()
            : null;

        const { error: updReqErr } = await adminDb
          .from("social_verification_requests")
          .update({
            status: nextStatus,
            reviewed_by: ctx.userId,
            reviewed_at: nowIso,
            review_note: data.note,
            cooldown_until: cooldownUntil,
            updated_at: nowIso,
          })
          .eq("id", data.requestId);

        if (updReqErr) {
          return { ok: false as const, error: "Gagal memperbarui status pengajuan verifikasi." };
        }

        const targetUserId = String(reqRow.user_id);

        if (data.decision === "approve") {
          const finalTier = data.grantTier ?? reqRow.requested_tier ?? "verified_blue";
          const expiresAt = data.expiresInDays
            ? new Date(Date.now() + data.expiresInDays * 24 * 3_600_000).toISOString()
            : null;
          const { error: profErr } = await adminDb
            .from("social_profiles")
            .update({
              verification_tier: finalTier,
              verification_label: data.verificationLabel?.trim() || null,
              verified_at: nowIso,
              verified_by: ctx.userId,
              verification_expires_at: expiresAt,
              verification_lock_handle: data.lockHandle,
              verification_review_required: false,
            })
            .eq("user_id", targetUserId);
          if (profErr) {
            return { ok: false as const, error: "Gagal memasang lencana pada profil pengguna." };
          }

          await notifyUserSafe(adminDb, {
            recipientId: targetUserId,
            type: "social_verification",
            title: "Selamat! Pengajuan Verifikasi Anda Disetujui",
            message: `Lencana verifikasi resmi kini aktif pada profil Teras Anda. Catatan: ${data.note}`,
            relatedType: "social_verification_request",
            relatedId: data.requestId,
          });
        } else if (data.decision === "request_info") {
          await notifyUserSafe(adminDb, {
            recipientId: targetUserId,
            type: "social_verification",
            title: "Info tambahan diperlukan untuk Verifikasi Teras",
            message: `Super Admin meminta klarifikasi: ${data.note}`,
            relatedType: "social_verification_request",
            relatedId: data.requestId,
          });
        } else {
          await notifyUserSafe(adminDb, {
            recipientId: targetUserId,
            type: "social_verification",
            title: "Pengajuan Verifikasi Teras belum disetujui",
            message: `Alasan: ${data.note}`,
            relatedType: "social_verification_request",
            relatedId: data.requestId,
          });
        }

        await helpers.writeAudit(ctx, {
          action: `social.admin.verification.${data.decision}`,
          entityType: "social_verification_requests",
          entityId: data.requestId,
          before: { status: reqRow.status, userId: targetUserId },
          after: {
            status: nextStatus,
            tier: data.decision === "approve" ? (data.grantTier ?? reqRow.requested_tier) : null,
            cooldownUntil,
          },
          reason: data.note,
        });

        return {
          ok: true as const,
          message:
            data.decision === "approve"
              ? "Verifikasi disetujui dan lencana resmi langsung aktif."
              : data.decision === "request_info"
                ? "Permintaan info tambahan dikirim ke pengguna."
                : "Pengajuan verifikasi ditolak.",
        };
      },
      { mutate: true },
    ),
  );

export const setSocialUserVerificationAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        verificationTier: z.enum(["none", "verified_blue", "official_brand", "ebrystore_official"]),
        verificationLabel: z.string().trim().max(60).nullable().optional(),
        expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
        lockHandle: z.boolean().default(false),
        clearReviewFlag: z.boolean().default(true),
        customBadges: z
          .array(z.enum(["top_creator", "verified_mentor", "early_adopter"]))
          .max(3)
          .default([]),
        reason: z
          .string()
          .trim()
          .min(6, "Alasan perubahan verifikasi minimal 6 karakter.")
          .max(300),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.verifications.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { data: before } = await adminDb
          .from("social_profiles")
          .select(
            "user_id, handle, verification_tier, verification_label, verification_expires_at, verification_lock_handle, custom_badges",
          )
          .eq("user_id", data.userId)
          .maybeSingle();

        if (!before) {
          return {
            ok: false as const,
            error: "Profil sosial pengguna tidak ditemukan.",
          };
        }

        const nowIso = new Date().toISOString();
        const isRevoking = data.verificationTier === "none";
        const expiresAt =
          !isRevoking && data.expiresInDays
            ? new Date(Date.now() + data.expiresInDays * 24 * 3_600_000).toISOString()
            : null;

        const uniqueBadges = Array.from(new Set(data.customBadges));

        const { error: updErr } = await adminDb
          .from("social_profiles")
          .update({
            verification_tier: data.verificationTier,
            verification_label: isRevoking ? null : data.verificationLabel?.trim() || null,
            verified_at: isRevoking ? null : nowIso,
            verified_by: isRevoking ? null : ctx.userId,
            verification_expires_at: expiresAt,
            verification_lock_handle: isRevoking ? false : data.lockHandle,
            verification_review_required: data.clearReviewFlag ? false : undefined,
            custom_badges: uniqueBadges,
          })
          .eq("user_id", data.userId);

        if (updErr) {
          return {
            ok: false as const,
            error:
              "Gagal memperbarui verifikasi profil (pastikan migrasi SQL terbaru sudah diterapkan).",
          };
        }

        await notifyUserSafe(adminDb, {
          recipientId: data.userId,
          type: "social_verification",
          title: isRevoking
            ? "Status verifikasi Teras Anda diperbarui"
            : "Lencana Verifikasi Resmi Teras telah aktif",
          message: isRevoking
            ? `Lencana verifikasi pada akun @${before.handle} telah dicabut oleh Super Admin. Alasan: ${data.reason}`
            : `Super Admin telah memberikan status verifikasi resmi pada akun @${before.handle}.`,
          relatedType: "social_profile",
          relatedId: data.userId,
        });

        await helpers.writeAudit(ctx, {
          action: isRevoking
            ? "social.admin.verification.revoked"
            : "social.admin.verification.granted",
          entityType: "social_profiles",
          entityId: data.userId,
          before: {
            tier: before.verification_tier,
            label: before.verification_label,
            badges: before.custom_badges,
          },
          after: {
            tier: data.verificationTier,
            label: isRevoking ? null : data.verificationLabel?.trim() || null,
            expiresAt,
            lockHandle: isRevoking ? false : data.lockHandle,
            badges: uniqueBadges,
          },
          reason: data.reason,
        });

        return {
          ok: true as const,
          message: isRevoking
            ? `Verifikasi akun @${before.handle} dicabut.`
            : `Lencana verifikasi untuk @${before.handle} berhasil diperbarui.`,
        };
      },
      { mutate: true },
    ),
  );

/* ------------------------------------------------------------------ */
/* 4. Direktori & Kurasi Konten Teras & Klip                           */
/* ------------------------------------------------------------------ */

export const listSocialPostsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        search: z.string().trim().max(80).default(""),
        kind: z.enum(["all", "thread", "reel", "reply"]).default("all"),
        feature: z.enum(["all", "pinned", "commerce", "autodm", "freebie", "poll"]).default("all"),
        status: z.enum(["active", "removed", "all"]).default("active"),
        limit: z.number().int().min(10).max(80).default(35),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(context as Ctx, "social.posts.manage", async (_helpers, adminDb) => {
      const buildQuery = (columns: string) => {
        let q = adminDb
          .from("social_posts")
          .select(columns)
          .order("created_at", { ascending: false })
          .limit(data.limit);

        if (data.status === "active") q = q.is("deleted_at", null);
        else if (data.status === "removed") q = q.not("deleted_at", "is", null);

        if (data.kind === "reel") q = q.eq("post_kind", "reel");
        else if (data.kind === "reply") q = q.not("parent_id", "is", null);
        else if (data.kind === "thread") q = q.eq("post_kind", "thread").is("parent_id", null);

        if (data.feature === "pinned") q = q.eq("is_pinned", true);
        else if (data.feature === "commerce")
          q = q.or("attached_product_id.not.is.null,attached_service_id.not.is.null");
        else if (data.feature === "autodm") q = q.not("auto_dm_keyword", "is", null);
        else if (data.feature === "freebie") q = q.eq("has_freebie", true);
        else if (data.feature === "poll") q = q.not("poll_options", "is", null);

        if (data.search) {
          const safe = sanitizeSearchTerm(data.search);
          if (safe) {
            if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safe)) {
              q = q.eq("id", safe);
            } else {
              q = q.ilike("body", `%${safe}%`);
            }
          }
        }
        return q;
      };

      const v2Cols =
        "id, author_id, parent_id, post_kind, body, media, video_url, video_duration_sec, hashtags, attached_product_id, attached_service_id, auto_dm_keyword, auto_dm_count, has_freebie, poll_options, is_pinned, is_official_notice, pinned_until, likes_count, replies_count, reposts_count, views_count, created_at, deleted_at, moderation_reason";
      const v1Cols =
        "id, author_id, parent_id, post_kind, body, media, video_url, video_duration_sec, hashtags, attached_product_id, attached_service_id, auto_dm_keyword, auto_dm_count, has_freebie, poll_options, is_pinned, likes_count, replies_count, reposts_count, views_count, created_at, deleted_at";

      let res = await buildQuery(v2Cols);
      let migrationPending = false;
      if (res.error && isMissingColumnError(res.error)) {
        migrationPending = true;
        res = await buildQuery(v1Cols);
      }

      const rows = (res.data ?? []) as any[];
      const usersMap = await hydrateUsersMini(
        adminDb,
        rows.map((r) => String(r.author_id)),
      );

      return {
        forbidden: false as const,
        migrationPending,
        items: rows.map((r) => ({
          id: String(r.id),
          postKind: r.post_kind === "reel" ? ("reel" as const) : ("thread" as const),
          isReply: Boolean(r.parent_id),
          body: String(r.body ?? ""),
          mediaCount: Array.isArray(r.media) ? r.media.length : 0,
          videoUrl: r.video_url ? String(r.video_url) : null,
          videoDurationSec: r.video_duration_sec ? Number(r.video_duration_sec) : null,
          hashtags: Array.isArray(r.hashtags) ? (r.hashtags as string[]) : [],
          hasCommerce: Boolean(r.attached_product_id || r.attached_service_id),
          autoDmKeyword: r.auto_dm_keyword ? String(r.auto_dm_keyword) : null,
          autoDmCount: Number(r.auto_dm_count ?? 0),
          hasFreebie: Boolean(r.has_freebie),
          hasPoll: Array.isArray(r.poll_options) && r.poll_options.length > 0,
          isPinned: Boolean(r.is_pinned),
          isOfficialNotice: Boolean(r.is_official_notice),
          pinnedUntil: r.pinned_until ? String(r.pinned_until) : null,
          likesCount: Number(r.likes_count ?? 0),
          repliesCount: Number(r.replies_count ?? 0),
          repostsCount: Number(r.reposts_count ?? 0),
          viewsCount: Number(r.views_count ?? 0),
          createdAt: String(r.created_at),
          deletedAt: r.deleted_at ? String(r.deleted_at) : null,
          moderationReason: r.moderation_reason ? String(r.moderation_reason) : null,
          author: usersMap.get(String(r.author_id)) ?? null,
        })),
      };
    }),
  );

export const moderateSocialPostAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        postId: z.string().uuid(),
        action: z.enum(["takedown", "restore", "pin", "unpin", "disable_autodm", "revoke_freebie"]),
        reason: z.string().trim().min(6, "Alasan tindakan minimal 6 karakter.").max(300),
        isOfficialNotice: z.boolean().optional(),
        pinHours: z.number().int().min(1).max(720).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.posts.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { data: post } = await adminDb
          .from("social_posts")
          .select("id, author_id, deleted_at, is_pinned, auto_dm_keyword, has_freebie, media, video_poster_url, interactive_payload")
          .eq("id", data.postId)
          .maybeSingle();

        if (!post) return { ok: false as const, error: "Kiriman tidak ditemukan." };
        const nowIso = new Date().toISOString();

        if (data.action === "takedown") {
          const r = await adminDb
            .from("social_posts")
            .update({
              deleted_at: nowIso,
              is_pinned: false,
              moderated_by: ctx.userId,
              moderated_at: nowIso,
              moderation_reason: data.reason,
            })
            .eq("id", data.postId);
          if (r.error && isMissingColumnError(r.error)) {
            await adminDb
              .from("social_posts")
              .update({ deleted_at: nowIso, is_pinned: false })
              .eq("id", data.postId);
          }
          // Hapus juga gambar thread (media, poster, beforeAfter) dari storage saat takedown langsung
          const IMG_PREFIX = "/api/public/catalog-image/";
          const takedownImgs: string[] = [];
          const collectImg = (url: unknown) => {
            if (typeof url === "string" && url.startsWith(`${IMG_PREFIX}social/`)) {
              const rel = url.slice(IMG_PREFIX.length);
              if (!rel.includes("..") && /^social\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|avif)$/i.test(rel)) {
                takedownImgs.push(rel);
              }
            }
          };
          if (Array.isArray((post as any).media)) {
            for (const m of (post as any).media) collectImg(m?.url);
          }
          collectImg((post as any).video_poster_url);
          collectImg((post as any).interactive_payload?.beforeAfter?.beforeUrl);
          collectImg((post as any).interactive_payload?.beforeAfter?.afterUrl);
          if (takedownImgs.length > 0) {
            try {
              await adminDb.storage.from("catalog-images").remove(Array.from(new Set(takedownImgs)));
            } catch {
              /* non-blocking storage purge */
            }
          }
          await notifyUserSafe(adminDb, {
            recipientId: String(post.author_id),
            type: "social_moderation",
            title: "Kiriman Teras Anda diturunkan",
            message: `Alasan: ${data.reason}`,
            relatedType: "social_post",
            relatedId: data.postId,
          });
        } else if (data.action === "restore") {
          const r = await adminDb
            .from("social_posts")
            .update({
              deleted_at: null,
              moderated_by: ctx.userId,
              moderated_at: null,
              moderation_reason: `Dipulihkan: ${data.reason}`.slice(0, 300),
            })
            .eq("id", data.postId);
          if (r.error && isMissingColumnError(r.error)) {
            await adminDb.from("social_posts").update({ deleted_at: null }).eq("id", data.postId);
          }
        } else if (data.action === "pin") {
          const pinnedUntil = data.pinHours
            ? new Date(Date.now() + data.pinHours * 3_600_000).toISOString()
            : null;
          const r = await adminDb
            .from("social_posts")
            .update({
              is_pinned: true,
              is_official_notice: Boolean(data.isOfficialNotice),
              pinned_until: pinnedUntil,
            })
            .eq("id", data.postId);
          if (r.error && isMissingColumnError(r.error)) {
            await adminDb.from("social_posts").update({ is_pinned: true }).eq("id", data.postId);
          }
        } else if (data.action === "unpin") {
          const r = await adminDb
            .from("social_posts")
            .update({ is_pinned: false, is_official_notice: false, pinned_until: null })
            .eq("id", data.postId);
          if (r.error && isMissingColumnError(r.error)) {
            await adminDb.from("social_posts").update({ is_pinned: false }).eq("id", data.postId);
          }
        } else if (data.action === "disable_autodm") {
          await adminDb
            .from("social_posts")
            .update({ auto_dm_keyword: null, auto_dm_message: null })
            .eq("id", data.postId);
        } else if (data.action === "revoke_freebie") {
          await Promise.all([
            adminDb.from("social_post_freebies").delete().eq("post_id", data.postId),
            adminDb.from("social_posts").update({ has_freebie: false }).eq("id", data.postId),
          ]);
        }

        await helpers.writeAudit(ctx, {
          action: `social.admin.post.${data.action}`,
          entityType: "social_posts",
          entityId: data.postId,
          before: {
            deletedAt: post.deleted_at,
            isPinned: post.is_pinned,
            autoDmKeyword: post.auto_dm_keyword,
            hasFreebie: post.has_freebie,
          },
          after: { action: data.action },
          reason: data.reason,
        });

        return { ok: true as const, message: "Tindakan pada kiriman berhasil dijalankan." };
      },
      { mutate: true },
    ),
  );

/* ------------------------------------------------------------------ */
/* 5. Pengawasan Social-Commerce, Auto-DM & Freebie Safety             */
/* ------------------------------------------------------------------ */

export const listSocialCommerceAuditAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    superAdminGuard(context as Ctx, "social.commerce.view", async (_helpers, adminDb) => {
      const { loadActiveSocialRules } = await import("./social-governance.server");
      const [rules, freebiesRes, autoDmPostsRes, topCommerceRes] = await Promise.all([
        loadActiveSocialRules(adminDb),
        adminDb
          .from("social_post_freebies")
          .select("post_id, title, url, requires_follow, created_at")
          .order("created_at", { ascending: false })
          .limit(60),
        adminDb
          .from("social_posts")
          .select(
            "id, author_id, post_kind, body, auto_dm_keyword, auto_dm_message, auto_dm_count, attached_store_id, created_at",
          )
          .is("deleted_at", null)
          .not("auto_dm_keyword", "is", null)
          .order("auto_dm_count", { ascending: false })
          .limit(60),
        adminDb
          .from("social_posts")
          .select(
            "id, author_id, post_kind, body, attached_product_id, attached_service_id, likes_count, replies_count, views_count, auto_dm_count, created_at",
          )
          .is("deleted_at", null)
          .or("attached_product_id.not.is.null,attached_service_id.not.is.null")
          .order("likes_count", { ascending: false })
          .limit(30),
      ]);

      const freebieRows = (freebiesRes.data ?? []) as any[];
      const freebiePostIds = freebieRows.map((f) => String(f.post_id));
      const { data: freebiePosts } = freebiePostIds.length
        ? await adminDb
            .from("social_posts")
            .select("id, author_id, body, deleted_at")
            .in("id", freebiePostIds)
        : { data: [] };
      const freebiePostMap = new Map<string, any>(
        (freebiePosts ?? []).map((p: any) => [String(p.id), p]),
      );

      const autoDmRows = (autoDmPostsRes.data ?? []) as any[];
      const commerceRows = (topCommerceRes.data ?? []) as any[];

      const userIds = [
        ...(freebiePosts ?? []).map((p: any) => String(p.author_id)),
        ...autoDmRows.map((p) => String(p.author_id)),
        ...commerceRows.map((p) => String(p.author_id)),
      ];
      const usersMap = await hydrateUsersMini(adminDb, userIds);

      return {
        forbidden: false as const,
        freebies: freebieRows.map((f) => {
          const post = freebiePostMap.get(String(f.post_id));
          const domain = extractUrlHostname(String(f.url));
          const blockedMatch = isHostnameBlocked(domain, rules.blockedDomains);
          return {
            postId: String(f.post_id),
            title: String(f.title),
            url: String(f.url),
            domain,
            isBlockedDomain: Boolean(blockedMatch),
            requiresFollow: Boolean(f.requires_follow),
            createdAt: String(f.created_at),
            postDeleted: Boolean(post?.deleted_at),
            postSnippet: String(post?.body ?? "").slice(0, 120),
            author: post ? (usersMap.get(String(post.author_id)) ?? null) : null,
          };
        }),
        autoDmCampaigns: autoDmRows.map((p) => {
          const author = usersMap.get(String(p.author_id)) ?? null;
          const routesToPlatformInbox = !p.attached_store_id && !author?.store;
          return {
            postId: String(p.id),
            postKind: p.post_kind === "reel" ? ("reel" as const) : ("thread" as const),
            keyword: String(p.auto_dm_keyword),
            message: String(p.auto_dm_message ?? ""),
            deliveredCount: Number(p.auto_dm_count ?? 0),
            postSnippet: String(p.body ?? "").slice(0, 110),
            routesToPlatformInbox,
            createdAt: String(p.created_at),
            author,
          };
        }),
        topCommercePosts: commerceRows.map((p) => ({
          postId: String(p.id),
          postKind: p.post_kind === "reel" ? ("reel" as const) : ("thread" as const),
          body: String(p.body ?? "").slice(0, 140),
          attachedKind: p.attached_product_id ? ("product" as const) : ("service" as const),
          likesCount: Number(p.likes_count ?? 0),
          repliesCount: Number(p.replies_count ?? 0),
          viewsCount: Number(p.views_count ?? 0),
          autoDmCount: Number(p.auto_dm_count ?? 0),
          createdAt: String(p.created_at),
          author: usersMap.get(String(p.author_id)) ?? null,
        })),
      };
    }),
  );

/* ------------------------------------------------------------------ */
/* 6. Manajemen Kreator, Handle & Sanksi Bertingkat                    */
/* ------------------------------------------------------------------ */

export const listSocialCreatorsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        search: z.string().trim().max(80).default(""),
        filter: z.enum(["all", "verified", "sanctioned", "review_flagged"]).default("all"),
        limit: z.number().int().min(10).max(80).default(40),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(context as Ctx, "social.users.sanction", async (_helpers, adminDb) => {
      let migrationPending = false;
      const v2Cols =
        "user_id, handle, display_name, bio, followers_count, following_count, verification_tier, verification_label, verification_expires_at, verification_lock_handle, verification_review_required, custom_badges, created_at";
      const v1Cols =
        "user_id, handle, display_name, bio, followers_count, following_count, created_at";

      const runQuery = (cols: string, supportsV2: boolean) => {
        let q = adminDb
          .from("social_profiles")
          .select(cols)
          .order("followers_count", { ascending: false })
          .limit(data.limit);
        if (data.search) {
          const safe = sanitizeSearchTerm(data.search);
          if (safe) q = q.or(`handle.ilike.%${safe}%,display_name.ilike.%${safe}%`);
        }
        if (supportsV2 && data.filter === "verified") {
          q = q.neq("verification_tier", "none");
        } else if (supportsV2 && data.filter === "review_flagged") {
          q = q.eq("verification_review_required", true);
        }
        return q;
      };

      let res = await runQuery(v2Cols, true);
      if (res.error && isMissingColumnError(res.error)) {
        migrationPending = true;
        res = await runQuery(v1Cols, false);
      }

      const profiles = (res.data ?? []) as any[];
      const userIds = profiles.map((p) => String(p.user_id));

      const [usersMap, sanctionsRes, postsRes] = await Promise.all([
        hydrateUsersMini(adminDb, userIds),
        userIds.length
          ? (async () => {
              const r = await adminDb
                .from("social_user_sanctions")
                .select("id, user_id, sanction_type, reason, expires_at, revoked_at, created_at")
                .in("user_id", userIds)
                .order("created_at", { ascending: false })
                .limit(200);
              if (r.error && isMissingColumnError(r.error)) {
                migrationPending = true;
                return { data: [] };
              }
              return r;
            })()
          : Promise.resolve({ data: [] }),
        userIds.length
          ? adminDb
              .from("social_posts")
              .select("author_id")
              .in("author_id", userIds)
              .is("deleted_at", null)
              .limit(1000)
          : Promise.resolve({ data: [] }),
      ]);

      type CreatorSanctionRow = {
        id: string;
        sanctionType: SocialSanctionType;
        reason: string;
        expiresAt: string | null;
        revokedAt: string | null;
        isActive: boolean;
        createdAt: string;
      };
      const nowMs = Date.now();
      const sanctionsByUser = new Map<string, CreatorSanctionRow[]>();
      for (const s of sanctionsRes.data ?? []) {
        const uid = String(s.user_id);
        const list = sanctionsByUser.get(uid) ?? [];
        const isActive =
          !s.revoked_at && (!s.expires_at || Date.parse(String(s.expires_at)) > nowMs);
        list.push({
          id: String(s.id),
          sanctionType: String(s.sanction_type) as SocialSanctionType,
          reason: String(s.reason),
          expiresAt: s.expires_at ? String(s.expires_at) : null,
          revokedAt: s.revoked_at ? String(s.revoked_at) : null,
          isActive,
          createdAt: String(s.created_at),
        });
        sanctionsByUser.set(uid, list);
      }

      const postCountByUser = new Map<string, number>();
      for (const p of postsRes.data ?? []) {
        const uid = String(p.author_id);
        postCountByUser.set(uid, (postCountByUser.get(uid) ?? 0) + 1);
      }

      let items = profiles.map((p) => {
        const uid = String(p.user_id);
        const u = usersMap.get(uid);
        const userSanctions = sanctionsByUser.get(uid) ?? [];
        const activeSanctions = userSanctions.filter((s) => s.isActive);
        return {
          userId: uid,
          handle: String(p.handle),
          displayName: String(p.display_name),
          bio: String(p.bio ?? ""),
          email: u?.email ?? null,
          followersCount: Number(p.followers_count ?? 0),
          followingCount: Number(p.following_count ?? 0),
          postsCount: postCountByUser.get(uid) ?? 0,
          verificationTier: resolveEffectiveVerificationTier(
            p.verification_tier,
            p.verification_expires_at,
          ),
          verificationLabel: p.verification_label ? String(p.verification_label) : null,
          verificationExpiresAt: p.verification_expires_at
            ? String(p.verification_expires_at)
            : null,
          verificationLockHandle: Boolean(p.verification_lock_handle),
          verificationReviewRequired: Boolean(p.verification_review_required),
          customBadges: Array.isArray(p.custom_badges)
            ? (p.custom_badges as SocialCustomBadge[])
            : [],
          store: u?.store ?? null,
          activeSanctions,
          totalSanctionsHistory: userSanctions.length,
          createdAt: String(p.created_at),
        };
      });

      if (data.filter === "sanctioned") {
        items = items.filter((item) => item.activeSanctions.length > 0);
      }

      return { forbidden: false as const, migrationPending, items };
    }),
  );

export const manageSocialSanctionAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .discriminatedUnion("mode", [
        z.object({
          mode: z.literal("issue"),
          userId: z.string().uuid(),
          sanctionType: z.enum([
            "warning",
            "mute_post",
            "ban_reel",
            "ban_autodm",
            "ban_freebie",
            "social_suspend",
          ]),
          durationHours: z.number().int().min(1).max(8760).nullable().optional(),
          revokeVerificationOnSuspend: z.boolean().default(false),
          reason: z.string().trim().min(6, "Alasan sanksi minimal 6 karakter.").max(500),
        }),
        z.object({
          mode: z.literal("revoke"),
          sanctionId: z.string().uuid(),
          reason: z.string().trim().min(4, "Alasan pencabutan minimal 4 karakter.").max(500),
        }),
        z.object({
          mode: z.literal("reset_handle"),
          userId: z.string().uuid(),
          newHandle: z.string().trim().min(3).max(28),
          reason: z
            .string()
            .trim()
            .min(6, "Alasan penggantian handle minimal 6 karakter.")
            .max(300),
        }),
      ])
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.users.sanction",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;

        if (data.mode === "issue") {
          const expiresAt = data.durationHours
            ? new Date(Date.now() + data.durationHours * 3_600_000).toISOString()
            : null;
          const { data: inserted, error } = await adminDb
            .from("social_user_sanctions")
            .insert({
              user_id: data.userId,
              sanction_type: data.sanctionType,
              reason: data.reason,
              issued_by: ctx.userId,
              expires_at: expiresAt,
            })
            .select("id")
            .single();
          if (error) {
            return {
              ok: false as const,
              error: "Gagal menerbitkan sanksi (pastikan migrasi SQL terbaru sudah diterapkan).",
            };
          }

          if (data.sanctionType === "social_suspend" && data.revokeVerificationOnSuspend) {
            await adminDb
              .from("social_profiles")
              .update({
                verification_tier: "none",
                verification_label: null,
                verified_at: null,
                verified_by: null,
                verification_expires_at: null,
                verification_lock_handle: false,
                verification_review_required: false,
              })
              .eq("user_id", data.userId);
          }

          await notifyUserSafe(adminDb, {
            recipientId: data.userId,
            type: "social_sanction",
            title: "Pemberitahuan Pembatasan Fitur Teras",
            message: `Akun sosial Anda menerima tindakan (${data.sanctionType}). Alasan: ${data.reason}`,
            relatedType: "social_user_sanction",
            relatedId: inserted?.id ? String(inserted.id) : null,
          });

          await helpers.writeAudit(ctx, {
            action: "social.admin.sanction.issued",
            entityType: "social_user_sanctions",
            entityId: inserted?.id ? String(inserted.id) : data.userId,
            after: {
              userId: data.userId,
              sanctionType: data.sanctionType,
              expiresAt,
              revokedVerification: Boolean(
                data.sanctionType === "social_suspend" && data.revokeVerificationOnSuspend,
              ),
            },
            reason: data.reason,
          });

          return { ok: true as const, message: "Sanksi sosial berhasil diterapkan." };
        }

        if (data.mode === "revoke") {
          const { data: existing } = await adminDb
            .from("social_user_sanctions")
            .select("id, user_id, sanction_type, revoked_at")
            .eq("id", data.sanctionId)
            .maybeSingle();
          if (!existing || existing.revoked_at) {
            return { ok: false as const, error: "Sanksi aktif tidak ditemukan." };
          }
          await adminDb
            .from("social_user_sanctions")
            .update({
              revoked_at: new Date().toISOString(),
              revoked_by: ctx.userId,
              revoke_reason: data.reason,
            })
            .eq("id", data.sanctionId);

          await helpers.writeAudit(ctx, {
            action: "social.admin.sanction.revoked",
            entityType: "social_user_sanctions",
            entityId: data.sanctionId,
            before: { userId: existing.user_id, sanctionType: existing.sanction_type },
            after: { revoked: true },
            reason: data.reason,
          });
          return { ok: true as const, message: "Sanksi sosial berhasil dicabut." };
        }

        // mode === "reset_handle"
        const normalized = normalizeHandle(data.newHandle, data.userId.slice(0, 4));
        if (!/^[a-z0-9._]{3,28}$/.test(normalized)) {
          return { ok: false as const, error: "Format handle pengganti tidak valid." };
        }
        const { data: before } = await adminDb
          .from("social_profiles")
          .select("handle")
          .eq("user_id", data.userId)
          .maybeSingle();

        const { error: updErr } = await adminDb
          .from("social_profiles")
          .update({ handle: normalized })
          .eq("user_id", data.userId);
        if (updErr) {
          if (updErr.code === "23505") {
            return { ok: false as const, error: "Handle tersebut sudah dipakai akun lain." };
          }
          return { ok: false as const, error: "Gagal mengganti handle pengguna." };
        }

        await notifyUserSafe(adminDb, {
          recipientId: data.userId,
          type: "social_moderation",
          title: "Handle akun Teras Anda diperbarui Super Admin",
          message: `Handle akun diubah menjadi @${normalized}. Alasan: ${data.reason}`,
          relatedType: "social_profile",
          relatedId: data.userId,
        });

        await helpers.writeAudit(ctx, {
          action: "social.admin.handle.reset",
          entityType: "social_profiles",
          entityId: data.userId,
          before: { handle: before?.handle ?? null },
          after: { handle: normalized },
          reason: data.reason,
        });

        return { ok: true as const, message: `Handle berhasil diubah menjadi @${normalized}.` };
      },
      { mutate: true },
    ),
  );

/* ------------------------------------------------------------------ */
/* 7. Pengaturan Kill-Switch, Guardrail Rules, Media Storage & Audit   */
/* ------------------------------------------------------------------ */

export const getSocialGovernanceSettingsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    superAdminGuard(context as Ctx, "social.settings.manage", async (_helpers, adminDb) => {
      const { loadSocialGovernanceFlags } = await import("./social-governance.server");
      let migrationPending = false;

      const [flags, rulesRes, auditRes, rateLimitEventsRes] = await Promise.all([
        loadSocialGovernanceFlags(adminDb),
        (async () => {
          const r = await adminDb
            .from("social_moderation_rules")
            .select("id, rule_type, pattern, action, is_active, note, created_at")
            .order("created_at", { ascending: false })
            .limit(200);
          if (r.error && isMissingColumnError(r.error)) {
            migrationPending = true;
            return { data: [] };
          }
          return r;
        })(),
        adminDb
          .from("audit_logs")
          .select("id, action, entity_type, entity_id, reason, actor_role, ip, created_at")
          .like("action", "social.admin.%")
          .order("created_at", { ascending: false })
          .limit(30),
        adminDb
          .from("security_events")
          .select("occurrence_count")
          .eq("event_type", "rate_limit_exceeded")
          .or("endpoint.ilike.%social%,action_name.ilike.social.%")
          .gte("created_at", new Date(Date.now() - 7 * 24 * 3_600_000).toISOString())
          .limit(500),
      ]);

      const rules: Array<{
        id: string;
        ruleType: SocialModerationRuleType;
        pattern: string;
        action: "block" | "flag";
        isActive: boolean;
        note: string;
        createdAt: string;
      }> = (rulesRes.data ?? []).map((r: any) => ({
        id: String(r.id),
        ruleType: String(r.rule_type) as SocialModerationRuleType,
        pattern: String(r.pattern),
        action: String(r.action) as "block" | "flag",
        isActive: Boolean(r.is_active),
        note: String(r.note ?? ""),
        createdAt: String(r.created_at),
      }));

      const audits: Array<{
        id: string;
        action: string;
        entityType: string;
        entityId: string | null;
        reason: string | null;
        ipAddress: string | null;
        createdAt: string;
      }> = (auditRes.data ?? []).map((a: any) => ({
        id: String(a.id),
        action: String(a.action),
        entityType: String(a.entity_type ?? ""),
        entityId: a.entity_id ? String(a.entity_id) : null,
        reason: a.reason ? String(a.reason) : null,
        ipAddress: a.ip ? String(a.ip) : null,
        createdAt: String(a.created_at),
      }));

      return {
        forbidden: false as const,
        migrationPending,
        flags,
        rules,
        rateLimitPolicies: [
          { bucket: "social.post", limit: 15, windowSeconds: 60 },
          { bucket: "social.upload", limit: 20, windowSeconds: 300 },
          { bucket: "social.toggle", limit: 30, windowSeconds: 60 },
          { bucket: "social.report", limit: 10, windowSeconds: 3600 },
          { bucket: "social.verify_request", limit: 3, windowSeconds: 3600 },
          { bucket: "admin.social.decision", limit: 90, windowSeconds: 300 },
        ],
        rateLimitHits7d: ((rateLimitEventsRes.data ?? []) as Array<{ occurrence_count?: number }>).reduce(
          (sum, row) => sum + Math.max(1, Number(row.occurrence_count ?? 1)),
          0,
        ),
        audits,
      };
    }),
  );

export const updateSocialGovernanceSettingsAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        flags: z.object({
          social_enabled: z.boolean(),
          social_read_only: z.boolean(),
          social_posting_enabled: z.boolean(),
          social_reels_upload_enabled: z.boolean(),
          social_autodm_enabled: z.boolean(),
          social_autodm_seller_only: z.boolean(),
          social_freebie_enabled: z.boolean(),
          social_polls_enabled: z.boolean(),
          social_verification_applications_enabled: z.boolean(),
        }),
        reason: z.string().trim().min(4, "Catatan perubahan minimal 4 karakter.").max(300),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.settings.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { invalidateSocialGovernanceCache, loadSocialGovernanceFlags } =
          await import("./social-governance.server");
        const before = await loadSocialGovernanceFlags(adminDb);

        const rows = (
          Object.keys(DEFAULT_SOCIAL_GOVERNANCE_FLAGS) as Array<keyof SocialGovernanceFlags>
        ).map((key) => ({
          key,
          value: data.flags[key],
          is_public: true,
          updated_at: new Date().toISOString(),
        }));

        const { error } = await adminDb.from("system_settings").upsert(rows, { onConflict: "key" });
        if (error) {
          return { ok: false as const, error: "Gagal menyimpan pengaturan kill-switch Teras." };
        }

        invalidateSocialGovernanceCache();

        await helpers.writeAudit(ctx, {
          action: "social.admin.settings.updated",
          entityType: "system_settings",
          entityId: "social_governance",
          before,
          after: data.flags,
          reason: data.reason,
        });

        return { ok: true as const, message: "Pengaturan kill-switch & fitur Teras disimpan." };
      },
      { mutate: true },
    ),
  );

export const manageSocialModerationRuleAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .discriminatedUnion("mode", [
        z.object({
          mode: z.literal("add"),
          ruleType: z.enum(["blocked_domain", "blocked_keyword", "reserved_handle"]),
          pattern: z.string().trim().min(2).max(120),
          action: z.enum(["block", "flag"]).default("block"),
          note: z.string().trim().max(240).default(""),
        }),
        z.object({
          mode: z.literal("toggle"),
          id: z.string().uuid(),
          isActive: z.boolean(),
        }),
        z.object({
          mode: z.literal("delete"),
          id: z.string().uuid(),
        }),
      ])
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.settings.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;
        const { invalidateSocialGovernanceCache } = await import("./social-governance.server");

        if (data.mode === "add") {
          const cleanPattern =
            data.ruleType === "blocked_domain"
              ? data.pattern
                  .trim()
                  .toLowerCase()
                  .replace(/^https?:\/\//, "")
                  .replace(/^www\./, "")
                  .split("/")[0]
              : data.pattern.trim().toLowerCase().replace(/^@+/, "");

          if (cleanPattern.length < 2) {
            return { ok: false as const, error: "Pola aturan tidak valid." };
          }

          const { data: inserted, error } = await adminDb
            .from("social_moderation_rules")
            .insert({
              rule_type: data.ruleType,
              pattern: cleanPattern,
              action: data.action,
              note: data.note,
              created_by: ctx.userId,
            })
            .select("id")
            .single();

          if (error) {
            if (error.code === "23505") {
              return { ok: false as const, error: "Aturan dengan pola tersebut sudah ada." };
            }
            return {
              ok: false as const,
              error: "Gagal menambah aturan (pastikan migrasi SQL terbaru sudah diterapkan).",
            };
          }

          invalidateSocialGovernanceCache();
          await helpers.writeAudit(ctx, {
            action: "social.admin.rule.added",
            entityType: "social_moderation_rules",
            entityId: inserted?.id ? String(inserted.id) : null,
            after: { ruleType: data.ruleType, pattern: cleanPattern, action: data.action },
            reason: data.note || "Tambah aturan moderasi sosial",
          });
          return { ok: true as const, message: "Aturan moderasi ditambahkan." };
        }

        if (data.mode === "toggle") {
          await adminDb
            .from("social_moderation_rules")
            .update({ is_active: data.isActive })
            .eq("id", data.id);
          invalidateSocialGovernanceCache();
          await helpers.writeAudit(ctx, {
            action: "social.admin.rule.toggled",
            entityType: "social_moderation_rules",
            entityId: data.id,
            after: { isActive: data.isActive },
            reason: data.isActive ? "Aktifkan aturan" : "Nonaktifkan aturan",
          });
          return { ok: true as const, message: "Status aturan diperbarui." };
        }

        await adminDb.from("social_moderation_rules").delete().eq("id", data.id);
        invalidateSocialGovernanceCache();
        await helpers.writeAudit(ctx, {
          action: "social.admin.rule.deleted",
          entityType: "social_moderation_rules",
          entityId: data.id,
          reason: "Hapus aturan moderasi sosial",
        });
        return { ok: true as const, message: "Aturan moderasi dihapus." };
      },
      { mutate: true },
    ),
  );

export const getSocialStorageAuditAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    superAdminGuard(context as Ctx, "social.settings.manage", async (_helpers, adminDb) => {
      try {
        const [{ data: posts }, { data: folders }] = await Promise.all([
          adminDb
            .from("social_posts")
            .select("id, video_url, deleted_at")
            .not("video_url", "is", null)
            .limit(1000),
          adminDb.storage.from("social-reels").list("", { limit: 200 }),
        ]);

        const livePaths = new Set<string>();
        const deletedPaths = new Set<string>();
        for (const p of posts ?? []) {
          const url = String(p.video_url ?? "");
          if (!url.startsWith("/api/public/social-reel/")) continue;
          const rel = url.slice("/api/public/social-reel/".length);
          if (p.deleted_at) deletedPaths.add(rel);
          else livePaths.add(rel);
        }

        const objects: Array<{
          path: string;
          sizeBytes: number;
          createdAt: string | null;
          status: "live" | "deleted_post" | "orphan";
        }> = [];

        const folderNames = (folders ?? [])
          .filter((f: any) => !f.id && f.name)
          .map((f: any) => String(f.name))
          .slice(0, 60);

        const nestedResults = await Promise.all(
          folderNames.map(async (folder: string) => {
            const { data: files } = await adminDb.storage
              .from("social-reels")
              .list(folder, { limit: 100 });
            return { folder, files: files ?? [] };
          }),
        );

        let totalBytes = 0;
        let reclaimableBytes = 0;

        for (const entry of nestedResults) {
          for (const file of entry.files) {
            if (!file?.name) continue;
            const path = `${entry.folder}/${file.name}`;
            const sizeBytes = Number(file.metadata?.size ?? 0);
            const status = livePaths.has(path)
              ? "live"
              : deletedPaths.has(path)
                ? "deleted_post"
                : "orphan";
            totalBytes += sizeBytes;
            if (status !== "live") reclaimableBytes += sizeBytes;
            objects.push({
              path,
              sizeBytes,
              createdAt: file.created_at ? String(file.created_at) : null,
              status,
            });
          }
        }

        return {
          forbidden: false as const,
          summary: {
            totalObjects: objects.length,
            liveCount: objects.filter((o) => o.status === "live").length,
            deletedPostCount: objects.filter((o) => o.status === "deleted_post").length,
            orphanCount: objects.filter((o) => o.status === "orphan").length,
            totalBytes,
            reclaimableBytes,
          },
          reclaimablePaths: objects.filter((o) => o.status !== "live").slice(0, 50),
        };
      } catch {
        return {
          forbidden: false as const,
          summary: {
            totalObjects: 0,
            liveCount: 0,
            deletedPostCount: 0,
            orphanCount: 0,
            totalBytes: 0,
            reclaimableBytes: 0,
          },
          reclaimablePaths: [],
        };
      }
    }),
  );

export const purgeOrphanSocialReelsAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        paths: z
          .array(
            z
              .string()
              .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|webm)$/i, "Path video tidak valid."),
          )
          .min(1)
          .max(50),
        reason: z.string().trim().min(6, "Alasan pembersihan minimal 6 karakter.").max(300),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    superAdminGuard(
      context as Ctx,
      "social.settings.manage",
      async (helpers, adminDb) => {
        const ctx = context as Ctx;

        // Re-verify server-side that none of the paths belong to an active (non-deleted) post!
        const candidateUrls = data.paths.map((p) => `/api/public/social-reel/${p}`);
        const { data: activePosts } = await adminDb
          .from("social_posts")
          .select("video_url")
          .in("video_url", candidateUrls)
          .is("deleted_at", null);

        const activeSet = new Set<string>(
          (activePosts ?? []).map((p: any) =>
            String(p.video_url ?? "").slice("/api/public/social-reel/".length),
          ),
        );
        const safeToRemove = data.paths.filter((p) => !activeSet.has(p));
        if (!safeToRemove.length) {
          return {
            ok: false as const,
            error: "Semua file terpilih masih tertaut ke kiriman aktif dan tidak boleh dihapus.",
          };
        }

        const { error } = await adminDb.storage.from("social-reels").remove(safeToRemove);
        if (error) {
          return { ok: false as const, error: "Gagal menghapus objek dari bucket social-reels." };
        }

        await helpers.writeAudit(ctx, {
          action: "social.admin.storage.purged",
          entityType: "storage_social_reels",
          entityId: "social-reels",
          after: { removedCount: safeToRemove.length, sample: safeToRemove.slice(0, 5) },
          reason: data.reason,
        });

        return {
          ok: true as const,
          removedCount: safeToRemove.length,
          message: `${safeToRemove.length} file video yatim/terhapus dibersihkan dari storage.`,
        };
      },
      { mutate: true },
    ),
  );
