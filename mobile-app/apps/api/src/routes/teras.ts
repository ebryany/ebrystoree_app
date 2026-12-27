import crypto from "node:crypto";
import { Hono } from "hono";
import {
  createTerasNoteSchema,
  createTerasPostSchema,
  prepareReelUploadSchema,
  reportTerasPostSchema,
  terasEngageSchema,
  updateTerasPostSchema,
  uploadBase64ImageSchema,
  uuidSchema,
  type ProductCardDTO,
  type ServiceCardDTO,
  type SuggestedCreatorDTO,
  type TerasBountyDTO,
  type TerasMediaDTO,
  type TerasNoteDTO,
  type TerasPostDTO,
  type TerasProfileDTO,
  type TerasReplyPreviewAuthorDTO,
} from "@ebrystore/shared";
import { optionalAuth, rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";
import {
  resolveSingleUserAvatar,
  resolveUserAvatarMap,
  resolveUserBannerUrl,
} from "../lib/avatars.js";
import {
  getHotCacheAsync,
  invalidateHotCacheByPrefix,
  setHotCache,
  withSingleflight,
} from "../lib/hot-cache.js";
import { uploadValidatedImageToBucket } from "../lib/image-upload.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { checkMobileSocialWriteGuard } from "../lib/social-governance.js";
import { loadMobileAiRuntimeConfig, rankForYouTerasPosts } from "../lib/ai-runtime.js";
import {
  checkAtomicDbRateLimit,
  emitMobileSecurityEvent,
  extractClientIp,
} from "../lib/soc-telemetry.js";

const POST_SELECT =
  "id, author_id, parent_id, repost_of_id, is_repost_only, post_kind, video_url, video_poster_url, video_duration_sec, views_count, is_pinned, is_official_notice, pinned_until, interactive_payload, body, media, hashtags, attached_product_id, attached_service_id, likes_count, replies_count, reposts_count, created_at";

const REEL_PATH_RE = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.(mp4|webm)$/i;

function parseOwnedReelRelPath(rawUrl: string, userId: string): string | null {
  const trimmed = rawUrl.trim();
  const relPrefix = "/api/public/social-reel/";
  const absPrefix = `https://app.ebrystore.my.id${relPrefix}`;
  let rel = "";
  if (trimmed.startsWith(relPrefix)) rel = trimmed.slice(relPrefix.length);
  else if (trimmed.startsWith(absPrefix)) rel = trimmed.slice(absPrefix.length);
  else return null;
  if (rel.includes("..")) return null;
  const m = REEL_PATH_RE.exec(rel);
  if (!m || m[1]?.toLowerCase() !== userId.toLowerCase()) return null;
  return rel;
}

async function verifyReelMagicBytes(admin: any, relPath: string): Promise<boolean> {
  try {
    const { data: signed, error } = await admin.storage
      .from("social-reels")
      .createSignedUrl(relPath, 30);
    if (error || !signed?.signedUrl) return false;
    const res = await fetch(signed.signedUrl, {
      headers: { Range: "bytes=0-31" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok && res.status !== 206) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 12) return false;
    const ext = relPath.split(".").pop()?.toLowerCase();
    if (ext === "webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    // MP4 ISO BMFF: bytes 4..7 == 'ftyp'
    return buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
  } catch {
    return false;
  }
}

async function emitSocialNotificationSafe(
  admin: any,
  params: {
    recipientId: string;
    actorId: string;
    type: "social.like" | "social.reply" | "social.repost" | "social.follow";
    title: string;
    message: string;
    relatedType: string;
    relatedId: string;
    actionUrl: string;
    dedupeKey: string;
  },
): Promise<void> {
  if (!admin || !params.recipientId || params.recipientId === params.actorId) return;
  try {
    const { data: actorProf } = await admin
      .from("social_profiles")
      .select("display_name")
      .eq("user_id", params.actorId)
      .maybeSingle();
    let actorName = actorProf?.display_name ? String(actorProf.display_name) : "";
    if (!actorName) {
      const { data: p } = await admin
        .from("profiles")
        .select("full_name")
        .eq("id", params.actorId)
        .maybeSingle();
      actorName = p?.full_name ? String(p.full_name) : "Pengguna Ebrystore";
    }
    const { data: existing } = await admin
      .from("notifications")
      .select("id")
      .eq("recipient_id", params.recipientId)
      .eq("dedupe_key", params.dedupeKey)
      .limit(1)
      .maybeSingle();
    if (existing) return;

    await admin.from("notifications").insert({
      recipient_id: params.recipientId,
      type: params.type,
      title: params.title.replace("{actor}", actorName),
      message: params.message,
      related_type: params.relatedType,
      related_id: params.relatedId,
      action_url: params.actionUrl,
      dedupe_key: params.dedupeKey,
      metadata: {
        actor_id: params.actorId,
        actor_name: actorName,
        target_url: params.actionUrl,
        source: "mobile_teras",
      },
    });
  } catch {
    // Fail-safe: kegagalan notifikasi tidak menggagalkan interaksi sosial
  }
}

function extractHashtags(text: string): string[] {
  const tags = new Set<string>();
  const re = /(?:^|\s)#([a-z0-9_]{2,40})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) tags.add(m[1].toLowerCase());
  }
  return Array.from(tags).slice(0, 12);
}

function parseMediaItems(raw: unknown): TerasMediaDTO[] {
  if (!Array.isArray(raw)) return [];
  const out: TerasMediaDTO[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      const url = resolvePublicMediaUrl(entry);
      if (url) out.push({ url, alt: "" });
    } else if (entry && typeof entry === "object" && typeof (entry as any).url === "string") {
      const url = resolvePublicMediaUrl((entry as any).url);
      if (url) out.push({ url, alt: String((entry as any).alt ?? "") });
    }
    if (out.length >= 6) break;
  }
  return out;
}

function parseBounty(raw: unknown): TerasBountyDTO | null {
  if (!raw || typeof raw !== "object") return null;
  const b = (raw as any).bounty;
  if (!b || typeof b !== "object" || typeof b.title !== "string") return null;
  return {
    title: String(b.title),
    budgetMin: Number(b.budgetMin ?? 0),
    budgetMax: Number(b.budgetMax ?? 0),
    category: String(b.category ?? "produk"),
    deadlineDays: b.deadlineDays != null ? Number(b.deadlineDays) : null,
  };
}

function unwrapRel<T = Record<string, any>>(rel: unknown): T | null {
  if (!rel) return null;
  if (Array.isArray(rel)) return (rel[0] as T | undefined) ?? null;
  return rel as T;
}

async function loadAuthorMaps(
  reader: any,
  userIds: string[],
): Promise<{
  social: Map<
    string,
    {
      display_name?: string | null;
      handle?: string | null;
      verification_tier?: string | null;
      custom_badges?: string[] | null;
    }
  >;
  profiles: Map<string, { full_name?: string | null; avatar_url?: string | null }>;
  stores: Map<string, { name: string; slug: string; logo_url?: string | null }>;
  avatars: Map<string, string | null>;
}> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const social = new Map<
    string,
    {
      display_name?: string | null;
      handle?: string | null;
      verification_tier?: string | null;
      custom_badges?: string[] | null;
    }
  >();
  const profiles = new Map<string, { full_name?: string | null; avatar_url?: string | null }>();
  const stores = new Map<string, { name: string; slug: string; logo_url?: string | null }>();
  const avatars = new Map<string, string | null>();
  if (unique.length === 0) return { social, profiles, stores, avatars };

  const [socRes, profRes, storeRes] = await Promise.all([
    reader
      .from("social_profiles")
      .select("user_id, display_name, handle, verification_tier, custom_badges")
      .in("user_id", unique),
    reader.from("profiles").select("id, full_name, avatar_url").in("id", unique),
    reader
      .from("stores")
      .select("owner_id, name, slug, logo_url")
      .eq("status", "active")
      .in("owner_id", unique),
  ]);

  for (const s of (socRes.data ?? []) as any[]) social.set(String(s.user_id), s);
  for (const p of (profRes.data ?? []) as any[]) profiles.set(String(p.id), p);
  for (const st of (storeRes.data ?? []) as any[]) {
    if (st.owner_id) {
      stores.set(String(st.owner_id), {
        name: String(st.name),
        slug: String(st.slug),
        logo_url: (st.logo_url as string | null) ?? null,
      });
    }
  }

  const resolvedMap = await resolveUserAvatarMap(
    reader,
    unique.map((uid) => ({
      userId: uid,
      rawAvatarUrl: profiles.get(uid)?.avatar_url ?? null,
      storeLogoUrl: stores.get(uid)?.logo_url ?? null,
    })),
  );
  for (const [k, v] of resolvedMap.entries()) {
    avatars.set(k, v);
  }

  return { social, profiles, stores, avatars };
}

