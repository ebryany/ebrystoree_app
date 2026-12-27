import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { priceDetails } from "@/lib/format";
import { enforceRateLimit } from "./rate-limit.server";
import {
  REEL_MAX_BYTES,
  REEL_MAX_DURATION_SEC,
  TERAS_NOTE_MAX_CHARS,
  TERAS_WEEKLY_HYPE_QUOTA,
  THREAD_MAX_CHAIN,
  THREAD_MAX_CHARS,
  THREAD_MAX_MEDIA,
  THREAD_REACTION_KEY_SET,
  computeReportPriority,
  extractHashtags,
  isSocialTableMissingError,
  isStrictPublicHttpsUrl,
  matchesAutoDmKeyword,
  normalizeHandle,
  parseInteractivePayload,
  resolveEffectiveVerificationTier,
  type AttachedCommerceItem,
  type EmbeddedQuotedPost,
  type HydratedPhotoHotspot,
  type SocialAuthor,
  type SocialCustomBadge,
  type SocialMediaItem,
  type SocialVerificationTier,
  type SuggestedCreator,
  type TerasNoteItem,
  type TerasNoteMood,
  type TerasStarterPack,
  type ThreadFeedCursor,
  type ThreadHypeSummary,
  type ThreadInteractivePayload,
  type ThreadPollData,
  type ThreadPostItem,
  type ThreadReactionKey,
  type ThreadReactionSummary,
  type ThreadTipSummary,
  type TrendingHashtag,
  type WeeklyHypeSpotlightItem,
} from "./social-threads.shared";

type Ctx = { supabase: any; userId: string };

const FEED_PAGE_SIZE = 20;

const REEL_MIME_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

const mediaItemSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (u) => u.startsWith("/api/public/catalog-image/social/"),
      "URL gambar utas harus berasal dari unggahan resmi Ebrystore.",
    ),
  alt: z.string().trim().max(180).default(""),
});

const interactivePayloadSchema = z
  .object({
    spoiler: z
      .object({
        label: z.string().trim().max(60).optional(),
        text: z.string().trim().max(320).optional(),
        blurMedia: z.boolean().optional(),
      })
      .strict()
      .refine((sp) => Boolean((sp.text && sp.text.length > 0) || sp.blurMedia), {
        message: "Isi teks spoiler atau aktifkan buramkan foto lampiran.",
      })
      .nullable()
      .optional(),
    scratchVoucher: z
      .object({
        title: z.string().trim().min(2).max(60),
        code: z.string().trim().min(2).max(36),
        hint: z.string().trim().max(100).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    beforeAfter: z
      .object({
        beforeUrl: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .refine(
            (u) => u.startsWith("/api/public/catalog-image/social/"),
            "Foto Sebelum harus berasal dari unggahan resmi Ebrystore.",
          ),
        afterUrl: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .refine(
            (u) => u.startsWith("/api/public/catalog-image/social/"),
            "Foto Sesudah harus berasal dari unggahan resmi Ebrystore.",
          ),
        beforeLabel: z.string().trim().max(24).optional(),
        afterLabel: z.string().trim().max(24).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    photoHotspots: z
      .array(
        z
          .object({
            x: z.number().min(5).max(95),
            y: z.number().min(5).max(95),
            itemKind: z.enum(["product", "service"]),
            itemId: z.string().uuid(),
            label: z.string().trim().max(40).optional(),
          })
          .strict(),
      )
      .max(4)
      .nullable()
      .optional(),
    bounty: z
      .object({
        title: z.string().trim().min(4).max(100),
        budgetMin: z.number().int().min(5000).max(50_000_000),
        budgetMax: z.number().int().min(5000).max(50_000_000),
        category: z.enum(["produk", "jasa", "akun", "desain", "lainnya"]),
        deadlineDays: z.number().int().min(1).max(90).optional(),
      })
      .strict()
      .refine((b) => b.budgetMax >= b.budgetMin, {
        message: "Anggaran maksimal harus lebih besar atau sama dengan anggaran minimal.",
      })
      .nullable()
      .optional(),
  })
  .strict()
  .nullable()
  .optional();

const postSegmentSchema = z
  .object({
    body: z.string().trim().max(THREAD_MAX_CHARS).default(""),
    media: z.array(mediaItemSchema).max(THREAD_MAX_MEDIA).default([]),
    postKind: z.enum(["thread", "reel"]).default("thread"),
    videoUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (u) => u.startsWith("/api/public/social-reel/"),
        "URL video Klip harus berasal dari unggahan resmi Ebrystore.",
      )
      .nullable()
      .optional(),
    videoPosterUrl: z
      .string()
      .trim()
      .max(500)
      .refine(
        (u) => u.startsWith("/api/public/catalog-image/social/"),
        "Poster video tidak valid.",
      )
      .nullable()
      .optional(),
    videoDurationSec: z.number().int().min(1).max(REEL_MAX_DURATION_SEC).nullable().optional(),
    attachedProductId: z.string().uuid().nullable().optional(),
    attachedServiceId: z.string().uuid().nullable().optional(),
    pollOptions: z.array(z.string().trim().min(1).max(60)).min(2).max(4).nullable().optional(),
    pollDurationHours: z.number().int().min(1).max(168).optional(),
    autoDmKeyword: z.string().trim().min(2).max(32).nullable().optional(),
    autoDmMessage: z.string().trim().min(3).max(500).nullable().optional(),
    freebieTitle: z.string().trim().min(2).max(120).nullable().optional(),
    freebieUrl: z
      .string()
      .trim()
      .max(500)
      .refine((u) => isStrictPublicHttpsUrl(u), "Tautan file gratis harus berupa URL https:// publik yang valid.")
      .nullable()
      .optional(),
    freebieRequiresFollow: z.boolean().optional(),
    interactive: interactivePayloadSchema,
  })
  .refine(
    (s) =>
      s.body.length > 0 ||
      s.media.length > 0 ||
      Boolean(s.videoUrl) ||
      Boolean(s.pollOptions?.length) ||
      Boolean(s.freebieUrl) ||
      Boolean(
        s.interactive?.spoiler ||
        s.interactive?.scratchVoucher ||
        s.interactive?.beforeAfter ||
        s.interactive?.photoHotspots?.length ||
        s.interactive?.bounty,
      ) ||
      Boolean(s.attachedProductId) ||
      Boolean(s.attachedServiceId),
    "Setiap kiriman harus berisi teks, foto, video Klip, polling, kartu interaktif, atau tautan produk/jasa.",
  );

const POST_SELECT_V2 =
  "id, author_id, parent_id, root_id, repost_of_id, is_repost_only, post_kind, " +
  "video_url, video_poster_url, video_duration_sec, views_count, " +
  "auto_dm_keyword, auto_dm_message, auto_dm_count, poll_options, poll_expires_at, " +
  "has_freebie, interactive_payload, is_pinned, is_official_notice, pinned_until, " +
  "body, media, hashtags, attached_product_id, attached_service_id, attached_store_id, " +
  "reply_policy, likes_count, replies_count, reposts_count, quotes_count, bookmarks_count, created_at";

const POST_SELECT_V1 =
  "id, author_id, parent_id, root_id, repost_of_id, is_repost_only, body, media, hashtags, " +
  "attached_product_id, attached_service_id, attached_store_id, reply_policy, " +
  "likes_count, replies_count, reposts_count, quotes_count, bookmarks_count, created_at";

function isMissingV2ColumnError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null | undefined;
  return String(e?.code ?? "") === "42703" || String(e?.message ?? "").includes("column");
}

/** Untyped admin client helper for `social_*` tables prior to Supabase generated type refresh. */
async function getAdminDb(): Promise<any> {
  const mod = await import("@/integrations/supabase/client.server");
  return mod.supabaseAdmin as any;
}

// Short-lived bounded in-memory cache for OAuth profile photos (`auth.users.raw_user_meta_data`)
// when `profiles.avatar_url` has not been manually uploaded yet.
const OAUTH_AVATAR_CACHE_MAX = 1000;
const OAUTH_AVATAR_CACHE = new Map<string, { url: string | null; expiresAt: number }>();

function setOAuthAvatarCache(uid: string, url: string | null, expiresAt: number): void {
  const now = Date.now();
  if (OAUTH_AVATAR_CACHE.size >= OAUTH_AVATAR_CACHE_MAX) {
    for (const [k, v] of OAUTH_AVATAR_CACHE.entries()) {
      if (v.expiresAt <= now) OAUTH_AVATAR_CACHE.delete(k);
    }
    if (OAUTH_AVATAR_CACHE.size >= OAUTH_AVATAR_CACHE_MAX) {
      const oldest = OAUTH_AVATAR_CACHE.keys().next().value;
      if (oldest) OAUTH_AVATAR_CACHE.delete(oldest);
    }
  }
  OAUTH_AVATAR_CACHE.set(uid, { url, expiresAt });
}

function isOwnedAvatarPath(relPath: string, ownerId: string): boolean {
  if (!relPath || relPath.includes("..") || relPath.includes("\\")) return false;
  if (!relPath.startsWith(`${ownerId}/`)) return false;
  const filename = relPath.slice(ownerId.length + 1);
  return /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|avif|gif)$/i.test(filename);
}

function isOwnedSocialImageUrl(rawUrl: string, ownerId: string): boolean {
  if (!rawUrl || rawUrl.includes("..") || rawUrl.includes("\\")) return false;
  const prefix = `/api/public/catalog-image/social/${ownerId}/`;
  if (!rawUrl.startsWith(prefix)) return false;
  const file = rawUrl.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|webp|avif)$/i.test(file);
}

function isOwnedSocialReelUrl(rawUrl: string, ownerId: string): boolean {
  if (!rawUrl || rawUrl.includes("..") || rawUrl.includes("\\")) return false;
  const prefix = `/api/public/social-reel/${ownerId}/`;
  if (!rawUrl.startsWith(prefix)) return false;
  const file = rawUrl.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:mp4|webm)$/i.test(file);
}

function extractMentionedHandles(body: string): Set<string> {
  const handles = new Set<string>();
  const re = /(?:^|[^a-z0-9._])@([a-z0-9._]{3,28})(?=$|[^a-z0-9._])/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    if (m[1]) handles.add(m[1].toLowerCase());
  }
  return handles;
}

