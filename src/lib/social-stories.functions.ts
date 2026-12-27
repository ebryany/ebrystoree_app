import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { priceDetails } from "@/lib/format";
import { enforceRateLimit } from "./rate-limit.server";
import {
  STORY_DEFAULT_IMAGE_DURATION_SEC,
  STORY_DEFAULT_TEXT_DURATION_SEC,
  STORY_MAX_ACTIVE_PER_DAY,
  STORY_MAX_CAPTION_CHARS,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_STICKERS,
  STORY_MAX_VIDEO_BYTES,
  STORY_MAX_VIDEO_DURATION_SEC,
  isStoryMediaPathOwned,
  isStrictPublicHttpsStoryUrl,
  sanitizeStoryStickers,
  sanitizeStoryTextStyle,
  type StoryAudience,
  type StoryGroup,
  type StoryItem,
  type StoryPollState,
  type StoryReactionKey,
  type StoryReplyItem,
  type StoryViewerItem,
} from "./social-stories.shared";
import {
  isSocialTableMissingError,
  normalizeHandle,
  resolveEffectiveVerificationTier,
  type AttachedCommerceItem,
  type SocialAuthor,
  type SocialCustomBadge,
  type SocialVerificationTier,
} from "./social-threads.shared";

type Ctx = { supabase: any; userId: string };

const STORY_VIDEO_MIME_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

const STORY_IMAGE_FORMAT_EXT = new Map([
  ["jpeg", "jpg"],
  ["png", "png"],
  ["webp", "webp"],
  ["heif", "avif"],
]);

const MAX_IMAGE_DIM = 8000;
const MAX_IMAGE_PIXELS = 16_000_000;

async function getAdminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

function sniffImageFormat(bytes: Buffer): "jpeg" | "png" | "webp" | "avif" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  if (bytes.length >= 12 && bytes.subarray(8, 12).toString("latin1") === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = bytes.subarray(8, 12).toString("latin1");
    if (brand === "avif" || brand === "avis") return "avif";
  }
  return null;
}

function isOwnedAvatarPath(relPath: string, ownerId: string): boolean {
  const escapedUid = ownerId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `^${escapedUid}/[a-zA-Z0-9._-]{4,80}\\.(jpg|jpeg|png|webp|avif)$`,
    "i",
  ).test(relPath);
}

async function verifyStoryVideoMagicBytes(
  supabaseAdmin: any,
  storagePath: string,
  expectedExt: "mp4" | "webm",
): Promise<boolean> {
  try {
    const { data: signed, error } = await supabaseAdmin.storage
      .from("social-stories")
      .createSignedUrl(storagePath, 30);
    if (error || !signed?.signedUrl) return false;
    const res = await fetch(signed.signedUrl, {
      headers: { Range: "bytes=0-31" },
      signal: AbortSignal.timeout(4000),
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

async function hydrateStoryAuthors(
  authorIds: string[],
  viewerId: string | null,
): Promise<Map<string, SocialAuthor>> {
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)));
  const map = new Map<string, SocialAuthor>();
  if (!uniqueIds.length) return map;

  const supabaseAdmin = await getAdminDb();
  const [socialRes, { data: profileRows }, { data: storeRows }, followRes] = await Promise.all([
    supabaseAdmin
      .from("social_profiles")
      .select(
        "user_id, handle, display_name, bio, followers_count, following_count, verification_tier, verification_label, verification_expires_at, custom_badges",
      )
      .in("user_id", uniqueIds),
    supabaseAdmin.from("profiles").select("id, full_name, avatar_url").in("id", uniqueIds),
    supabaseAdmin
      .from("stores")
      .select("id, owner_id, name, slug, logo_url, status")
      .in("owner_id", uniqueIds)
      .eq("status", "active"),
    viewerId
      ? supabaseAdmin
          .from("social_follows")
          .select("following_id")
          .eq("follower_id", viewerId)
          .in("following_id", uniqueIds)
      : Promise.resolve({ data: [] }),
  ]);

  const socialById = new Map<string, any>((socialRes.data ?? []).map((r: any) => [r.user_id, r]));
  const profileById = new Map<string, any>((profileRows ?? []).map((r: any) => [r.id, r]));
  const storeByOwner = new Map<string, any>((storeRows ?? []).map((s: any) => [s.owner_id, s]));
  const followingSet = new Set<string>((followRes.data ?? []).map((f: any) => f.following_id));

  const AVATAR_PREFIX = "/api/public/avatar/";
  const avatarPaths: string[] = [];
  for (const uid of uniqueIds) {
    const raw = profileById.get(uid)?.avatar_url as string | null | undefined;
    if (raw && raw.startsWith(AVATAR_PREFIX)) {
      const relPath = raw.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, uid)) avatarPaths.push(relPath);
    }
  }

  const signedAvatars = new Map<string, string>();
  if (avatarPaths.length > 0) {
    try {
      const { data: signed } = await supabaseAdmin.storage
        .from("avatars")
        .createSignedUrls(Array.from(new Set(avatarPaths)), 1800);
      for (const s of (signed ?? []) as Array<{ path?: string; signedUrl?: string }>) {
        if (s.path && s.signedUrl) signedAvatars.set(s.path, s.signedUrl);
      }
    } catch {
      /* fallback ke inisial */
    }
  }

  for (const uid of uniqueIds) {
    const sp = socialById.get(uid);
    const pr = profileById.get(uid);
    const st = storeByOwner.get(uid);

    const rawAvatar = pr?.avatar_url as string | null | undefined;
    let avatarUrl: string | null = null;
    if (rawAvatar && rawAvatar.startsWith(AVATAR_PREFIX)) {
      const relPath = rawAvatar.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, uid)) avatarUrl = signedAvatars.get(relPath) ?? null;
    } else if (rawAvatar && rawAvatar.startsWith("/api/public/catalog-image/")) {
      avatarUrl = rawAvatar;
    }
    if (!avatarUrl && st?.logo_url) avatarUrl = st.logo_url;

    const displayName = (
      sp?.display_name ||
      pr?.full_name ||
      st?.name ||
      "Pengguna Ebrystore"
    ).trim();
    const suffix = uid.replace(/-/g, "").slice(0, 5);
    const handle = sp?.handle || normalizeHandle(st?.slug || displayName, suffix);
    const verificationTier: SocialVerificationTier = resolveEffectiveVerificationTier(
      sp?.verification_tier,
      sp?.verification_expires_at,
    );
    const customBadges = Array.isArray(sp?.custom_badges)
      ? (sp.custom_badges.filter(
          (b: unknown) => b === "top_creator" || b === "verified_mentor" || b === "early_adopter",
        ) as SocialCustomBadge[])
      : [];

    map.set(uid, {
      id: uid,
      handle,
      displayName,
      avatarUrl,
      bio: String(sp?.bio ?? ""),
      followersCount: Number(sp?.followers_count ?? 0),
      followingCount: Number(sp?.following_count ?? 0),
      isFollowedByMe: followingSet.has(uid),
      isSelf: Boolean(viewerId && uid === viewerId),
      verificationTier,
      verificationLabel:
        verificationTier !== "none" && sp?.verification_label
          ? String(sp.verification_label)
          : null,
      customBadges,
      verifiedStore: st
        ? {
            id: st.id,
            name: st.name,
            slug: st.slug,
            logoUrl: st.logo_url ?? null,
          }
        : null,
    });
  }

  return map;
}