async function hydratePosts(
  reader: any,
  sb: any,
  rawRows: any[],
  viewerId: string | undefined,
  includeReplyPreviews = true,
): Promise<TerasPostDTO[]> {
  if (rawRows.length === 0) return [];

  const repostTargetIds = Array.from(
    new Set(
      rawRows
        .filter((r) => r.is_repost_only && r.repost_of_id)
        .map((r) => String(r.repost_of_id)),
    ),
  );
  const repostTargets = new Map<string, any>();
  if (repostTargetIds.length > 0) {
    const { data: refData } = await reader
      .from("social_posts")
      .select(POST_SELECT)
      .in("id", repostTargetIds)
      .is("deleted_at", null)
      .is("moderated_at", null);
    for (const ref of (refData ?? []) as any[]) {
      repostTargets.set(String(ref.id), ref);
    }
  }

  const effective = rawRows
    .map((r) => (r.is_repost_only && r.repost_of_id ? repostTargets.get(String(r.repost_of_id)) : r))
    .filter(Boolean);

  if (effective.length === 0) return [];

  const postIds = Array.from(new Set(effective.map((p) => String(p.id))));
  const authorIds = Array.from(new Set(effective.map((p) => String(p.author_id))));
  const productIds = Array.from(
    new Set(effective.map((p) => p.attached_product_id).filter(Boolean).map(String)),
  );
  const serviceIds = Array.from(
    new Set(effective.map((p) => p.attached_service_id).filter(Boolean).map(String)),
  );

  const postIdsWithReplies = includeReplyPreviews
    ? Array.from(
      new Set(
        effective
          .filter((p) => Number(p.replies_count ?? 0) > 0)
          .map((p) => String(p.id)),
      ),
    )
    : [];

  const [authors, prodRes, svcRes, likesRes, bmRes, repostRes, followRes, replyPreviewsRes] =
    await Promise.all([
      loadAuthorMaps(reader, authorIds),
      productIds.length > 0
        ? reader
          .from("digital_products")
          .select(
            "id, slug, name, price, discount_price, thumbnail_url, delivery_mode, available_stock, sold_count, stores(name, slug)",
          )
          .in("id", productIds)
          .eq("status", "published")
          .is("deleted_at", null)
        : Promise.resolve({ data: [] }),
      serviceIds.length > 0
        ? reader
          .from("marketplace_services")
          .select("id, name, price, agreement, media, stores(name, slug)")
          .in("id", serviceIds)
          .eq("status", "approved")
        : Promise.resolve({ data: [] }),
      viewerId && postIds.length > 0
        ? sb
          .from("social_post_likes")
          .select("post_id")
          .eq("user_id", viewerId)
          .in("post_id", postIds)
        : Promise.resolve({ data: [] }),
      viewerId && postIds.length > 0
        ? sb
          .from("social_post_bookmarks")
          .select("post_id")
          .eq("user_id", viewerId)
          .in("post_id", postIds)
        : Promise.resolve({ data: [] }),
      viewerId && postIds.length > 0
        ? reader
          .from("social_posts")
          .select("repost_of_id")
          .eq("author_id", viewerId)
          .eq("is_repost_only", true)
          .is("deleted_at", null)
          .in("repost_of_id", postIds)
        : Promise.resolve({ data: [] }),
      viewerId && authorIds.length > 0
        ? sb
          .from("social_follows")
          .select("following_id")
          .eq("follower_id", viewerId)
          .in("following_id", authorIds)
        : Promise.resolve({ data: [] }),
      postIdsWithReplies.length > 0
        ? reader
          .from("social_posts")
          .select("parent_id, author_id")
          .in("parent_id", postIdsWithReplies)
          .is("deleted_at", null)
          .is("moderated_at", null)
          .order("created_at", { ascending: false })
          .limit(40)
        : Promise.resolve({ data: [] }),
    ]);

  // Muat mini avatar 2 penjawab terakhir per utas agar garis vertikal Teras tampil seperti Threads
  const replyAuthorIdsByParent = new Map<string, string[]>();
  const extraReplyAuthorIds: string[] = [];
  const replyPreviewRows = Array.isArray(replyPreviewsRes.data) ? replyPreviewsRes.data : [];
  for (const r of replyPreviewRows as any[]) {
    const parentId = r.parent_id ? String(r.parent_id) : "";
    const replierId = r.author_id ? String(r.author_id) : "";
    if (!parentId || !replierId) continue;
    const list = replyAuthorIdsByParent.get(parentId) ?? [];
    if (!list.includes(replierId) && list.length < 2) {
      list.push(replierId);
      replyAuthorIdsByParent.set(parentId, list);
      if (!authors.profiles.has(replierId) && !authors.social.has(replierId)) {
        extraReplyAuthorIds.push(replierId);
      }
    }
  }
  const extraReplyAuthors =
    extraReplyAuthorIds.length > 0 ? await loadAuthorMaps(reader, extraReplyAuthorIds) : null;

  const prodMap = new Map<string, ProductCardDTO>();
  for (const row of (prodRes.data ?? []) as any[]) {
    const st = unwrapRel<{ name?: string; slug?: string }>(row.stores);
    prodMap.set(String(row.id), {
      id: String(row.id),
      slug: String(row.slug),
      name: String(row.name),
      price: Number(row.price ?? 0),
      discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
      thumbnailUrl: resolvePublicMediaUrl(row.thumbnail_url),
      deliveryMode: String(row.delivery_mode ?? "file"),
      stockCount: row.available_stock != null ? Number(row.available_stock) : null,
      ratingAvg: 0,
      soldCount: Number(row.sold_count ?? 0),
      storeName: String(st?.name ?? "Ebrystore"),
      storeSlug: (st?.slug as string | null) ?? null,
    });
  }

  const svcMap = new Map<string, ServiceCardDTO>();
  for (const row of (svcRes.data ?? []) as any[]) {
    const st = unwrapRel<{ name?: string; slug?: string }>(row.stores);
    const agr =
      row.agreement && typeof row.agreement === "object" ? (row.agreement as Record<string, any>) : {};
    const firstMedia = Array.isArray(row.media) && row.media.length > 0 ? row.media[0] : null;
    const thumb =
      typeof firstMedia === "string"
        ? resolvePublicMediaUrl(firstMedia)
        : firstMedia && typeof firstMedia.url === "string"
          ? resolvePublicMediaUrl(firstMedia.url)
          : null;
    svcMap.set(String(row.id), {
      id: String(row.id),
      name: String(row.name),
      price: Number(row.price ?? 0),
      durationDays:
        (agr.duration_days ?? agr.durationDays ?? agr.estimated_days) != null
          ? Number(agr.duration_days ?? agr.durationDays ?? agr.estimated_days)
          : null,
      revisionLimit:
        (agr.revision_limit ?? agr.revisionLimit) != null
          ? Number(agr.revision_limit ?? agr.revisionLimit)
          : null,
      thumbnailUrl: thumb,
      storeName: String(st?.name ?? "Toko Seller"),
      storeSlug: (st?.slug as string | null) ?? null,
    });
  }

  const likedSet = new Set(
    (Array.isArray(likesRes.data) ? likesRes.data : []).map((x: any) => String(x.post_id)),
  );
  const bmSet = new Set(
    (Array.isArray(bmRes.data) ? bmRes.data : []).map((x: any) => String(x.post_id)),
  );
  const repostSet = new Set(
    (Array.isArray(repostRes.data) ? repostRes.data : []).map((x: any) => String(x.repost_of_id)),
  );
  const followSet = new Set(
    (Array.isArray(followRes.data) ? followRes.data : []).map((x: any) => String(x.following_id)),
  );

  return effective.map((p) => {
    const pid = String(p.id);
    const aid = String(p.author_id);
    const soc = authors.social.get(aid);
    const prof = authors.profiles.get(aid);
    const st = authors.stores.get(aid);
    const tier = soc?.verification_tier ? String(soc.verification_tier) : "none";

    const previewReplierIds = replyAuthorIdsByParent.get(pid) ?? [];
    const replyPreviewAuthors: TerasReplyPreviewAuthorDTO[] = previewReplierIds.map((rid) => {
      const rSoc = authors.social.get(rid) ?? extraReplyAuthors?.social.get(rid);
      const rProf = authors.profiles.get(rid) ?? extraReplyAuthors?.profiles.get(rid);
      const rStore = authors.stores.get(rid) ?? extraReplyAuthors?.stores.get(rid);
      return {
        id: rid,
        name: String(rSoc?.display_name || rProf?.full_name || rStore?.name || "Pengguna"),
        avatarUrl: authors.avatars.get(rid) ?? extraReplyAuthors?.avatars.get(rid) ?? null,
      };
    });

    const nowIso = new Date().toISOString();
    const isPinnedActive = Boolean(
      p.is_pinned && (!p.pinned_until || String(p.pinned_until) > nowIso),
    );
    return {
      id: pid,
      parentId: p.parent_id ? String(p.parent_id) : null,
      authorId: aid,
      authorName: String(soc?.display_name || prof?.full_name || st?.name || "Pengguna"),
      authorHandle: (soc?.handle as string | null) ?? null,
      authorAvatarUrl: authors.avatars.get(aid) ?? null,
      authorStoreSlug: st?.slug ?? null,
      authorStoreName: st?.name ?? null,
      isVerified: Boolean((tier && tier !== "none") || st),
      verificationTier: tier && tier !== "none" ? tier : null,
      customBadges: Array.isArray(soc?.custom_badges) ? soc.custom_badges.map(String) : [],
      isPinned: isPinnedActive,
      isOfficialNotice: Boolean(isPinnedActive && p.is_official_notice),
      followedByMe: followSet.has(aid),
      postKind: p.post_kind === "reel" ? "reel" : "thread",
      body: String(p.body ?? ""),
      media: parseMediaItems(p.media),
      hashtags: Array.isArray(p.hashtags) ? (p.hashtags as any[]).map(String) : [],
      videoUrl: resolvePublicMediaUrl(p.video_url),
      videoPosterUrl: resolvePublicMediaUrl(p.video_poster_url),
      videoDurationSec: p.video_duration_sec != null ? Number(p.video_duration_sec) : null,
      viewsCount: Number(p.views_count ?? 0),
      bounty: parseBounty(p.interactive_payload),
      likesCount: Number(p.likes_count ?? 0),
      repliesCount: Number(p.replies_count ?? 0),
      repostsCount: Number(p.reposts_count ?? 0),
      likedByMe: likedSet.has(pid),
      bookmarkedByMe: bmSet.has(pid),
      repostedByMe: repostSet.has(pid),
      replyPreviewAuthors,
      attachedProduct: p.attached_product_id ? (prodMap.get(String(p.attached_product_id)) ?? null) : null,
      attachedService: p.attached_service_id ? (svcMap.get(String(p.attached_service_id)) ?? null) : null,
      createdAt: String(p.created_at),
    };
  });
}