async function getPublicRequestClientIp(): Promise<string> {
  try {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    const { clientIpFrom } = await import("./client-ip.server");
    return clientIpFrom((name) => getRequestHeader(name)) ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function verifyReelMagicBytes(supabaseAdmin: any, storagePath: string, ext: string): Promise<boolean> {
  try {
    const { data: signed, error } = await supabaseAdmin.storage
      .from("social-reels")
      .createSignedUrl(storagePath, 30);
    if (error || !signed?.signedUrl) return false;
    const res = await fetch(signed.signedUrl, {
      headers: { Range: "bytes=0-31" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok && res.status !== 206) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 12) return false;
    if (ext === "webm") {
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    // MP4 / ISO BMFF: bytes 4..7 == "ftyp"
    return buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
  } catch {
    return false;
  }
}

async function fetchOAuthAvatars(supabaseAdmin: any, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const now = Date.now();
  const toLookup: string[] = [];

  for (const uid of userIds.slice(0, 12)) {
    const cached = OAUTH_AVATAR_CACHE.get(uid);
    if (cached && cached.expiresAt > now) {
      if (cached.url) out.set(uid, cached.url);
    } else {
      toLookup.push(uid);
    }
  }

  if (toLookup.length) {
    await Promise.all(
      toLookup.map(async (uid) => {
        try {
          const { data } = await supabaseAdmin.auth.admin.getUserById(uid);
          const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
          const raw =
            (typeof meta.avatar_url === "string" && meta.avatar_url) ||
            (typeof meta.picture === "string" && meta.picture) ||
            null;
          const safe = raw && isStrictPublicHttpsUrl(raw) ? raw : null;
          setOAuthAvatarCache(uid, safe, now + 5 * 60_000);
          if (safe) out.set(uid, safe);
        } catch {
          setOAuthAvatarCache(uid, null, now + 60_000);
        }
      }),
    );
  }

  return out;
}

/** Resolve optional authenticated user ID (for public routes `/t/$id` and `/u/$handle`). */
async function getOptionalViewerId(): Promise<string | null> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const authHeader = getRequest()?.headers?.get("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token || token.split(".").length !== 3) return null;
    const supabaseAdmin = await getAdminDb();
    const { data } = await supabaseAdmin.auth.getUser(token);
    return data?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** Ensures caller has a public-safe `social_profiles` row (zero private contact data). */
async function ensureMySocialProfile(userId: string) {
  const supabaseAdmin = await getAdminDb();
  const { data: existing, error: selErr } = await supabaseAdmin
    .from("social_profiles")
    .select("user_id, handle, display_name, bio, followers_count, following_count")
    .eq("user_id", userId)
    .maybeSingle();

  if (selErr) {
    if (isSocialTableMissingError(selErr)) return { setupRequired: true as const, profile: null };
    console.error("[social-threads] ensureMySocialProfile gagal:", selErr.message);
    return { setupRequired: false as const, profile: null };
  }
  if (existing) return { setupRequired: false as const, profile: existing };

  const [{ data: baseProfile }, { data: store }] = await Promise.all([
    supabaseAdmin.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
    supabaseAdmin
      .from("stores")
      .select("name, slug, status")
      .eq("owner_id", userId)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  const suffix = userId.replace(/-/g, "").slice(0, 5);
  const rawName = (baseProfile?.full_name || store?.name || "Pengguna Ebrystore").trim();
  const preferredBase = normalizeHandle(store?.slug || rawName, suffix);

  for (const candidate of [preferredBase, `${preferredBase.slice(0, 22)}_${suffix}`]) {
    const { data: inserted, error } = await supabaseAdmin
      .from("social_profiles")
      .insert({
        user_id: userId,
        handle: candidate,
        display_name: rawName.slice(0, 60),
        bio: "",
      })
      .select("user_id, handle, display_name, bio, followers_count, following_count")
      .maybeSingle();
    if (!error && inserted) return { setupRequired: false as const, profile: inserted };
    if (error && error.code !== "23505") {
      if (isSocialTableMissingError(error)) return { setupRequired: true as const, profile: null };
      break;
    }
  }

  const { data: fallback } = await supabaseAdmin
    .from("social_profiles")
    .select("user_id, handle, display_name, bio, followers_count, following_count")
    .eq("user_id", userId)
    .maybeSingle();

  return { setupRequired: false as const, profile: fallback };
}

/**
 * Hydrates public-safe `SocialAuthor` maps for a batch of user IDs (works for both signed-in and guest viewers).
 * Strictly reads only public display fields (`full_name`, `avatar_url`) and active `stores`.
 */
async function hydrateAuthors(
  userIds: string[],
  viewerId: string | null,
): Promise<Map<string, SocialAuthor>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, SocialAuthor>();
  if (!uniqueIds.length) return map;

  const supabaseAdmin = await getAdminDb();

  const [socialRes, { data: profileRows }, { data: storeRows }, followRes] =
    await Promise.all([
      (async () => {
        const v2 = await supabaseAdmin
          .from("social_profiles")
          .select(
            "user_id, handle, display_name, bio, followers_count, following_count, verification_tier, verification_label, verification_expires_at, custom_badges",
          )
          .in("user_id", uniqueIds);
        if (v2.error && isMissingV2ColumnError(v2.error)) {
          return supabaseAdmin
            .from("social_profiles")
            .select("user_id, handle, display_name, bio, followers_count, following_count")
            .in("user_id", uniqueIds);
        }
        return v2;
      })(),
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

  const socialRows = socialRes.data;

  const socialById = new Map<string, any>((socialRows ?? []).map((r: any) => [r.user_id, r]));
  const profileById = new Map<string, any>((profileRows ?? []).map((r: any) => [r.id, r]));
  const storeByOwner = new Map<string, any>((storeRows ?? []).map((s: any) => [s.owner_id, s]));
  const followingSet = new Set<string>((followRes.data ?? []).map((f: any) => f.following_id));

  const AVATAR_PREFIX = "/api/public/avatar/";
  const avatarPaths: string[] = [];
  const missingAvatarUserIds: string[] = [];
  for (const uid of uniqueIds) {
    const raw = profileById.get(uid)?.avatar_url as string | null | undefined;
    if (raw && raw.startsWith(AVATAR_PREFIX)) {
      // SEC-004: Hanya tandatangani objek bucket `avatars` yang benar-benar milik `uid` tersebut!
      const relPath = raw.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, uid)) {
        avatarPaths.push(relPath);
      } else {
        missingAvatarUserIds.push(uid);
      }
    } else if (!raw) {
      missingAvatarUserIds.push(uid);
    }
  }
  const signedAvatars = new Map<string, string>();
  const [, oauthAvatars] = await Promise.all([
    avatarPaths.length
      ? (async () => {
        try {
          const { data: signed } = await supabaseAdmin.storage
            .from("avatars")
            .createSignedUrls(Array.from(new Set(avatarPaths)), 1800);
          for (const s of (signed ?? []) as Array<{ path?: string; signedUrl?: string }>) {
            if (s.path && s.signedUrl) signedAvatars.set(s.path, s.signedUrl);
          }
        } catch {
          /* fallback ke OAuth / inisial */
        }
      })()
      : Promise.resolve(),
    missingAvatarUserIds.length
      ? fetchOAuthAvatars(supabaseAdmin, missingAvatarUserIds)
      : Promise.resolve(new Map<string, string>()),
  ]);

  for (const uid of uniqueIds) {
    const sp = socialById.get(uid);
    const pr = profileById.get(uid);
    const st = storeByOwner.get(uid);

    const rawAvatar = pr?.avatar_url as string | null | undefined;
    let avatarUrl: string | null = null;
    if (rawAvatar && rawAvatar.startsWith(AVATAR_PREFIX)) {
      const relPath = rawAvatar.slice(AVATAR_PREFIX.length);
      if (isOwnedAvatarPath(relPath, uid)) {
        avatarUrl = signedAvatars.get(relPath) ?? null;
      }
    } else if (rawAvatar && rawAvatar.startsWith("/api/public/catalog-image/")) {
      avatarUrl = rawAvatar;
    }
    // SEC-004: Tolak URL eksternal arbitrer pada profiles.avatar_url (cegah tracker/IP leak)
    if (!avatarUrl) avatarUrl = oauthAvatars.get(uid) ?? null;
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

/** Hydrates authoritative commerce cards (products & approved services) in batch. */
async function hydrateCommerceAttachments(
  posts: any[],
  extra?: { productIds?: string[]; serviceIds?: string[] },
): Promise<{
  products: Map<string, AttachedCommerceItem>;
  services: Map<string, AttachedCommerceItem>;
}> {
  const productIds = Array.from(
    new Set([
      ...posts.map((p) => p.attached_product_id).filter((x): x is string => Boolean(x)),
      ...(extra?.productIds ?? []),
    ]),
  );
  const serviceIds = Array.from(
    new Set([
      ...posts.map((p) => p.attached_service_id).filter((x): x is string => Boolean(x)),
      ...(extra?.serviceIds ?? []),
    ]),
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

function parseMedia(raw: unknown): SocialMediaItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is { url: string; alt?: string } => Boolean(m && typeof m.url === "string"))
    .slice(0, THREAD_MAX_MEDIA)
    .map((m) => ({ url: m.url, alt: String(m.alt ?? "") }));
}

/** Hydrates raw `social_posts` rows into rich `ThreadPostItem` objects (supports guests + verified buyer badge + polls + freebies). */
async function hydrateThreadPosts(
  rawRows: any[],
  viewerId: string | null,
  options: { includeReplyPreviews?: boolean; parentProductId?: string | null } = {},
): Promise<ThreadPostItem[]> {
  const { includeReplyPreviews = true, parentProductId = null } = options;
  if (!rawRows.length) return [];
  const supabaseAdmin = await getAdminDb();

  const targetRefIds = Array.from(
    new Set(rawRows.map((r) => r.repost_of_id).filter((x): x is string => Boolean(x))),
  );
  const refById = new Map<string, any>();
  if (targetRefIds.length) {
    let refRes = await supabaseAdmin
      .from("social_posts")
      .select(`${POST_SELECT_V2}, deleted_at`)
      .in("id", targetRefIds);
    if (refRes.error && isMissingV2ColumnError(refRes.error)) {
      refRes = await supabaseAdmin
        .from("social_posts")
        .select(`${POST_SELECT_V1}, deleted_at`)
        .in("id", targetRefIds);
    }
    for (const ref of refRes.data ?? []) refById.set(ref.id, ref);
  }

  const effectivePosts: Array<{ row: any; target: any; quoted: any | null }> = [];
  for (const row of rawRows) {
    if (row.is_repost_only && row.repost_of_id) {
      const target = refById.get(row.repost_of_id);
      if (!target || target.deleted_at) continue;
      const nestedQuoted =
        !target.is_repost_only && target.repost_of_id ? refById.get(target.repost_of_id) ?? null : null;
      effectivePosts.push({ row, target, quoted: nestedQuoted });
    } else {
      const quoted = row.repost_of_id ? refById.get(row.repost_of_id) ?? null : null;
      effectivePosts.push({ row, target: row, quoted });
    }
  }
  if (!effectivePosts.length) return [];

  const allTargetIds = Array.from(new Set(effectivePosts.map((e) => e.target.id as string)));
  const pollPostIds = effectivePosts
    .filter((e) => Array.isArray(e.target.poll_options) && e.target.poll_options.length >= 2)
    .map((e) => e.target.id as string);

  const allPostsForCommerce = [
    ...effectivePosts.map((e) => e.target),
    ...effectivePosts.map((e) => e.quoted).filter(Boolean),
  ];

  // Pre-parse interactive payloads so photoHotspots commerce IDs join the single batch commerce query
  const interactiveByPostId = new Map<string, ThreadInteractivePayload | null>();
  const hotspotProductIds: string[] = [];
  const hotspotServiceIds: string[] = [];
  for (const e of effectivePosts) {
    const parsed = parseInteractivePayload(e.target.interactive_payload);
    interactiveByPostId.set(e.target.id, parsed);
    for (const pin of parsed?.photoHotspots ?? []) {
      if (pin.itemKind === "product") hotspotProductIds.push(pin.itemId);
      else hotspotServiceIds.push(pin.itemId);
    }
  }

  // Collect preview replier user IDs for root posts with replies
  const replyPreviewMap = new Map<string, string[]>();
  const replyAuthorIds: string[] = [];
  if (includeReplyPreviews) {
    const withReplies = allTargetIds.filter((tid) => {
      const match = effectivePosts.find((e) => e.target.id === tid);
      return Number(match?.target.replies_count ?? 0) > 0;
    });
    if (withReplies.length) {
      const { data: recentReplies } = await supabaseAdmin
        .from("social_posts")
        .select("parent_id, author_id")
        .in("parent_id", withReplies)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(withReplies.length * 4);
      for (const rep of (recentReplies ?? []) as Array<{ parent_id: string; author_id: string }>) {
        const list = replyPreviewMap.get(rep.parent_id) ?? [];
        if (!list.includes(rep.author_id) && list.length < 3) {
          list.push(rep.author_id);
          replyPreviewMap.set(rep.parent_id, list);
          replyAuthorIds.push(rep.author_id);
        }
      }
    }
  }

  const allAuthorIds = [
    ...effectivePosts.map((e) => e.row.author_id),
    ...effectivePosts.map((e) => e.target.author_id),
    ...effectivePosts.map((e) => e.quoted?.author_id).filter(Boolean),
    ...replyAuthorIds,
  ];

  // Batch verified-buyer check against `digital_entitlements` when hydrating replies for a product thread
  const entitlementPromise =
    parentProductId && allAuthorIds.length
      ? supabaseAdmin
        .from("digital_entitlements")
        .select("user_id")
        .eq("product_id", parentProductId)
        .in("user_id", Array.from(new Set(allAuthorIds)))
      : Promise.resolve({ data: [] });

  const pollVotesPromise = pollPostIds.length
    ? supabaseAdmin
      .from("social_post_poll_votes")
      .select("post_id, user_id, option_index")
      .in("post_id", pollPostIds)
      .then((r: any) => r)
      .catch(() => ({ data: [] }))
    : Promise.resolve({ data: [] });

  // P0 #2: Freebie URLs live in isolated `social_post_freebies` table (service_role only)
  const freebiePostIds = effectivePosts
    .filter((e) => Boolean(e.target.has_freebie))
    .map((e) => e.target.id as string);
  const freebiesPromise = freebiePostIds.length
    ? supabaseAdmin
      .from("social_post_freebies")
      .select("post_id, title, url, requires_follow")
      .in("post_id", freebiePostIds)
      .then((r: any) => r)
      .catch(() => ({ data: [] }))
    : Promise.resolve({ data: [] });

  const reactionsPromise = allTargetIds.length
    ? supabaseAdmin
      .from("social_post_reactions")
      .select("post_id, user_id, reaction")
      .in("post_id", allTargetIds)
      .then((r: any) => r)
      .catch(() => ({ data: [] }))
    : Promise.resolve({ data: [] });

  const tipsPromise = allTargetIds.length
    ? supabaseAdmin
      .from("social_post_tips")
      .select("post_id, sender_id, amount")
      .in("post_id", allTargetIds)
      .then((r: any) => r)
      .catch(() => ({ data: [] }))
    : Promise.resolve({ data: [] });

  const hypesPromise = allTargetIds.length
    ? supabaseAdmin
      .from("social_post_hypes")
      .select("post_id, user_id")
      .in("post_id", allTargetIds)
      .then((r: any) => r)
      .catch(() => ({ data: [] }))
    : Promise.resolve({ data: [] });

  const [
    authorMap,
    commerce,
    likesRes,
    bookmarksRes,
    viewerRepostsRes,
    entitlementRes,
    pollVotesRes,
    freebiesRes,
    reactionsRes,
    tipsRes,
    hypesRes,
  ] = await Promise.all([
    hydrateAuthors(allAuthorIds, viewerId),
    hydrateCommerceAttachments(allPostsForCommerce, {
      productIds: hotspotProductIds,
      serviceIds: hotspotServiceIds,
    }),
    viewerId
      ? supabaseAdmin
        .from("social_post_likes")
        .select("post_id")
        .eq("user_id", viewerId)
        .in("post_id", allTargetIds)
      : Promise.resolve({ data: [] }),
    viewerId
      ? supabaseAdmin
        .from("social_post_bookmarks")
        .select("post_id")
        .eq("user_id", viewerId)
        .in("post_id", allTargetIds)
      : Promise.resolve({ data: [] }),
    viewerId
      ? supabaseAdmin
        .from("social_posts")
        .select("repost_of_id")
        .eq("author_id", viewerId)
        .eq("is_repost_only", true)
        .is("deleted_at", null)
        .in("repost_of_id", allTargetIds)
      : Promise.resolve({ data: [] }),
    entitlementPromise,
    pollVotesPromise,
    freebiesPromise,
    reactionsPromise,
    tipsPromise,
    hypesPromise,
  ]);

  const likedSet = new Set<string>((likesRes.data ?? []).map((x: any) => x.post_id));
  const bookmarkedSet = new Set<string>((bookmarksRes.data ?? []).map((x: any) => x.post_id));
  const repostedSet = new Set<string>((viewerRepostsRes.data ?? []).map((x: any) => x.repost_of_id));
  const verifiedBuyerSet = new Set<string>((entitlementRes.data ?? []).map((x: any) => x.user_id));
  const freebieByPostId = new Map<
    string,
    { title: string; url: string; requires_follow: boolean }
  >((freebiesRes.data ?? []).map((f: any) => [f.post_id, f]));

  // Aggregate multi-emoji reactions per post
  const reactionsByPost = new Map<string, ThreadReactionSummary>();
  for (const r of (reactionsRes.data ?? []) as Array<{
    post_id: string;
    user_id: string;
    reaction: string;
  }>) {
    if (!THREAD_REACTION_KEY_SET.has(r.reaction)) continue;
    const key = r.reaction as ThreadReactionKey;
    let entry = reactionsByPost.get(r.post_id);
    if (!entry) {
      entry = { counts: {}, total: 0, viewerReaction: null };
      reactionsByPost.set(r.post_id, entry);
    }
    entry.counts[key] = (entry.counts[key] ?? 0) + 1;
    entry.total += 1;
    if (viewerId && r.user_id === viewerId) entry.viewerReaction = key;
  }

  // Aggregate Traktir Saldo tips per post
  const tipsByPost = new Map<string, ThreadTipSummary>();
  for (const t of (tipsRes.data ?? []) as Array<{
    post_id: string;
    sender_id: string;
    amount: number | string;
  }>) {
    let entry = tipsByPost.get(t.post_id);
    if (!entry) {
      entry = { totalAmount: 0, count: 0, viewerTipped: false };
      tipsByPost.set(t.post_id, entry);
    }
    entry.totalAmount += Number(t.amount ?? 0);
    entry.count += 1;
    if (viewerId && t.sender_id === viewerId) entry.viewerTipped = true;
  }

  // Aggregate Weekly Hype per post
  const hypesByPost = new Map<string, ThreadHypeSummary>();
  for (const h of (hypesRes.data ?? []) as Array<{ post_id: string; user_id: string }>) {
    let entry = hypesByPost.get(h.post_id);
    if (!entry) {
      entry = { count: 0, viewerHyped: false };
      hypesByPost.set(h.post_id, entry);
    }
    entry.count += 1;
    if (viewerId && h.user_id === viewerId) entry.viewerHyped = true;
  }

  // Aggregate poll counts per post
  const pollVotesByPost = new Map<string, { counts: Map<number, number>; viewerOption: number | null }>();
  for (const v of (pollVotesRes.data ?? []) as Array<{
    post_id: string;
    user_id: string;
    option_index: number;
  }>) {
    let entry = pollVotesByPost.get(v.post_id);
    if (!entry) {
      entry = { counts: new Map(), viewerOption: null };
      pollVotesByPost.set(v.post_id, entry);
    }
    entry.counts.set(v.option_index, (entry.counts.get(v.option_index) ?? 0) + 1);
    if (viewerId && v.user_id === viewerId) entry.viewerOption = v.option_index;
  }

  const fallbackAuthor = (id: string): SocialAuthor => ({
    id,
    handle: `user_${id.slice(0, 6)}`,
    displayName: "Pengguna Ebrystore",
    avatarUrl: null,
    bio: "",
    followersCount: 0,
    followingCount: 0,
    isFollowedByMe: false,
    isSelf: Boolean(viewerId && id === viewerId),
    verifiedStore: null,
  });

  const attachOf = (p: any): AttachedCommerceItem | null => {
    if (p.attached_product_id) return commerce.products.get(p.attached_product_id) ?? null;
    if (p.attached_service_id) return commerce.services.get(p.attached_service_id) ?? null;
    return null;
  };

  return effectivePosts.map(({ row, target, quoted }) => {
    const targetAuthor = authorMap.get(target.author_id) ?? fallbackAuthor(target.author_id);
    const reposter = row.is_repost_only
      ? authorMap.get(row.author_id) ?? fallbackAuthor(row.author_id)
      : null;

    const quotedPost: EmbeddedQuotedPost | null = quoted
      ? {
        id: quoted.id,
        body: quoted.deleted_at ? "" : String(quoted.body ?? ""),
        media: quoted.deleted_at ? [] : parseMedia(quoted.media),
        createdAt: quoted.created_at,
        author: authorMap.get(quoted.author_id) ?? fallbackAuthor(quoted.author_id),
        attachedCommerce: quoted.deleted_at ? null : attachOf(quoted),
        deleted: Boolean(quoted.deleted_at),
      }
      : null;

    const previewIds = replyPreviewMap.get(target.id) ?? [];
    const replyPreviewAuthors = previewIds.map((uid) => {
      const a = authorMap.get(uid) ?? fallbackAuthor(uid);
      return { id: a.id, displayName: a.displayName, avatarUrl: a.avatarUrl };
    });

    // Hydrate interactive poll if present
    let poll: ThreadPollData | null = null;
    if (Array.isArray(target.poll_options) && target.poll_options.length >= 2) {
      const agg = pollVotesByPost.get(target.id);
      const options = (target.poll_options as string[]).slice(0, 4).map((label, idx) => ({
        index: idx,
        label: String(label),
        votes: agg?.counts.get(idx) ?? 0,
      }));
      const totalVotes = options.reduce((sum, o) => sum + o.votes, 0);
      const expiresAt = target.poll_expires_at ? String(target.poll_expires_at) : null;
      const expired = Boolean(expiresAt && new Date(expiresAt).getTime() < Date.now());
      poll = {
        options,
        totalVotes,
        viewerOption: agg?.viewerOption ?? null,
        expiresAt,
        expired,
      };
    }

    // Hydrate Auto-DM keyword trigger metadata (never leaks creator private template before trigger)
    const autoDm =
      target.auto_dm_keyword && String(target.auto_dm_keyword).trim()
        ? {
          keyword: String(target.auto_dm_keyword).trim(),
          triggeredCount: Number(target.auto_dm_count ?? 0),
        }
        : null;

    // P0 #2: Hydrate Freebie Lead Magnet from isolated `social_post_freebies` table
    let freebie: ThreadPostItem["freebie"] = null;
    const freebieRow = freebieByPostId.get(target.id);
    if (freebieRow) {
      const requiresFollow = freebieRow.requires_follow !== false;
      const unlocked =
        !requiresFollow || targetAuthor.isSelf || Boolean(viewerId && targetAuthor.isFollowedByMe);
      freebie = {
        title: String(freebieRow.title),
        requiresFollow,
        unlocked,
        url: unlocked ? String(freebieRow.url) : null,
      };
    }

    const interactive = interactiveByPostId.get(target.id) ?? null;
    const hydratedHotspots: HydratedPhotoHotspot[] = [];
    for (const pin of interactive?.photoHotspots ?? []) {
      const resolvedItem =
        pin.itemKind === "product"
          ? commerce.products.get(pin.itemId)
          : commerce.services.get(pin.itemId);
      if (resolvedItem) {
        hydratedHotspots.push({
          x: pin.x,
          y: pin.y,
          ...(pin.label ? { label: pin.label } : {}),
          item: resolvedItem,
        });
      }
    }

    return {
      id: row.id,
      authorId: target.author_id,
      parentId: target.parent_id ?? null,
      rootId: target.root_id ?? null,
      repostOfId: target.repost_of_id ?? null,
      isRepostOnly: Boolean(row.is_repost_only),
      postKind: target.post_kind === "reel" ? "reel" : "thread",
      videoUrl: target.video_url ? String(target.video_url) : null,
      videoPosterUrl: target.video_poster_url ? String(target.video_poster_url) : null,
      videoDurationSec: target.video_duration_sec ? Number(target.video_duration_sec) : null,
      viewsCount: Number(target.views_count ?? 0),
      repostedBy: reposter
        ? {
          id: reposter.id,
          handle: reposter.handle,
          displayName: reposter.displayName,
          repostedAt: row.created_at,
        }
        : null,
      targetPostId: target.id,
      author: targetAuthor,
      body: String(target.body ?? ""),
      media: parseMedia(target.media),
      hashtags: Array.isArray(target.hashtags) ? target.hashtags : [],
      attachedCommerce: attachOf(target),
      quotedPost,
      poll,
      autoDm,
      freebie,
      interactive,
      hydratedHotspots,
      reactions: reactionsByPost.get(target.id) ?? {
        counts: {},
        total: 0,
        viewerReaction: null,
      },
      tips: tipsByPost.get(target.id) ?? {
        totalAmount: 0,
        count: 0,
        viewerTipped: false,
      },
      hype: hypesByPost.get(target.id) ?? {
        count: 0,
        viewerHyped: false,
      },
      isVerifiedBuyer: verifiedBuyerSet.has(target.author_id),
      isPinned: Boolean(
        target.is_pinned &&
        (!target.pinned_until || Date.parse(String(target.pinned_until)) > Date.now()),
      ),
      isOfficialNotice: Boolean(target.is_official_notice),
      replyPolicy: (target.reply_policy ?? "everyone") as ThreadPostItem["replyPolicy"],
      likesCount: Number(target.likes_count ?? 0),
      repliesCount: Number(target.replies_count ?? 0),
      repostsCount: Number(target.reposts_count ?? 0),
      quotesCount: Number(target.quotes_count ?? 0),
      bookmarksCount: Number(target.bookmarks_count ?? 0),
      viewerLiked: likedSet.has(target.id),
      viewerReposted: repostedSet.has(target.id),
      viewerBookmarked: bookmarkedSet.has(target.id),
      createdAt: target.created_at,
      feedSortAt: row.created_at,
      replyPreviewAuthors,
    };
  });
}

/**
 * Triggers automatic ManyChat-style DM into Ebrystore Chat (`product_inquiries`)
 * when a user replies with the creator's configured `auto_dm_keyword`.
 */
async function triggerAutoDmIfMatched(params: {
  replierId: string;
  replyBody: string;
  parentPost: any;
}): Promise<{ inquiryId: string; keyword: string; storeName: string } | null> {
  const { replierId, replyBody, parentPost } = params;
  if (!parentPost || parentPost.author_id === replierId) return null;
  if (!parentPost.auto_dm_keyword || !parentPost.auto_dm_message) return null;
  if (!matchesAutoDmKeyword(replyBody, parentPost.auto_dm_keyword)) return null;

  try {
    const supabaseAdmin = await getAdminDb();
    const {
      getActiveUserSanctions,
      loadActiveSocialRules,
      loadSocialGovernanceFlags,
    } = await import("./social-governance.server");
    const [govFlags, authorSanctions, rules] = await Promise.all([
      loadSocialGovernanceFlags(supabaseAdmin, { strict: true }),
      getActiveUserSanctions(supabaseAdmin, parentPost.author_id, { strict: true }),
      loadActiveSocialRules(supabaseAdmin, { strict: true }),
    ]);
    if (!govFlags.social_enabled || !govFlags.social_autodm_enabled) return null;
    if (
      authorSanctions.some(
        (s) => s.sanctionType === "social_suspend" || s.sanctionType === "ban_autodm",
      )
    ) {
      return null;
    }
    const autoDmMsg = String(parentPost.auto_dm_message ?? "");
    const { extractUrlHostname, findMatchedBlockedKeyword, isHostnameBlocked } = await import(
      "./social-threads.shared"
    );
    const embeddedUrls = autoDmMsg.match(/https?:\/\/[^\s<>")']+/gi) ?? [];
    if (
      embeddedUrls.some((u) => Boolean(isHostnameBlocked(extractUrlHostname(u), rules.blockedDomains))) ||
      Boolean(findMatchedBlockedKeyword(autoDmMsg, rules.blockedKeywords))
    ) {
      return null;
    }

    // SEC-01 & SEC-022: Resolve strictly to a store OWNED by parentPost.author_id
    let storeId: string | null = null;
    let ownsPlatformStore = false;
    let storeName = "";
    if (parentPost.attached_store_id) {
      const { data: st } = await supabaseAdmin
        .from("stores")
        .select("id, name, owner_id, is_platform, status")
        .eq("id", parentPost.attached_store_id)
        .maybeSingle();
      if (st) {
        if (st.owner_id !== parentPost.author_id) {
          const { recordSecurityEvent } = await import("./security-event.server");
          await recordSecurityEvent({
            eventType: "teras_cross_store_autodm_blocked",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: parentPost.author_id,
            endpoint: "serverFn:social:auto_dm",
            actionName: "social.auto_dm",
            statusCode: 403,
            reasonCode: "CROSS_STORE_IMPERSONATION",
            sourceSystem: "server_fn",
            metadata: { postId: parentPost.id, attachedStoreId: st.id },
          });
          return null;
        }
        if (st.status === "active") {
          storeName = st.name;
          ownsPlatformStore = st.is_platform === true;
          storeId = ownsPlatformStore ? null : st.id;
        }
      }
    }
    if (!storeId && !ownsPlatformStore) {
      const { data: creatorStore } = await supabaseAdmin
        .from("stores")
        .select("id, name, is_platform")
        .eq("owner_id", parentPost.author_id)
        .eq("status", "active")
        .maybeSingle();
      if (creatorStore) {
        ownsPlatformStore = creatorStore.is_platform === true;
        storeId = ownsPlatformStore ? null : creatorStore.id;
        storeName = creatorStore.name;
      }
    }

    // SEC-022: Tolak Auto-DM tanpa toko aktif yang dimiliki kreator (mencegah impersonasi "Tim Ebrystore" / staff)
    if (!storeId && !ownsPlatformStore) {
      return null;
    }
    if (!storeName) storeName = ownsPlatformStore ? "Tim Ebrystore" : "Toko";

    // SEC-022: Klaim atomik DAHULU sebelum membuat product_inquiries (cegah banjir thread kosong!)
    const { data: claimed, error: claimErr } = await supabaseAdmin.rpc("claim_social_auto_dm", {
      _post_id: parentPost.id,
      _recipient_id: replierId,
      _inquiry_id: null,
    });
    if (claimErr || claimed !== true) {
      return null;
    }

    // Find existing open inquiry thread between replier & creator store, or create a new one
    let existingQuery = supabaseAdmin
      .from("product_inquiries")
      .select("id")
      .eq("user_id", replierId)
      .neq("status", "closed")
      .order("last_message_at", { ascending: false })
      .limit(1);
    existingQuery = storeId ? existingQuery.eq("store_id", storeId) : existingQuery.is("store_id", null);
    const { data: existingRows } = await existingQuery;
    let inquiryId: string | null = existingRows?.[0]?.id ?? null;

    if (!inquiryId) {
      const { data: createdInq } = await supabaseAdmin
        .from("product_inquiries")
        .insert({
          user_id: replierId,
          store_id: storeId,
          product_id: parentPost.attached_product_id ?? null,
          service_id: parentPost.attached_service_id ?? null,
          subject: `Info otomatis "${parentPost.auto_dm_keyword}" dari Teras`.slice(0, 150),
        })
        .select("id")
        .single();
      inquiryId = createdInq?.id ?? null;
    }
    if (!inquiryId) return null;

    await supabaseAdmin
      .from("social_post_auto_dm_deliveries")
      .update({ inquiry_id: inquiryId })
      .eq("post_id", parentPost.id)
      .eq("recipient_id", replierId);

    // Build authoritative product/service attachment card if linked on the parent post
    let attachment: Record<string, unknown> | null = null;
    if (parentPost.attached_product_id) {
      const { data: prod } = await supabaseAdmin
        .from("digital_products")
        .select("id, slug, name, price, discount_price, thumbnail_url, store_id, stores(name, status)")
        .eq("id", parentPost.attached_product_id)
        .eq("status", "published")
        .eq("moderation_status", "approved")
        .is("deleted_at", null)
        .maybeSingle();
      if (prod && (!prod.store_id || prod.stores?.status === "active")) {
        const pd = priceDetails(prod.price, prod.discount_price);
        attachment = {
          kind: "product",
          productId: prod.id,
          slug: prod.slug,
          name: prod.name,
          price: pd.basePrice,
          discountPrice: pd.hasDiscount ? pd.price : null,
          thumbnailUrl: prod.thumbnail_url ?? null,
          storeName: prod.stores?.name ?? storeName,
        };
      }
    } else if (parentPost.attached_service_id) {
      const { data: svc } = await supabaseAdmin
        .from("marketplace_services")
        .select("id, name, price, agreement, store_id, stores(name, status)")
        .eq("id", parentPost.attached_service_id)
        .eq("status", "approved")
        .maybeSingle();
      if (svc && (!svc.store_id || svc.stores?.status === "active")) {
        attachment = {
          kind: "service",
          serviceId: svc.id,
          name: svc.name,
          price: Number(svc.price),
          durationDays: Number(svc.agreement?.duration_days ?? 1),
          revisionLimit: Number(svc.agreement?.revision_limit ?? 0),
          storeName: svc.stores?.name ?? storeName,
        };
      }
    }

    await supabaseAdmin.from("product_inquiry_messages").insert({
      inquiry_id: inquiryId,
      sender_id: parentPost.author_id,
      sender_role: storeId ? "seller" : "staff",
      body: String(parentPost.auto_dm_message).slice(0, 2000),
      attachment,
    });

    await supabaseAdmin.from("notifications").insert({
      recipient_id: replierId,
      type: "product_inquiry",
      title: `Balasan otomatis dari ${storeName}`,
      message: String(parentPost.auto_dm_message).slice(0, 140),
      related_type: "product_inquiry",
      related_id: inquiryId,
    });

    return { inquiryId, keyword: String(parentPost.auto_dm_keyword), storeName };
  } catch (err) {
    console.error("[social-threads] auto-dm failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

// ============================================================================
// Authenticated Server Functions
// ============================================================================

export const getSocialBootstrap = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    try {
      const ensured = await ensureMySocialProfile(userId);
      if (ensured.setupRequired) {
        return {
          setupRequired: true as const,
          me: null as SocialAuthor | null,
          myPostsCount: 0,
          followedContacts: [] as SocialAuthor[],
          trendingTags: [] as TrendingHashtag[],
          suggestedCreators: [] as SuggestedCreator[],
        };
      }

      const supabaseAdmin = await getAdminDb();

      const [meMap, myPostsCountRes, recentPostsRes, activeStoresRes, myFollowingRes] =
        await Promise.all([
          hydrateAuthors([userId], userId),
          supabaseAdmin
            .from("social_posts")
            .select("id", { count: "exact", head: true })
            .eq("author_id", userId)
            .is("parent_id", null)
            .is("deleted_at", null),
          supabaseAdmin
            .from("social_posts")
            .select("hashtags")
            .is("deleted_at", null)
            .gte("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString())
            .limit(250),
          supabaseAdmin
            .from("stores")
            .select("owner_id")
            .eq("status", "active")
            .neq("owner_id", userId)
            .order("created_at", { ascending: false })
            .limit(12),
          supabaseAdmin
            .from("social_follows")
            .select("following_id")
            .eq("follower_id", userId)
            .order("created_at", { ascending: false })
            .limit(60),
        ]);

      const tagCounts = new Map<string, number>();
      for (const row of (recentPostsRes.data ?? []) as Array<{ hashtags?: string[] }>) {
        for (const t of row.hashtags ?? []) {
          tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
        }
      }
      const trendingTags: TrendingHashtag[] = Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([tag, count]) => ({ tag, count }));

      const followingIdsOrdered = ((myFollowingRes.data ?? []) as Array<{ following_id?: string }>)
        .map((r) => r.following_id)
        .filter((uid): uid is string => Boolean(uid && uid !== userId));
      const alreadyFollowing = new Set<string>(followingIdsOrdered);
      const contactCandidateIds = followingIdsOrdered.slice(0, 6);

      const { data: activePosters } = await supabaseAdmin
        .from("social_profiles")
        .select("user_id")
        .neq("user_id", userId)
        .order("followers_count", { ascending: false })
        .limit(10);

      const candidateIds = Array.from(
        new Set([
          ...((activeStoresRes.data ?? []).map((s: any) => s.owner_id) as string[]),
          ...((activePosters ?? []).map((p: any) => p.user_id) as string[]),
        ]),
      )
        .filter((uid) => uid && uid !== userId && !alreadyFollowing.has(uid))
        .slice(0, 5);

      const hydrateIds = Array.from(new Set([...candidateIds, ...contactCandidateIds]));
      const hydratedMap = hydrateIds.length ? await hydrateAuthors(hydrateIds, userId) : new Map();
      const suggestedCreators = candidateIds
        .map((uid) => hydratedMap.get(uid))
        .filter((a): a is SocialAuthor => Boolean(a));
      const followedContacts = contactCandidateIds
        .map((uid) => hydratedMap.get(uid))
        .filter((a): a is SocialAuthor => Boolean(a));

      return {
        setupRequired: false as const,
        me: meMap.get(userId) ?? null,
        myPostsCount: Number(myPostsCountRes.count ?? 0),
        followedContacts,
        trendingTags,
        suggestedCreators,
      };
    } catch (err) {
      if (isSocialTableMissingError(err)) {
        return {
          setupRequired: true as const,
          me: null,
          myPostsCount: 0,
          followedContacts: [] as SocialAuthor[],
          trendingTags: [],
          suggestedCreators: [],
        };
      }
      return {
        setupRequired: false as const,
        me: null,
        myPostsCount: 0,
        followedContacts: [] as SocialAuthor[],
        trendingTags: [],
        suggestedCreators: [],
      };
    }
  });

export const updateMySocialProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        handle: z.string().trim().min(3).max(28),
        displayName: z.string().trim().min(2).max(60),
        bio: z.string().trim().max(160),
        avatarPath: z.string().max(120).nullable().optional(),
        bannerPath: z.string().max(120).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.profile_update");
    if (limited) return { ok: false as const, error: limited.error };

    const normalized = normalizeHandle(data.handle, userId.slice(0, 4));
    if (!/^[a-z0-9._]{3,28}$/.test(normalized)) {
      return {
        ok: false as const,
        error: "Username hanya boleh huruf kecil, angka, titik, atau garis bawah (3-28 karakter).",
      };
    }

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    // SEC-021: Sertakan displayName & bio ke checkSocialWriteGuard (mengaktifkan filter profil!)
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "profile_update",
      requestedHandle: normalized,
      texts: [data.displayName, data.bio],
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    // Anti-impersonation check for verified accounts changing handle or display name (FAIL-CLOSED)
    let existingVerified: {
      handle?: string;
      display_name?: string;
      verification_tier?: string;
      verification_expires_at?: string | null;
      verification_lock_handle?: boolean;
    } | null = null;
    const { data: curProf, error: curErr } = await supabaseAdmin
      .from("social_profiles")
      .select(
        "handle, display_name, verification_tier, verification_expires_at, verification_lock_handle",
      )
      .eq("user_id", userId)
      .maybeSingle();
    if (curErr && !isMissingV2ColumnError(curErr)) {
      return { ok: false as const, error: "Gagal memverifikasi status profil Anda. Coba lagi." };
    }
    if (curProf) existingVerified = curProf;

    const activeTier = resolveEffectiveVerificationTier(
      existingVerified?.verification_tier,
      existingVerified?.verification_expires_at,
    );
    const handleChanged =
      Boolean(existingVerified?.handle) &&
      String(existingVerified?.handle).toLowerCase() !== normalized;
    const nameChanged =
      Boolean(existingVerified?.display_name) &&
      String(existingVerified?.display_name).trim() !== data.displayName.trim();

    if (activeTier !== "none" && existingVerified?.verification_lock_handle && handleChanged) {
      return {
        ok: false as const,
        error:
          "Handle akun terverifikasi Anda dikunci untuk keamanan anti-peniruan. Hubungi admin untuk perubahan handle.",
      };
    }

    const { ownsThreadsProfileImage } = await import("./threads-profile-media");
    if (
      (typeof data.avatarPath === "string" && !ownsThreadsProfileImage(data.avatarPath, userId, "avatar")) ||
      (typeof data.bannerPath === "string" && !ownsThreadsProfileImage(data.bannerPath, userId, "banner"))
    ) {
      return { ok: false as const, error: "Berkas profil tidak valid." };
    }

    // SEC-005: Tulis social_profiles & profiles.avatar_url via supabaseAdmin setelah validasi penuh di server
    const profileUpsertPayload: Record<string, unknown> = {
      user_id: userId,
      handle: normalized,
      display_name: data.displayName,
      bio: data.bio,
      ...(data.bannerPath !== undefined ? { banner_path: data.bannerPath ?? null } : {}),
      ...(activeTier !== "none" && (handleChanged || nameChanged)
        ? { verification_review_required: true }
        : {}),
    };

    const { error } = await supabaseAdmin
      .from("social_profiles")
      .upsert(profileUpsertPayload, { onConflict: "user_id" });
    if (error) {
      if (error.code === "23505") {
        return { ok: false as const, error: "Username sudah digunakan pengguna lain." };
      }
      return { ok: false as const, error: "Profil sosial gagal disimpan." };
    }

    if (data.avatarPath !== undefined) {
      const nextAvatarUrl = data.avatarPath ? `/api/public/avatar/${data.avatarPath}` : null;
      const { error: avErr } = await supabaseAdmin
        .from("profiles")
        .update({ avatar_url: nextAvatarUrl })
        .eq("id", userId);
      if (avErr) {
        return { ok: false as const, error: "Foto profil gagal disimpan." };
      }
    }

    return { ok: true as const, handle: normalized };
  });

/**
 * Unggah foto avatar atau banner ke bucket privat `avatars` melalui server (magic-byte + sharp + hapus EXIF/GPS).
 * Menggantikan unggahan browser langsung yang dapat mem-bypass moderasi & membocorkan metadata EXIF/GPS.
 */
export const uploadSocialProfileImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        kind: z.enum(["avatar", "banner"]),
        base64: z.string().min(32).max(3_200_000),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.upload");
    if (rl) return { ok: false as const, error: rl.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "profile_update",
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const bytes = Buffer.from(data.base64, "base64");
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) {
      return { ok: false as const, error: "Ukuran gambar maksimal 2 MB." };
    }

    // Deteksi magic bytes ketat (JPG, PNG, WEBP, AVIF)
    let fmt: "jpeg" | "png" | "webp" | "avif" | null = null;
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      fmt = "jpeg";
    } else if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      fmt = "png";
    } else if (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      fmt = "webp";
    } else if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
      const brand = bytes.subarray(8, 12).toString("ascii");
      if (brand === "avif" || brand === "avis" || brand === "mif1") fmt = "avif";
    }
    if (!fmt) {
      return { ok: false as const, error: "Format gambar harus JPG, PNG, WEBP, atau AVIF." };
    }

    const sharpMod = await import("sharp");
    const sharp = sharpMod.default ?? sharpMod;
    const maxPixels = 16_000_000;
    let meta: { format?: string; width?: number; height?: number; pages?: number };
    try {
      meta = await sharp(bytes, { failOn: "error", limitInputPixels: maxPixels }).metadata();
    } catch {
      return { ok: false as const, error: "Berkas gambar tidak dapat dibaca." };
    }
    const expectedFormat = fmt === "avif" ? "heif" : fmt;
    if (
      meta.format !== expectedFormat ||
      (meta.pages ?? 1) > 1 ||
      !meta.width ||
      !meta.height ||
      meta.width > 4096 ||
      meta.height > 4096 ||
      meta.width * meta.height > maxPixels
    ) {
      return { ok: false as const, error: "Resolusi atau isi berkas gambar tidak valid." };
    }

    const maxW = data.kind === "banner" ? 1600 : 512;
    const maxH = data.kind === "banner" ? 640 : 512;
    let sanitized: Buffer;
    try {
      const pipeline = sharp(bytes, { failOn: "error", limitInputPixels: maxPixels })
        .rotate()
        .resize({ width: maxW, height: maxH, fit: "inside", withoutEnlargement: true });
      sanitized = await pipeline.webp({ quality: 86 }).toBuffer();
    } catch {
      return { ok: false as const, error: "Gagal memproses gambar profil." };
    }

    const path = `${userId}/${data.kind === "banner" ? "banner-" : ""}${crypto.randomUUID()}.webp`;
    const { error: upErr } = await supabaseAdmin.storage
      .from("avatars")
      .upload(path, sanitized, { contentType: "image/webp", upsert: false });
    if (upErr) {
      return { ok: false as const, error: "Gambar gagal diunggah. Coba lagi." };
    }

    return {
      ok: true as const,
      path,
      publicUrl: `/api/public/avatar/${path}`,
    };
  });

/** Cursor-paginated feed across For You, Following, Reels, Produk & Jasa, Bookmarks, and Mine. */
export const listThreadsFeed = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        tab: z
          .enum(["for_you", "following", "reels", "commerce", "bounty", "bookmarks", "mine"])
          .default("for_you"),
        tag: z.string().trim().max(40).optional(),
        q: z.string().trim().max(80).optional(),
        authorId: z.string().uuid().optional(),
        // SEC-02: Validasi ketat ISO datetime agar tidak ada PostgREST filter injection di .or()
        cursorCreatedAt: z.string().datetime({ offset: true }).optional(),
        cursorId: z.string().uuid().optional(),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const rl = await enforceRateLimit(userId, "social.public_read");
    if (rl) {
      return { items: [] as ThreadPostItem[], nextCursor: null as ThreadFeedCursor | null, setupRequired: false as const };
    }
    try {
      const supabaseAdmin = await getAdminDb();

      if (data.tab === "bookmarks") {
        let bq = supabase
          .from("social_post_bookmarks")
          .select("post_id, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(FEED_PAGE_SIZE + 1);
        if (data.cursorCreatedAt) bq = bq.lt("created_at", data.cursorCreatedAt);
        const { data: bRows, error: bErr } = await bq;
        if (bErr) {
          if (isSocialTableMissingError(bErr)) {
            return { items: [] as ThreadPostItem[], nextCursor: null as ThreadFeedCursor | null, setupRequired: true as const };
          }
          return { items: [] as ThreadPostItem[], nextCursor: null as ThreadFeedCursor | null, setupRequired: false as const };
        }
        const rows = (bRows ?? []) as Array<{ post_id: string; created_at: string }>;
        const hasMore = rows.length > FEED_PAGE_SIZE;
        const page = rows.slice(0, FEED_PAGE_SIZE);
        const postIds = page.map((r) => r.post_id);
        if (!postIds.length) {
          return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: false as const };
        }
        let postsRes = await supabaseAdmin
          .from("social_posts")
          .select(POST_SELECT_V2)
          .in("id", postIds)
          .is("deleted_at", null);
        if (postsRes.error && isMissingV2ColumnError(postsRes.error)) {
          postsRes = await supabaseAdmin
            .from("social_posts")
            .select(POST_SELECT_V1)
            .in("id", postIds)
            .is("deleted_at", null);
        }
        const byId = new Map<string, any>((postsRes.data ?? []).map((p: any) => [p.id, p]));
        const ordered = postIds.map((id) => byId.get(id)).filter(Boolean);
        const hydrated = await hydrateThreadPosts(ordered, userId);
        const last = page[page.length - 1];
        return {
          items: hydrated,
          nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.post_id } : null,
          setupRequired: false as const,
        };
      }

      const buildFeedQuery = async (fields: string, includeReelsFilter: boolean) => {
        let query = supabaseAdmin
          .from("social_posts")
          .select(fields)
          .is("deleted_at", null)
          .is("parent_id", null)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(FEED_PAGE_SIZE + 1);

        if (data.cursorCreatedAt && data.cursorId) {
          query = query.or(
            `created_at.lt.${data.cursorCreatedAt},and(created_at.eq.${data.cursorCreatedAt},id.lt.${data.cursorId})`,
          );
        } else if (data.cursorCreatedAt) {
          query = query.lt("created_at", data.cursorCreatedAt);
        }

        if (data.authorId) {
          query = query.eq("author_id", data.authorId);
        } else if (data.tab === "mine") {
          query = query.eq("author_id", userId);
        } else if (data.tab === "reels" && includeReelsFilter) {
          query = query.eq("post_kind", "reel").not("video_url", "is", null);
        } else if (data.tab === "following") {
          const [{ data: socialFollows }, { data: storeFollows }] = await Promise.all([
            supabaseAdmin.from("social_follows").select("following_id").eq("follower_id", userId),
            supabaseAdmin.from("store_follows").select("stores(owner_id)").eq("user_id", userId),
          ]);
          const ids = Array.from(
            new Set([
              userId,
              ...((socialFollows ?? []).map((f: any) => f.following_id) as string[]),
              ...((storeFollows ?? []).map((sf: any) => sf.stores?.owner_id).filter(Boolean) as string[]),
            ]),
          );
          query = query.in("author_id", ids);
        } else if (data.tab === "commerce") {
          query = query
            .eq("is_repost_only", false)
            .or("attached_product_id.not.is.null,attached_service_id.not.is.null");
        } else if (data.tab === "bounty") {
          query = query
            .eq("is_repost_only", false)
            .not("interactive_payload->bounty", "is", null);
        }

        if (data.tag) {
          const cleanTag = data.tag.replace(/^#/, "").toLowerCase();
          if (cleanTag) query = query.contains("hashtags", [cleanTag]);
        }
        if (data.q) {
          const safeQ = data.q.replace(/[%_,*\\]/g, " ").trim();
          if (safeQ) query = query.ilike("body", `%${safeQ}%`);
        }
        return query;
      };

      let { data: rawRows, error } = await buildFeedQuery(POST_SELECT_V2, true);
      if (error && isMissingV2ColumnError(error)) {
        if (data.tab === "reels") {
          return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: false as const };
        }
        const retry = await buildFeedQuery(POST_SELECT_V1, false);
        rawRows = retry.data;
        error = retry.error;
      }

      if (error) {
        if (isSocialTableMissingError(error)) {
          return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: true as const };
        }
        return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: false as const };
      }

      const rows = (rawRows ?? []) as any[];
      const hasMore = rows.length > FEED_PAGE_SIZE;
      let page = rows.slice(0, FEED_PAGE_SIZE);

      // Float active Super Admin pinned posts/official announcements to the top of page 1 on For You
      const shouldIncludePinned =
        data.tab === "for_you" &&
        !data.cursorCreatedAt &&
        !data.cursorId &&
        !data.tag &&
        !data.q &&
        !data.authorId;
      if (shouldIncludePinned) {
        try {
          const { data: pinnedRows, error: pinErr } = await supabaseAdmin
            .from("social_posts")
            .select(POST_SELECT_V2)
            .is("deleted_at", null)
            .is("parent_id", null)
            .eq("is_pinned", true)
            .order("created_at", { ascending: false })
            .limit(3);
          if (!pinErr && Array.isArray(pinnedRows) && pinnedRows.length > 0) {
            const nowMs = Date.now();
            const activePinned = pinnedRows.filter(
              (r: any) => !r.pinned_until || Date.parse(String(r.pinned_until)) > nowMs,
            );
            if (activePinned.length > 0) {
              const pinnedIds = new Set(activePinned.map((r: any) => r.id));
              page = [...activePinned, ...page.filter((r: any) => !pinnedIds.has(r.id))];
            }
          }
        } catch {
          /* fallback without pinned float before migration */
        }
      }

      const hydrated = await hydrateThreadPosts(page, userId);
      const last = rows.slice(0, FEED_PAGE_SIZE)[Math.min(rows.length, FEED_PAGE_SIZE) - 1];

      return {
        items: hydrated,
        nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.id } : null,
        setupRequired: false as const,
      };
    } catch (err) {
      if (isSocialTableMissingError(err)) {
        return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: true as const };
      }
      return { items: [] as ThreadPostItem[], nextCursor: null, setupRequired: false as const };
    }
  });