async function hydrateStoryCommerce(
  rows: any[],
): Promise<{
  products: Map<string, AttachedCommerceItem>;
  services: Map<string, AttachedCommerceItem>;
}> {
  const productIds = Array.from(
    new Set(rows.map((r) => r.attached_product_id).filter((x): x is string => Boolean(x))),
  );
  const serviceIds = Array.from(
    new Set(rows.map((r) => r.attached_service_id).filter((x): x is string => Boolean(x))),
  );
  const products = new Map<string, AttachedCommerceItem>();
  const services = new Map<string, AttachedCommerceItem>();
  if (!productIds.length && !serviceIds.length) return { products, services };

  const supabaseAdmin = await getAdminDb();
  const [prodRes, svcRes] = await Promise.all([
    productIds.length
      ? supabaseAdmin
          .from("digital_products")
          .select("id, slug, name, price, discount_price, thumbnail_url, store_id, stores(name, slug, status)")
          .in("id", productIds)
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
      : Promise.resolve({ data: [] }),
    serviceIds.length
      ? supabaseAdmin
          .from("marketplace_services")
          .select("id, name, price, agreement, store_id, stores(name, slug, status)")
          .in("id", serviceIds)
          .eq("status", "approved")
      : Promise.resolve({ data: [] }),
  ]);

  for (const p of (prodRes.data ?? []) as any[]) {
    if (p.store_id && p.stores?.status !== "active") continue;
    const pd = priceDetails(p.price, p.discount_price);
    products.set(p.id, {
      kind: "product",
      id: p.id,
      slug: p.slug,
      name: p.name,
      price: pd.basePrice,
      discountPrice: pd.hasDiscount ? pd.price : null,
      thumbnailUrl: p.thumbnail_url ?? null,
      storeId: p.store_id ?? null,
      storeName: p.stores?.name ?? null,
      storeSlug: p.stores?.slug ?? null,
    });
  }

  for (const s of (svcRes.data ?? []) as any[]) {
    if (s.store_id && s.stores?.status !== "active") continue;
    services.set(s.id, {
      kind: "service",
      id: s.id,
      name: s.name,
      price: Number(s.price),
      durationDays: Number(s.agreement?.duration_days ?? s.agreement?.estimated_days ?? 1),
      revisionLimit: Number(s.agreement?.revision_limit ?? s.agreement?.revisions ?? 0),
      storeId: s.store_id ?? null,
      storeName: s.stores?.name ?? null,
      storeSlug: s.stores?.slug ?? null,
    });
  }

  return { products, services };
}

async function ensureAuthorSocialProfile(supabaseAdmin: any, userId: string): Promise<void> {
  const { data: existing } = await supabaseAdmin
    .from("social_profiles")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) return;

  const { data: pr } = await supabaseAdmin
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();
  const displayName = (pr?.full_name || "Pengguna Ebrystore").trim().slice(0, 60);
  const suffix = userId.replace(/-/g, "").slice(0, 6);
  const handle = normalizeHandle(displayName, suffix);
  await supabaseAdmin
    .from("social_profiles")
    .upsert({ user_id: userId, handle, display_name: displayName }, { onConflict: "user_id" });
}