export function terasRoutes() {
  const app = new Hono<ApiAppEnv>();

  app.get("/feed", optionalAuth(), rateLimit("teras.feed", 90, 60_000), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId") as string | undefined;
    const rawTab = c.req.query("tab") ?? "for_you";
    const tab =
      rawTab === "following"
        ? "following"
        : rawTab === "reels"
          ? "reels"
          : rawTab === "commerce"
            ? "commerce"
            : rawTab === "bounty"
              ? "bounty"
              : "for_you";
    const q = (c.req.query("q") ?? "").trim().slice(0, 80).replace(/[%_,*\\]/g, " ").trim();
    const tag = (c.req.query("tag") ?? "")
      .trim()
      .replace(/^#/, "")
      .toLowerCase()
      .slice(0, 40)
      .replace(/[^a-z0-9_]/g, "");
    const rawCursor = (c.req.query("cursor") ?? "").trim();
    const cursor =
      rawCursor &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(rawCursor) &&
      !Number.isNaN(Date.parse(rawCursor))
        ? rawCursor
        : undefined;
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 15) || 15));

    const guestCacheKey =
      !userId && !q && !tag && !cursor && tab !== "following"
        ? `teras:feed:${tab}:${limit}`
        : null;
    if (guestCacheKey) {
      const cached = await getHotCacheAsync<{ items: TerasPostDTO[]; nextCursor: string | null }>(
        guestCacheKey,
        15_000,
      );
      if (cached) {
        c.header("X-Cache", `HIT-${cached.layer}`);
        c.header("Vary", "Authorization");
        c.header("Cache-Control", "public, max-age=10, stale-while-revalidate=20");
        return ok(c, cached.value.items, { nextCursor: cached.value.nextCursor });
      }
    }

    let followingIds: string[] | null = null;
    if (tab === "following") {
      if (!userId) return ok(c, [] as TerasPostDTO[], { nextCursor: null });
      const { data: fRows } = await sb
        .from("social_follows")
        .select("following_id")
        .eq("follower_id", userId)
        .limit(200);
      followingIds = (fRows ?? []).map((r: any) => String(r.following_id));
      if (followingIds.length === 0) return ok(c, [] as TerasPostDTO[], { nextCursor: null });
    }

    const loadFeedPayload = async () => {
      let query = reader
        .from("social_posts")
        .select(POST_SELECT)
        .is("parent_id", null)
        .is("deleted_at", null)
        .is("moderated_at", null);

      if (tab === "for_you" && !cursor && !q && !tag) {
        query = query
          .order("is_pinned", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false });
      } else {
        query = query.order("created_at", { ascending: false });
      }

      if (followingIds) query = query.in("author_id", followingIds);
      if (tab === "reels") query = query.eq("post_kind", "reel").not("video_url", "is", null);
      if (tab === "commerce") {
        query = query.or("attached_product_id.not.is.null,attached_service_id.not.is.null");
      }
      if (tab === "bounty") {
        query = query.or("interactive_payload->>bounty.not.is.null,body.ilike.%#dicari%");
      }
      if (q.length >= 2) query = query.ilike("body", `%${q}%`);
      if (tag) query = query.ilike("body", `%#${tag}%`);
      if (cursor) query = query.lt("created_at", cursor);

      const { data, error } = await query.limit(limit + 1);
      if (error) throw new Error(error.message);

      const rows = (data ?? []) as any[];
      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const items = await hydratePosts(reader, sb, slice, userId);
      const nextCursor = hasMore ? String(slice[slice.length - 1]?.created_at ?? "") : null;
      if (tab === "for_you" && !cursor && !q && !tag) {
        const aiRuntime = await loadMobileAiRuntimeConfig(c.get("supabaseFactory").admin());
        if (!aiRuntime.killSwitch && aiRuntime.pathAFlags.smartFeedRanking) {
          return { items: rankForYouTerasPosts(items), nextCursor };
        }
      }
      return { items, nextCursor };
    };

    try {
      const payload = guestCacheKey
        ? await withSingleflight(guestCacheKey, loadFeedPayload)
        : await loadFeedPayload();
      if (guestCacheKey) {
        setHotCache(guestCacheKey, payload, 15_000, 45_000);
        c.header("X-Cache", "MISS");
        c.header("Vary", "Authorization");
        c.header("Cache-Control", "public, max-age=10, stale-while-revalidate=20");
      }
      return ok(c, payload.items, { nextCursor: payload.nextCursor });
    } catch {
      return fail(c, "TERAS_LOAD_FAILED", "Gagal memuat feed Teras.", 500);
    }
  });

  app.get("/notes", optionalAuth(), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const viewerId = c.get("userId") as string | undefined;
    const guestNotesKey = !viewerId ? "teras:notes:guest" : null;
    if (guestNotesKey) {
      const cached = await getHotCacheAsync<TerasNoteDTO[]>(guestNotesKey, 15_000);
      if (cached) {
        c.header("X-Cache", `HIT-${cached.layer}`);
        c.header("Vary", "Authorization");
        return ok(c, cached.value);
      }
    }
    const nowIso = new Date().toISOString();

    const { data, error } = await reader
      .from("social_notes")
      .select("user_id, body, mood, created_at, expires_at")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(24);

    if (error) return fail(c, "NOTES_LOAD_FAILED", "Catatan belum dapat dimuat.", 500);
    const notes = (data ?? []) as any[];
    const authors = await loadAuthorMaps(
      reader,
      notes.map((n) => String(n.user_id)),
    );

    const mapped: TerasNoteDTO[] = notes.map((n) => {
      const uid = String(n.user_id);
      const soc = authors.social.get(uid);
      const prof = authors.profiles.get(uid);
      return {
        id: uid,
        userId: uid,
        body: String(n.body ?? ""),
        mood: n.mood ? String(n.mood) : null,
        authorName: String(soc?.display_name || prof?.full_name || "Pengguna"),
        authorHandle: (soc?.handle as string | null) ?? null,
        authorAvatarUrl: authors.avatars.get(uid) ?? null,
        isMine: Boolean(viewerId && uid === viewerId),
        createdAt: String(n.created_at),
        expiresAt: n.expires_at ? String(n.expires_at) : undefined,
      };
    });

    // Pastikan catatan milik pengguna selalu di urutan pertama jika aktif
    mapped.sort((a, b) => Number(Boolean(b.isMine)) - Number(Boolean(a.isMine)));
    if (guestNotesKey) {
      setHotCache(guestNotesKey, mapped, 15_000);
      c.header("X-Cache", "MISS");
      c.header("Vary", "Authorization");
    }
    return ok(c, mapped);
  });

  app.get("/creators", optionalAuth(), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const viewerId = c.get("userId") as string | undefined;

    const { data: stores } = await reader
      .from("stores")
      .select("owner_id, name, slug, logo_url")
      .eq("status", "active")
      .not("owner_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(12);

    const storeRows = ((stores ?? []) as any[]).filter(
      (s) => s.owner_id && (!viewerId || String(s.owner_id) !== viewerId),
    );
    const ownerIds = Array.from(new Set(storeRows.map((s) => String(s.owner_id))));
    if (ownerIds.length === 0) return ok(c, [] as SuggestedCreatorDTO[]);

    const [authors, followRes] = await Promise.all([
      loadAuthorMaps(reader, ownerIds),
      viewerId
        ? sb
          .from("social_follows")
          .select("following_id")
          .eq("follower_id", viewerId)
          .in("following_id", ownerIds)
        : Promise.resolve({ data: [] }),
    ]);

    const followSet = new Set((followRes.data ?? []).map((r: any) => String(r.following_id)));
    const out: SuggestedCreatorDTO[] = [];
    const seen = new Set<string>();

    for (const st of storeRows) {
      const uid = String(st.owner_id);
      if (seen.has(uid)) continue;
      seen.add(uid);
      const soc = authors.social.get(uid);
      const prof = authors.profiles.get(uid);
      const handle = soc?.handle ? String(soc.handle) : String(st.slug);
      out.push({
        id: uid,
        displayName: String(st.name || soc?.display_name || prof?.full_name || "Kreator"),
        handle,
        avatarUrl: authors.avatars.get(uid) ?? resolvePublicMediaUrl(st.logo_url),
        isVerified: true,
        followedByMe: followSet.has(uid),
        storeSlug: String(st.slug),
        storeName: String(st.name),
      });
      if (out.length >= 8) break;
    }

    return ok(c, out);
  });

  app.get("/profile", optionalAuth(), async (c) => {
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const viewerId = c.get("userId") as string | undefined;
    const requestedUserId = (c.req.query("userId") ?? "").trim();
    const requestedHandle = (c.req.query("handle") ?? "").trim().replace(/^@/, "").toLowerCase();

    let targetUserId: string | null = null;
    if (requestedUserId && uuidSchema.safeParse(requestedUserId).success) {
      targetUserId = requestedUserId;
    } else if (requestedHandle) {
      const { data: hRow } = await reader
        .from("social_profiles")
        .select("user_id")
        .eq("handle", requestedHandle)
        .maybeSingle();
      if (hRow?.user_id) targetUserId = String(hRow.user_id);
    } else if (viewerId) {
      targetUserId = viewerId;
    }

    if (!targetUserId) {
      return fail(c, "UNAUTHORIZED", "Silakan masuk untuk melihat profil Teras Anda.", 401);
    }

    const isMe = Boolean(viewerId && viewerId === targetUserId);
    const [
      socRes,
      profRes,
      storeRes,
      followersRes,
      followingRes,
      followedByMeRes,
      threadsRes,
      repliesRes,
      reelsRes,
      bmIdsRes,
    ] = await Promise.all([
      reader
        .from("social_profiles")
        .select("user_id, display_name, handle, bio, banner_path, verification_tier")
        .eq("user_id", targetUserId)
        .maybeSingle(),
      reader.from("profiles").select("id, full_name, avatar_url").eq("id", targetUserId).maybeSingle(),
      reader
        .from("stores")
        .select("id, name, slug, logo_url")
        .eq("owner_id", targetUserId)
        .eq("status", "active")
        .maybeSingle(),
      reader
        .from("social_follows")
        .select("follower_id", { count: "exact", head: true })
        .eq("following_id", targetUserId),
      reader
        .from("social_follows")
        .select("following_id", { count: "exact", head: true })
        .eq("follower_id", targetUserId),
      viewerId && !isMe
        ? sb
          .from("social_follows")
          .select("following_id")
          .eq("follower_id", viewerId)
          .eq("following_id", targetUserId)
          .maybeSingle()
        : Promise.resolve({ data: null }),
      reader
        .from("social_posts")
        .select(POST_SELECT)
        .eq("author_id", targetUserId)
        .is("parent_id", null)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .order("created_at", { ascending: false })
        .limit(25),
      reader
        .from("social_posts")
        .select(POST_SELECT)
        .eq("author_id", targetUserId)
        .not("parent_id", "is", null)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .order("created_at", { ascending: false })
        .limit(20),
      reader
        .from("social_posts")
        .select(POST_SELECT)
        .eq("author_id", targetUserId)
        .eq("post_kind", "reel")
        .is("deleted_at", null)
        .is("moderated_at", null)
        .order("created_at", { ascending: false })
        .limit(20),
      isMe && viewerId
        ? sb
          .from("social_post_bookmarks")
          .select("post_id")
          .eq("user_id", viewerId)
          .order("created_at", { ascending: false })
          .limit(20)
        : Promise.resolve({ data: [] }),
    ]);

    const bmIds = ((bmIdsRes.data ?? []) as any[]).map((b) => String(b.post_id));
    const [bmPostsRes, storeProductsRes, storeServicesRes] = await Promise.all([
      bmIds.length > 0
        ? reader
          .from("social_posts")
          .select(POST_SELECT)
          .in("id", bmIds)
          .is("deleted_at", null)
          .is("moderated_at", null)
        : Promise.resolve({ data: [] }),
      storeRes.data?.id
        ? reader
          .from("digital_products")
          .select(
            "id, slug, name, price, discount_price, thumbnail_url, delivery_mode, available_stock, sold_count, stores(name, slug)",
          )
          .eq("store_id", storeRes.data.id)
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(12)
        : Promise.resolve({ data: [] }),
      storeRes.data?.id
        ? reader
          .from("marketplace_services")
          .select("id, name, price, agreement, media, stores(name, slug)")
          .eq("store_id", storeRes.data.id)
          .eq("status", "approved")
          .limit(8)
        : Promise.resolve({ data: [] }),
    ]);

    const [threads, replies, reels, bookmarks] = await Promise.all([
      hydratePosts(reader, sb, (threadsRes.data ?? []) as any[], viewerId),
      hydratePosts(reader, sb, (repliesRes.data ?? []) as any[], viewerId),
      hydratePosts(reader, sb, (reelsRes.data ?? []) as any[], viewerId),
      hydratePosts(reader, sb, (bmPostsRes.data ?? []) as any[], viewerId),
    ]);
    // Gabungkan & deduplikasi seluruh baris post (threads, replies, reels, bookmarks)
    // menjadi 1 batch `hydratePosts` (pangkas ~75% query Supabase pada profil Teras).
    const rawThreads = (threadsRes.data ?? []) as any[];
    const rawReplies = (repliesRes.data ?? []) as any[];
    const rawReels = (reelsRes.data ?? []) as any[];
    const rawBmPosts = (bmPostsRes.data ?? []) as any[];
    const uniqueRawById = new Map<string, any>();
    for (const row of [...rawThreads, ...rawReplies, ...rawReels, ...rawBmPosts]) {
      const rid = String(row?.id ?? "");
      if (rid && !uniqueRawById.has(rid)) uniqueRawById.set(rid, row);
    }
    const hydratedBatch =
      uniqueRawById.size > 0
        ? await hydratePosts(reader, sb, Array.from(uniqueRawById.values()), viewerId)
        : [];
    const hydratedById = new Map<string, TerasPostDTO>();
    for (const post of hydratedBatch) {
      hydratedById.set(post.id, post);
    }
    const projectHydrated = (rows: any[]): TerasPostDTO[] =>
      rows
        .map((r) => hydratedById.get(String(r?.id ?? "")))
        .filter((p): p is TerasPostDTO => Boolean(p));

    const threads = projectHydrated(rawThreads);
    const replies = projectHydrated(rawReplies);
    const reels = projectHydrated(rawReels);
    const bookmarks = projectHydrated(rawBmPosts);

    const products: ProductCardDTO[] = ((storeProductsRes.data ?? []) as any[]).map((row) => {
      const st = unwrapRel<{ name?: string; slug?: string }>(row.stores);
      return {
        id: String(row.id),
        slug: String(row.slug),
        name: String(row.name),
        price: Number(row.price ?? 0),
        discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
        thumbnailUrl: resolvePublicMediaUrl(row.thumbnail_url),
        deliveryMode: String(row.delivery_mode ?? "file"),
        stockCount: row.available_stock != null ? Number(row.available_stock) : null,
        ratingAvg: 0,
        soldCount: Number(row.sold_count ?? 0),
        storeName: String(st?.name ?? storeRes.data?.name ?? "Toko Seller"),
        storeSlug: (st?.slug as string | null) ?? (storeRes.data?.slug as string | null) ?? null,
      };
    });

    const services: ServiceCardDTO[] = ((storeServicesRes.data ?? []) as any[]).map((row) => {
      const st = unwrapRel<{ name?: string; slug?: string }>(row.stores);
      const agr =
        row.agreement && typeof row.agreement === "object" ? (row.agreement as Record<string, any>) : {};
      const firstMedia = Array.isArray(row.media) && row.media.length > 0 ? row.media[0] : null;
      const thumb =
        typeof firstMedia === "string"
          ? resolvePublicMediaUrl(firstMedia)
          : firstMedia && typeof firstMedia.url === "string"
            ? resolvePublicMediaUrl(firstMedia.url)
            : null;
      return {
        id: String(row.id),
        name: String(row.name),
        price: Number(row.price ?? 0),
        durationDays:
          (agr.duration_days ?? agr.durationDays ?? agr.estimated_days) != null
            ? Number(agr.duration_days ?? agr.durationDays ?? agr.estimated_days)
            : null,
        revisionLimit:
          (agr.revision_limit ?? agr.revisionLimit) != null
            ? Number(agr.revision_limit ?? agr.revisionLimit)
            : null,
        thumbnailUrl: thumb,
        storeName: String(st?.name ?? storeRes.data?.name ?? "Toko Seller"),
        storeSlug: (st?.slug as string | null) ?? (storeRes.data?.slug as string | null) ?? null,
      };
    });

    const tier = socRes.data?.verification_tier ? String(socRes.data.verification_tier) : "none";
    const [resolvedProfileAvatar, resolvedProfileBanner] = await Promise.all([
      resolveSingleUserAvatar(
        reader,
        targetUserId,
        (profRes.data?.avatar_url as string | null) ?? null,
        ((storeRes.data as any)?.logo_url as string | null) ?? null,
      ),
      resolveUserBannerUrl(
        reader,
        targetUserId,
        ((socRes.data as any)?.banner_path as string | null) ?? null,
      ),
    ]);
    const dto: TerasProfileDTO = {
      profile: {
        userId: targetUserId,
        displayName: String(
          socRes.data?.display_name ||
          profRes.data?.full_name ||
          storeRes.data?.name ||
          "Pengguna Ebrystore",
        ),
        handle: (socRes.data?.handle as string | null) ?? (storeRes.data?.slug as string | null) ?? null,
        avatarUrl: resolvedProfileAvatar,
        bannerUrl: resolvedProfileBanner,
        bio: String(socRes.data?.bio ?? ""),
        isVerified: Boolean((tier && tier !== "none") || storeRes.data),
        followersCount: followersRes.count ?? 0,
        followingCount: followingRes.count ?? 0,
        followedByMe: Boolean((followedByMeRes as any)?.data),
        isMe,
        storeSlug: (storeRes.data?.slug as string | null) ?? null,
        storeName: (storeRes.data?.name as string | null) ?? null,
      },
      threads,
      replies,
      reels,
      bookmarks,
      products,
      services,
    };

    return ok(c, dto);
  });

  app.post("/notes", requireAuth(), rateLimit("teras.note", 10, 60_000), async (c) => {
    const body = await parseJsonBody(c, createTerasNoteSchema);
    if (!body.ok) return body.response;
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const writer = admin ?? sb;
    const userId = c.get("userId");

    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: "post",
      textToScan: body.data.body,
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await writer
      .from("social_notes")
      .upsert(
        {
          user_id: userId,
          body: body.data.body,
          mood: body.data.mood ?? null,
          created_at: createdAt,
          expires_at: expiresAt,
        },
        { onConflict: "user_id" },
      )
      .select("user_id, body, mood, created_at")
      .single();

    if (error) {
      return fail(c, "NOTE_CREATE_FAILED", error, 400, "Catatan 24 jam gagal disimpan.");
    }
    invalidateHotCacheByPrefix("teras:notes:");
    return ok(
      c,
      {
        id: String(data.user_id),
        body: data.body,
        mood: (data as any).mood ?? null,
        created_at: data.created_at,
      },
      undefined,
      201,
    );
  });

  app.delete("/notes", requireAuth(), rateLimit("teras.note", 10, 60_000), async (c) => {
    const sb = c.get("sb");
    const writer = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");
    const { error } = await writer.from("social_notes").delete().eq("user_id", userId);
    if (error) return fail(c, "NOTE_DELETE_FAILED", error, 400, "Catatan gagal dihapus.");
    invalidateHotCacheByPrefix("teras:notes:");
    return ok(c, { deleted: true });
  });

  /** Unggah gambar lampiran utas Teras ke catalog-images/social/<userId> (magic-byte + strip EXIF). */
  app.post(
    "/upload-image",
    requireAuth(),
    rateLimit("teras.upload", 12, 60_000, { atomicDb: true }),
    async (c) => {
      const body = await parseJsonBody(c, uploadBase64ImageSchema);
      if (!body.ok) return body.response;
      const admin = c.get("supabaseFactory").admin();
      const userId = c.get("userId");

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "post",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const uploaded = await uploadValidatedImageToBucket({
        adminClient: admin,
        bucket: "catalog-images",
        pathPrefix: `social/${userId}`,
        rawBase64: body.data.base64,
        maxBytes: 3 * 1024 * 1024,
      });
      if (!uploaded.ok) {
        return fail(c, "TERAS_IMAGE_UPLOAD_FAILED", uploaded.error, 400);
      }

      const proxyPath = `/api/public/catalog-image/${uploaded.path}`;
      return ok(c, {
        path: proxyPath,
        url: resolvePublicMediaUrl(proxyPath),
      });
    },
  );

  /** Siapkan signed upload URL video Klip/Reels (`social-reels` private bucket, maks 30 MB). */
  app.post(
    "/reels/prepare-upload",
    requireAuth(),
    rateLimit("social.upload", 20, 300_000, { atomicDb: true }),
    async (c) => {
      const body = await parseJsonBody(c, prepareReelUploadSchema);
      if (!body.ok) return body.response;
      const admin = c.get("supabaseFactory").admin();
      const userId = c.get("userId");
      if (!admin) return fail(c, "REEL_UPLOAD_UNAVAILABLE", "Layanan unggah video belum siap.", 503);

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "reel_upload",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const ext = body.data.mimeType === "video/webm" ? "webm" : "mp4";
      const relPath = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { data: signed, error } = await (admin as any).storage
        .from("social-reels")
        .createSignedUploadUrl(relPath);

      if (error || !signed?.signedUrl || !signed?.token) {
        return fail(c, "REEL_UPLOAD_SIGN_FAILED", "Gagal menyiapkan tautan unggah video.", 500);
      }

      const publicVideoPath = `/api/public/social-reel/${relPath}`;
      return ok(c, {
        path: relPath,
        token: String(signed.token),
        signedUrl: String(signed.signedUrl),
        videoUrl: publicVideoPath,
        previewUrl: resolvePublicMediaUrl(publicVideoPath),
      });
    },
  );

  /** Catat tayangan Klip/Reels (dedup 1/600s per viewer+post) sinkron dengan Social Studio KPI. */
  app.post("/reels/:id/view", optionalAuth(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return ok(c, { counted: false });

    const viewer = (c.get("userId") as string | undefined) ?? extractClientIp(c) ?? "anon";
    const rl = await checkAtomicDbRateLimit({
      admin,
      bucket: "social.reel_view",
      subject: `reel-view:${viewer}:${id}`,
      limit: 1,
      windowSeconds: 600,
      failClosed: false,
    });
    if (!rl.allowed) return ok(c, { counted: false });

    const { error } = await (admin as any).rpc("increment_social_post_view", { _post_id: id });
    return ok(c, { counted: !error });
  });

  /** Laporkan kiriman/Reels langsung ke antrean moderasi Social Studio (`/see/as/socialadmin/moderasi`). */
  app.post(
    "/posts/:id/report",
    requireAuth(),
    rateLimit("social.report", 10, 3_600_000, { atomicDb: true }),
    async (c) => {
      const id = c.req.param("id");
      if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
      const body = await parseJsonBody(c, reportTerasPostSchema);
      if (!body.ok) return body.response;

      const admin = c.get("supabaseFactory").admin();
      const userId = c.get("userId");
      if (!admin) return fail(c, "REPORT_UNAVAILABLE", "Layanan laporan sedang sibuk.", 503);

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "interact",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const { data: post } = await (admin as any)
        .from("social_posts")
        .select("id, author_id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!post) return fail(c, "NOT_FOUND", "Kiriman sudah tidak tersedia.", 404);
      if (String(post.author_id) === userId) {
        return fail(c, "SELF_REPORT_DENIED", "Anda tidak dapat melaporkan kiriman sendiri.", 400);
      }

      const priority =
        body.data.reason === "scam" || body.data.reason === "harassment"
          ? 3
          : body.data.reason === "inappropriate"
            ? 2
            : 1;

      const { error } = await (admin as any).from("social_post_reports").insert({
        post_id: id,
        reporter_id: userId,
        reason: body.data.reason,
        details: body.data.details ?? null,
        status: "open",
        priority,
      });

      if (error) {
        if (String(error.code ?? "") === "23505") {
          return ok(c, { reported: true, alreadyReported: true });
        }
        return fail(c, "REPORT_FAILED", "Laporan gagal dikirim. Coba lagi.", 400);
      }

      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "teras_content_flagged",
        severity: priority >= 3 ? "MEDIUM" : "LOW",
        category: "suspicious_activity",
        reasonCode: `USER_REPORT_${body.data.reason.toUpperCase()}`,
        actionName: "social.report",
        actorUserId: userId,
        targetResourceType: "social_post",
        targetResourceId: id,
        statusCode: 201,
        metadata: { reason: body.data.reason, priority },
      });

      return ok(c, { reported: true }, undefined, 201);
    },
  );

  app.post("/posts", requireAuth(), rateLimit("teras.post", 12, 60_000, { atomicDb: true }), async (c) => {
    const body = await parseJsonBody(c, createTerasPostSchema);
    if (!body.ok) return body.response;
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const writer = admin ?? sb;
    const userId = c.get("userId");
    const hashtags = extractHashtags(body.data.body);

    const isReel = body.data.postKind === "reel" || Boolean(body.data.videoUrl);

    // 1. Governance guard penuh (sinkron 1:1 Social Studio kill-switch, sanksi, blocked domain/keyword)
    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: isReel ? "reel_upload" : "post",
      textToScan: body.data.body,
    });
    if (!guard.ok) {
      return fail(c, guard.code, guard.message, guard.status);
    }

    // 1b. Validasi ketat video Klip/Reels (kepemilikan, 1-to-1 binding, & magic bytes MP4/WebM)
    let validatedVideoUrl: string | null = null;
    let validatedPosterUrl: string | null = null;
    if (isReel) {
      if (!body.data.videoUrl) {
        return fail(c, "VIDEO_REQUIRED", "Video Klip Reels wajib diunggah terlebih dahulu.", 400);
      }
      const relReelPath = parseOwnedReelRelPath(body.data.videoUrl, userId);
      if (!relReelPath) {
        return fail(c, "FORBIDDEN_REEL_URL", "URL video Reels tidak valid atau bukan milik akun Anda.", 403);
      }
      validatedVideoUrl = `/api/public/social-reel/${relReelPath}`;
      if (admin) {
        const { data: dup } = await (admin as any)
          .from("social_posts")
          .select("id")
          .eq("video_url", validatedVideoUrl)
          .limit(1)
          .maybeSingle();
        if (dup) {
          return fail(c, "REEL_ALREADY_BOUND", "Berkas video ini sudah digunakan pada kiriman lain.", 409);
        }
        const magicOk = await verifyReelMagicBytes(admin, relReelPath);
        if (!magicOk) {
          return fail(c, "INVALID_VIDEO_FORMAT", "Format berkas video tidak valid (wajib MP4 atau WebM).", 400);
        }
      }
      if (body.data.videoPosterUrl) {
        const allowedPosterPrefix = `/api/public/catalog-image/social/${userId}/`;
        const posterRaw = body.data.videoPosterUrl.trim();
        if (posterRaw.startsWith(allowedPosterPrefix) && !posterRaw.includes("..")) {
          validatedPosterUrl = posterRaw;
        }
      }
    }

    // 2. Validasi kepemilikan path gambar lampiran utas.
    const allowedPrefixRel = `/api/public/catalog-image/social/${userId}/`;
    const allowedPrefixAbs = `https://app.ebrystore.my.id${allowedPrefixRel}`;
    const sanitizedMedia: Array<{ url: string; alt: string }> = [];
    for (const item of body.data.media ?? []) {
      const u = item.url.trim();
      if (u.includes("..")) {
        return fail(c, "INVALID_MEDIA_URL", "URL lampiran gambar tidak valid.", 400);
      }
      if (u.startsWith(allowedPrefixRel)) {
        sanitizedMedia.push({ url: u, alt: item.alt ?? "" });
      } else if (u.startsWith(allowedPrefixAbs)) {
        sanitizedMedia.push({
          url: u.slice("https://app.ebrystore.my.id".length),
          alt: item.alt ?? "",
        });
      } else {
        return fail(
          c,
          "FORBIDDEN_MEDIA_URL",
          "Lampiran gambar harus berasal dari unggahan akun Anda.",
          403,
        );
      }
    }

    // 3. Validasi parentId (balasan), reply_policy (parent & root), dan produk/jasa terlampir bila ada.
    let rootId: string | null = null;
    let parentAuthorId: string | null = null;
    if (body.data.parentId) {
      const { data: parentRow } = await writer
        .from("social_posts")
        .select("id, root_id, author_id, is_repost_only, reply_policy, body")
        .eq("id", body.data.parentId)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .maybeSingle();
      if (!parentRow || Boolean((parentRow as any).is_repost_only)) {
        return fail(c, "PARENT_NOT_FOUND", "Utas yang dibalas sudah tidak tersedia.", 404);
      }

      const policyTargets: Array<{ author_id: string; reply_policy?: string | null; body?: string | null }> = [
        parentRow as any,
      ];
      if ((parentRow as any).root_id && String((parentRow as any).root_id) !== String(parentRow.id)) {
        const { data: rootRow } = await writer
          .from("social_posts")
          .select("id, author_id, reply_policy, body")
          .eq("id", (parentRow as any).root_id)
          .is("deleted_at", null)
          .is("moderated_at", null)
          .maybeSingle();
        if (!rootRow) {
          return fail(c, "PARENT_NOT_FOUND", "Utas utama sudah tidak tersedia.", 404);
        }
        policyTargets.push(rootRow as any);
      }

      let myHandleLower: string | null = null;
      for (const target of policyTargets) {
        if (String(target.author_id) === userId) continue;
        if (target.reply_policy === "followers") {
          const { data: follows } = await writer
            .from("social_follows")
            .select("follower_id")
            .eq("follower_id", userId)
            .eq("following_id", target.author_id)
            .maybeSingle();
          if (!follows) {
            return fail(
              c,
              "REPLY_POLICY_FORBIDDEN",
              "Hanya pengikut penulis yang dapat membalas utas ini.",
              403,
            );
          }
        } else if (target.reply_policy === "mentioned") {
          if (myHandleLower === null) {
            const { data: meSoc } = await writer
              .from("social_profiles")
              .select("handle")
              .eq("user_id", userId)
              .maybeSingle();
            myHandleLower = String((meSoc as any)?.handle ?? "").toLowerCase();
          }
          const bodyMentions = new Set(
            (String(target.body ?? "").match(/(?:^|[^a-zA-Z0-9._])@([a-zA-Z0-9._]{3,28})/g) ?? []).map(
              (m) => m.replace(/^[^@]*@/, "").toLowerCase(),
            ),
          );
          if (!myHandleLower || !bodyMentions.has(myHandleLower)) {
            return fail(
              c,
              "REPLY_POLICY_FORBIDDEN",
              "Hanya akun yang disebut di utas ini yang dapat membalas.",
              403,
            );
          }
        }
      }

      rootId = String((parentRow as any).root_id ?? parentRow.id);
      parentAuthorId = String((parentRow as any).author_id ?? "") || null;
    }

    let validProductId: string | null = null;
    let validServiceId: string | null = null;
    let validStoreId: string | null = null;
    if (body.data.attachedProductId) {
      const { data: prod } = await writer
        .from("digital_products")
        .select("id, store_id, stores(status)")
        .eq("id", body.data.attachedProductId)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .maybeSingle();
      if (!prod || (prod.store_id && (prod as any).stores?.status !== "active")) {
        return fail(c, "PRODUCT_NOT_ACTIVE", "Produk yang dilampirkan sudah tidak aktif.", 400);
      }
      validProductId = String(prod.id);
      validStoreId = prod.store_id ? String(prod.store_id) : null;
    } else if (body.data.attachedServiceId) {
      const { data: svc } = await writer
        .from("marketplace_services")
        .select("id, store_id, stores(status)")
        .eq("id", body.data.attachedServiceId)
        .eq("status", "approved")
        .maybeSingle();
      if (!svc || (svc.store_id && (svc as any).stores?.status !== "active")) {
        return fail(c, "SERVICE_NOT_ACTIVE", "Jasa yang dilampirkan belum tayang.", 400);
      }
      validServiceId = String(svc.id);
      validStoreId = svc.store_id ? String(svc.store_id) : null;
    }

    // 4. Tulis melalui service_role (`writer`) sesuai arsitektur keamanan P0 #1
    //    (direct INSERT authenticated pada `social_posts` dicabut demi mencegah counter spoofing).
    const { data, error } = await writer
      .from("social_posts")
      .insert({
        author_id: userId,
        post_kind: isReel ? "reel" : "thread",
        video_url: validatedVideoUrl,
        video_poster_url: validatedPosterUrl,
        video_duration_sec: isReel ? (body.data.videoDurationSec ?? null) : null,
        body: body.data.body,
        hashtags,
        media: sanitizedMedia,
        parent_id: body.data.parentId ?? null,
        root_id: rootId,
        attached_product_id: validProductId,
        attached_service_id: validServiceId,
        attached_store_id: validStoreId,
      })
      .select(POST_SELECT)
      .single();

    if (error) {
      return fail(c, "POST_CREATE_FAILED", error, 400, "Gagal menerbitkan utas. Coba lagi.");
    }
    if (parentAuthorId && body.data.parentId) {
      void emitSocialNotificationSafe(admin, {
        recipientId: parentAuthorId,
        actorId: userId,
        type: "social.reply",
        title: "{actor} membalas utas Anda",
        message: body.data.body.slice(0, 140),
        relatedType: "social_post",
        relatedId: String(data.id),
        actionUrl: `/dashboard/thread/${rootId ?? body.data.parentId}`,
        dedupeKey: `social.reply:${data.id}`,
      });
    }
    const hydrated = data ? await hydratePosts(writer, sb, [data], userId, false) : [];
    invalidateHotCacheByPrefix("teras:feed:");
    return ok(
      c,
      {
        id: String(data.id),
        body: String(data.body ?? ""),
        created_at: String(data.created_at ?? new Date().toISOString()),
        post: hydrated[0] ?? null,
      },
      undefined,
      201,
    );
  });

  app.patch("/posts/:id", requireAuth(), rateLimit("teras.post", 12, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, updateTerasPostSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");

    const guard = await checkMobileSocialWriteGuard({
      admin: c.get("supabaseFactory").admin(),
      c,
      userId,
      action: "post",
      textToScan: body.data.body,
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    const { data: existing } = await admin
      .from("social_posts")
      .select("id, author_id, is_pinned, is_official_notice")
      .eq("id", id)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .maybeSingle();

    if (!existing || String(existing.author_id) !== userId) {
      return fail(c, "FORBIDDEN", "Utas tidak ditemukan atau bukan milik Anda.", 403);
    }
    if (Boolean((existing as any).is_pinned) || Boolean((existing as any).is_official_notice)) {
      return fail(
        c,
        "EDIT_LOCKED",
        "Kiriman yang disematkan atau pengumuman resmi tidak dapat diubah.",
        403,
      );
    }

    const hashtags = extractHashtags(body.data.body);
    const { data, error } = await admin
      .from("social_posts")
      .update({
        body: body.data.body,
        hashtags,
      })
      .eq("id", id)
      .eq("author_id", userId)
      .select("id, body, updated_at")
      .maybeSingle();

    if (error) return fail(c, "POST_UPDATE_FAILED", "Utas gagal diperbarui.", 400);
    invalidateHotCacheByPrefix("teras:feed:");
    return ok(c, data ?? { id, body: body.data.body });
  });

  /** Endpoint ringan untuk memuat balasan langsung (inline reply) di beranda Teras. */
  app.get("/posts/:id/replies", optionalAuth(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const viewerId = c.get("userId") as string | undefined;
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 20) || 20));

    // Pastikan utas induk aktif (tidak dihapus/dimoderasi) sebelum membocorkan balasannya
    const { data: parentCheck } = await reader
      .from("social_posts")
      .select("id")
      .eq("id", id)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .maybeSingle();
    if (!parentCheck) {
      return fail(c, "NOT_FOUND", "Utas tidak ditemukan.", 404);
    }

    const { data, error } = await reader
      .from("social_posts")
      .select(POST_SELECT)
      .eq("parent_id", id)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (error) return fail(c, "REPLIES_LOAD_FAILED", error, 500, "Balasan belum dapat dimuat.");
    const hydratedReplies = await hydratePosts(reader, sb, (data ?? []) as any[], viewerId, false);
    return ok(c, hydratedReplies);
  });

  app.get("/posts/:id", optionalAuth(), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const reader = c.get("supabaseFactory").admin() ?? sb;
    const viewerId = c.get("userId") as string | undefined;

    const [postRes, repliesRes] = await Promise.all([
      reader
        .from("social_posts")
        .select(POST_SELECT)
        .eq("id", id)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .maybeSingle(),
      reader
        .from("social_posts")
        .select(POST_SELECT)
        .eq("parent_id", id)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .order("created_at", { ascending: true })
        .limit(50),
    ]);

    if (postRes.error || !postRes.data) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const [hydratedPost, hydratedReplies] = await Promise.all([
      hydratePosts(reader, sb, [postRes.data], viewerId),
      hydratePosts(reader, sb, (repliesRes.data ?? []) as any[], viewerId),
    ]);

    if (!hydratedPost[0]) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    return ok(c, { post: hydratedPost[0], replies: hydratedReplies });
  });

  app.post("/posts/:id/engage", requireAuth(), rateLimit("teras.engage", 60, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const body = await parseJsonBody(c, terasEngageSchema);
    if (!body.ok) return body.response;

    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: "interact",
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    const legacyRpcName =
      body.data.action === "like"
        ? "toggle_social_post_like"
        : body.data.action === "bookmark"
          ? "toggle_social_post_bookmark"
          : "toggle_social_post_repost";
    const serverRpcName = `${legacyRpcName}_for_user`;

    let rpcResult = admin
      ? await (admin as any).rpc(serverRpcName, { _actor_id: userId, _post_id: id })
      : await sb.rpc(legacyRpcName, { _post_id: id });
    if (rpcResult.error && String(rpcResult.error.code ?? "") === "PGRST202") {
      rpcResult = await sb.rpc(legacyRpcName, { _post_id: id });
    }
    const { data, error } = rpcResult;
    if (error) {
      return fail(c, "ENGAGE_FAILED", error, 400, "Interaksi belum berhasil diproses.");
    }
    const resObj = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const active = Boolean(
      resObj.liked ?? resObj.bookmarked ?? resObj.reposted ?? resObj.active ?? true,
    );

    if (active && admin && (body.data.action === "like" || body.data.action === "repost")) {
      void (async () => {
        const { data: pRow } = await (admin as any)
          .from("social_posts")
          .select("author_id, body")
          .eq("id", id)
          .maybeSingle();
        if (pRow?.author_id) {
          const snippet = String(pRow.body ?? "").slice(0, 110);
          await emitSocialNotificationSafe(admin, {
            recipientId: String(pRow.author_id),
            actorId: userId,
            type: body.data.action === "like" ? "social.like" : "social.repost",
            title:
              body.data.action === "like"
                ? "{actor} menyukai utas Anda"
                : "{actor} me-repost utas Anda",
            message: snippet || "Lihat interaksi terbaru di Teras Anda.",
            relatedType: "social_post",
            relatedId: id,
            actionUrl: `/dashboard/thread/${id}`,
            dedupeKey: `social.${body.data.action}:${id}:${userId}`,
          });
        }
      })();
    }

    return ok(c, { active, ...resObj });
  });

  app.post("/users/:id/follow", requireAuth(), rateLimit("teras.follow", 40, 60_000), async (c) => {
    const targetId = c.req.param("id");
    if (!uuidSchema.safeParse(targetId).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin();
    const userId = c.get("userId");

    if (targetId === userId) {
      return fail(c, "SELF_FOLLOW_DENIED", "Tidak dapat mengikuti akun sendiri.", 400);
    }

    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: "interact",
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    let followRes = admin
      ? await (admin as any).rpc("toggle_social_follow_for_user", {
          _actor_id: userId,
          _target_user_id: targetId,
        })
      : await sb.rpc("toggle_social_follow", { _target_user_id: targetId });
    if (followRes.error && String(followRes.error.code ?? "") === "PGRST202") {
      followRes = await sb.rpc("toggle_social_follow", { _target_user_id: targetId });
    }
    const { data, error } = followRes;
    if (error) {
      return fail(c, "FOLLOW_FAILED", error, 400, "Gagal memperbarui status ikuti.");
    }
    const resObj = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const following = Boolean(resObj.following ?? resObj.active ?? true);
    if (following && admin) {
      void emitSocialNotificationSafe(admin, {
        recipientId: targetId,
        actorId: userId,
        type: "social.follow",
        title: "{actor} mulai mengikuti Anda",
        message: "Lihat profil dan aktivitas terbaru di Teras.",
        relatedType: "social_profile",
        relatedId: userId,
        actionUrl: "/dashboard/profil",
        dedupeKey: `social.follow:${targetId}:${userId}`,
      });
    }
    return ok(c, { following, ...resObj });
  });

  app.delete("/posts/:id", requireAuth(), rateLimit("teras.post", 12, 60_000), async (c) => {
    const id = c.req.param("id");
    if (!uuidSchema.safeParse(id).success) return fail(c, "NOT_FOUND", "NOT_FOUND", 404);
    const sb = c.get("sb");
    const admin = c.get("supabaseFactory").admin() ?? sb;
    const userId = c.get("userId");

    const { data: existing } = await admin
      .from("social_posts")
      .select("id, author_id, is_pinned, is_official_notice")
      .eq("id", id)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .maybeSingle();

    if (!existing || String(existing.author_id) !== userId) {
      return fail(c, "FORBIDDEN", "Utas tidak ditemukan atau bukan milik Anda.", 403);
    }
    if (Boolean((existing as any).is_pinned) || Boolean((existing as any).is_official_notice)) {
      return fail(
        c,
        "EDIT_LOCKED",
        "Kiriman yang disematkan atau pengumuman resmi tidak dapat diubah.",
        403,
      );
    }

    const { error } = await admin
      .from("social_posts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("author_id", userId);
    if (error) return fail(c, "POST_DELETE_FAILED", "Utas gagal dihapus.", 400);
    invalidateHotCacheByPrefix("teras:feed:");
    return ok(c, { deleted: true });
  });

  return app;
}