/** Fast inline replies loader (used when expanding connected thread lines directly in feed or Reels drawer). */
export const getThreadReplies = createServerFn({ method: "GET" })
  .validator((data: unknown) =>
    z.object({ postId: z.string().uuid(), limit: z.number().int().min(1).max(40).default(12) }).parse(data),
  )
  .handler(async ({ data }) => {
    const ip = await getPublicRequestClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "catalog.public");
    if (limited) return { items: [] as ThreadPostItem[] };
    const viewerId = await getOptionalViewerId();
    try {
      const supabaseAdmin = await getAdminDb();
      const { data: parentRow } = await supabaseAdmin
        .from("social_posts")
        .select("id, attached_product_id")
        .eq("id", data.postId)
        .is("deleted_at", null)
        .maybeSingle();

      // SEC-020: Jangan ekspos balasan di bawah post yang telah dihapus atau diturunkan moderasi
      if (!parentRow) {
        return { items: [] as ThreadPostItem[] };
      }

      let repliesRes = await supabaseAdmin
        .from("social_posts")
        .select(POST_SELECT_V2)
        .eq("parent_id", data.postId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(data.limit);
      if (repliesRes.error && isMissingV2ColumnError(repliesRes.error)) {
        repliesRes = await supabaseAdmin
          .from("social_posts")
          .select(POST_SELECT_V1)
          .eq("parent_id", data.postId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(data.limit);
      }

      const hydrated = await hydrateThreadPosts([...(repliesRes.data ?? [])].reverse(), viewerId, {
        includeReplyPreviews: false,
        parentProductId: parentRow?.attached_product_id ?? null,
      });
      return { items: hydrated };
    } catch {
      return { items: [] as ThreadPostItem[] };
    }
  });

/** Full Thread detail loader (shared helper for authenticated `/dashboard/thread/$id` and public `/t/$id`). */
async function loadThreadDetailInternal(postId: string, viewerId: string | null) {
  const supabaseAdmin = await getAdminDb();
  let focalRes = await supabaseAdmin
    .from("social_posts")
    .select(POST_SELECT_V2)
    .eq("id", postId)
    .is("deleted_at", null)
    .maybeSingle();
  if (focalRes.error && isMissingV2ColumnError(focalRes.error)) {
    focalRes = await supabaseAdmin
      .from("social_posts")
      .select(POST_SELECT_V1)
      .eq("id", postId)
      .is("deleted_at", null)
      .maybeSingle();
  }

  if (focalRes.error) {
    if (isSocialTableMissingError(focalRes.error)) {
      return { setupRequired: true as const, ancestors: [] as ThreadPostItem[], post: null, replies: [] as ThreadPostItem[] };
    }
    return { setupRequired: false as const, ancestors: [] as ThreadPostItem[], post: null, replies: [] as ThreadPostItem[] };
  }
  const focalRaw = focalRes.data;
  if (!focalRaw) {
    return { setupRequired: false as const, ancestors: [] as ThreadPostItem[], post: null, replies: [] as ThreadPostItem[] };
  }

  const ancestorRows: any[] = [];
  let cursorParent = focalRaw.parent_id as string | null;
  for (let hop = 0; hop < 8 && cursorParent; hop++) {
    let pRes = await supabaseAdmin
      .from("social_posts")
      .select(POST_SELECT_V2)
      .eq("id", cursorParent)
      .is("deleted_at", null)
      .maybeSingle();
    if (pRes.error && isMissingV2ColumnError(pRes.error)) {
      pRes = await supabaseAdmin
        .from("social_posts")
        .select(POST_SELECT_V1)
        .eq("id", cursorParent)
        .is("deleted_at", null)
        .maybeSingle();
    }
    if (!pRes.data) break;
    ancestorRows.unshift(pRes.data);
    cursorParent = pRes.data.parent_id ?? null;
  }

  let repliesRes = await supabaseAdmin
    .from("social_posts")
    .select(POST_SELECT_V2)
    .eq("parent_id", focalRaw.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(80);
  if (repliesRes.error && isMissingV2ColumnError(repliesRes.error)) {
    repliesRes = await supabaseAdmin
      .from("social_posts")
      .select(POST_SELECT_V1)
      .eq("parent_id", focalRaw.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(80);
  }

  const repliesRaw = (repliesRes.data ?? []) as any[];
  const allRaw = [...ancestorRows, focalRaw, ...repliesRaw];
  const hydrated = await hydrateThreadPosts(allRaw, viewerId, {
    includeReplyPreviews: true,
    parentProductId: focalRaw.attached_product_id ?? null,
  });
  const byId = new Map(hydrated.map((item) => [item.id, item]));

  return {
    setupRequired: false as const,
    ancestors: ancestorRows.map((a) => byId.get(a.id)).filter((x): x is ThreadPostItem => Boolean(x)),
    post: byId.get(focalRaw.id) ?? null,
    replies: repliesRaw.map((r) => byId.get(r.id)).filter((x): x is ThreadPostItem => Boolean(x)),
  };
}

export const getThreadDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    try {
      return await loadThreadDetailInternal(data.id, userId);
    } catch (err) {
      if (isSocialTableMissingError(err)) {
        return { setupRequired: true as const, ancestors: [], post: null, replies: [] };
      }
      return { setupRequired: false as const, ancestors: [], post: null, replies: [] };
    }
  });

/** Public permalink loader (`/t/$id`): readable by guests & Meta Threads / WA / X link previews! */
export const getPublicThread = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const ip = await getPublicRequestClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "catalog.public");
    if (limited) {
      return {
        setupRequired: false as const,
        ancestors: [] as ThreadPostItem[],
        post: null,
        replies: [] as ThreadPostItem[],
        isAuthenticated: false,
      };
    }
    const viewerId = await getOptionalViewerId();
    try {
      const detail = await loadThreadDetailInternal(data.id, viewerId);
      return { ...detail, isAuthenticated: Boolean(viewerId) };
    } catch {
      return {
        setupRequired: false as const,
        ancestors: [] as ThreadPostItem[],
        post: null,
        replies: [] as ThreadPostItem[],
        isAuthenticated: Boolean(viewerId),
      };
    }
  });