async function hydrateStoryRowsToGroups(
  rows: any[],
  viewerId: string | null,
  mutedSet: Set<string>,
): Promise<StoryGroup[]> {
  if (!rows.length) return [];

  const { buildSignedStoryMediaUrl } = await import("./story-media-token.server");
  const supabaseAdmin = await getAdminDb();
  const storyIds = rows.map((r) => r.id);
  const authorIds = rows.map((r) => r.author_id);

  const [authorsMap, commerceMaps, viewsRes, reactRes, pollVotesRes] = await Promise.all([
    hydrateStoryAuthors(authorIds, viewerId),
    hydrateStoryCommerce(rows),
    viewerId
      ? supabaseAdmin
          .from("social_story_views")
          .select("story_id")
          .eq("viewer_id", viewerId)
          .in("story_id", storyIds)
      : Promise.resolve({ data: [] }),
    viewerId
      ? supabaseAdmin
          .from("social_story_reactions")
          .select("story_id, reaction")
          .eq("user_id", viewerId)
          .in("story_id", storyIds)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("social_story_poll_votes")
      .select("story_id, user_id, option_index")
      .in("story_id", storyIds),
  ]);

  const seenSet = new Set<string>((viewsRes.data ?? []).map((v: any) => v.story_id));
  const viewerReactMap = new Map<string, StoryReactionKey>(
    (reactRes.data ?? []).map((r: any) => [r.story_id, r.reaction as StoryReactionKey]),
  );

  const pollVotesByStory = new Map<string, Array<{ user_id: string; option_index: number }>>();
  for (const pv of (pollVotesRes.data ?? []) as Array<{
    story_id: string;
    user_id: string;
    option_index: number;
  }>) {
    const arr = pollVotesByStory.get(pv.story_id) ?? [];
    arr.push({ user_id: pv.user_id, option_index: Number(pv.option_index) });
    pollVotesByStory.set(pv.story_id, arr);
  }

  const byAuthor = new Map<string, StoryItem[]>();
  for (const r of rows) {
    const stickers = sanitizeStoryStickers(r.stickers);
    const pollSticker = stickers.find((s) => s.type === "poll");
    let pollState: StoryPollState | null = null;
    if (pollSticker && pollSticker.type === "poll") {
      const votes = pollVotesByStory.get(r.id) ?? [];
      const counts = pollSticker.options.map(() => 0);
      let viewerVoteIndex: number | null = null;
      for (const v of votes) {
        if (v.option_index >= 0 && v.option_index < counts.length) {
          counts[v.option_index] += 1;
          if (viewerId && v.user_id === viewerId) viewerVoteIndex = v.option_index;
        }
      }
      pollState = {
        question: pollSticker.question,
        options: pollSticker.options.map((label, idx) => ({ label, votes: counts[idx] ?? 0 })),
        totalVotes: votes.length,
        viewerVoteIndex,
      };
    }

    const attachedCommerce = r.attached_product_id
      ? (commerceMaps.products.get(r.attached_product_id) ?? null)
      : r.attached_service_id
        ? (commerceMaps.services.get(r.attached_service_id) ?? null)
        : null;

    const mediaUrl =
      r.media_path && typeof r.media_path === "string"
        ? buildSignedStoryMediaUrl(r.media_path, r.id, r.audience)
        : null;
    const posterUrl =
      r.poster_path && typeof r.poster_path === "string"
        ? buildSignedStoryMediaUrl(r.poster_path, r.id, r.audience)
        : null;

    const item: StoryItem = {
      id: r.id,
      authorId: r.author_id,
      storyType: r.story_type,
      mediaUrl,
      posterUrl,
      mediaMime: r.media_mime ?? null,
      durationSec: Number(r.duration_sec ?? STORY_DEFAULT_IMAGE_DURATION_SEC),
      caption: String(r.caption ?? ""),
      textStyle: sanitizeStoryTextStyle(r.text_style),
      stickers,
      attachedCommerce,
      audience: r.audience as StoryAudience,
      viewsCount: Number(r.views_count ?? 0),
      reactionsCount: Number(r.reactions_count ?? 0),
      repliesCount: Number(r.replies_count ?? 0),
      viewerSeen: seenSet.has(r.id) || Boolean(viewerId && r.author_id === viewerId),
      viewerReaction: viewerReactMap.get(r.id) ?? null,
      pollState,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
    };

    const list = byAuthor.get(r.author_id) ?? [];
    list.push(item);
    byAuthor.set(r.author_id, list);
  }

  const groups: StoryGroup[] = [];
  for (const [authorId, stories] of byAuthor.entries()) {
    const author = authorsMap.get(authorId);
    if (!author) continue;
    stories.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const unseenCount = stories.filter((s) => !s.viewerSeen).length;
    const hasPromoHighlight = stories.some(
      (s) =>
        Boolean(s.attachedCommerce) ||
        s.stickers.some((st) => st.type === "voucher") ||
        s.audience === "followers",
    );
    const latestAt = stories[stories.length - 1]?.createdAt ?? new Date().toISOString();

    groups.push({
      author,
      stories,
      totalCount: stories.length,
      unseenCount,
      hasPromoHighlight,
      isMuted: mutedSet.has(authorId),
      latestAt,
    });
  }

  // Urutan: Story sendiri -> Followed belum dilihat -> Publik belum dilihat -> Sudah dilihat -> Muted
  groups.sort((a, b) => {
    const score = (g: StoryGroup) => {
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

/**
 * Daftar Story Teras aktif (24 jam) untuk Tray di Beranda (`/dashboard`).
 * Memfilter audiens secara ketat di server (public / followers / milik sendiri).
 */
export const listActiveTerasStories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    const supabaseAdmin = await getAdminDb();
    const nowIso = new Date().toISOString();

    const [storiesRes, followsRes, mutesRes] = await Promise.all([
      supabaseAdmin
        .from("social_stories")
        .select(
          "id, author_id, story_type, media_path, media_mime, poster_path, duration_sec, caption, text_style, stickers, attached_product_id, attached_service_id, attached_store_id, audience, views_count, reactions_count, replies_count, created_at, expires_at",
        )
        .is("deleted_at", null)
        .is("moderated_at", null)
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(120),
      supabaseAdmin.from("social_follows").select("following_id").eq("follower_id", userId),
      supabaseAdmin.from("social_story_mutes").select("muted_user_id").eq("user_id", userId),
    ]);

    if (storiesRes.error) {
      if (isSocialTableMissingError(storiesRes.error)) {
        return { setupRequired: true as const, myGroup: null as StoryGroup | null, groups: [] as StoryGroup[] };
      }
      return { setupRequired: false as const, myGroup: null as StoryGroup | null, groups: [] as StoryGroup[] };
    }

    const followingSet = new Set<string>((followsRes.data ?? []).map((f: any) => f.following_id));
    const mutedSet = new Set<string>((mutesRes.data ?? []).map((m: any) => m.muted_user_id));

    const allowedRows = ((storiesRes.data ?? []) as any[]).filter((r) => {
      if (r.author_id === userId) return true;
      if (r.audience === "public") return true;
      if (r.audience === "followers" && followingSet.has(r.author_id)) return true;
      return false;
    });

    const allGroups = await hydrateStoryRowsToGroups(allowedRows, userId, mutedSet);
    const myGroup = allGroups.find((g) => g.author.isSelf) ?? null;
    const groups = allGroups.filter((g) => !g.author.isSelf).slice(0, 30);

    return {
      setupRequired: false as const,
      myGroup,
      groups,
    };
  });

async function canViewerAccessStory(
  supabaseAdmin: any,
  story: { author_id: string; audience: string },
  viewerId: string,
): Promise<boolean> {
  if (story.author_id === viewerId) return true;
  if (story.audience === "public") return true;
  if (story.audience === "followers") {
    const { data: fRow } = await supabaseAdmin
      .from("social_follows")
      .select("following_id")
      .eq("follower_id", viewerId)
      .eq("following_id", story.author_id)
      .maybeSingle();
    return Boolean(fRow);
  }
  return false;
}

/**
 * Ambil Story aktif milik kreator tertentu untuk cincin avatar di `/u/$handle` & `/dashboard/profil`.
 */
export const listCreatorActiveStories = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ authorId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data }) => {
    const supabaseAdmin = await getAdminDb();
    let viewerId: string | null = null;
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const req = getRequest();
      const ip =
        req?.headers?.get("cf-connecting-ip") ??
        req?.headers?.get("x-real-ip") ??
        req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "anon";
      const rl = await enforceRateLimit(`story-creator:${ip}`, "social.public_read");
      if (rl) return { group: null as StoryGroup | null };
      const authHeader = req?.headers?.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        const token = authHeader.slice(7);
        const { data: userRes } = await supabaseAdmin.auth.getUser(token);
        viewerId = userRes?.user?.id ?? null;
      }
    } catch {
      viewerId = null;
    }

    const nowIso = new Date().toISOString();
    const { data: rows, error } = await supabaseAdmin
      .from("social_stories")
      .select(
        "id, author_id, story_type, media_path, media_mime, poster_path, duration_sec, caption, text_style, stickers, attached_product_id, attached_service_id, attached_store_id, audience, views_count, reactions_count, replies_count, created_at, expires_at",
      )
      .eq("author_id", data.authorId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: true })
      .limit(STORY_MAX_ACTIVE_PER_DAY);

    if (error || !rows?.length) {
      return { group: null as StoryGroup | null };
    }

    let isFollowing = false;
    if (viewerId && viewerId !== data.authorId) {
      const { data: fRow } = await supabaseAdmin
        .from("social_follows")
        .select("following_id")
        .eq("follower_id", viewerId)
        .eq("following_id", data.authorId)
        .maybeSingle();
      isFollowing = Boolean(fRow);
    }

    const allowed = (rows as any[]).filter((r) => {
      if (viewerId && r.author_id === viewerId) return true;
      if (r.audience === "public") return true;
      if (r.audience === "followers" && isFollowing) return true;
      return false;
    });

    const groups = await hydrateStoryRowsToGroups(allowed, viewerId, new Set());
    return { group: groups[0] ?? null };
  });

