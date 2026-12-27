import crypto from "node:crypto";
import { Hono } from "hono";
import {
  STORY_DEFAULT_IMAGE_DURATION_SEC,
  STORY_DEFAULT_TEXT_DURATION_SEC,
  STORY_MAX_ACTIVE_PER_DAY,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_VIDEO_DURATION_SEC,
  createStoryMobileSchema,
  isStoryMediaPathOwned,
  prepareStoryVideoSchema,
  reactStoryMobileSchema,
  replyStoryMobileSchema,
  reportStoryMobileSchema,
  sanitizeStoryStickers,
  sanitizeStoryTextStyle,
  storyUploadImageSchema,
  uuidSchema,
  voteStoryPollMobileSchema,
  type ProductCardDTO,
  type ServiceCardDTO,
  type StoryAuthorDTO,
  type StoryFeedResponseDTO,
  type StoryGroupDTO,
  type StoryItemDTO,
  type StoryPollStateDTO,
  type StoryReactionKeyDTO,
  type StoryReplyItemDTO,
  type StoryViewerItemDTO,
  type StoryViewersResponseDTO,
} from "@ebrystore/shared";

import { resolveUserAvatarMap } from "../lib/avatars.js";
import { uploadValidatedImageToBucket } from "../lib/image-upload.js";
import { resolvePublicMediaUrl } from "../lib/media.js";
import { fail, ok, parseJsonBody } from "../lib/response.js";
import { checkMobileSocialWriteGuard } from "../lib/social-governance.js";
import { emitMobileSecurityEvent } from "../lib/soc-telemetry.js";
import { optionalAuth, rateLimit, requireAuth, type ApiAppEnv } from "../middleware/auth.js";

const STORY_SELECT =
  "id, author_id, story_type, media_path, media_mime, poster_path, duration_sec, caption, text_style, stickers, attached_product_id, attached_service_id, attached_store_id, audience, views_count, reactions_count, replies_count, created_at, expires_at";

const VIDEO_MIME_EXT: Record<string, "mp4" | "webm"> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

const REACTION_EMOJI: Record<StoryReactionKeyDTO, string> = {
  heart: "❤️",
  fire: "🔥",
  clap: "👏",
  bulb: "💡",
  wow: "🤩",
  curious: "👀",
};

function unwrapRel<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function normalizeFallbackHandle(name: string, userId: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18);
  const suffix = userId.replace(/-/g, "").slice(0, 5);
  return base.length >= 3 ? base : `teras_${suffix}`;
}

async function verifyStoryVideoMagicBytes(
  admin: any,
  storagePath: string,
  expectedExt: "mp4" | "webm",
): Promise<boolean> {
  try {
    const { data: signed, error } = await admin.storage
      .from("social-stories")
      .createSignedUrl(storagePath, 30);
    if (error || !signed?.signedUrl) return false;
    const res = await fetch(signed.signedUrl, {
      headers: { Range: "bytes=0-31" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok && res.status !== 206) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 12) return false;
    if (expectedExt === "webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    return buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
  } catch {
    return false;
  }
}

async function canViewerAccessStory(
  admin: any,
  story: { author_id: string; audience: string },
  viewerId: string | null,
): Promise<boolean> {
  if (viewerId && story.author_id === viewerId) return true;
  if (story.audience === "public") return true;
  if (viewerId && story.audience === "followers") {
    const { data: fRow } = await admin
      .from("social_follows")
      .select("following_id")
      .eq("follower_id", viewerId)
      .eq("following_id", story.author_id)
      .maybeSingle();
    return Boolean(fRow);
  }
  return false;
}

async function ensureSocialProfile(admin: any, userId: string) {
  const { data: existing } = await admin
    .from("social_profiles")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) return;

  const { data: prof } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();
  const displayName = String(prof?.full_name || "Pengguna Ebrystore").trim();
  const handle = normalizeFallbackHandle(displayName, userId);

  try {
    await admin
      .from("social_profiles")
      .upsert({ user_id: userId, handle, display_name: displayName }, { onConflict: "user_id" });
  } catch {
    /* ignore */
  }
}

async function hydrateStoryAuthors(
  admin: any,
  authorIds: string[],
  viewerId: string | null,
): Promise<Map<string, StoryAuthorDTO>> {
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)));
  const map = new Map<string, StoryAuthorDTO>();
  if (!uniqueIds.length) return map;

  const [socialRes, profRes, storeRes, followRes] = await Promise.all([
    admin
      .from("social_profiles")
      .select("user_id, handle, display_name, verification_tier")
      .in("user_id", uniqueIds),
    admin.from("profiles").select("id, full_name, avatar_url").in("id", uniqueIds),
    admin
      .from("stores")
      .select("id, owner_id, name, slug, logo_url, status")
      .in("owner_id", uniqueIds)
      .eq("status", "active"),
    viewerId
      ? admin
          .from("social_follows")
          .select("following_id")
          .eq("follower_id", viewerId)
          .in("following_id", uniqueIds)
      : Promise.resolve({ data: [] }),
  ]);

  const socialById = new Map<string, any>((socialRes.data ?? []).map((r: any) => [String(r.user_id), r]));
  const profById = new Map<string, any>((profRes.data ?? []).map((r: any) => [String(r.id), r]));
  const storeByOwner = new Map<string, any>((storeRes.data ?? []).map((s: any) => [String(s.owner_id), s]));
  const followSet = new Set<string>((followRes.data ?? []).map((f: any) => String(f.following_id)));

  const avatarInputs = uniqueIds.map((uid) => ({
    userId: uid,
    rawAvatarUrl: (profById.get(uid)?.avatar_url as string | null) ?? null,
    fallbackLogoUrl: (storeByOwner.get(uid)?.logo_url as string | null) ?? null,
  }));
  const resolvedAvatars = await resolveUserAvatarMap(admin, avatarInputs);

  for (const uid of uniqueIds) {
    const sp = socialById.get(uid);
    const pr = profById.get(uid);
    const st = storeByOwner.get(uid);

    const displayName = String(
      sp?.display_name || pr?.full_name || st?.name || "Pengguna Ebrystore",
    ).trim();
    const handle = String(sp?.handle || st?.slug || normalizeFallbackHandle(displayName, uid));
    const tier = sp?.verification_tier ? String(sp.verification_tier) : null;

    map.set(uid, {
      id: uid,
      handle,
      displayName,
      avatarUrl: resolvedAvatars.get(uid) ?? null,
      isVerified: Boolean((tier && tier !== "none") || st),
      verificationTier: tier && tier !== "none" ? tier : null,
      isFollowedByMe: followSet.has(uid),
      isSelf: Boolean(viewerId && uid === viewerId),
      storeId: st?.id ? String(st.id) : null,
      storeName: st?.name ? String(st.name) : null,
      storeSlug: st?.slug ? String(st.slug) : null,
    });
  }

  return map;
}