/** Public creator Link-in-Bio profile loader (`/u/$handle`): Threads + Reels + Verified Storefront in 1 URL. */
export const getPublicCreatorProfile = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ handle: z.string().trim().min(2).max(40) }).parse(data))
  .handler(async ({ data }) => {
    const clean = data.handle.replace(/^@+/, "").toLowerCase();
    // SEC-024: Validasi ketat handle (tolak wildcard LIKE '%'/'_') & terapkan IP rate limit
    if (!/^[a-z0-9._-]{2,40}$/.test(clean)) {
      return {
        creator: null as SocialAuthor | null,
        threads: [] as ThreadPostItem[],
        replies: [] as ThreadPostItem[],
        reels: [] as ThreadPostItem[],
        products: [] as AttachedCommerceItem[],
        services: [] as AttachedCommerceItem[],
        bannerUrl: null as string | null,
        bannerPosition: 50,
        isAuthenticated: false,
      };
    }
    const ip = await getPublicRequestClientIp();
    const limited = await enforceRateLimit(`ip:${ip}`, "catalog.public");
    if (limited) {
      return {
        creator: null as SocialAuthor | null,
        threads: [] as ThreadPostItem[],
        replies: [] as ThreadPostItem[],
        reels: [] as ThreadPostItem[],
        products: [] as AttachedCommerceItem[],
        services: [] as AttachedCommerceItem[],
        bannerUrl: null as string | null,
        bannerPosition: 50,
        isAuthenticated: false,
      };
    }
    const viewerId = await getOptionalViewerId();
    try {
      const supabaseAdmin = await getAdminDb();

      // Match exact lowercase handle (uses idx_social_profiles_handle_lower, zero wildcard injection)
      let userId: string | null = null;
      const { data: sp } = await supabaseAdmin
        .from("social_profiles")
        .select("user_id")
        .eq("handle", clean)
        .maybeSingle();
      if (sp?.user_id) {
        userId = sp.user_id;
      } else {
        const { data: st } = await supabaseAdmin
          .from("stores")
          .select("owner_id")
          .eq("slug", clean)
          .eq("status", "active")
          .maybeSingle();
        userId = st?.owner_id ?? null;
      }

      if (!userId) {
        return {
          creator: null as SocialAuthor | null,
          threads: [] as ThreadPostItem[],
          replies: [] as ThreadPostItem[],
          reels: [] as ThreadPostItem[],
          products: [] as AttachedCommerceItem[],
          services: [] as AttachedCommerceItem[],
          isAuthenticated: Boolean(viewerId),
        };
      }

      const [authorMap, postsRes, repliesByAuthorRes, bannerUrl] = await Promise.all([
        hydrateAuthors([userId], viewerId),
        (async () => {
          let r = await supabaseAdmin
            .from("social_posts")
            .select(POST_SELECT_V2)
            .eq("author_id", userId)
            .is("deleted_at", null)
            .is("parent_id", null)
            .order("created_at", { ascending: false })
            .limit(40);
          if (r.error && isMissingV2ColumnError(r.error)) {
            r = await supabaseAdmin
              .from("social_posts")
              .select(POST_SELECT_V1)
              .eq("author_id", userId)
              .is("deleted_at", null)
              .is("parent_id", null)
              .order("created_at", { ascending: false })
              .limit(40);
          }
          return r;
        })(),
        (async () => {
          let r = await supabaseAdmin
            .from("social_posts")
            .select(POST_SELECT_V2)
            .eq("author_id", userId)
            .is("deleted_at", null)
            .not("parent_id", "is", null)
            .order("created_at", { ascending: false })
            .limit(25);
          if (r.error && isMissingV2ColumnError(r.error)) {
            r = await supabaseAdmin
              .from("social_posts")
              .select(POST_SELECT_V1)
              .eq("author_id", userId)
              .is("deleted_at", null)
              .not("parent_id", "is", null)
              .order("created_at", { ascending: false })
              .limit(25);
          }
          return r;
        })(),
        (async () => {
          const { data: profile } = await supabaseAdmin.from("social_profiles")
            .select("banner_path").eq("user_id", userId).maybeSingle();
          const path = profile?.banner_path;
          const { ownsThreadsProfileImage } = await import("./threads-profile-media");
          if (!path || !ownsThreadsProfileImage(path, userId, "banner")) return null;
          const { data: signed } = await supabaseAdmin.storage.from("avatars").createSignedUrl(path, 1800);
          return signed?.signedUrl ?? null;
        })().catch(() => null),
      ]);

      const author = authorMap.get(userId);
      const creator = author ? { ...author, bannerUrl } : null;
      const [hydratedPosts, hydratedReplies] = await Promise.all([
        hydrateThreadPosts(postsRes.data ?? [], viewerId),
        hydrateThreadPosts(repliesByAuthorRes.data ?? [], viewerId, { includeReplyPreviews: false }),
      ]);
      const reels = hydratedPosts.filter((p) => p.postKind === "reel" && Boolean(p.videoUrl));
      const threads = hydratedPosts.filter((p) => p.postKind !== "reel");

      let products: AttachedCommerceItem[] = [];
      let services: AttachedCommerceItem[] = [];
      if (creator?.verifiedStore?.id) {
        const storeId = creator.verifiedStore.id;
        const [prodRes, svcRes] = await Promise.all([
          supabaseAdmin
            .from("digital_products")
            .select("id, slug, name, price, discount_price, thumbnail_url, store_id")
            .eq("store_id", storeId)
            .eq("status", "published")
            .eq("moderation_status", "approved")
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(12),
          supabaseAdmin
            .from("marketplace_services")
            .select("id, name, price, agreement, store_id")
            .eq("store_id", storeId)
            .eq("status", "approved")
            .order("created_at", { ascending: false })
            .limit(8),
        ]);
        products = (prodRes.data ?? []).map((p: any) => {
          const pd = priceDetails(p.price, p.discount_price);
          return {
            kind: "product" as const,
            id: p.id,
            slug: p.slug,
            name: p.name,
            price: pd.basePrice,
            discountPrice: pd.hasDiscount ? pd.price : null,
            thumbnailUrl: p.thumbnail_url ?? null,
            storeId,
            storeName: creator.verifiedStore!.name,
            storeSlug: creator.verifiedStore!.slug,
          };
        });
        services = (svcRes.data ?? []).map((s: any) => ({
          kind: "service" as const,
          id: s.id,
          name: s.name,
          price: Number(s.price),
          durationDays: Number(s.agreement?.duration_days ?? 1),
          revisionLimit: Number(s.agreement?.revision_limit ?? 0),
          storeId,
          storeName: creator.verifiedStore!.name,
          storeSlug: creator.verifiedStore!.slug,
        }));
      }

      return {
        creator,
        threads,
        replies: hydratedReplies,
        reels,
        products,
        services,
        isAuthenticated: Boolean(viewerId),
      };
    } catch {
      return {
        creator: null,
        threads: [],
        replies: [],
        reels: [],
        products: [],
        services: [],
        isAuthenticated: Boolean(viewerId),
      };
    }
  });