/**
 * Unggah foto Story ke bucket privat `social-stories`:
 * magic-byte check + decode sharp + hapus metadata EXIF/GPS + dimensi maksimal.
 */
export const uploadStoryImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ base64: z.string().min(32).max(5_200_000) }).strict().parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_upload");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "post" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const bytes = Buffer.from(data.base64, "base64");
    if (!bytes.length) return { ok: false as const, error: "File gambar kosong." };
    if (bytes.length > STORY_MAX_IMAGE_BYTES) {
      return { ok: false as const, error: "Ukuran foto Story maksimal 3 MB." };
    }

    const sniffed = sniffImageFormat(bytes);
    if (!sniffed) {
      return { ok: false as const, error: "Format foto Story harus JPG, PNG, WEBP, atau AVIF." };
    }

    const sharpModule = await import("sharp");
    const sharp = sharpModule.default ?? sharpModule;

    let meta: { format?: string; width?: number; height?: number; pages?: number };
    try {
      meta = await sharp(bytes, { failOn: "error", limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
    } catch {
      return { ok: false as const, error: "Foto Story tidak dapat dibaca." };
    }

    if (
      meta.format !== (sniffed === "avif" ? "heif" : sniffed) ||
      !STORY_IMAGE_FORMAT_EXT.has(meta.format ?? "")
    ) {
      return { ok: false as const, error: "Isi file tidak sesuai format gambar yang diizinkan." };
    }
    if ((meta.pages ?? 1) > 1) {
      return { ok: false as const, error: "Gambar animasi tidak didukung. Gunakan mode Video." };
    }
    if (
      !meta.width ||
      !meta.height ||
      meta.width > MAX_IMAGE_DIM ||
      meta.height > MAX_IMAGE_DIM ||
      meta.width * meta.height > MAX_IMAGE_PIXELS
    ) {
      return { ok: false as const, error: "Resolusi foto melebihi batas yang diizinkan." };
    }

    let sanitized: Buffer;
    try {
      const pipeline = sharp(bytes, { failOn: "error", limitInputPixels: MAX_IMAGE_PIXELS })
        .rotate()
        .resize({ width: 1440, height: 2560, fit: "inside", withoutEnlargement: true });
      if (sniffed === "jpeg") {
        sanitized = await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      } else if (sniffed === "png") {
        sanitized = await pipeline.png({ compressionLevel: 8 }).toBuffer();
      } else if (sniffed === "webp") {
        sanitized = await pipeline.webp({ quality: 86 }).toBuffer();
      } else {
        sanitized = await pipeline.avif({ quality: 65 }).toBuffer();
      }
    } catch {
      return { ok: false as const, error: "Foto Story gagal diproses." };
    }

    const ext = STORY_IMAGE_FORMAT_EXT.get(meta.format!)!;
    const mediaPath = `${userId}/${crypto.randomUUID()}.${ext}`;
    const contentType = sniffed === "avif" ? "image/avif" : `image/${sniffed}`;
    const { error } = await supabaseAdmin.storage
      .from("social-stories")
      .upload(mediaPath, sanitized, { contentType, upsert: false });

    if (error) {
      return { ok: false as const, error: "Gagal mengunggah foto Story. Coba lagi." };
    }

    return {
      ok: true as const,
      mediaPath,
      mediaMime: contentType,
      previewUrl: `/api/public/social-story/${mediaPath}`,
    };
  });