async function hydrateStoryRowsToGroups(
  admin: any,
  rows: any[],
  viewerId: string | null,
  mutedSet: Set<string>,
): Promise<StoryGroupDTO[]> {
  if (!rows.length) return [];

  const storyIds = rows.map((r) => String(r.id));
  const authorIds = rows.map((r) => String(r.author_id));
  const productIds = Array.from(
    new Set(rows.map((r) => r.attached_product_id).filter((x): x is string => Boolean(x))),
  );
  const serviceIds = Array.from(
    new Set(rows.map((r) => r.attached_service_id).filter((x): x is string => Boolean(x))),
  );
  const mediaPaths = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.media_path, r.poster_path])
        .filter((p): p is string => typeof p === "string" && p.length > 0),
    ),
  );

  const [authors, viewsRes, reactRes, pollVotesRes, prodRes, svcRes, signedMediaRes] =
    await Promise.all([
      hydrateStoryAuthors(admin, authorIds, viewerId),
      viewerId
        ? admin
            .from("social_story_views")
            .select("story_id")
            .eq("viewer_id", viewerId)
            .in("story_id", storyIds)
        : Promise.resolve({ data: [] }),
      viewerId
        ? admin
            .from("social_story_reactions")
            .select("story_id, reaction")
            .eq("user_id", viewerId)
            .in("story_id", storyIds)
        : Promise.resolve({ data: [] }),
      admin
        .from("social_story_poll_votes")
        .select("story_id, user_id, option_index")
        .in("story_id", storyIds),
      productIds.length
        ? admin
            .from("digital_products")
            .select(
              "id, slug, name, price, discount_price, thumbnail_url, delivery_mode, available_stock, sold_count, stores(name, slug)",
            )
            .in("id", productIds)
            .eq("status", "published")
            .is("deleted_at", null)
        : Promise.resolve({ data: [] }),
      serviceIds.length
        ? admin
            .from("marketplace_services")
            .select("id, name, price, agreement, media, stores(name, slug)")
            .in("id", serviceIds)
            .eq("status", "approved")
        : Promise.resolve({ data: [] }),
      mediaPaths.length
        ? admin.storage
            .from("social-stories")
            .createSignedUrls(mediaPaths, 900)
            .catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ]);

  const seenSet = new Set<string>((viewsRes.data ?? []).map((v: any) => String(v.story_id)));
  const reactionByStory = new Map<string, StoryReactionKeyDTO>(
    (reactRes.data ?? []).map((r: any) => [String(r.story_id), r.reaction as StoryReactionKeyDTO]),
  );

  const pollVotesByStory = new Map<string, Array<{ user_id: string; option_index: number }>>();
  for (const v of (pollVotesRes.data ?? []) as any[]) {
    const sid = String(v.story_id);
    const list = pollVotesByStory.get(sid) ?? [];
    list.push({ user_id: String(v.user_id), option_index: Number(v.option_index) });
    pollVotesByStory.set(sid, list);
  }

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
      row.agreement && typeof row.agreement === "object"
        ? (row.agreement as Record<string, any>)
        : {};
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

  const signedUrlMap = new Map<string, string>();
  for (const item of ((signedMediaRes as any)?.data ?? []) as Array<{
    path?: string;
    signedUrl?: string;
  }>) {
    if (item.path && item.signedUrl) signedUrlMap.set(item.path, item.signedUrl);
  }

  const byAuthor = new Map<string, StoryItemDTO[]>();

  for (const row of rows) {
    const sid = String(row.id);
    const aid = String(row.author_id);
    const stickers = sanitizeStoryStickers(row.stickers);
    const pollSticker = stickers.find((s) => s.type === "poll");
    let pollState: StoryPollStateDTO | null = null;
    if (pollSticker && pollSticker.type === "poll") {
      const votes = pollVotesByStory.get(sid) ?? [];
      const counts = pollSticker.options.map(() => 0);
      let viewerVoteIndex: number | null = null;
      for (const v of votes) {
        if (v.option_index >= 0 && v.option_index < counts.length) {
          counts[v.option_index] = (counts[v.option_index] ?? 0) + 1;
        }
        if (viewerId && v.user_id === viewerId) viewerVoteIndex = v.option_index;
      }
      pollState = {
        question: pollSticker.question,
        options: pollSticker.options.map((label, idx) => ({ label, votes: counts[idx] ?? 0 })),
        totalVotes: votes.length,
        viewerVoteIndex,
      };
    }

    const mediaPath = typeof row.media_path === "string" ? row.media_path : null;
    const posterPath = typeof row.poster_path === "string" ? row.poster_path : null;

    const item: StoryItemDTO = {
      id: sid,
      authorId: aid,
      storyType:
        row.story_type === "video" || row.story_type === "text" ? row.story_type : "image",
      mediaUrl: mediaPath ? (signedUrlMap.get(mediaPath) ?? null) : null,
      posterUrl: posterPath ? (signedUrlMap.get(posterPath) ?? null) : null,
      mediaMime: typeof row.media_mime === "string" ? row.media_mime : null,
      durationSec: Number(row.duration_sec ?? STORY_DEFAULT_IMAGE_DURATION_SEC),
      caption: String(row.caption ?? ""),
      textStyle: sanitizeStoryTextStyle(row.text_style),
      stickers,
      attachedProduct: row.attached_product_id
        ? (prodMap.get(String(row.attached_product_id)) ?? null)
        : null,
      attachedService: row.attached_service_id
        ? (svcMap.get(String(row.attached_service_id)) ?? null)
        : null,
      audience:
        row.audience === "followers" || row.audience === "close_friends"
          ? row.audience
          : "public",
      viewsCount: Number(row.views_count ?? 0),
      reactionsCount: Number(row.reactions_count ?? 0),
      repliesCount: Number(row.replies_count ?? 0),
      viewerSeen: Boolean(viewerId && (aid === viewerId || seenSet.has(sid))),
      viewerReaction: reactionByStory.get(sid) ?? null,
      pollState,
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
    };

    const arr = byAuthor.get(aid) ?? [];
    arr.push(item);
    byAuthor.set(aid, arr);
  }

  const groups: StoryGroupDTO[] = [];
  for (const [aid, stories] of byAuthor.entries()) {
    const author = authors.get(aid);
    if (!author) continue;
    stories.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const unseenCount = stories.filter((s) => !s.viewerSeen).length;
    const hasPromoHighlight = stories.some(
      (s) =>
        Boolean(s.attachedProduct || s.attachedService) ||
        s.stickers.some((st) => st.type === "voucher"),
    );
    groups.push({
      author,
      stories,
      totalCount: stories.length,
      unseenCount,
      hasPromoHighlight,
      isMuted: mutedSet.has(aid),
      latestAt: stories[stories.length - 1]!.createdAt,
    });
  }

  groups.sort((a, b) => {
    const score = (g: StoryGroupDTO) => {
      if (g.author.isSelf) return 0;
      if (g.isMuted) return 5;
      if (g.unseenCount > 0 && g.author.isFollowedByMe) return 1;
      if (g.unseenCount > 0) return 2;
      if (g.author.isFollowedByMe) return 3;
      return 4;
    };
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return Date.parse(b.latestAt) - Date.parse(a.latestAt);
  });

  return groups;
}