/** Create thread chain, Reel, Poll, Auto-DM trigger, Freebie lock, or Reply (auto-fires Auto-DM into Chat!). */
export const createThreadChain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        segments: z.array(postSegmentSchema).min(1).max(THREAD_MAX_CHAIN),
        parentId: z.string().uuid().nullable().optional(),
        quotePostId: z.string().uuid().nullable().optional(),
        replyPolicy: z.enum(["everyone", "followers", "mentioned"]).default("everyone"),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.post");
    if (limited) return { ok: false as const, error: limited.error };

    const ensured = await ensureMySocialProfile(userId);
    if (ensured.setupRequired) {
      console.error("[social-threads] social_* schema not applied yet");
      return {
        ok: false as const,
        error: "Layanan komunitas sedang dalam pemeliharaan singkat. Coba lagi beberapa saat lagi.",
      };
    }

    const supabaseAdmin = await getAdminDb();

    const hasAutoDmSeg = data.segments.some((s) => Boolean(s.autoDmKeyword && s.autoDmMessage));
    let hasActiveStore = false;
    if (hasAutoDmSeg) {
      const { data: activeStore } = await supabaseAdmin
        .from("stores")
        .select("id")
        .eq("owner_id", userId)
        .eq("status", "active")
        .eq("is_platform", false)
        .maybeSingle();
      hasActiveStore = Boolean(activeStore?.id);
    }

    const hasReelSeg = data.segments.some((s) => Boolean(s.videoUrl));
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const writeGuard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: hasReelSeg ? "reel_upload" : "post",
      texts: data.segments.flatMap((s) => [
        s.body,
        s.autoDmKeyword ?? "",
        s.autoDmMessage ?? "",
        s.freebieTitle ?? "",
        s.interactive?.spoiler?.label ?? "",
        s.interactive?.spoiler?.text ?? "",
        s.interactive?.scratchVoucher?.title ?? "",
        s.interactive?.scratchVoucher?.code ?? "",
        s.interactive?.scratchVoucher?.hint ?? "",
        s.interactive?.beforeAfter?.beforeLabel ?? "",
        s.interactive?.beforeAfter?.afterLabel ?? "",
        s.interactive?.bounty?.title ?? "",
        ...(s.interactive?.photoHotspots?.map((h) => h.label ?? "") ?? []),
        ...(s.pollOptions ?? []),
        ...s.media.map((m) => m.alt),
      ]),
      freebieUrls: data.segments.map((s) => s.freebieUrl).filter((u): u is string => Boolean(u)),
      hasPoll: data.segments.some((s) => Boolean(s.pollOptions?.length)),
      hasAutoDm: hasAutoDmSeg,
      hasFreebie: data.segments.some((s) => Boolean(s.freebieUrl && s.freebieTitle)),
      hasActiveStore,
    });
    if (!writeGuard.ok) {
      return { ok: false as const, error: writeGuard.error };
    }

    let rootId: string | null = null;
    let currentParentId: string | null = data.parentId ?? null;
    let notifyAuthorId: string | null = null;
    let parentPostRow: any = null;

    if (currentParentId) {
      let pRes = await supabaseAdmin
        .from("social_posts")
        .select(
          "id, author_id, root_id, is_repost_only, reply_policy, body, attached_product_id, attached_service_id, attached_store_id, auto_dm_keyword, auto_dm_message, auto_dm_count",
        )
        .eq("id", currentParentId)
        .is("deleted_at", null)
        .maybeSingle();
      if (pRes.error && isMissingV2ColumnError(pRes.error)) {
        pRes = await supabaseAdmin
          .from("social_posts")
          .select("id, author_id, root_id, is_repost_only, reply_policy, body")
          .eq("id", currentParentId)
          .is("deleted_at", null)
          .maybeSingle();
      }
      parentPostRow = pRes.data;
      if (!parentPostRow || parentPostRow.is_repost_only === true) {
        return { ok: false as const, error: "Utas yang ingin dibalas tidak ditemukan." };
      }

      // SEC-020: Tegakkan reply_policy pada parent DAN root post (mencegah nested reply bypass + substring mention spoof)
      const policyTargets: Array<{ author_id: string; reply_policy?: string | null; body?: string | null }> = [
        parentPostRow,
      ];
      if (parentPostRow.root_id && parentPostRow.root_id !== parentPostRow.id) {
        const { data: rootPostRow } = await supabaseAdmin
          .from("social_posts")
          .select("id, author_id, reply_policy, body")
          .eq("id", parentPostRow.root_id)
          .is("deleted_at", null)
          .maybeSingle();
        if (!rootPostRow) {
          return { ok: false as const, error: "Utas utama sudah tidak tersedia." };
        }
        policyTargets.push(rootPostRow);
      }

      for (const target of policyTargets) {
        if (target.author_id === userId) continue;
        if (target.reply_policy === "followers") {
          const { data: follows } = await supabaseAdmin
            .from("social_follows")
            .select("follower_id")
            .eq("follower_id", userId)
            .eq("following_id", target.author_id)
            .maybeSingle();
          if (!follows) {
            return { ok: false as const, error: "Hanya pengikut penulis yang dapat membalas utas ini." };
          }
        } else if (target.reply_policy === "mentioned") {
          const myHandle = ensured.profile?.handle ? String(ensured.profile.handle).toLowerCase() : "";
          const mentioned = extractMentionedHandles(String(target.body ?? ""));
          if (!myHandle || !mentioned.has(myHandle)) {
            return { ok: false as const, error: "Hanya akun yang disebut di utas ini yang dapat membalas." };
          }
        }
      }

      rootId = parentPostRow.root_id ?? parentPostRow.id;
      if (parentPostRow.author_id !== userId) notifyAuthorId = parentPostRow.author_id;
    }

    let validQuoteId: string | null = null;
    if (data.quotePostId) {
      const { data: quoteTarget } = await supabaseAdmin
        .from("social_posts")
        .select("id, author_id, is_repost_only, repost_of_id")
        .eq("id", data.quotePostId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!quoteTarget) {
        return { ok: false as const, error: "Utas yang dikutip tidak ditemukan." };
      }
      validQuoteId =
        quoteTarget.is_repost_only && quoteTarget.repost_of_id
          ? quoteTarget.repost_of_id
          : quoteTarget.id;
      if (!notifyAuthorId && quoteTarget.author_id !== userId) {
        notifyAuthorId = quoteTarget.author_id;
      }
    }

    const createdRows: any[] = [];
    for (let idx = 0; idx < data.segments.length; idx++) {
      const seg = data.segments[idx];
      let validProductId: string | null = null;
      let validServiceId: string | null = null;
      let validStoreId: string | null = null;

      if (seg.attachedProductId) {
        const { data: prod } = await supabaseAdmin
          .from("digital_products")
          .select("id, store_id, stores(owner_id, status)")
          .eq("id", seg.attachedProductId)
          .eq("status", "published")
          .eq("moderation_status", "approved")
          .is("deleted_at", null)
          .maybeSingle();
        if (!prod || (prod.store_id && (prod.stores as { status?: string } | null)?.status !== "active")) {
          return { ok: false as const, error: "Produk yang dilampirkan tidak aktif." };
        }
        const prodStoreOwner = (prod.stores as { owner_id?: string } | null)?.owner_id ?? null;
        // SEC-022: Tolak produk platform (store_id IS NULL) maupun produk toko orang lain pada Auto-DM
        if (idx === 0 && seg.autoDmKeyword && (!prod.store_id || prodStoreOwner !== userId)) {
          const { recordSecurityEvent } = await import("./security-event.server");
          await recordSecurityEvent({
            eventType: "teras_cross_store_autodm_blocked",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: userId,
            endpoint: "serverFn:social:create_thread",
            actionName: "social.post.create",
            statusCode: 403,
            reasonCode: "CROSS_STORE_AUTODM_ATTACH",
            sourceSystem: "server_fn",
            metadata: { attachedProductId: prod.id, targetStoreId: prod.store_id },
          });
          return {
            ok: false as const,
            error: "Auto-DM hanya dapat ditautkan ke produk milik toko Anda sendiri.",
          };
        }
        validProductId = prod.id;
        validStoreId = prod.store_id ?? null;
      } else if (seg.attachedServiceId) {
        const { data: svc } = await supabaseAdmin
          .from("marketplace_services")
          .select("id, store_id, stores(owner_id, status)")
          .eq("id", seg.attachedServiceId)
          .eq("status", "approved")
          .maybeSingle();
        if (!svc || (svc.store_id && (svc.stores as { status?: string } | null)?.status !== "active")) {
          return { ok: false as const, error: "Jasa yang dilampirkan belum tayang." };
        }
        const svcStoreOwner = (svc.stores as { owner_id?: string } | null)?.owner_id ?? null;
        if (idx === 0 && seg.autoDmKeyword && (!svc.store_id || svcStoreOwner !== userId)) {
          const { recordSecurityEvent } = await import("./security-event.server");
          await recordSecurityEvent({
            eventType: "teras_cross_store_autodm_blocked",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: userId,
            endpoint: "serverFn:social:create_thread",
            actionName: "social.post.create",
            statusCode: 403,
            reasonCode: "CROSS_STORE_AUTODM_ATTACH",
            sourceSystem: "server_fn",
            metadata: { attachedServiceId: svc.id, targetStoreId: svc.store_id },
          });
          return {
            ok: false as const,
            error: "Auto-DM hanya dapat ditautkan ke jasa milik toko Anda sendiri.",
          };
        }
        validServiceId = svc.id;
        validStoreId = svc.store_id ?? null;
      }

      // SEC-014: Validasi kepemilikan & format UUID ketat pada media[], videoPosterUrl, videoUrl, dan beforeAfter
      const segImgUrls: string[] = [];
      for (const m of seg.media) {
        if (!isOwnedSocialImageUrl(m.url, userId)) {
          return { ok: false as const, error: "Salah satu URL gambar tidak dimiliki oleh akun Anda." };
        }
        segImgUrls.push(m.url);
      }
      if (seg.interactive?.beforeAfter) {
        if (
          !isOwnedSocialImageUrl(seg.interactive.beforeAfter.beforeUrl, userId) ||
          !isOwnedSocialImageUrl(seg.interactive.beforeAfter.afterUrl, userId)
        ) {
          return {
            ok: false as const,
            error: "Gambar Sebelum/Sesudah harus berasal dari unggahan milik akun Anda.",
          };
        }
        segImgUrls.push(seg.interactive.beforeAfter.beforeUrl, seg.interactive.beforeAfter.afterUrl);
      }
      if (seg.videoPosterUrl) segImgUrls.push(seg.videoPosterUrl);
      if (segImgUrls.length > 0) {
        // Cegah reuse gambar yang pernah dipakai pada kiriman termoderasi/dihapus
        const { data: moderatedPosts } = await supabaseAdmin
          .from("social_posts")
          .select("media, video_poster_url, interactive_payload")
          .eq("author_id", userId)
          .not("moderated_at", "is", null)
          .limit(50);
        const bannedUrls = new Set<string>();
        for (const mp of (moderatedPosts ?? []) as any[]) {
          if (Array.isArray(mp.media)) {
            for (const item of mp.media) if (typeof item?.url === "string") bannedUrls.add(item.url);
          }
          if (typeof mp.video_poster_url === "string") bannedUrls.add(mp.video_poster_url);
          if (typeof mp.interactive_payload?.beforeAfter?.beforeUrl === "string") {
            bannedUrls.add(mp.interactive_payload.beforeAfter.beforeUrl);
          }
          if (typeof mp.interactive_payload?.beforeAfter?.afterUrl === "string") {
            bannedUrls.add(mp.interactive_payload.beforeAfter.afterUrl);
          }
        }
        if (segImgUrls.some((u) => bannedUrls.has(u))) {
          return {
            ok: false as const,
            error: "Gambar ini telah diturunkan oleh moderasi dan tidak dapat diunggah ulang.",
          };
        }
      }
      if (seg.interactive?.photoHotspots?.length) {
        if (seg.media.length === 0) {
          return {
            ok: false as const,
            error: "Tambahkan minimal 1 foto untuk memasang titik produk (Photo Hotspot).",
          };
        }
        const hsProdIds = seg.interactive.photoHotspots
          .filter((h) => h.itemKind === "product")
          .map((h) => h.itemId);
        const hsSvcIds = seg.interactive.photoHotspots
          .filter((h) => h.itemKind === "service")
          .map((h) => h.itemId);
        const [hsProdRes, hsSvcRes] = await Promise.all([
          hsProdIds.length
            ? supabaseAdmin
                .from("digital_products")
                .select("id, store_id, stores(status)")
                .in("id", hsProdIds)
                .eq("status", "published")
                .eq("moderation_status", "approved")
                .is("deleted_at", null)
            : Promise.resolve({ data: [] }),
          hsSvcIds.length
            ? supabaseAdmin
                .from("marketplace_services")
                .select("id, store_id, stores(status)")
                .in("id", hsSvcIds)
                .eq("status", "approved")
            : Promise.resolve({ data: [] }),
        ]);
        const validProdSet = new Set(
          ((hsProdRes.data ?? []) as any[])
            .filter((x) => !x.store_id || x.stores?.status === "active")
            .map((x) => String(x.id)),
        );
        const validSvcSet = new Set(
          ((hsSvcRes.data ?? []) as any[])
            .filter((x) => !x.store_id || x.stores?.status === "active")
            .map((x) => String(x.id)),
        );
        const allValid = seg.interactive.photoHotspots.every((h) =>
          h.itemKind === "product" ? validProdSet.has(h.itemId) : validSvcSet.has(h.itemId),
        );
        if (!allValid) {
          return {
            ok: false as const,
            error: "Salah satu produk atau jasa pada titik foto sudah tidak aktif.",
          };
        }
      }
      let safeVideoPosterUrl: string | null = null;
      if (seg.videoPosterUrl) {
        if (!isOwnedSocialImageUrl(seg.videoPosterUrl, userId)) {
          return { ok: false as const, error: "Poster video tidak valid atau bukan milik Anda." };
        }
        safeVideoPosterUrl = seg.videoPosterUrl;
      }

      let safeVideoUrl: string | null = null;
      if (seg.videoUrl) {
        if (!isOwnedSocialReelUrl(seg.videoUrl, userId)) {
          return { ok: false as const, error: "URL video Klip tidak valid atau bukan milik Anda." };
        }
        // SEC-013: Cegah revival video yang pernah di-publish/di-takedown (1-to-1 binding)
        const { data: priorVideoPost } = await supabaseAdmin
          .from("social_posts")
          .select("id")
          .eq("video_url", seg.videoUrl)
          .limit(1)
          .maybeSingle();
        if (priorVideoPost) {
          return {
            ok: false as const,
            error: "Video ini sudah pernah diterbitkan atau tidak lagi tersedia. Unggah video baru.",
          };
        }
        // SEC-011: Verifikasi magic bytes MP4/WebM di sisi server (64 byte pertama)
        const storagePath = seg.videoUrl.slice("/api/public/social-reel/".length);
        const videoExt = storagePath.split(".").pop()?.toLowerCase() ?? "mp4";
        const validMagic = await verifyReelMagicBytes(supabaseAdmin, storagePath, videoExt);
        if (!validMagic) {
          return {
            ok: false as const,
            error: "Isi berkas video tidak valid (harus MP4 atau WebM asli).",
          };
        }
        safeVideoUrl = seg.videoUrl;
      }

      const hashtags = extractHashtags(seg.body);
      const hasFreebie = Boolean(idx === 0 && seg.freebieUrl && seg.freebieTitle);
      const sanitizedInteractive: ThreadInteractivePayload | null =
        idx === 0 ? parseInteractivePayload(seg.interactive) : null;
      const v2Payload: Record<string, unknown> = {
        author_id: userId,
        parent_id: currentParentId,
        root_id: rootId,
        repost_of_id: idx === 0 ? validQuoteId : null,
        is_repost_only: false,
        post_kind: safeVideoUrl ? "reel" : seg.postKind,
        video_url: safeVideoUrl,
        video_poster_url: safeVideoPosterUrl,
        video_duration_sec: safeVideoUrl ? (seg.videoDurationSec ?? null) : null,
        auto_dm_keyword: idx === 0 && seg.autoDmKeyword ? seg.autoDmKeyword.trim() : null,
        auto_dm_message:
          idx === 0 && seg.autoDmKeyword && seg.autoDmMessage ? seg.autoDmMessage.trim() : null,
        poll_options: idx === 0 && seg.pollOptions?.length ? seg.pollOptions : null,
        poll_expires_at:
          idx === 0 && seg.pollOptions?.length
            ? new Date(Date.now() + (seg.pollDurationHours ?? 24) * 3_600_000).toISOString()
            : null,
        has_freebie: hasFreebie,
        interactive_payload: sanitizedInteractive,
        body: seg.body,
        media: seg.media,
        hashtags,
        attached_product_id: validProductId,
        attached_service_id: validServiceId,
        attached_store_id: validStoreId,
        reply_policy: data.replyPolicy,
      };

      // P0 #1: Write via service_role after server-side auth, rate-limit, and reply_policy checks
      // (direct authenticated INSERT/UPDATE on social_posts is revoked to prevent counter spoofing).
      let insRes = await supabaseAdmin
        .from("social_posts")
        .insert(v2Payload)
        .select(POST_SELECT_V2)
        .single();

      // Backwards-compatible fallback if v2 columns aren't migrated yet
      if (insRes.error && isMissingV2ColumnError(insRes.error)) {
        const v1Payload = {
          author_id: userId,
          parent_id: currentParentId,
          root_id: rootId,
          repost_of_id: idx === 0 ? validQuoteId : null,
          is_repost_only: false,
          body: seg.body,
          media: seg.media,
          hashtags,
          attached_product_id: validProductId,
          attached_service_id: validServiceId,
          attached_store_id: validStoreId,
          reply_policy: data.replyPolicy,
        };
        insRes = await supabaseAdmin
          .from("social_posts")
          .insert(v1Payload)
          .select(POST_SELECT_V1)
          .single();
      }

      if (insRes.error || !insRes.data) {
        return { ok: false as const, error: "Gagal menerbitkan utas. Coba lagi." };
      }

      // P0 #2: Persist freebie URL in isolated service_role-only table
      if (hasFreebie && seg.freebieTitle && seg.freebieUrl) {
        await supabaseAdmin.from("social_post_freebies").upsert(
          {
            post_id: insRes.data.id,
            title: seg.freebieTitle.trim(),
            url: seg.freebieUrl.trim(),
            requires_follow: seg.freebieRequiresFollow ?? true,
          },
          { onConflict: "post_id" },
        );
      }

      createdRows.push(insRes.data);
      if (!rootId) rootId = insRes.data.id;
      currentParentId = insRes.data.id;
    }

    // Trigger Auto-DM into Chat if reply matched parent's keyword!
    let autoDmTriggered: { inquiryId: string; keyword: string; storeName: string } | null = null;
    if (parentPostRow && data.segments[0]?.body) {
      autoDmTriggered = await triggerAutoDmIfMatched({
        replierId: userId,
        replyBody: data.segments[0].body,
        parentPost: parentPostRow,
      });
    }

    if (notifyAuthorId && createdRows[0]) {
      try {
        const actorName = ensured.profile?.display_name || `@${ensured.profile?.handle || "pengguna"}`;
        const actionKind = data.parentId ? "reply" : "quote";
        const bodyText = String(data.segments[0]?.body || "").trim();
        await supabaseAdmin.from("notifications").insert({
          recipient_id: notifyAuthorId,
          type: data.parentId ? "social.reply" : "social.quote",
          title: data.parentId ? `${actorName} membalas utas Anda` : `${actorName} mengutip utas Anda`,
          message: (bodyText || "Lihat kiriman terbaru di Teras Ebrystore.").slice(0, 140),
          related_type: "social_post",
          related_id: createdRows[0].id,
          metadata: {
            actor_id: userId,
            actor_handle: ensured.profile?.handle ?? null,
            actor_name: actorName,
            actor_avatar: ensured.profile?.avatar_url ?? null,
            actor_verified_tier: ensured.profile?.verification_tier ?? null,
            post_id: createdRows[0].id,
            post_excerpt: bodyText.slice(0, 140) || null,
            action: actionKind,
          },
        });
      } catch {
        /* notifikasi opsional */
      }
    }

    // Kirim notifikasi @mention (maksimal 5 akun unik per kiriman, abaikan diri sendiri & penulis parent)
    if (createdRows[0] && data.segments[0]?.body) {
      try {
        const rawHandles = Array.from(
          new Set(
            (String(data.segments[0].body).match(/@([a-zA-Z0-9_]{3,30})/g) ?? [])
              .map((h) => h.slice(1).toLowerCase())
              .filter((h) => h !== (ensured.profile?.handle ?? "").toLowerCase()),
          ),
        ).slice(0, 5);
        if (rawHandles.length > 0) {
          const { data: mentionedProfiles } = await supabaseAdmin
            .from("social_profiles")
            .select("user_id, handle")
            .in("handle", rawHandles);
          const actorName = ensured.profile?.display_name || `@${ensured.profile?.handle || "pengguna"}`;
          const excerpt = String(data.segments[0].body).trim().slice(0, 140);
          const mentionRows = ((mentionedProfiles ?? []) as Array<{ user_id: string; handle: string }>)
            .filter((mp) => mp.user_id && mp.user_id !== userId && mp.user_id !== notifyAuthorId)
            .map((mp) => ({
              recipient_id: mp.user_id,
              type: "social.mention",
              title: `${actorName} menyebut Anda di Teras`,
              message: excerpt,
              related_type: "social_post",
              related_id: createdRows[0].id,
              dedupe_key: `social.mention:${createdRows[0].id}:${mp.user_id}`,
              metadata: {
                actor_id: userId,
                actor_handle: ensured.profile?.handle ?? null,
                actor_name: actorName,
                actor_avatar: ensured.profile?.avatar_url ?? null,
                actor_verified_tier: ensured.profile?.verification_tier ?? null,
                post_id: createdRows[0].id,
                post_excerpt: excerpt,
                action: "mention",
              },
            }));
          if (mentionRows.length > 0) {
            await supabaseAdmin.from("notifications").insert(mentionRows);
          }
        }
      } catch {
        /* notifikasi mention opsional */
      }
    }

    const hydrated = await hydrateThreadPosts(createdRows, userId, {
      includeReplyPreviews: false,
      parentProductId: parentPostRow?.attached_product_id ?? null,
    });
    return {
      ok: true as const,
      posts: hydrated,
      firstPost: hydrated[0] ?? null,
      autoDmTriggered,
    };
  });