/**
 * Terbitkan Signed Upload URL untuk video Story (MP4/WebM <= 15 MB, <= 30 detik).
 */
export const prepareStoryVideoUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        mimeType: z.enum(["video/mp4", "video/webm"]),
        sizeBytes: z.number().int().min(1024).max(STORY_MAX_VIDEO_BYTES),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_upload");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "reel_upload" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const ext = STORY_VIDEO_MIME_EXT[data.mimeType];
    if (!ext) return { ok: false as const, error: "Format video Story harus MP4 atau WebM." };

    const mediaPath = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { data: signed, error } = await supabaseAdmin.storage
      .from("social-stories")
      .createSignedUploadUrl(mediaPath);

    if (error || !signed?.token) {
      return { ok: false as const, error: "Gagal menyiapkan unggahan video Story." };
    }

    return {
      ok: true as const,
      bucket: "social-stories",
      mediaPath,
      token: signed.token,
      mediaMime: data.mimeType,
    };
  });

const stickerInputSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("poll"),
      question: z.string().trim().min(2).max(120),
      options: z.array(z.string().trim().min(1).max(48)).min(2).max(4),
    })
    .strict(),
  z
    .object({
      type: z.literal("voucher"),
      title: z.string().trim().min(2).max(60),
      code: z.string().trim().min(2).max(32),
      hint: z.string().trim().max(90).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("mention"),
      handle: z
        .string()
        .trim()
        .regex(/^@?[a-zA-Z0-9._]{3,28}$/),
    })
    .strict(),
  z
    .object({
      type: z.literal("link"),
      label: z.string().trim().min(2).max(44),
      url: z
        .string()
        .trim()
        .max(300)
        .refine((u) => isStrictPublicHttpsStoryUrl(u), "Tautan stiker harus berupa URL HTTPS publik yang valid"),
    })
    .strict(),
]);

const createStorySchema = z
  .object({
    storyType: z.enum(["image", "video", "text"]),
    mediaPath: z.string().trim().max(240).nullable().optional(),
    mediaMime: z.string().trim().max(64).nullable().optional(),
    durationSec: z.number().int().min(3).max(STORY_MAX_VIDEO_DURATION_SEC).optional(),
    caption: z.string().trim().max(STORY_MAX_CAPTION_CHARS).default(""),
    textStyle: z
      .object({
        preset: z.enum(["ink_teal", "obsidian", "paper", "amber_sand", "slate"]),
        font: z.enum(["display", "sans", "mono"]),
        align: z.enum(["center", "left"]),
      })
      .strict()
      .nullable()
      .optional(),
    stickers: z.array(stickerInputSchema).max(STORY_MAX_STICKERS).default([]),
    attachedProductId: z.string().uuid().nullable().optional(),
    attachedServiceId: z.string().uuid().nullable().optional(),
    audience: z.enum(["public", "followers"]).default("public"),
  })
  .strict();

/**
 * Terbitkan Story Teras baru (Foto, Video <= 30 detik, atau Kanvas Teks).
 * Menegakkan batas maks 10 Story aktif / 24 jam, kepemilikan path, magic-byte video, dan governance.
 */