export function storyRoutes() {
  const app = new Hono<ApiAppEnv>();

  /** GET /v1/stories: daftar Story Teras aktif (24 jam) dengan filter audiens fail-closed. */
  app.get("/", optionalAuth(), async (c) => {
    const userId = c.get("userId") ?? null;
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan Story sedang tidak tersedia.", 503);

    const nowIso = new Date().toISOString();
    const [storiesRes, followsRes, mutesRes] = await Promise.all([
      admin
        .from("social_stories")
        .select(STORY_SELECT)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(120),
      userId
        ? admin.from("social_follows").select("following_id").eq("follower_id", userId)
        : Promise.resolve({ data: [] }),
      userId
        ? admin.from("social_story_mutes").select("muted_user_id").eq("user_id", userId)
        : Promise.resolve({ data: [] }),
    ]);

    if (storiesRes.error) {
      return ok<StoryFeedResponseDTO>(c, { myGroup: null, groups: [] });
    }

    const followingSet = new Set<string>(
      ((followsRes.data ?? []) as any[]).map((f) => String(f.following_id)),
    );
    const mutedSet = new Set<string>(
      ((mutesRes.data ?? []) as any[]).map((m) => String(m.muted_user_id)),
    );

    const allowedRows = ((storiesRes.data ?? []) as any[]).filter((r) => {
      if (userId && String(r.author_id) === userId) return true;
      if (r.audience === "public") return true;
      if (userId && r.audience === "followers" && followingSet.has(String(r.author_id))) return true;
      return false;
    });

    const allGroups = await hydrateStoryRowsToGroups(admin, allowedRows, userId, mutedSet);
    const myGroup = userId ? (allGroups.find((g) => g.author.isSelf) ?? null) : null;
    const groups = allGroups.filter((g) => !g.author.isSelf).slice(0, 30);

    return ok<StoryFeedResponseDTO>(c, { myGroup, groups });
  });

  /** GET /v1/stories/creator/:authorId: Story aktif kreator untuk cincin avatar profil. */
  app.get("/creator/:authorId", optionalAuth(), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("authorId"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID kreator tidak valid.", 400);

    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan Story sedang tidak tersedia.", 503);

    const viewerId = c.get("userId") ?? null;
    const nowIso = new Date().toISOString();
    const { data: rows, error } = await admin
      .from("social_stories")
      .select(STORY_SELECT)
      .eq("author_id", parsedId.data)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: true })
      .limit(STORY_MAX_ACTIVE_PER_DAY);

    if (error || !rows?.length) {
      return ok(c, { group: null as StoryGroupDTO | null });
    }

    let isFollowing = false;
    if (viewerId && viewerId !== parsedId.data) {
      const { data: fRow } = await admin
        .from("social_follows")
        .select("following_id")
        .eq("follower_id", viewerId)
        .eq("following_id", parsedId.data)
        .maybeSingle();
      isFollowing = Boolean(fRow);
    }

    const allowed = (rows as any[]).filter((r) => {
      if (viewerId && String(r.author_id) === viewerId) return true;
      if (r.audience === "public") return true;
      if (r.audience === "followers" && isFollowing) return true;
      return false;
    });

    const groups = await hydrateStoryRowsToGroups(admin, allowed, viewerId, new Set());
    return ok(c, { group: groups[0] ?? null });
  });

  /** POST /v1/stories/upload-image: unggah foto Story <= 3 MB ber-EXIF strip ke bucket privat. */
  app.post(
    "/upload-image",
    requireAuth(),
    rateLimit("social.story_upload", 15, 300_000, { atomicDb: true }),
    async (c) => {
      const userId = c.get("userId");
      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan unggah sedang tidak tersedia.", 503);

      const parsed = await parseJsonBody(c, storyUploadImageSchema);
      if (!parsed.ok) return parsed.response;

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "post",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const uploaded = await uploadValidatedImageToBucket({
        adminClient: admin,
        bucket: "social-stories",
        pathPrefix: userId,
        rawBase64: parsed.data.base64,
        maxBytes: STORY_MAX_IMAGE_BYTES,
      });
      if (!uploaded.ok) {
        return fail(c, "UPLOAD_FAILED", uploaded.error, 400);
      }

      return ok(
        c,
        {
          mediaPath: uploaded.path,
          mediaMime: uploaded.mime,
          size: uploaded.size,
        },
        undefined,
        201,
      );
    },
  );

  /** POST /v1/stories/prepare-video: terbitkan signed upload URL untuk video MP4/WebM <= 15 MB. */
  app.post(
    "/prepare-video",
    requireAuth(),
    rateLimit("social.story_upload", 15, 300_000, { atomicDb: true }),
    async (c) => {
      const userId = c.get("userId");
      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan unggah sedang tidak tersedia.", 503);

      const parsed = await parseJsonBody(c, prepareStoryVideoSchema);
      if (!parsed.ok) return parsed.response;

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "reel_upload",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const ext = VIDEO_MIME_EXT[parsed.data.mimeType];
      if (!ext) return fail(c, "INVALID_MIME", "Format video Story harus MP4 atau WebM.", 400);

      const mediaPath = `${userId}/${crypto.randomUUID()}.${ext}`;
      const { data: signed, error } = await admin.storage
        .from("social-stories")
        .createSignedUploadUrl(mediaPath);
      if (error || !signed?.token) {
        return fail(c, "SIGNED_URL_FAILED", "Gagal menyiapkan unggahan video Story.", 500);
      }

      return ok(c, {
        bucket: "social-stories",
        mediaPath,
        token: signed.token,
        signedUrl: signed.signedUrl ?? null,
        mediaMime: parsed.data.mimeType,
      });
    },
  );

  /** POST /v1/stories: terbitkan Story baru (maks. 10 aktif/24 jam, kepemilikan path & magic-byte video). */
  app.post(
    "/",
    requireAuth(),
    rateLimit("social.story_create", 10, 300_000, { atomicDb: true }),
    async (c) => {
      const userId = c.get("userId");
      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan Story sedang tidak tersedia.", 503);

      const parsed = await parseJsonBody(c, createStoryMobileSchema);
      if (!parsed.ok) return parsed.response;
      const body = parsed.data;

      const textParts: string[] = [];
      if (body.caption) textParts.push(body.caption);
      for (const st of body.stickers) {
        if (st.type === "poll") textParts.push(st.question, ...st.options);
        else if (st.type === "voucher") textParts.push(st.title, st.code, st.hint ?? "");
        else if (st.type === "link") textParts.push(st.label, st.url);
      }

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: body.storyType === "video" ? "reel_upload" : "post",
        textToScan: textParts.join("\n"),
        hasPoll: body.stickers.some((s) => s.type === "poll"),
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const nowIso = new Date().toISOString();
      const { count: activeCount, error: countErr } = await admin
        .from("social_stories")
        .select("id", { count: "exact", head: true })
        .eq("author_id", userId)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .gt("expires_at", nowIso);

      if (countErr) {
        return fail(c, "QUOTA_CHECK_FAILED", "Gagal memeriksa kuota Story aktif.", 500);
      }
      if ((activeCount ?? 0) >= STORY_MAX_ACTIVE_PER_DAY) {
        return fail(
          c,
          "STORY_LIMIT_REACHED",
          `Maksimal ${STORY_MAX_ACTIVE_PER_DAY} Story aktif dalam 24 jam. Hapus Story lama untuk menambah baru.`,
          429,
        );
      }

      let verifiedPath: string | null = null;
      let verifiedMime: string | null = null;
      if (body.storyType === "text") {
        if (body.caption.trim().length < 1) {
          return fail(c, "CAPTION_REQUIRED", "Tulis teks Story terlebih dahulu.", 400);
        }
      } else {
        const path = (body.mediaPath ?? "").trim();
        if (!path || !isStoryMediaPathOwned(path, userId)) {
          return fail(c, "INVALID_MEDIA_PATH", "Media Story tidak valid atau bukan milik Anda.", 403);
        }

        const { data: dup } = await admin
          .from("social_stories")
          .select("id")
          .eq("media_path", path)
          .maybeSingle();
        if (dup) {
          return fail(c, "MEDIA_REUSED", "Media ini sudah pernah digunakan pada Story lain.", 409);
        }

        const ext = path.split(".").pop()!.toLowerCase();
        if (body.storyType === "video") {
          if (ext !== "mp4" && ext !== "webm") {
            return fail(c, "INVALID_VIDEO", "Video Story harus berformat MP4 atau WebM.", 400);
          }
          const validMagic = await verifyStoryVideoMagicBytes(admin, path, ext);
          if (!validMagic) {
            await admin.storage.from("social-stories").remove([path]).catch(() => {});
            return fail(c, "CORRUPT_VIDEO", "Berkas video tidak valid atau rusak.", 400);
          }
          verifiedMime = ext === "webm" ? "video/webm" : "video/mp4";
        } else {
          if (!["jpg", "jpeg", "png", "webp", "avif"].includes(ext)) {
            return fail(c, "INVALID_IMAGE", "Foto Story harus berformat JPG, PNG, WEBP, atau AVIF.", 400);
          }
          verifiedMime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
        }
        verifiedPath = path;
      }

      let attachedProductId: string | null = null;
      let attachedServiceId: string | null = null;
      let attachedStoreId: string | null = null;
      if (body.attachedProductId) {
        const { data: prod } = await admin
          .from("digital_products")
          .select("id, store_id")
          .eq("id", body.attachedProductId)
          .eq("status", "published")
          .is("deleted_at", null)
          .maybeSingle();
        if (prod) {
          attachedProductId = String(prod.id);
          attachedStoreId = prod.store_id ? String(prod.store_id) : null;
        }
      } else if (body.attachedServiceId) {
        const { data: svc } = await admin
          .from("marketplace_services")
          .select("id, store_id")
          .eq("id", body.attachedServiceId)
          .eq("status", "approved")
          .maybeSingle();
        if (svc) {
          attachedServiceId = String(svc.id);
          attachedStoreId = svc.store_id ? String(svc.store_id) : null;
        }
      }

      await ensureSocialProfile(admin, userId);

      const cleanStickers = sanitizeStoryStickers(body.stickers);
      const cleanTextStyle =
        body.storyType === "text"
          ? (sanitizeStoryTextStyle(body.textStyle) ?? {
              preset: "ink_teal",
              font: "display",
              align: "center",
            })
          : null;
      const durationSec =
        body.storyType === "video"
          ? Math.min(STORY_MAX_VIDEO_DURATION_SEC, Math.max(3, body.durationSec ?? 15))
          : body.storyType === "text"
            ? STORY_DEFAULT_TEXT_DURATION_SEC
            : STORY_DEFAULT_IMAGE_DURATION_SEC;

      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const { data: inserted, error: insErr } = await admin
        .from("social_stories")
        .insert({
          author_id: userId,
          story_type: body.storyType,
          media_path: verifiedPath,
          media_mime: verifiedMime,
          duration_sec: durationSec,
          caption: body.caption.trim(),
          text_style: cleanTextStyle,
          stickers: cleanStickers,
          attached_product_id: attachedProductId,
          attached_service_id: attachedServiceId,
          attached_store_id: attachedStoreId,
          audience: body.audience,
          expires_at: expiresAt,
        })
        .select("id")
        .single();

      if (insErr || !inserted?.id) {
        return fail(c, "CREATE_FAILED", "Story gagal diterbitkan. Coba lagi.", 500);
      }

      return ok(c, { storyId: String(inserted.id) }, undefined, 201);
    },
  );

  /** DELETE /v1/stories/:id: hapus Story milik sendiri (strict owner check + hapus file storage). */
  app.delete("/:id", requireAuth(), rateLimit("social.toggle", 30, 60_000), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

    const userId = c.get("userId");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

    const { data: row } = await admin
      .from("social_stories")
      .select("id, author_id, media_path, poster_path")
      .eq("id", parsedId.data)
      .maybeSingle();

    if (!row || String(row.author_id) !== userId) {
      return fail(c, "FORBIDDEN", "Story tidak ditemukan atau bukan milik Anda.", 403);
    }

    await admin
      .from("social_stories")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", parsedId.data)
      .eq("author_id", userId);

    const paths = [row.media_path, row.poster_path].filter(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    if (paths.length) {
      await admin.storage.from("social-stories").remove(paths).catch(() => {});
    }

    return ok(c, { deleted: true });
  });

  /** POST /v1/stories/:id/view: catat penonton Story via RPC atomik (dengan cek audiens). */
  app.post("/:id/view", requireAuth(), rateLimit("social.story_view", 60, 60_000), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

    const userId = c.get("userId");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return ok(c, { viewsCount: null as number | null });

    const { data: story } = await admin
      .from("social_stories")
      .select("id, author_id, audience")
      .eq("id", parsedId.data)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(admin, story, userId))) {
      return fail(c, "NOT_FOUND", "Story sudah tidak tersedia.", 404);
    }

    const { data: count, error } = await admin.rpc("record_social_story_view", {
      _story_id: parsedId.data,
      _viewer_id: userId,
    });
    if (error) return ok(c, { viewsCount: null as number | null });
    return ok(c, { viewsCount: typeof count === "number" ? count : null });
  });

  /** GET /v1/stories/:id/viewers: daftar penonton & balasan khusus pemilik Story. */
  app.get("/:id/viewers", requireAuth(), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

    const userId = c.get("userId");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

    const { data: story } = await admin
      .from("social_stories")
      .select("id, author_id")
      .eq("id", parsedId.data)
      .is("deleted_at", null)
      .maybeSingle();

    if (!story || String(story.author_id) !== userId) {
      return fail(c, "FORBIDDEN", "Anda tidak memiliki akses ke daftar penonton Story ini.", 403);
    }

    const [viewsRes, reactRes, repliesRes] = await Promise.all([
      admin
        .from("social_story_views")
        .select("viewer_id, viewed_at")
        .eq("story_id", parsedId.data)
        .neq("viewer_id", userId)
        .order("viewed_at", { ascending: false })
        .limit(80),
      admin
        .from("social_story_reactions")
        .select("user_id, reaction")
        .eq("story_id", parsedId.data),
      admin
        .from("social_story_replies")
        .select("id, story_id, sender_id, body, inquiry_id, created_at")
        .eq("story_id", parsedId.data)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    const viewerIds = ((viewsRes.data ?? []) as any[]).map((v) => String(v.viewer_id));
    const senderIds = ((repliesRes.data ?? []) as any[]).map((r) => String(r.sender_id));
    const reactByUser = new Map<string, StoryReactionKeyDTO>(
      ((reactRes.data ?? []) as any[]).map((r) => [String(r.user_id), r.reaction as StoryReactionKeyDTO]),
    );
    const authors = await hydrateStoryAuthors(admin, [...viewerIds, ...senderIds], userId);

    const viewers: StoryViewerItemDTO[] = ((viewsRes.data ?? []) as any[])
      .map((v) => {
        const viewer = authors.get(String(v.viewer_id));
        if (!viewer) return null;
        return {
          viewer,
          viewedAt: String(v.viewed_at),
          reaction: reactByUser.get(String(v.viewer_id)) ?? null,
        };
      })
      .filter((x): x is StoryViewerItemDTO => Boolean(x));

    const replies: StoryReplyItemDTO[] = ((repliesRes.data ?? []) as any[])
      .map((r) => {
        const sender = authors.get(String(r.sender_id));
        if (!sender) return null;
        return {
          id: String(r.id),
          storyId: String(r.story_id),
          sender,
          body: String(r.body),
          inquiryId: r.inquiry_id ? String(r.inquiry_id) : null,
          createdAt: String(r.created_at),
        };
      })
      .filter((x): x is StoryReplyItemDTO => Boolean(x));

    return ok<StoryViewersResponseDTO>(c, { viewers, replies });
  });

  /** POST /v1/stories/:id/react: reaksi emoji 1-ketuk + notifikasi ke pemilik Story. */
  app.post("/:id/react", requireAuth(), rateLimit("social.story_react", 30, 60_000), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

    const parsed = await parseJsonBody(c, reactStoryMobileSchema);
    if (!parsed.ok) return parsed.response;

    const userId = c.get("userId");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: "interact",
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    const { data: story } = await admin
      .from("social_stories")
      .select("id, author_id, caption, audience")
      .eq("id", parsedId.data)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(admin, story, userId))) {
      return fail(c, "NOT_FOUND", "Story sudah tidak tersedia.", 404);
    }

    const { data: rpcRes, error } = await admin.rpc("toggle_social_story_reaction", {
      _story_id: parsedId.data,
      _user_id: userId,
      _reaction: parsed.data.reaction,
    });
    if (error) return fail(c, "REACT_FAILED", "Gagal mengirim reaksi.", 500);

    const row = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    const viewerReaction = (row?.viewer_reaction ?? null) as StoryReactionKeyDTO | null;
    const reactionsCount = Number(row?.reactions_count ?? 0);

    if (viewerReaction && String(story.author_id) !== userId) {
      void (async () => {
        try {
          const authors = await hydrateStoryAuthors(admin, [userId], null);
          const actor = authors.get(userId);
          await admin.from("notifications").upsert(
            {
              recipient_id: story.author_id,
              type: "social.story_react",
              title: `${actor?.displayName ?? "Anggota Teras"} bereaksi ${REACTION_EMOJI[viewerReaction]} ke Story Anda`,
              message: story.caption
                ? String(story.caption).slice(0, 100)
                : "Ketuk untuk melihat Story Anda.",
              related_type: "social_profile",
              related_id: userId,
              dedupe_key: `story_react:${parsedId.data}:${userId}`,
              action_url: "/dashboard",
              metadata: {
                actor_id: userId,
                actor_handle: actor?.handle ?? null,
                actor_name: actor?.displayName ?? null,
                actor_avatar: actor?.avatarUrl ?? null,
                story_id: parsedId.data,
                action: "like",
              },
            },
            { onConflict: "recipient_id,dedupe_key" },
          );
        } catch {
          /* non-blocking */
        }
      })();
    }

    return ok(c, { viewerReaction, reactionsCount });
  });

  /** POST /v1/stories/:id/poll-vote: vote stiker polling tanpa membocorkan pemilih. */
  app.post("/:id/poll-vote", requireAuth(), rateLimit("social.toggle", 30, 60_000), async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));
    if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

    const parsed = await parseJsonBody(c, voteStoryPollMobileSchema);
    if (!parsed.ok) return parsed.response;

    const userId = c.get("userId");
    const admin = c.get("supabaseFactory").admin();
    if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

    const guard = await checkMobileSocialWriteGuard({
      admin,
      c,
      userId,
      action: "interact",
    });
    if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

    const { data: story } = await admin
      .from("social_stories")
      .select("id, author_id, audience, stickers")
      .eq("id", parsedId.data)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(admin, story, userId))) {
      return fail(c, "NOT_FOUND", "Story sudah berakhir.", 404);
    }

    const stickers = sanitizeStoryStickers(story.stickers);
    const poll = stickers.find((s) => s.type === "poll");
    if (!poll || poll.type !== "poll" || parsed.data.optionIndex >= poll.options.length) {
      return fail(c, "INVALID_OPTION", "Pilihan polling tidak valid.", 400);
    }

    const { error } = await admin.from("social_story_poll_votes").upsert(
      {
        story_id: parsedId.data,
        user_id: userId,
        option_index: parsed.data.optionIndex,
      },
      { onConflict: "story_id,user_id" },
    );
    if (error) return fail(c, "POLL_FAILED", "Gagal menyimpan suara polling.", 500);

    const { data: votes } = await admin
      .from("social_story_poll_votes")
      .select("option_index")
      .eq("story_id", parsedId.data);

    const counts = poll.options.map(() => 0);
    for (const v of (votes ?? []) as Array<{ option_index: number }>) {
      if (v.option_index >= 0 && v.option_index < counts.length) {
        counts[v.option_index] = (counts[v.option_index] ?? 0) + 1;
      }
    }

    const pollState: StoryPollStateDTO = {
      question: poll.question,
      options: poll.options.map((label, idx) => ({ label, votes: counts[idx] ?? 0 })),
      totalVotes: (votes ?? []).length,
      viewerVoteIndex: parsed.data.optionIndex,
    };

    return ok(c, { pollState });
  });

  /** POST /v1/stories/:id/reply: Dual-Smart Routing ke Chat Toko (Seller) atau balasan privat. */
  app.post(
    "/:id/reply",
    requireAuth(),
    rateLimit("social.story_reply", 15, 60_000, { atomicDb: true }),
    async (c) => {
      const parsedId = uuidSchema.safeParse(c.req.param("id"));
      if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

      const parsed = await parseJsonBody(c, replyStoryMobileSchema);
      if (!parsed.ok) return parsed.response;

      const userId = c.get("userId");
      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "post",
        textToScan: parsed.data.body,
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const { data: story } = await admin
        .from("social_stories")
        .select("id, author_id, audience, caption, attached_product_id, attached_service_id, attached_store_id")
        .eq("id", parsedId.data)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (!story || !(await canViewerAccessStory(admin, story, userId))) {
        return fail(c, "NOT_FOUND", "Story sudah tidak tersedia.", 404);
      }
      if (String(story.author_id) === userId) {
        return fail(c, "SELF_REPLY", "Anda tidak dapat membalas Story milik sendiri.", 400);
      }

      const authors = await hydrateStoryAuthors(admin, [userId, String(story.author_id)], userId);
      const sender = authors.get(userId);
      const owner = authors.get(String(story.author_id));

      let inquiryId: string | null = null;
      let routedToChat = false;

      if (owner?.storeId) {
        const { data: existingThread } = await admin
          .from("product_inquiries")
          .select("id")
          .eq("user_id", userId)
          .eq("store_id", owner.storeId)
          .neq("status", "closed")
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const snippet = story.caption
          ? `Membalas Story: "${String(story.caption).slice(0, 72)}"\n\n${parsed.data.body}`
          : `Membalas Story Teras\n\n${parsed.data.body}`;

        if (existingThread?.id) {
          inquiryId = String(existingThread.id);
        } else {
          const sameStore = story.attached_store_id && String(story.attached_store_id) === owner.storeId;
          const { data: created } = await admin
            .from("product_inquiries")
            .insert({
              user_id: userId,
              store_id: owner.storeId,
              product_id: sameStore ? (story.attached_product_id ?? null) : null,
              service_id: sameStore ? (story.attached_service_id ?? null) : null,
              subject: `Balasan Story @${owner.handle}`.slice(0, 150),
              status: "open",
              last_message_at: new Date().toISOString(),
            })
            .select("id")
            .single();
          inquiryId = created?.id ? String(created.id) : null;
        }

        if (inquiryId) {
          const { error: msgErr } = await admin.from("product_inquiry_messages").insert({
            inquiry_id: inquiryId,
            sender_id: userId,
            sender_role: "customer",
            body: snippet.slice(0, 1950),
          });
          if (!msgErr) {
            routedToChat = true;
            await admin
              .from("product_inquiries")
              .update({ last_message_at: new Date().toISOString(), status: "open" })
              .eq("id", inquiryId);
            try {
              await admin.from("notifications").insert({
                recipient_id: story.author_id,
                type: "product_inquiry",
                title: `${sender?.displayName ?? "Pembeli"} membalas Story Anda`,
                message: parsed.data.body.slice(0, 160),
                related_type: "product_inquiry",
                related_id: inquiryId,
                action_url: `/seller/chat/${inquiryId}`,
              });
            } catch {
              /* non-blocking */
            }
          }
        }
      }

      await admin.from("social_story_replies").insert({
        story_id: parsedId.data,
        sender_id: userId,
        body: parsed.data.body,
        inquiry_id: inquiryId,
      });

      const { count: repliesCount } = await admin
        .from("social_story_replies")
        .select("id", { count: "exact", head: true })
        .eq("story_id", parsedId.data);
      await admin
        .from("social_stories")
        .update({ replies_count: repliesCount ?? 1 })
        .eq("id", parsedId.data);

      if (!routedToChat) {
        void (async () => {
          try {
            await admin.from("notifications").insert({
              recipient_id: story.author_id,
              type: "social.story_reply",
              title: `${sender?.displayName ?? "Anggota Teras"} menanggapi Story Anda`,
              message: parsed.data.body.slice(0, 160),
              related_type: "social_profile",
              related_id: userId,
              action_url: "/dashboard",
              metadata: {
                actor_id: userId,
                actor_handle: sender?.handle ?? null,
                actor_name: sender?.displayName ?? null,
                actor_avatar: sender?.avatarUrl ?? null,
                story_id: parsedId.data,
                action: "reply",
              },
            });
          } catch {
            /* non-blocking */
          }
        })();
      }

      return ok(c, {
        routedToChat,
        inquiryId,
        storeName: owner?.storeName ?? null,
      });
    },
  );

  /** POST /v1/stories/authors/:userId/mute: bisukan/bunyikan Story kreator tertentu. */
  app.post(
    "/authors/:userId/mute",
    requireAuth(),
    rateLimit("social.toggle", 30, 60_000),
    async (c) => {
      const parsedId = uuidSchema.safeParse(c.req.param("userId"));
      if (!parsedId.success) return fail(c, "INVALID_ID", "ID kreator tidak valid.", 400);

      const userId = c.get("userId");
      if (parsedId.data === userId) {
        return fail(c, "SELF_MUTE", "Tidak dapat membisukan akun sendiri.", 400);
      }

      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "interact",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const { data: existing } = await admin
        .from("social_story_mutes")
        .select("muted_user_id")
        .eq("user_id", userId)
        .eq("muted_user_id", parsedId.data)
        .maybeSingle();

      if (existing) {
        await admin
          .from("social_story_mutes")
          .delete()
          .eq("user_id", userId)
          .eq("muted_user_id", parsedId.data);
        return ok(c, { muted: false });
      }

      await admin
        .from("social_story_mutes")
        .insert({ user_id: userId, muted_user_id: parsedId.data });
      return ok(c, { muted: true });
    },
  );

  /** POST /v1/stories/:id/report: laporkan Story melanggar (SOC security event + rate limit). */
  app.post(
    "/:id/report",
    requireAuth(),
    rateLimit("social.report", 10, 3_600_000, { atomicDb: true }),
    async (c) => {
      const parsedId = uuidSchema.safeParse(c.req.param("id"));
      if (!parsedId.success) return fail(c, "INVALID_ID", "ID Story tidak valid.", 400);

      const parsed = await parseJsonBody(c, reportStoryMobileSchema);
      if (!parsed.ok) return parsed.response;

      const userId = c.get("userId");
      const admin = c.get("supabaseFactory").admin();
      if (!admin) return fail(c, "SERVICE_UNAVAILABLE", "Layanan sedang tidak tersedia.", 503);

      const guard = await checkMobileSocialWriteGuard({
        admin,
        c,
        userId,
        action: "interact",
      });
      if (!guard.ok) return fail(c, guard.code, guard.message, guard.status);

      const { data: story } = await admin
        .from("social_stories")
        .select("id, author_id, audience")
        .eq("id", parsedId.data)
        .is("deleted_at", null)
        .is("moderated_at", null)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

      if (!story || !(await canViewerAccessStory(admin, story, userId))) {
        return fail(c, "NOT_FOUND", "Story tidak ditemukan atau sudah berakhir.", 404);
      }
      if (String(story.author_id) === userId) {
        return fail(c, "SELF_REPORT", "Anda tidak dapat melaporkan Story milik sendiri.", 400);
      }

      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "teras_story_reported",
        severity: "LOW",
        category: "suspicious_activity",
        reasonCode: `STORY_REPORT_${parsed.data.reason.toUpperCase()}`,
        actionName: "social.story_report",
        actorUserId: userId,
        targetResourceType: "social_story",
        targetResourceId: parsedId.data,
        statusCode: 200,
        metadata: { storyId: parsedId.data, reason: parsed.data.reason },
      });

      return ok(c, { reported: true });
    },
  );

  return app;
}