/** Direct signed upload URL for short vertical Reel videos (MP4/WebM up to 30 MB). */
export const prepareReelUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        mimeType: z.string().max(80),
        sizeBytes: z.number().int().min(1).max(REEL_MAX_BYTES),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.upload");
    if (limited) return { ok: false as const, error: limited.error };

    const normalizedMime = data.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    const ext = REEL_MIME_EXT[normalizedMime];
    if (!ext) {
      return { ok: false as const, error: "Format video Klip harus MP4 atau WebM." };
    }

    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const uploadGuard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "reel_upload",
    });
    if (!uploadGuard.ok) {
      return { ok: false as const, error: uploadGuard.error };
    }

    const { data: signed, error } = await supabaseAdmin.storage
      .from("social-reels")
      .createSignedUploadUrl(path);
    if (error || !signed?.token) {
      return {
        ok: false as const,
        error: "Unggahan video Klip belum tersedia. Coba lagi beberapa saat lagi.",
      };
    }

    return {
      ok: true as const,
      bucket: "social-reels" as const,
      path,
      token: String(signed.token),
      mimeType: normalizedMime,
      publicUrl: `/api/public/social-reel/${path}`,
    };
  });

/** Upload a validated thread image (magic-byte + sharp decode via persistCatalogImage). */
export const uploadThreadImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ base64: z.string().min(32).max(5_000_000) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.upload");
    if (limited) return { ok: false as const, error: limited.error };

    // SEC-07: Terapkan write guard sosial pada unggah gambar Teras
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "post" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { persistCatalogImage } = await import("./banner-upload.server");
    const result = await persistCatalogImage(data.base64, `social/${userId}`);
    if (!result.ok) return { ok: false as const, error: result.error };
    return { ok: true as const, url: result.url };
  });

/** Atomic Poll vote via DB RPC. */
export const voteThreadPoll = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        postId: z.string().uuid(),
        optionIndex: z.number().int().min(0).max(3),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };
    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "vote_social_poll_for_user",
      "vote_social_poll",
      { _actor_id: userId, _post_id: data.postId, _option_index: data.optionIndex },
      { _post_id: data.postId, _option_index: data.optionIndex },
    );
    if (error) {
      const msg = String(error.message ?? "");
      if (msg.includes("POLL_EXPIRED")) {
        return { ok: false as const, error: "Polling ini sudah berakhir." };
      }
      return { ok: false as const, error: "Suara polling gagal disimpan." };
    }
    return {
      ok: true as const,
      viewerOption: Number(res?.viewer_option ?? data.optionIndex),
      counts: (res?.counts ?? []) as Array<{ index: number; votes: number }>,
      totalVotes: Number(res?.total_votes ?? 0),
    };
  });

/** Rate-limited Reels view counter (global per-IP cap + 1x/10m dedup per viewer/IP+post). */
export const recordReelView = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data }) => {
    try {
      const viewerId = await getOptionalViewerId();
      const ip = viewerId ? null : await getPublicRequestClientIp();
      if (ip) {
        const ipCap = await enforceRateLimit(`reel-view-ip:${ip}`, "social.reel_view_ip");
        if (ipCap) return { ok: false as const, viewsCount: 0 };
      }
      const subject = viewerId
        ? `reel-view:${viewerId}:${data.postId}`
        : `reel-view:ip:${ip}:${data.postId}`;
      const limited = await enforceRateLimit(subject, "social.reel_view");
      if (limited) return { ok: false as const, viewsCount: 0 };
      const supabaseAdmin = await getAdminDb();
      const { data: views } = await supabaseAdmin.rpc("increment_social_post_view", {
        _post_id: data.postId,
      });
      return { ok: true as const, viewsCount: Number(views ?? 0) };
    } catch {
      return { ok: false as const, viewsCount: 0 };
    }
  });

/**
 * Helper transisi zero-downtime untuk 6 RPC tulis Teras:
 * memanggil versi `service_role`-only (`*_for_user`) via `supabaseAdmin`,
 * dan hanya jatuh kembali ke RPC lama bila migrasi SQL belum diterapkan (`PGRST202`).
 */
async function callHardenedSocialRpc(
  supabaseAdmin: any,
  userSupabase: any,
  serverFnName: string,
  legacyFnName: string,
  serverArgs: Record<string, unknown>,
  legacyArgs: Record<string, unknown>,
) {
  const res = await supabaseAdmin.rpc(serverFnName, serverArgs);
  if (res.error && String(res.error.code ?? "") === "PGRST202") {
    return userSupabase.rpc(legacyFnName, legacyArgs);
  }
  return res;
}

export const toggleThreadLike = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };
    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "toggle_social_post_like_for_user",
      "toggle_social_post_like",
      { _actor_id: userId, _post_id: data.postId },
      { _post_id: data.postId },
    );
    if (error) return { ok: false as const, error: "Gagal memperbarui suka." };
    const liked = Boolean(res?.liked);
    if (liked) {
      try {
        const [{ data: post }, { data: actorProf }] = await Promise.all([
          supabaseAdmin
            .from("social_posts")
            .select("id, author_id, body")
            .eq("id", data.postId)
            .is("deleted_at", null)
            .maybeSingle(),
          supabaseAdmin
            .from("social_profiles")
            .select("handle, display_name, avatar_url, verification_tier")
            .eq("user_id", userId)
            .maybeSingle(),
        ]);
        if (post && post.author_id && post.author_id !== userId) {
          const dedupeKey = `social.like:${data.postId}:${userId}`;
          const { data: existing } = await supabaseAdmin
            .from("notifications")
            .select("id")
            .eq("recipient_id", post.author_id)
            .eq("dedupe_key", dedupeKey)
            .maybeSingle();
          if (!existing) {
            const actorName =
              actorProf?.display_name || (actorProf?.handle ? `@${actorProf.handle}` : "Pengguna Teras");
            const excerpt = String(post.body ?? "").trim().slice(0, 120);
            await supabaseAdmin.from("notifications").insert({
              recipient_id: post.author_id,
              type: "social.like",
              title: `${actorName} menyukai utas Anda`,
              message: excerpt || "Kiriman Anda mendapat tanda suka baru di Teras.",
              related_type: "social_post",
              related_id: data.postId,
              dedupe_key: dedupeKey,
              metadata: {
                actor_id: userId,
                actor_handle: actorProf?.handle ?? null,
                actor_name: actorName,
                actor_avatar: actorProf?.avatar_url ?? null,
                actor_verified_tier: actorProf?.verification_tier ?? null,
                post_id: data.postId,
                post_excerpt: excerpt || null,
                action: "like",
              },
            });
          }
        }
      } catch {
        /* notifikasi opsional */
      }
    }
    return {
      ok: true as const,
      liked,
      likesCount: Number(res?.likes_count ?? 0),
    };
  });