export const createSocialStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => createStorySchema.parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_create");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");

    const textsToCheck: string[] = [];
    if (data.caption) textsToCheck.push(data.caption);
    for (const st of data.stickers) {
      if (st.type === "poll") textsToCheck.push(st.question, ...st.options);
      else if (st.type === "voucher") textsToCheck.push(st.title, st.code, st.hint ?? "");
      else if (st.type === "link") textsToCheck.push(st.label, st.url);
    }

    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: data.storyType === "video" ? "reel_upload" : "post",
      texts: textsToCheck,
      hasPoll: data.stickers.some((s) => s.type === "poll"),
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    // Cek kuota maksimal 10 Story aktif dalam 24 jam
    const nowIso = new Date().toISOString();
    const { count: activeCount, error: countErr } = await supabaseAdmin
      .from("social_stories")
      .select("id", { count: "exact", head: true })
      .eq("author_id", userId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", nowIso);

    if (countErr) {
      if (isSocialTableMissingError(countErr)) {
        return {
          ok: false as const,
          error: "Fitur Story Teras sedang dalam tahap aktivasi database. Coba lagi sebentar lagi.",
        };
      }
      return { ok: false as const, error: "Gagal memeriksa kuota Story aktif." };
    }
    if ((activeCount ?? 0) >= STORY_MAX_ACTIVE_PER_DAY) {
      return {
        ok: false as const,
        error: `Maksimal ${STORY_MAX_ACTIVE_PER_DAY} Story aktif dalam 24 jam. Hapus Story lama untuk menambah baru.`,
      };
    }

    // Validasi konten & media sesuai tipe
    let verifiedPath: string | null = null;
    let verifiedMime: string | null = null;
    if (data.storyType === "text") {
      if (data.caption.trim().length < 1) {
        return { ok: false as const, error: "Tulis teks Story terlebih dahulu." };
      }
    } else {
      const path = (data.mediaPath ?? "").trim();
      if (!path || !isStoryMediaPathOwned(path, userId)) {
        return { ok: false as const, error: "Media Story tidak valid atau bukan milik Anda." };
      }

      // 1-to-1 binding check: cegah reuse file lama / termoderasi
      const { data: dup } = await supabaseAdmin
        .from("social_stories")
        .select("id")
        .eq("media_path", path)
        .maybeSingle();
      if (dup) {
        return { ok: false as const, error: "Media ini sudah pernah digunakan pada Story lain." };
      }

      const ext = path.split(".").pop()!.toLowerCase();
      if (data.storyType === "video") {
        if (ext !== "mp4" && ext !== "webm") {
          return { ok: false as const, error: "Video Story harus berformat MP4 atau WebM." };
        }
        const validMagic = await verifyStoryVideoMagicBytes(supabaseAdmin, path, ext);
        if (!validMagic) {
          await supabaseAdmin.storage.from("social-stories").remove([path]).catch(() => {});
          return { ok: false as const, error: "Berkas video tidak valid atau rusak." };
        }
        verifiedMime = ext === "webm" ? "video/webm" : "video/mp4";
      } else {
        if (!["jpg", "jpeg", "png", "webp", "avif"].includes(ext)) {
          return { ok: false as const, error: "Foto Story harus berformat JPG, PNG, WEBP, atau AVIF." };
        }
        verifiedMime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
      }
      verifiedPath = path;
    }

    // Validasi lampiran produk/jasa otoritatif dari DB
    let attachedProductId: string | null = null;
    let attachedServiceId: string | null = null;
    let attachedStoreId: string | null = null;
    if (data.attachedProductId) {
      const { data: prod } = await supabaseAdmin
        .from("digital_products")
        .select("id, store_id, stores(status)")
        .eq("id", data.attachedProductId)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .maybeSingle();
      if (prod && (!prod.store_id || (prod as any).stores?.status === "active")) {
        attachedProductId = prod.id;
        attachedStoreId = prod.store_id ?? null;
      }
    } else if (data.attachedServiceId) {
      const { data: svc } = await supabaseAdmin
        .from("marketplace_services")
        .select("id, store_id, stores(status)")
        .eq("id", data.attachedServiceId)
        .eq("status", "approved")
        .maybeSingle();
      if (svc && (!svc.store_id || (svc as any).stores?.status === "active")) {
        attachedServiceId = svc.id;
        attachedStoreId = svc.store_id ?? null;
      }
    }

    await ensureAuthorSocialProfile(supabaseAdmin, userId);

    const cleanStickers = sanitizeStoryStickers(data.stickers);
    const cleanTextStyle =
      data.storyType === "text"
        ? (sanitizeStoryTextStyle(data.textStyle) ?? {
            preset: "ink_teal",
            font: "display",
            align: "center",
          })
        : null;
    const durationSec =
      data.storyType === "video"
        ? Math.min(STORY_MAX_VIDEO_DURATION_SEC, Math.max(3, data.durationSec ?? 15))
        : data.storyType === "text"
          ? STORY_DEFAULT_TEXT_DURATION_SEC
          : STORY_DEFAULT_IMAGE_DURATION_SEC;

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("social_stories")
      .insert({
        author_id: userId,
        story_type: data.storyType,
        media_path: verifiedPath,
        media_mime: verifiedMime,
        duration_sec: durationSec,
        caption: data.caption.trim(),
        text_style: cleanTextStyle,
        stickers: cleanStickers,
        attached_product_id: attachedProductId,
        attached_service_id: attachedServiceId,
        attached_store_id: attachedStoreId,
        audience: data.audience,
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (insErr || !inserted?.id) {
      return { ok: false as const, error: "Story gagal diterbitkan. Coba lagi." };
    }

    return { ok: true as const, storyId: inserted.id as string };
  });

/** Hapus Story milik sendiri secara permanen (soft-delete + hapus file storage). */
export const deleteSocialStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storyId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.toggle");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { data: row } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, media_path, poster_path")
      .eq("id", data.storyId)
      .maybeSingle();

    if (!row || row.author_id !== userId) {
      return { ok: false as const, error: "Story tidak ditemukan atau bukan milik Anda." };
    }

    await supabaseAdmin
      .from("social_stories")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", data.storyId)
      .eq("author_id", userId);

    const paths = [row.media_path, row.poster_path].filter(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    if (paths.length) {
      await supabaseAdmin.storage.from("social-stories").remove(paths).catch(() => {});
    }

    return { ok: true as const };
  });

/** Catat penonton Story (idempoten via RPC atomik `record_social_story_view`). */
export const markStoryViewed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storyId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_view");
    if (rl) return { ok: true as const, viewsCount: null as number | null };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, viewsCount: null as number | null };

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, audience")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (!story || !(await canViewerAccessStory(supabaseAdmin, story, userId))) {
      return { ok: false as const, viewsCount: null as number | null };
    }

    const { data: count, error } = await supabaseAdmin.rpc("record_social_story_view", {
      _story_id: data.storyId,
      _viewer_id: userId,
    });
    if (error) return { ok: false as const, viewsCount: null as number | null };
    return { ok: true as const, viewsCount: typeof count === "number" ? count : null };
  });

/** Daftar penonton & balasan privat khusus pemilik Story (strict owner check). */
export const listMyStoryViewers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ storyId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const supabaseAdmin = await getAdminDb();

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!story || story.author_id !== userId) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki akses ke daftar penonton Story ini.",
        viewers: [] as StoryViewerItem[],
        replies: [] as StoryReplyItem[],
      };
    }

    const [viewsRes, reactRes, repliesRes] = await Promise.all([
      supabaseAdmin
        .from("social_story_views")
        .select("viewer_id, viewed_at")
        .eq("story_id", data.storyId)
        .neq("viewer_id", userId)
        .order("viewed_at", { ascending: false })
        .limit(80),
      supabaseAdmin
        .from("social_story_reactions")
        .select("user_id, reaction")
        .eq("story_id", data.storyId),
      supabaseAdmin
        .from("social_story_replies")
        .select("id, story_id, sender_id, body, inquiry_id, created_at")
        .eq("story_id", data.storyId)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    const viewerIds = ((viewsRes.data ?? []) as any[]).map((v) => v.viewer_id);
    const senderIds = ((repliesRes.data ?? []) as any[]).map((r) => r.sender_id);
    const reactByUser = new Map<string, StoryReactionKey>(
      ((reactRes.data ?? []) as any[]).map((r) => [r.user_id, r.reaction as StoryReactionKey]),
    );

    const authors = await hydrateStoryAuthors([...viewerIds, ...senderIds], userId);

    const viewers: StoryViewerItem[] = ((viewsRes.data ?? []) as any[])
      .map((v) => {
        const author = authors.get(v.viewer_id);
        if (!author) return null;
        return {
          viewer: author,
          viewedAt: v.viewed_at,
          reaction: reactByUser.get(v.viewer_id) ?? null,
        };
      })
      .filter((x): x is StoryViewerItem => Boolean(x));

    const replies: StoryReplyItem[] = ((repliesRes.data ?? []) as any[])
      .map((r) => {
        const sender = authors.get(r.sender_id);
        if (!sender) return null;
        return {
          id: r.id,
          storyId: r.story_id,
          sender,
          body: r.body,
          inquiryId: r.inquiry_id ?? null,
          createdAt: r.created_at,
        };
      })
      .filter((x): x is StoryReplyItem => Boolean(x));

    return { ok: true as const, viewers, replies };
  });