export const toggleThreadRepost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };
    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "toggle_social_post_repost_for_user",
      "toggle_social_post_repost",
      { _actor_id: userId, _post_id: data.postId },
      { _post_id: data.postId },
    );
    if (error) return { ok: false as const, error: "Gagal memposting ulang utas." };
    const reposted = Boolean(res?.reposted);
    if (reposted) {
      try {
        const [{ data: post }, { data: actorProf }] = await Promise.all([
          supabaseAdmin
            .from("social_posts")
            .select("id, author_id, body")
            .eq("id", data.postId)
            .is("deleted_at", null)
            .maybeSingle(),
          supabaseAdmin
            .from("social_profiles")
            .select("handle, display_name, avatar_url, verification_tier")
            .eq("user_id", userId)
            .maybeSingle(),
        ]);
        if (post && post.author_id && post.author_id !== userId) {
          const dedupeKey = `social.repost:${data.postId}:${userId}`;
          const { data: existing } = await supabaseAdmin
            .from("notifications")
            .select("id")
            .eq("recipient_id", post.author_id)
            .eq("dedupe_key", dedupeKey)
            .maybeSingle();
          if (!existing) {
            const actorName =
              actorProf?.display_name || (actorProf?.handle ? `@${actorProf.handle}` : "Pengguna Teras");
            const excerpt = String(post.body ?? "").trim().slice(0, 120);
            await supabaseAdmin.from("notifications").insert({
              recipient_id: post.author_id,
              type: "social.repost",
              title: `${actorName} memposting ulang utas Anda`,
              message: excerpt || "Kiriman Anda dibagikan ulang di Teras.",
              related_type: "social_post",
              related_id: data.postId,
              dedupe_key: dedupeKey,
              metadata: {
                actor_id: userId,
                actor_handle: actorProf?.handle ?? null,
                actor_name: actorName,
                actor_avatar: actorProf?.avatar_url ?? null,
                actor_verified_tier: actorProf?.verification_tier ?? null,
                post_id: data.postId,
                post_excerpt: excerpt || null,
                action: "repost",
              },
            });
          }
        }
      } catch {
        /* notifikasi opsional */
      }
    }
    return {
      ok: true as const,
      reposted,
      repostsCount: Number(res?.reposts_count ?? 0),
    };
  });

export const toggleThreadBookmark = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };
    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "toggle_social_post_bookmark_for_user",
      "toggle_social_post_bookmark",
      { _actor_id: userId, _post_id: data.postId },
      { _post_id: data.postId },
    );
    if (error) return { ok: false as const, error: "Gagal menyimpan utas." };
    return {
      ok: true as const,
      bookmarked: Boolean(res?.bookmarked),
      bookmarksCount: Number(res?.bookmarks_count ?? 0),
    };
  });

export const toggleUserFollow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ targetUserId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };
    await ensureMySocialProfile(userId);
    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "toggle_social_follow_for_user",
      "toggle_social_follow",
      { _actor_id: userId, _target_user_id: data.targetUserId },
      { _target_user_id: data.targetUserId },
    );
    if (error) return { ok: false as const, error: "Gagal memperbarui status ikuti." };
    const following = Boolean(res?.following);
    if (following && data.targetUserId !== userId) {
      try {
        const dedupeKey = `social.follow:${data.targetUserId}:${userId}`;
        const [{ data: existing }, { data: actorProf }] = await Promise.all([
          supabaseAdmin
            .from("notifications")
            .select("id")
            .eq("recipient_id", data.targetUserId)
            .eq("dedupe_key", dedupeKey)
            .maybeSingle(),
          supabaseAdmin
            .from("social_profiles")
            .select("handle, display_name, avatar_url, verification_tier")
            .eq("user_id", userId)
            .maybeSingle(),
        ]);
        if (!existing) {
          const actorName =
            actorProf?.display_name || (actorProf?.handle ? `@${actorProf.handle}` : "Pengguna Teras");
          await supabaseAdmin.from("notifications").insert({
            recipient_id: data.targetUserId,
            type: "social.follow",
            title: `${actorName} mulai mengikuti Anda`,
            message: actorProf?.handle
              ? `@${actorProf.handle} kini mengikuti pembaruan Anda di Teras.`
              : "Pengguna baru mengikuti profil Teras Anda.",
            related_type: "social_profile",
            related_id: userId,
            dedupe_key: dedupeKey,
            metadata: {
              actor_id: userId,
              actor_handle: actorProf?.handle ?? null,
              actor_name: actorName,
              actor_avatar: actorProf?.avatar_url ?? null,
              actor_verified_tier: actorProf?.verification_tier ?? null,
              action: "follow",
            },
          });
        }
      } catch {
        /* notifikasi opsional */
      }
    }
    return {
      ok: true as const,
      following,
      followersCount: Number(res?.followers_count ?? 0),
    };
  });

export const deleteThreadPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.profile_update");
    if (limited) return { ok: false as const, error: limited.error };
    const supabaseAdmin = await getAdminDb();
    const { data: existing } = await supabaseAdmin
      .from("social_posts")
      .select("id, media, video_poster_url, interactive_payload")
      .eq("id", data.postId)
      .eq("author_id", userId)
      .is("deleted_at", null)
      .maybeSingle();

    const { error } = await supabaseAdmin
      .from("social_posts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", data.postId)
      .eq("author_id", userId)
      .is("deleted_at", null);
    if (error) return { ok: false as const, error: "Utas gagal dihapus." };

    // Bersihkan berkas gambar thread pada bucket catalog-images/social/<userId>/* saat pengguna menghapus kiriman
    if (existing) {
      const IMG_PREFIX = "/api/public/catalog-image/";
      const candidates: string[] = [];
      if (Array.isArray(existing.media)) {
        for (const m of existing.media as Array<{ url?: string }>) {
          if (typeof m?.url === "string") candidates.push(m.url);
        }
      }
      if (typeof existing.video_poster_url === "string") candidates.push(existing.video_poster_url);
      const ba = (existing.interactive_payload as any)?.beforeAfter;
      if (typeof ba?.beforeUrl === "string") candidates.push(ba.beforeUrl);
      if (typeof ba?.afterUrl === "string") candidates.push(ba.afterUrl);

      const relPaths = Array.from(
        new Set(
          candidates
            .filter((u) => isOwnedSocialImageUrl(u, userId) && u.startsWith(`${IMG_PREFIX}social/`))
            .map((u) => u.slice(IMG_PREFIX.length)),
        ),
      );
      if (relPaths.length > 0) {
        try {
          await supabaseAdmin.storage.from("catalog-images").remove(relPaths);
        } catch {
          // Pembersihan storage bersifat non-blocking
        }
      }
    }

    return { ok: true as const };
  });

export const reportThreadPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        postId: z.string().uuid(),
        reason: z.enum(["spam", "scam", "harassment", "inappropriate", "other"]),
        details: z.string().trim().max(400).default(""),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.report");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    // SEC-023: Pastikan target post ada & aktif (deleted_at IS NULL)
    const { data: targetPost } = await supabaseAdmin
      .from("social_posts")
      .select("id")
      .eq("id", data.postId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!targetPost) {
      return { ok: false as const, error: "Kiriman sudah tidak tersedia." };
    }

    // SEC-023: Tulis laporan via supabaseAdmin agar priority=3 ('scam'/'harassment') terjaga
    // dan pelaporan ulang tidak error 42501 serta tidak menimpa tiket yang sudah diputuskan.
    const priority = computeReportPriority(data.reason);
    const { data: existingRep } = await supabaseAdmin
      .from("social_post_reports")
      .select("id, status")
      .eq("post_id", data.postId)
      .eq("reporter_id", userId)
      .maybeSingle();

    if (existingRep) {
      if (existingRep.status !== "open") {
        return { ok: true as const };
      }
      const { error: updErr } = await supabaseAdmin
        .from("social_post_reports")
        .update({ reason: data.reason, details: data.details, priority })
        .eq("id", existingRep.id);
      if (updErr) return { ok: false as const, error: "Laporan gagal diperbarui." };
      return { ok: true as const };
    }

    let { error } = await supabaseAdmin.from("social_post_reports").insert({
      post_id: data.postId,
      reporter_id: userId,
      reason: data.reason,
      details: data.details,
      status: "open",
      priority,
    });
    if (error && isMissingV2ColumnError(error)) {
      const retry = await supabaseAdmin.from("social_post_reports").insert({
        post_id: data.postId,
        reporter_id: userId,
        reason: data.reason,
        details: data.details,
      });
      error = retry.error;
    }
    if (error) return { ok: false as const, error: "Laporan gagal dikirim." };
    return { ok: true as const };
  });

/** Load caller's Blue-Check verification status, eligibility snapshot, and latest request. */
export const getMySocialVerificationState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    const supabaseAdmin = await getAdminDb();
    const { getActiveUserSanctions, loadSocialGovernanceFlags } = await import(
      "./social-governance.server"
    );

    await ensureMySocialProfile(userId);

    const [flags, sanctions, profileRes, postsCountRes, storeRes, reqRes] = await Promise.all([
      loadSocialGovernanceFlags(supabaseAdmin),
      getActiveUserSanctions(supabaseAdmin, userId),
      (async () => {
        const res = await supabaseAdmin
          .from("social_profiles")
          .select(
            "handle, display_name, followers_count, verification_tier, verification_label, verified_at, verification_expires_at, verification_lock_handle, verification_review_required, custom_badges",
          )
          .eq("user_id", userId)
          .maybeSingle();
        if (res.error && isMissingV2ColumnError(res.error)) {
          return { data: null, migrationPending: true };
        }
        return { data: res.data, migrationPending: false };
      })(),
      supabaseAdmin
        .from("social_posts")
        .select("id", { count: "exact", head: true })
        .eq("author_id", userId)
        .is("deleted_at", null)
        .is("parent_id", null),
      supabaseAdmin
        .from("stores")
        .select("id, name, slug")
        .eq("owner_id", userId)
        .eq("status", "active")
        .maybeSingle(),
      (async () => {
        const res = await supabaseAdmin
          .from("social_verification_requests")
          .select(
            "id, requested_tier, category, evidence_url, note, status, review_note, cooldown_until, created_at, reviewed_at",
          )
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (res.error) return null;
        return res.data;
      })(),
    ]);

    const prof = profileRes.data as any;
    const effectiveTier = resolveEffectiveVerificationTier(
      prof?.verification_tier,
      prof?.verification_expires_at,
    );
    const blockingSanction = sanctions.find((s) => s.sanctionType !== "warning") ?? null;

    return {
      migrationPending: profileRes.migrationPending,
      applicationsEnabled: flags.social_verification_applications_enabled,
      verificationTier: effectiveTier,
      verificationLabel: effectiveTier !== "none" ? (prof?.verification_label ?? null) : null,
      verifiedAt: effectiveTier !== "none" ? (prof?.verified_at ?? null) : null,
      verificationExpiresAt:
        effectiveTier !== "none" ? (prof?.verification_expires_at ?? null) : null,
      verificationLockHandle: Boolean(prof?.verification_lock_handle),
      verificationReviewRequired: Boolean(prof?.verification_review_required),
      customBadges: Array.isArray(prof?.custom_badges)
        ? (prof.custom_badges as SocialCustomBadge[])
        : [],
      eligibility: {
        postsCount: Number(postsCountRes.count ?? 0),
        followersCount: Number(prof?.followers_count ?? 0),
        hasActiveStore: Boolean(storeRes.data?.id),
        storeName: storeRes.data?.name ? String(storeRes.data.name) : null,
        hasBlockingSanction: Boolean(blockingSanction),
      },
      latestRequest: reqRes
        ? {
          id: String(reqRes.id),
          requestedTier: String(reqRes.requested_tier) as "verified_blue" | "official_brand",
          category: String(reqRes.category),
          evidenceUrl: String(reqRes.evidence_url),
          note: String(reqRes.note ?? ""),
          status: String(reqRes.status) as "pending" | "info_requested" | "approved" | "rejected",
          reviewNote: reqRes.review_note ? String(reqRes.review_note) : null,
          cooldownUntil: reqRes.cooldown_until ? String(reqRes.cooldown_until) : null,
          createdAt: String(reqRes.created_at),
          reviewedAt: reqRes.reviewed_at ? String(reqRes.reviewed_at) : null,
        }
        : null,
    };
  });

/** Submit a Blue-Check or Official Brand verification request for Super Admin review. */
export const submitSocialVerificationRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        requestedTier: z.enum(["verified_blue", "official_brand"]).default("verified_blue"),
        category: z.enum(["creator", "seller_brand", "educator", "public_figure"]),
        evidenceUrl: z
          .string()
          .trim()
          .min(10, "Tautan bukti minimal 10 karakter.")
          .max(500)
          .refine((u) => isStrictPublicHttpsUrl(u), "Tautan bukti harus berupa URL https:// publik yang valid."),
        note: z.string().trim().min(10, "Ceritakan singkat identitas/karya Anda (min. 10 karakter).").max(500),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.verify_request");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    await ensureMySocialProfile(userId);

    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "verify_request",
      texts: [data.note],
      freebieUrls: [data.evidenceUrl],
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    if (data.requestedTier === "official_brand") {
      const { data: st } = await supabaseAdmin
        .from("stores")
        .select("id")
        .eq("owner_id", userId)
        .eq("status", "active")
        .maybeSingle();
      if (!st?.id) {
        return {
          ok: false as const,
          error: "Centang Emas Brand Resmi hanya dapat diajukan oleh akun dengan Toko aktif.",
        };
      }
    }

    const { data: latest, error: latestErr } = await supabaseAdmin
      .from("social_verification_requests")
      .select("id, status, cooldown_until")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestErr) {
      if (isSocialTableMissingError(latestErr)) {
        return {
          ok: false as const,
          error: "Sistem pengajuan verifikasi sedang dalam persiapan. Coba lagi nanti.",
        };
      }
      return { ok: false as const, error: "Gagal memeriksa status pengajuan sebelumnya." };
    }

    if (latest && (latest.status === "pending" || latest.status === "info_requested")) {
      return {
        ok: false as const,
        error: "Anda masih memiliki pengajuan verifikasi yang sedang ditinjau Super Admin.",
      };
    }

    if (latest?.cooldown_until && Date.parse(String(latest.cooldown_until)) > Date.now()) {
      const until = new Date(String(latest.cooldown_until)).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      return {
        ok: false as const,
        error: `Anda dapat mengajukan verifikasi kembali setelah ${until}.`,
      };
    }

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("social_verification_requests")
      .insert({
        user_id: userId,
        requested_tier: data.requestedTier,
        category: data.category,
        evidence_url: data.evidenceUrl,
        note: data.note,
        status: "pending",
      })
      .select("id, status, created_at")
      .single();

    if (insErr || !inserted) {
      if (insErr?.code === "23505") {
        return {
          ok: false as const,
          error: "Pengajuan verifikasi Anda sudah tercatat dan sedang dalam antrean.",
        };
      }
      return { ok: false as const, error: "Pengajuan verifikasi gagal dikirim. Coba lagi." };
    }

    return { ok: true as const, requestId: String(inserted.id) };
  });

// ============================================================================
// Teras Notes 24 Jam & Multi-Emoji Reaction Wheel Server Functions
// ============================================================================

const NOTE_MOOD_ENUM = z.enum(["promo", "open_slot", "fast_respon", "kerja", "santai", "tanya"]);
const REACTION_KEY_ENUM = z.enum(["fire", "clap", "bulb", "wow", "curious"]);

/** List active 24h Teras Notes (prioritizing viewer's own note + followed creators). */
export const listActiveTerasNotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    try {
      const supabaseAdmin = await getAdminDb();
      const nowIso = new Date().toISOString();

      const [{ data: noteRows, error }, { data: followRows }] = await Promise.all([
        supabaseAdmin
          .from("social_notes")
          .select("user_id, body, mood, created_at, expires_at")
          .gt("expires_at", nowIso)
          .order("created_at", { ascending: false })
          .limit(36),
        supabaseAdmin.from("social_follows").select("following_id").eq("follower_id", userId),
      ]);

      if (error) {
        return { myNote: null as TerasNoteItem | null, notes: [] as TerasNoteItem[] };
      }

      const rows = (noteRows ?? []) as Array<{
        user_id: string;
        body: string;
        mood: TerasNoteMood | null;
        created_at: string;
        expires_at: string;
      }>;
      if (!rows.length) {
        return { myNote: null as TerasNoteItem | null, notes: [] as TerasNoteItem[] };
      }

      const followingSet = new Set<string>(
        (followRows ?? []).map((r: any) => String(r.following_id ?? "")),
      );
      const authorIds = Array.from(new Set(rows.map((r) => r.user_id)));
      const authorMap = await hydrateAuthors(authorIds, userId);

      const items: TerasNoteItem[] = [];
      let myNote: TerasNoteItem | null = null;

      for (const row of rows) {
        const author = authorMap.get(row.user_id);
        if (!author) continue;
        const item: TerasNoteItem = {
          userId: row.user_id,
          body: String(row.body ?? "").trim(),
          mood: row.mood ?? null,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          author,
        };
        if (row.user_id === userId) {
          myNote = item;
        } else {
          items.push(item);
        }
      }

      // Prioritize followed creators/stores first while keeping recency order
      items.sort((a, b) => {
        const aFol = followingSet.has(a.userId) ? 1 : 0;
        const bFol = followingSet.has(b.userId) ? 1 : 0;
        if (aFol !== bFol) return bFol - aFol;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });

      return { myNote, notes: items.slice(0, 24) };
    } catch {
      return { myNote: null as TerasNoteItem | null, notes: [] as TerasNoteItem[] };
    }
  });

/** Create or update the authenticated user's active 24h Teras Note. */
export const saveMyTerasNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        body: z.string().trim().min(1, "Isi catatan minimal 1 karakter.").max(TERAS_NOTE_MAX_CHARS),
        mood: NOTE_MOOD_ENUM.nullable().optional(),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.note");
    if (limited) return { ok: false as const, error: limited.error };

    const ensured = await ensureMySocialProfile(userId);
    if (ensured.setupRequired) {
      return { ok: false as const, error: "Layanan Teras sedang disiapkan. Coba lagi sebentar." };
    }

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "post",
      texts: [data.body],
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 3_600_000).toISOString();
    const { data: saved, error } = await supabaseAdmin
      .from("social_notes")
      .upsert(
        {
          user_id: userId,
          body: data.body,
          mood: data.mood ?? null,
          created_at: now.toISOString(),
          expires_at: expiresAt,
        },
        { onConflict: "user_id" },
      )
      .select("user_id, body, mood, created_at, expires_at")
      .single();

    if (error || !saved) {
      return { ok: false as const, error: "Catatan Teras gagal disimpan. Coba lagi." };
    }

    const authorMap = await hydrateAuthors([userId], userId);
    const author = authorMap.get(userId);
    const note: TerasNoteItem | null = author
      ? {
        userId: saved.user_id,
        body: saved.body,
        mood: (saved.mood as TerasNoteMood | null) ?? null,
        createdAt: saved.created_at,
        expiresAt: saved.expires_at,
        author,
      }
      : null;

    return { ok: true as const, note };
  });

/** Remove the authenticated user's active Teras Note immediately. */
export const deleteMyTerasNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.note");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { error } = await supabaseAdmin.from("social_notes").delete().eq("user_id", userId);
    if (error) return { ok: false as const, error: "Gagal menghapus catatan Teras." };
    return { ok: true as const };
  });

/** Atomically toggle or switch a multi-emoji reaction on a Teras post. */
export const toggleThreadReaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        postId: z.string().uuid(),
        reaction: REACTION_KEY_ENUM,
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.toggle");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: res, error } = await callHardenedSocialRpc(
      supabaseAdmin,
      supabase,
      "toggle_social_post_reaction_for_user",
      "toggle_social_post_reaction",
      { _actor_id: userId, _post_id: data.postId, _reaction: data.reaction },
      { _post_id: data.postId, _reaction: data.reaction },
    );
    if (error || !res) {
      return { ok: false as const, error: "Gagal mengirim reaksi pada kiriman." };
    }

    const rawCounts = (res.counts ?? {}) as Record<string, unknown>;
    const counts: Partial<Record<ThreadReactionKey, number>> = {};
    for (const [k, v] of Object.entries(rawCounts)) {
      const n = Number(v);
      if (THREAD_REACTION_KEY_SET.has(k) && Number.isFinite(n) && n > 0) {
        counts[k as ThreadReactionKey] = n;
      }
    }
    const viewerReaction =
      typeof res.viewer_reaction === "string" && THREAD_REACTION_KEY_SET.has(res.viewer_reaction)
        ? (res.viewer_reaction as ThreadReactionKey)
        : null;
    const reactions: ThreadReactionSummary = {
      counts,
      total: Number(res.total ?? 0),
      viewerReaction,
    };

    return { ok: true as const, reactions };
  });

// ============================================================================
// Paket 3 & 4: Traktir Saldo 1-Ketuk, Weekly Hype, & Starter Packs
// ============================================================================

const TIP_AMOUNT_SCHEMA = z
  .number()
  .int()
  .refine((v) => v === 2000 || v === 5000 || v === 10000 || v === 25000, {
    message: "Nominal traktir tidak valid.",
  });

/** Send an atomic, idempotent Saldo Ebrystore tip to a Teras post author (fail-closed!). */
export const sendThreadTip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        postId: z.string().uuid(),
        amount: TIP_AMOUNT_SCHEMA,
        note: z.string().trim().max(100).optional(),
        idempotencyKey: z.string().trim().min(8).max(120),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    // Fail-closed financial rate limiter
    const limited = await enforceRateLimit(userId, "social.tip");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, {
      action: "interact",
      texts: data.note ? [data.note] : [],
    });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: res, error } = await supabaseAdmin.rpc("send_social_post_tip", {
      _sender_id: userId,
      _post_id: data.postId,
      _amount: data.amount,
      _note: data.note?.trim() || null,
      _idempotency_key: `${userId}:${data.idempotencyKey}`,
    });

    if (error || !res) {
      const msg = String(error?.message ?? "");
      if (msg.includes("INSUFFICIENT_BALANCE")) {
        return {
          ok: false as const,
          error: "Saldo Ebrystore Anda belum mencukupi. Top up saldo terlebih dahulu.",
        };
      }
      if (msg.includes("SELF_TIP_FORBIDDEN")) {
        return {
          ok: false as const,
          error: "Anda tidak dapat mentraktir kiriman Anda sendiri.",
        };
      }
      if (msg.includes("POST_NOT_FOUND")) {
        return { ok: false as const, error: "Kiriman sudah tidak tersedia." };
      }
      return { ok: false as const, error: "Traktir saldo belum berhasil diproses. Coba lagi." };
    }

    const recipientId = String(res.recipient_id ?? "");
    const duplicate = Boolean(res.duplicate);
    if (!duplicate && recipientId && recipientId !== userId) {
      try {
        const { data: actorProf } = await supabaseAdmin
          .from("social_profiles")
          .select("handle, display_name, avatar_url, verification_tier")
          .eq("user_id", userId)
          .maybeSingle();
        const actorName =
          actorProf?.display_name || (actorProf?.handle ? `@${actorProf.handle}` : "Pengguna Teras");
        const formatted = `Rp ${Number(res.amount ?? data.amount).toLocaleString("id-ID")}`;
        await supabaseAdmin.from("notifications").insert({
          recipient_id: recipientId,
          type: "social.like",
          title: `${actorName} mentraktir ${formatted}`,
          message: data.note?.trim()
            ? `Saldo ${formatted} masuk ke Saldo Ebrystore Anda: "${data.note.trim()}"`
            : `Apresiasi ${formatted} untuk kiriman Teras Anda langsung masuk ke Saldo Ebrystore.`,
          related_type: "social_post",
          related_id: data.postId,
          dedupe_key: `social.tip:${String(res.tip_id)}`,
          metadata: {
            actor_id: userId,
            actor_handle: actorProf?.handle ?? null,
            actor_name: actorName,
            actor_avatar: actorProf?.avatar_url ?? null,
            actor_verified_tier: actorProf?.verification_tier ?? null,
            post_id: data.postId,
            action: "tip",
            tip_amount: Number(res.amount ?? data.amount),
          },
        });
      } catch {
        /* notifikasi opsional */
      }
    }

    return {
      ok: true as const,
      tipId: String(res.tip_id),
      amount: Number(res.amount ?? data.amount),
      senderBalance: Number(res.sender_balance ?? 0),
      duplicate,
      tips: {
        totalAmount: Number(res.post_tips_total ?? data.amount),
        count: Number(res.post_tips_count ?? 1),
        viewerTipped: true,
      } satisfies ThreadTipSummary,
    };
  });

/** Give 1 weekly Hype point to boost a rising Teras post (max 3 per user per ISO week WIB). */
export const giveThreadHype = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ postId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.hype");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    const { data: res, error } = await supabaseAdmin.rpc("give_social_post_hype", {
      _user_id: userId,
      _post_id: data.postId,
    });

    if (error || !res) {
      const msg = String(error?.message ?? "");
      if (msg.includes("WEEKLY_HYPE_LIMIT_REACHED")) {
        return {
          ok: false as const,
          error: `Kuota ${TERAS_WEEKLY_HYPE_QUOTA}x Hype Anda minggu ini sudah habis. Reset otomatis setiap Senin.`,
        };
      }
      if (msg.includes("SELF_HYPE_FORBIDDEN")) {
        return { ok: false as const, error: "Anda tidak dapat memberi Hype pada kiriman sendiri." };
      }
      if (msg.includes("POST_NOT_FOUND")) {
        return { ok: false as const, error: "Kiriman sudah tidak tersedia." };
      }
      return { ok: false as const, error: "Gagal mengirim Hype. Coba lagi." };
    }

    const alreadyHyped = Boolean(res.already_hyped);
    const authorId = String(res.author_id ?? "");
    if (!alreadyHyped && authorId && authorId !== userId) {
      try {
        const { data: actorProf } = await supabaseAdmin
          .from("social_profiles")
          .select("handle, display_name, avatar_url, verification_tier")
          .eq("user_id", userId)
          .maybeSingle();
        const actorName =
          actorProf?.display_name || (actorProf?.handle ? `@${actorProf.handle}` : "Pengguna Teras");
        await supabaseAdmin.from("notifications").insert({
          recipient_id: authorId,
          type: "social.like",
          title: `${actorName} mendorong utas Anda dengan Hype`,
          message: `Utas Anda kini mengumpulkan ${Number(res.post_hype_count ?? 1)} Hype di Teras.`,
          related_type: "social_post",
          related_id: data.postId,
          dedupe_key: `social.hype:${data.postId}:${userId}`,
          metadata: {
            actor_id: userId,
            actor_handle: actorProf?.handle ?? null,
            actor_name: actorName,
            actor_avatar: actorProf?.avatar_url ?? null,
            actor_verified_tier: actorProf?.verification_tier ?? null,
            post_id: data.postId,
            action: "hype",
          },
        });
      } catch {
        /* notifikasi opsional */
      }
    }

    return {
      ok: true as const,
      alreadyHyped,
      weeklyUsed: Number(res.weekly_used ?? 0),
      weeklyRemaining: Number(res.weekly_remaining ?? 0),
      hype: {
        count: Number(res.post_hype_count ?? 1),
        viewerHyped: true,
      } satisfies ThreadHypeSummary,
    };
  });

/** Returns the viewer's remaining weekly Hype quota + top hyped posts this week (WIB). */
export const getMyWeeklyHypeState = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    try {
      const supabaseAdmin = await getAdminDb();
      // Compute current ISO week key matching Asia/Jakarta (UTC+7)
      const nowJakarta = new Date(Date.now() + 7 * 3_600_000);
      const tmp = new Date(
        Date.UTC(nowJakarta.getUTCFullYear(), nowJakarta.getUTCMonth(), nowJakarta.getUTCDate()),
      );
      const dayNum = tmp.getUTCDay() || 7;
      tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
      const weekKey = `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

      const [{ data: myHypes }, { data: weekRows }] = await Promise.all([
        supabaseAdmin
          .from("social_post_hypes")
          .select("post_id")
          .eq("user_id", userId)
          .eq("week_key", weekKey),
        supabaseAdmin
          .from("social_post_hypes")
          .select("post_id")
          .eq("week_key", weekKey)
          .limit(300),
      ]);

      const used = (myHypes ?? []).length;
      const counts = new Map<string, number>();
      for (const row of (weekRows ?? []) as Array<{ post_id: string }>) {
        counts.set(row.post_id, (counts.get(row.post_id) ?? 0) + 1);
      }

      const topIds = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([pid]) => pid);

      const topPosts: WeeklyHypeSpotlightItem[] = [];
      if (topIds.length > 0) {
        const { data: postRows } = await supabaseAdmin
          .from("social_posts")
          .select("id, author_id, body, interactive_payload")
          .in("id", topIds)
          .is("deleted_at", null);

        const authorIds = Array.from(
          new Set<string>(((postRows ?? []) as any[]).map((p) => String(p.author_id))),
        );
        const authorMap = await hydrateAuthors(authorIds, userId);
        const byId = new Map<string, any>((postRows ?? []).map((p: any) => [p.id, p]));

        for (const pid of topIds) {
          const p = byId.get(pid);
          if (!p) continue;
          const author = authorMap.get(p.author_id);
          const interactive = parseInteractivePayload(p.interactive_payload);
          const fallbackLabel =
            interactive?.bounty?.title ||
            interactive?.scratchVoucher?.title ||
            "Kiriman interaktif di Teras";
          topPosts.push({
            postId: pid,
            excerpt: (String(p.body ?? "").trim() || fallbackLabel).slice(0, 90),
            hypeCount: counts.get(pid) ?? 1,
            authorHandle: author?.handle ?? "pengguna",
            authorName: author?.displayName ?? "Pengguna Teras",
            authorAvatarUrl: author?.avatarUrl ?? null,
          });
        }
      }

      return {
        weekKey,
        quota: TERAS_WEEKLY_HYPE_QUOTA,
        used,
        remaining: Math.max(0, TERAS_WEEKLY_HYPE_QUOTA - used),
        topPosts,
      };
    } catch {
      return {
        weekKey: "",
        quota: TERAS_WEEKLY_HYPE_QUOTA,
        used: 0,
        remaining: TERAS_WEEKLY_HYPE_QUOTA,
        topPosts: [] as WeeklyHypeSpotlightItem[],
      };
    }
  });

/** Dynamically curated live Starter Packs (Bluesky-style 1-click follow bundles). */
export const listTerasStarterPacks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as Ctx;
    try {
      const supabaseAdmin = await getAdminDb();
      const [storesRes, topProfilesRes, recentAuthorsRes] = await Promise.all([
        supabaseAdmin
          .from("stores")
          .select("owner_id")
          .eq("status", "active")
          .eq("is_platform", false)
          .neq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(8),
        supabaseAdmin
          .from("social_profiles")
          .select("user_id")
          .neq("user_id", userId)
          .order("followers_count", { ascending: false })
          .limit(10),
        supabaseAdmin
          .from("social_posts")
          .select("author_id")
          .is("deleted_at", null)
          .is("parent_id", null)
          .neq("author_id", userId)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      const storeOwnerIds = Array.from(
        new Set<string>(
          ((storesRes.data ?? []) as any[]).map((s) => String(s.owner_id ?? "")).filter(Boolean),
        ),
      ).slice(0, 6);
      const topCreatorIds = Array.from(
        new Set<string>(
          ((topProfilesRes.data ?? []) as any[]).map((p) => String(p.user_id ?? "")).filter(Boolean),
        ),
      ).slice(0, 6);
      const activeWriterIds = Array.from(
        new Set<string>(
          ((recentAuthorsRes.data ?? []) as any[])
            .map((p) => String(p.author_id ?? ""))
            .filter(Boolean),
        ),
      )
        .filter((uid) => !storeOwnerIds.includes(uid))
        .slice(0, 6);

      const allIds = Array.from(
        new Set<string>([...storeOwnerIds, ...topCreatorIds, ...activeWriterIds]),
      );
      if (!allIds.length) return { packs: [] as TerasStarterPack[] };

      const authorMap = await hydrateAuthors(allIds, userId);
      const resolveList = (ids: string[]) =>
        ids.map((id) => authorMap.get(id)).filter((a): a is SocialAuthor => Boolean(a));

      const packs: TerasStarterPack[] = [];
      const storeMembers = resolveList(storeOwnerIds);
      if (storeMembers.length >= 2) {
        packs.push({
          id: "toko-pilihan",
          title: "Toko Terverifikasi Pilihan",
          description: "Ikuti penjual aktif produk digital & jasa di Ebrystore.",
          members: storeMembers,
        });
      }

      const creatorMembers = resolveList(topCreatorIds);
      if (creatorMembers.length >= 2) {
        packs.push({
          id: "kreator-teratas",
          title: "Kreator Aktif Teras",
          description: "Suara komunitas, ulasan jujur, dan katalog pilihan.",
          members: creatorMembers,
        });
      }

      const writerMembers = resolveList(activeWriterIds);
      if (writerMembers.length >= 2) {
        packs.push({
          id: "suara-komunitas",
          title: "Diskusi & Penulis Baru",
          description: "Anggota yang aktif berbagi cerita dan tips terbaru.",
          members: writerMembers,
        });
      }

      return { packs };
    } catch {
      return { packs: [] as TerasStarterPack[] };
    }
  });

/** 1-click follow all unfollowed accounts inside a Starter Pack. */
export const followStarterPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userIds: z.array(z.string().uuid()).min(1).max(12),
      })
      .strict()
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as Ctx;
    const limited = await enforceRateLimit(userId, "social.starter_pack");
    if (limited) return { ok: false as const, error: limited.error };

    const supabaseAdmin = await getAdminDb();
    const { checkSocialWriteGuard } = await import("./social-governance.server");
    const guard = await checkSocialWriteGuard(supabaseAdmin, userId, { action: "interact" });
    if (!guard.ok) return { ok: false as const, error: guard.error };

    await ensureMySocialProfile(userId);
    const targetIds = Array.from(new Set(data.userIds)).filter((id) => id !== userId);
    if (!targetIds.length) return { ok: true as const, followedCount: 0 };

    // Filter out already-followed accounts so toggle_social_follow never unfollows existing ones
    const { data: existing } = await supabaseAdmin
      .from("social_follows")
      .select("following_id")
      .eq("follower_id", userId)
      .in("following_id", targetIds);
    const alreadySet = new Set((existing ?? []).map((r: any) => String(r.following_id)));
    const toFollow = targetIds.filter((id) => !alreadySet.has(id));

    let followedCount = 0;
    for (const targetId of toFollow) {
      const { data: res, error } = await callHardenedSocialRpc(
        supabaseAdmin,
        supabase,
        "toggle_social_follow_for_user",
        "toggle_social_follow",
        { _actor_id: userId, _target_user_id: targetId },
        { _target_user_id: targetId },
      );
      if (!error && res?.following) followedCount += 1;
    }

    return { ok: true as const, followedCount };
  });