/** Reaksi emoji 1-ketuk pada Story + kirim notifikasi ke pemilik Story. */
export const reactToStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storyId: z.string().uuid(),
        reaction: z.enum(["heart", "fire", "clap", "bulb", "wow", "curious"]),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_react");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, caption, audience, expires_at")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(supabaseAdmin, story, userId))) {
      return { ok: false as const, error: "Story sudah tidak tersedia." };
    }

    const { data: rpcRes, error } = await supabaseAdmin.rpc("toggle_social_story_reaction", {
      _story_id: data.storyId,
      _user_id: userId,
      _reaction: data.reaction,
    });
    if (error) return { ok: false as const, error: "Gagal mengirim reaksi." };

    const row = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    const viewerReaction = (row?.viewer_reaction ?? null) as StoryReactionKey | null;
    const reactionsCount = Number(row?.reactions_count ?? 0);

    if (viewerReaction && story.author_id !== userId) {
      const authors = await hydrateStoryAuthors([userId], null);
      const actor = authors.get(userId);
      const emojiMap: Record<StoryReactionKey, string> = {
        heart: "❤️",
        fire: "🔥",
        clap: "👏",
        bulb: "💡",
        wow: "🤩",
        curious: "👀",
      };
      try {
        await supabaseAdmin.from("notifications").upsert(
          {
            recipient_id: story.author_id,
            type: "social.story_react",
            title: `${actor?.displayName ?? "Anggota Teras"} bereaksi ${emojiMap[viewerReaction]} ke Story Anda`,
            message: story.caption ? story.caption.slice(0, 100) : "Ketuk untuk melihat Story Anda.",
            related_type: "social_profile",
            related_id: userId,
            dedupe_key: `story_react:${data.storyId}:${userId}`,
            action_url: "/dashboard",
            metadata: {
              actor_id: userId,
              actor_handle: actor?.handle ?? null,
              actor_name: actor?.displayName ?? null,
              actor_avatar: actor?.avatarUrl ?? null,
              actor_verified_tier: actor?.verificationTier ?? null,
              story_id: data.storyId,
              action: "like",
            },
          },
          { onConflict: "recipient_id,dedupe_key" },
        );
      } catch {
        // Notifikasi gagal tidak membatalkan reaksi
      }
    }

    return { ok: true as const, viewerReaction, reactionsCount };
  });

/** Vote polling pada stiker Story (mengembalikan agregat baru tanpa membocorkan identitas pemilih). */
export const voteStoryPoll = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storyId: z.string().uuid(),
        optionIndex: z.number().int().min(0).max(3),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.toggle");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, audience, stickers, expires_at")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(supabaseAdmin, story, userId))) {
      return { ok: false as const, error: "Story sudah berakhir." };
    }

    const stickers = sanitizeStoryStickers(story.stickers);
    const poll = stickers.find((s) => s.type === "poll");
    if (!poll || poll.type !== "poll" || data.optionIndex >= poll.options.length) {
      return { ok: false as const, error: "Pilihan polling tidak valid." };
    }

    const { error } = await supabaseAdmin
      .from("social_story_poll_votes")
      .upsert(
        {
          story_id: data.storyId,
          user_id: userId,
          option_index: data.optionIndex,
        },
        { onConflict: "story_id,user_id" },
      );
    if (error) return { ok: false as const, error: "Gagal menyimpan suara polling." };

    const { data: votes } = await supabaseAdmin
      .from("social_story_poll_votes")
      .select("option_index")
      .eq("story_id", data.storyId);

    const counts = poll.options.map(() => 0);
    for (const v of (votes ?? []) as Array<{ option_index: number }>) {
      if (v.option_index >= 0 && v.option_index < counts.length) {
        counts[v.option_index] += 1;
      }
    }

    const pollState: StoryPollState = {
      question: poll.question,
      options: poll.options.map((label, idx) => ({ label, votes: counts[idx] ?? 0 })),
      totalVotes: (votes ?? []).length,
      viewerVoteIndex: data.optionIndex,
    };

    return { ok: true as const, pollState };
  });

/**
 * Dual-Smart Reply Story:
 * - Jika pemilik Story adalah Seller (punya toko aktif), otomatis masuk ke Chat Toko (`product_inquiries`)
 *   dengan konteks Story agar pengalaman persis seperti membalas WhatsApp Status Bisnis!
 * - Jika kreator non-seller, tersimpan di `social_story_replies` + notifikasi `social.story_reply`.
 */
export const replyToStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storyId: z.string().uuid(),
        body: z.string().trim().min(1).max(500),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.story_reply");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "post",
      texts: [data.body],
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, audience, caption, attached_product_id, attached_service_id, attached_store_id, expires_at")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(supabaseAdmin, story, userId))) {
      return { ok: false as const, error: "Story sudah tidak tersedia." };
    }
    if (story.author_id === userId) {
      return { ok: false as const, error: "Anda tidak dapat membalas Story milik sendiri." };
    }

    const authors = await hydrateStoryAuthors([userId, story.author_id], userId);
    const sender = authors.get(userId);
    const owner = authors.get(story.author_id);

    let inquiryId: string | null = null;
    let routedToChat = false;

    if (owner?.verifiedStore) {
      const storeId = owner.verifiedStore.id;
      const { data: existingThread } = await supabaseAdmin
        .from("product_inquiries")
        .select("id")
        .eq("user_id", userId)
        .eq("store_id", storeId)
        .neq("status", "closed")
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const snippet = story.caption
        ? `Membalas Story: "${story.caption.slice(0, 72)}"\n\n${data.body}`
        : `Membalas Story Teras\n\n${data.body}`;

      if (existingThread?.id) {
        inquiryId = existingThread.id;
      } else {
        // Hanya teruskan lampiran produk/jasa ke inquiry bila memang milik toko pemilik Story ini (cegah mismatch lintas toko)
        const sameStoreAttachment = story.attached_store_id && story.attached_store_id === storeId;
        const { data: created } = await supabaseAdmin
          .from("product_inquiries")
          .insert({
            user_id: userId,
            store_id: storeId,
            product_id: sameStoreAttachment ? (story.attached_product_id ?? null) : null,
            service_id: sameStoreAttachment ? (story.attached_service_id ?? null) : null,
            subject: `Balasan Story @${owner.handle}`.slice(0, 150),
            status: "open",
            last_message_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        inquiryId = created?.id ?? null;
      }

      if (inquiryId) {
        const { error: msgErr } = await supabaseAdmin.from("product_inquiry_messages").insert({
          inquiry_id: inquiryId,
          sender_id: userId,
          sender_role: "customer",
          body: snippet.slice(0, 1950),
        });
        if (!msgErr) {
          routedToChat = true;
          await supabaseAdmin
            .from("product_inquiries")
            .update({ last_message_at: new Date().toISOString(), status: "open" })
            .eq("id", inquiryId);
          try {
            await supabaseAdmin.from("notifications").insert({
              recipient_id: story.author_id,
              type: "product_inquiry",
              title: `${sender?.displayName ?? "Pembeli"} membalas Story Anda`,
              message: data.body.slice(0, 160),
              related_type: "product_inquiry",
              related_id: inquiryId,
              action_url: `/seller/chat/${inquiryId}`,
            });
          } catch {
            // Abaikan error notifikasi opsional
          }
        }
      }
    }

    await supabaseAdmin.from("social_story_replies").insert({
      story_id: data.storyId,
      sender_id: userId,
      body: data.body,
      inquiry_id: inquiryId,
    });

    const { count: repliesCount } = await supabaseAdmin
      .from("social_story_replies")
      .select("id", { count: "exact", head: true })
      .eq("story_id", data.storyId);
    await supabaseAdmin
      .from("social_stories")
      .update({ replies_count: repliesCount ?? 1 })
      .eq("id", data.storyId);

    if (!routedToChat) {
      try {
        await supabaseAdmin.from("notifications").insert({
          recipient_id: story.author_id,
          type: "social.story_reply",
          title: `${sender?.displayName ?? "Anggota Teras"} menanggapi Story Anda`,
          message: data.body.slice(0, 160),
          related_type: "social_profile",
          related_id: userId,
          action_url: "/dashboard",
          metadata: {
            actor_id: userId,
            actor_handle: sender?.handle ?? null,
            actor_name: sender?.displayName ?? null,
            actor_avatar: sender?.avatarUrl ?? null,
            actor_verified_tier: sender?.verificationTier ?? null,
            story_id: data.storyId,
            action: "reply",
          },
        });
      } catch {
        // Abaikan error notifikasi opsional
      }
    }

    return {
      ok: true as const,
      routedToChat,
      inquiryId,
      storeName: owner?.verifiedStore?.name ?? null,
    };
  });

/** Bisu / bunyikan Story kreator tertentu (gaya WhatsApp Status Muted). */
export const toggleMuteStoryAuthor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ targetUserId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    if (data.targetUserId === userId) {
      return { ok: false as const, error: "Tidak dapat membisukan akun sendiri." };
    }
    const rl = await enforceRateLimit(userId, "social.toggle");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: existing } = await supabaseAdmin
      .from("social_story_mutes")
      .select("muted_user_id")
      .eq("user_id", userId)
      .eq("muted_user_id", data.targetUserId)
      .maybeSingle();

    if (existing) {
      await supabaseAdmin
        .from("social_story_mutes")
        .delete()
        .eq("user_id", userId)
        .eq("muted_user_id", data.targetUserId);
      return { ok: true as const, muted: false };
    }

    await supabaseAdmin
      .from("social_story_mutes")
      .insert({ user_id: userId, muted_user_id: data.targetUserId });
    return { ok: true as const, muted: true };
  });

/** Laporkan Story yang melanggar panduan komunitas (fail-closed + rate limited). */
export const reportSocialStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        storyId: z.string().uuid(),
        reason: z.enum(["spam", "scam", "harassment", "inappropriate"]),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ context, data }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.report");
    if (rl) return rl;

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: story } = await supabaseAdmin
      .from("social_stories")
      .select("id, author_id, audience, expires_at")
      .eq("id", data.storyId)
      .is("deleted_at", null)
      .is("moderated_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!story || !(await canViewerAccessStory(supabaseAdmin, story, userId))) {
      return { ok: false as const, error: "Story tidak ditemukan atau sudah berakhir." };
    }
    if (story.author_id === userId) {
      return { ok: false as const, error: "Anda tidak dapat melaporkan Story milik sendiri." };
    }

    const { recordSecurityEvent } = await import("@/lib/security-event.server");
    await recordSecurityEvent({
      eventType: "teras_story_reported",
      severity: "LOW",
      category: "suspicious_activity",
      endpoint: "social-stories.report",
      httpMethod: "POST",
      statusCode: 200,
      reasonCode: `STORY_REPORT_${data.reason.toUpperCase()}`,
      actorUserId: userId,
      metadata: { storyId: data.storyId, reason: data.reason },
      sourceSystem: "app_server",
    });

    return { ok: true as const };
  });
