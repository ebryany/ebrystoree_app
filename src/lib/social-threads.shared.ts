/**
 * Pure domain contracts, parsers, and formatters shared between
 * Threads + Reels backend (`social-threads.functions.ts`) and React UI (`components/threads/*`).
 */

export const THREAD_MAX_CHARS = 500;
export const THREAD_MAX_MEDIA = 4;
export const THREAD_MAX_CHAIN = 5;
export const REEL_MAX_BYTES = 30 * 1024 * 1024;
export const REEL_MAX_DURATION_SEC = 180;
export const TERAS_NOTE_MAX_CHARS = 60;

export type TerasNoteMood = "promo" | "open_slot" | "fast_respon" | "kerja" | "santai" | "tanya";

export const TERAS_NOTE_MOODS: ReadonlyArray<{ id: TerasNoteMood; label: string }> = [
  { id: "promo", label: "Promo" },
  { id: "open_slot", label: "Buka slot" },
  { id: "fast_respon", label: "Fast respon" },
  { id: "kerja", label: "Lagi ngerjain" },
  { id: "tanya", label: "Cari info" },
  { id: "santai", label: "Santai" },
];

export type ThreadReactionKey = "fire" | "clap" | "bulb" | "wow" | "curious";

export const THREAD_REACTIONS: ReadonlyArray<{
  key: ThreadReactionKey;
  emoji: string;
  label: string;
}> = [
  { key: "fire", emoji: "🔥", label: "Keren" },
  { key: "clap", emoji: "👏", label: "Apresiasi" },
  { key: "bulb", emoji: "💡", label: "Bermanfaat" },
  { key: "wow", emoji: "🤩", label: "Mantap" },
  { key: "curious", emoji: "👀", label: "Penasaran" },
];

export const THREAD_REACTION_KEY_SET = new Set<string>(THREAD_REACTIONS.map((r) => r.key));
export const TERAS_NOTE_MOOD_SET = new Set<string>(TERAS_NOTE_MOODS.map((m) => m.id));

export const TERAS_TIP_AMOUNTS = [2000, 5000, 10000, 25000] as const;
export type TerasTipAmount = (typeof TERAS_TIP_AMOUNTS)[number];
export const TERAS_WEEKLY_HYPE_QUOTA = 3;

export type TerasBountyCategory = "produk" | "jasa" | "akun" | "desain" | "lainnya";

export const TERAS_BOUNTY_CATEGORIES: ReadonlyArray<{
  id: TerasBountyCategory;
  label: string;
}> = [
  { id: "produk", label: "Produk Digital" },
  { id: "jasa", label: "Jasa & Pengerjaan" },
  { id: "desain", label: "Desain & Presentasi" },
  { id: "akun", label: "Akun & Aplikasi" },
  { id: "lainnya", label: "Lainnya" },
];

export const TERAS_BOUNTY_CATEGORY_SET = new Set<string>(
  TERAS_BOUNTY_CATEGORIES.map((c) => c.id),
);

export type ThreadFeedTab =
  | "for_you"
  | "following"
  | "reels"
  | "commerce"
  | "bounty"
  | "bookmarks"
  | "mine";
export type ThreadReplyPolicy = "everyone" | "followers" | "mentioned";
export type ThreadReportReason = "spam" | "scam" | "harassment" | "inappropriate" | "other";
export type ThreadPostKind = "thread" | "reel";

export type SocialVerificationTier =
  | "none"
  | "verified_blue"
  | "official_brand"
  | "ebrystore_official";

export type SocialCustomBadge = "top_creator" | "verified_mentor" | "early_adopter";

export type SocialSanctionType =
  | "warning"
  | "mute_post"
  | "ban_reel"
  | "ban_autodm"
  | "ban_freebie"
  | "social_suspend";

export type SocialVerificationCategory =
  | "creator"
  | "seller_brand"
  | "educator"
  | "public_figure";

export type SocialVerificationRequestStatus =
  | "pending"
  | "info_requested"
  | "approved"
  | "rejected";

export type SocialReportStatus =
  | "open"
  | "reviewing"
  | "resolved_removed"
  | "resolved_dismissed";

export type SocialModerationRuleType =
  | "blocked_domain"
  | "blocked_keyword"
  | "reserved_handle";

export type SocialGovernanceFlags = {
  social_enabled: boolean;
  social_read_only: boolean;
  social_posting_enabled: boolean;
  social_reels_upload_enabled: boolean;
  social_autodm_enabled: boolean;
  social_autodm_seller_only: boolean;
  social_freebie_enabled: boolean;
  social_polls_enabled: boolean;
  social_verification_applications_enabled: boolean;
};

export const DEFAULT_SOCIAL_GOVERNANCE_FLAGS: SocialGovernanceFlags = {
  social_enabled: true,
  social_read_only: false,
  social_posting_enabled: true,
  social_reels_upload_enabled: true,
  social_autodm_enabled: true,
  social_autodm_seller_only: true,
  social_freebie_enabled: true,
  social_polls_enabled: true,
  social_verification_applications_enabled: true,
};

export const SOCIAL_VERIFICATION_META: Record<
  Exclude<SocialVerificationTier, "none">,
  { label: string; shortLabel: string; description: string }
> = {
  verified_blue: {
    label: "Terverifikasi",
    shortLabel: "Centang Biru",
    description: "Kreator atau akun publik yang identitasnya telah diverifikasi Ebrystore.",
  },
  official_brand: {
    label: "Brand Resmi",
    shortLabel: "Centang Emas",
    description: "Mitra, brand digital, atau toko unggulan resmi terverifikasi.",
  },
  ebrystore_official: {
    label: "Resmi Ebrystore",
    shortLabel: "Resmi Ebrystore",
    description: "Akun resmi platform atau tim dukungan Ebrystore.",
  },
};

export const SOCIAL_CUSTOM_BADGE_META: Record<
  SocialCustomBadge,
  { label: string; description: string }
> = {
  top_creator: {
    label: "Top Kreator",
    description: "Kreator pilihan dengan kontribusi konsisten di Teras & Klip.",
  },
  verified_mentor: {
    label: "Mentor Terverifikasi",
    description: "Pembimbing layanan akademik yang telah diverifikasi.",
  },
  early_adopter: {
    label: "Perintis Teras",
    description: "Anggota awal komunitas Teras Ebrystore.",
  },
};

export const SOCIAL_SANCTION_LABELS: Record<SocialSanctionType, string> = {
  warning: "Peringatan Resmi",
  mute_post: "Bisu Posting",
  ban_reel: "Blokir Unggah Klip",
  ban_autodm: "Blokir Auto-DM",
  ban_freebie: "Blokir Tautan Freebie",
  social_suspend: "Tangguhkan Akses Teras",
};

export const SOCIAL_REPORT_REASON_LABELS: Record<ThreadReportReason, string> = {
  scam: "Penipuan / Scam",
  harassment: "Pelecehan",
  inappropriate: "Konten Tidak Pantas",
  spam: "Spam / Promosi Massal",
  other: "Lainnya",
};

/** Resolve active verification tier (automatically reverts to 'none' when expired). */
export function resolveEffectiveVerificationTier(
  tier: string | null | undefined,
  expiresAt: string | null | undefined,
  nowMs = Date.now(),
): SocialVerificationTier {
  if (
    tier !== "verified_blue" &&
    tier !== "official_brand" &&
    tier !== "ebrystore_official"
  ) {
    return "none";
  }
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) return "none";
  }
  return tier;
}

/** Parse normalized lowercase hostname from an http(s) URL (strips trailing FQDN dots). */
export function extractUrlHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "") || null;
  } catch {
    return null;
  }
}

/** Validasi ketat tautan HTTPS publik (menolak http://, userinfo@, dan host loopback/privat). */
export function isStrictPublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
    if (!host || !host.includes(".")) return false;
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.)/.test(host) ||
      host.startsWith("[")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Check if a hostname matches any blocked domain rule (exact domain or subdomain, trailing-dot normalized). */
export function isHostnameBlocked(hostname: string | null, blockedDomains: string[]): string | null {
  if (!hostname || blockedDomains.length === 0) return null;
  const normalizedHost = hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  for (const raw of blockedDomains) {
    const rule = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .replace(/\.+$/, "");
    if (!rule) continue;
    if (normalizedHost === rule || normalizedHost.endsWith(`.${rule}`)) {
      return rule;
    }
  }
  return null;
}

/** Check if text matches any blocked keyword pattern (case-insensitive substring/word match). */
export function findMatchedBlockedKeyword(text: string, blockedKeywords: string[]): string | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized || blockedKeywords.length === 0) return null;
  for (const raw of blockedKeywords) {
    const kw = raw.trim().toLowerCase();
    if (kw.length < 2) continue;
    if (normalized.includes(kw)) return kw;
  }
  return null;
}

/** Compute triage priority for incoming post reports (3 = urgent, 2 = medium, 1 = normal). */
export function computeReportPriority(reason: ThreadReportReason): 1 | 2 | 3 {
  if (reason === "scam" || reason === "harassment") return 3;
  if (reason === "inappropriate") return 2;
  return 1;
}

export type SocialAuthor = {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bannerUrl?: string | null;
  bio: string;
  followersCount: number;
  followingCount: number;
  isFollowedByMe: boolean;
  isSelf: boolean;
  verificationTier?: SocialVerificationTier;
  verificationLabel?: string | null;
  customBadges?: SocialCustomBadge[];
  verifiedStore: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  } | null;
};

export type SocialMediaItem = {
  url: string;
  alt: string;
};

export type AttachedCommerceItem =
  | {
      kind: "product";
      id: string;
      slug: string;
      name: string;
      price: number;
      discountPrice: number | null;
      thumbnailUrl: string | null;
      storeId: string | null;
      storeName: string | null;
      storeSlug: string | null;
    }
  | {
      kind: "service";
      id: string;
      name: string;
      price: number;
      durationDays: number;
      revisionLimit: number;
      storeId: string | null;
      storeName: string | null;
      storeSlug: string | null;
    };

export type ThreadPollData = {
  options: Array<{ index: number; label: string; votes: number }>;
  totalVotes: number;
  viewerOption: number | null;
  expiresAt: string | null;
  expired: boolean;
};

export type ThreadAutoDmData = {
  keyword: string;
  triggeredCount: number;
};

export type ThreadFreebieData = {
  title: string;
  requiresFollow: boolean;
  unlocked: boolean;
  /** Only populated by server when `unlocked === true` (enforces follow-gate server-side!). */
  url: string | null;
};

export type ThreadSpoilerPayload = {
  label?: string;
  text?: string;
  blurMedia?: boolean;
};

export type ThreadScratchVoucherPayload = {
  title: string;
  code: string;
  hint?: string;
};

export type ThreadBeforeAfterPayload = {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
};

export type ThreadPhotoHotspotInput = {
  /** Horizontal coordinate in percent (5..95) on image 0. */
  x: number;
  /** Vertical coordinate in percent (5..95) on image 0. */
  y: number;
  itemKind: "product" | "service";
  itemId: string;
  label?: string;
};

export type HydratedPhotoHotspot = {
  x: number;
  y: number;
  label?: string;
  item: AttachedCommerceItem;
};

export type ThreadBountyPayload = {
  title: string;
  budgetMin: number;
  budgetMax: number;
  category: TerasBountyCategory;
  deadlineDays?: number;
};

export type ThreadInteractivePayload = {
  spoiler?: ThreadSpoilerPayload | null;
  scratchVoucher?: ThreadScratchVoucherPayload | null;
  beforeAfter?: ThreadBeforeAfterPayload | null;
  photoHotspots?: ThreadPhotoHotspotInput[] | null;
  bounty?: ThreadBountyPayload | null;
};

export type ThreadTipSummary = {
  totalAmount: number;
  count: number;
  viewerTipped: boolean;
};

export type ThreadHypeSummary = {
  count: number;
  viewerHyped: boolean;
};

export type TerasStarterPack = {
  id: string;
  title: string;
  description: string;
  members: SocialAuthor[];
};

export type WeeklyHypeSpotlightItem = {
  postId: string;
  excerpt: string;
  hypeCount: number;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl: string | null;
};

export type ThreadReactionSummary = {
  counts: Partial<Record<ThreadReactionKey, number>>;
  total: number;
  viewerReaction: ThreadReactionKey | null;
};

export type TerasNoteItem = {
  userId: string;
  body: string;
  mood: TerasNoteMood | null;
  createdAt: string;
  expiresAt: string;
  author: SocialAuthor;
};

export type EmbeddedQuotedPost = {
  id: string;
  body: string;
  media: SocialMediaItem[];
  createdAt: string;
  author: SocialAuthor;
  attachedCommerce: AttachedCommerceItem | null;
  deleted: boolean;
};

export type ThreadPostItem = {
  id: string;
  authorId: string;
  parentId: string | null;
  rootId: string | null;
  repostOfId: string | null;
  isRepostOnly: boolean;
  postKind: ThreadPostKind;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSec: number | null;
  viewsCount: number;
  /** When `isRepostOnly` is true, `repostedBy` holds the reposter and main fields represent the target post. */
  repostedBy: {
    id: string;
    handle: string;
    displayName: string;
    repostedAt: string;
  } | null;
  /** Real row ID of the target post (for like/reply/repost/bookmark actions). */
  targetPostId: string;
  author: SocialAuthor;
  body: string;
  media: SocialMediaItem[];
  hashtags: string[];
  attachedCommerce: AttachedCommerceItem | null;
  quotedPost: EmbeddedQuotedPost | null;
  poll: ThreadPollData | null;
  autoDm: ThreadAutoDmData | null;
  freebie: ThreadFreebieData | null;
  interactive?: ThreadInteractivePayload | null;
  hydratedHotspots?: HydratedPhotoHotspot[];
  reactions?: ThreadReactionSummary;
  tips?: ThreadTipSummary;
  hype?: ThreadHypeSummary;
  /** True when the reply author owns a verified digital entitlement for the thread's attached product. */
  isVerifiedBuyer: boolean;
  /** True when pinned at the top of Teras feed by Super Admin. */
  isPinned?: boolean;
  /** True when marked as an official Ebrystore announcement. */
  isOfficialNotice?: boolean;
  replyPolicy: ThreadReplyPolicy;
  likesCount: number;
  repliesCount: number;
  repostsCount: number;
  quotesCount: number;
  bookmarksCount: number;
  viewerLiked: boolean;
  viewerReposted: boolean;
  viewerBookmarked: boolean;
  createdAt: string;
  feedSortAt: string;
  /** Replies preview avatars/count shown under root post with vertical thread rail. */
  replyPreviewAuthors: Array<{ id: string; displayName: string; avatarUrl: string | null }>;
};

export type ThreadFeedCursor = {
  createdAt: string;
  id: string;
};

export type TrendingHashtag = {
  tag: string;
  count: number;
};

export type SuggestedCreator = SocialAuthor;

export type BodyToken =
  | { kind: "text"; value: string }
  | { kind: "hashtag"; value: string; tag: string }
  | { kind: "mention"; value: string; handle: string }
  | { kind: "url"; value: string; href: string };

const HASHTAG_RE = /#([a-zA-Z0-9_]{2,32})/g;
const BODY_TOKEN_RE = /(https?:\/\/[^\s<>"'`]+)|#([a-zA-Z0-9_]{2,32})|@([a-zA-Z0-9._]{3,28})/g;

/** Extract normalized unique lowercase hashtags from post body (max 8). */
export function extractHashtags(body: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of body.matchAll(HASHTAG_RE)) {
    const tag = (m[1] ?? "").toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}

/** Normalize user handle into `[a-z0-9._]{3,28}` safe format. */
export function normalizeHandle(raw: string, fallbackSuffix = "user"): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .replace(/[._]{2,}/g, "_");
  const base = cleaned.length >= 3 ? cleaned.slice(0, 28) : `${cleaned || "ebry"}_${fallbackSuffix}`;
  return base.slice(0, 28).replace(/[^a-z0-9._]/g, "");
}

/** Case-insensitive keyword trigger check for Auto-DM ("MAU", "TEMPLATE", etc.). */
export function matchesAutoDmKeyword(replyBody: string, keyword: string | null | undefined): boolean {
  const cleanKey = (keyword ?? "").trim().toLowerCase();
  if (cleanKey.length < 2) return false;
  const normalizedBody = replyBody.trim().toLowerCase();
  if (!normalizedBody) return false;
  const escaped = cleanKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^a-z0-9_])${escaped}($|[^a-z0-9_])`, "i");
  return re.test(normalizedBody);
}

/** Safe tokenizer for Threads body: clickable #hashtag, @mention, and https:// links (zero HTML injection). */
export function tokenizeThreadBody(body: string): BodyToken[] {
  if (!body) return [];
  const tokens: BodyToken[] = [];
  let lastIndex = 0;

  for (const match of body.matchAll(BODY_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ kind: "text", value: body.slice(lastIndex, idx) });
    }
    const [full, url, tag, handle] = match;
    if (url) {
      const trimmed = url.replace(/[),.!?;:]+$/, "");
      const trailing = url.slice(trimmed.length);
      if (/^https?:\/\//i.test(trimmed)) {
        tokens.push({ kind: "url", value: trimmed, href: trimmed });
      } else {
        tokens.push({ kind: "text", value: trimmed });
      }
      if (trailing) tokens.push({ kind: "text", value: trailing });
    } else if (tag) {
      tokens.push({ kind: "hashtag", value: full, tag: tag.toLowerCase() });
    } else if (handle) {
      tokens.push({ kind: "mention", value: full, handle: handle.toLowerCase() });
    }
    lastIndex = idx + full.length;
  }

  if (lastIndex < body.length) {
    tokens.push({ kind: "text", value: body.slice(lastIndex) });
  }
  return tokens;
}

/** Concise Threads-style relative timestamp in Bahasa Indonesia (`Baru saja`, `5m`, `3j`, `2h`, `12 Nov`). */
export function formatRelativeThreadTime(iso: string, nowMs = Date.now()): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "Baru saja";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}j`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}h`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

export function formatCompactCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  if (count < 1000) return String(count);
  if (count < 1_000_000) {
    const k = count / 1000;
    return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")} rb`;
  }
  const m = count / 1_000_000;
  return `${m.toFixed(1).replace(/\.0$/, "")} jt`;
}

export function formatVideoDuration(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function buildPublicThreadUrl(
  origin: string,
  postId: string,
  refHandle?: string | null,
): string {
  const base = `${origin.replace(/\/$/, "")}/t/${postId}`;
  if (refHandle && /^[a-z0-9._]{3,28}$/i.test(refHandle)) {
    return `${base}?ref=${encodeURIComponent(refHandle.toLowerCase())}`;
  }
  return base;
}

export function isSocialTableMissingError(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null | undefined;
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    msg.includes("does not exist") ||
    msg.includes("Could not find the table")
  );
}

/** Parse and strictly sanitize `social_posts.interactive_payload` JSONB. */
export function parseInteractivePayload(raw: unknown): ThreadInteractivePayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const out: ThreadInteractivePayload = {};

  if (obj.spoiler && typeof obj.spoiler === "object" && !Array.isArray(obj.spoiler)) {
    const sp = obj.spoiler as Record<string, unknown>;
    const text = typeof sp.text === "string" ? sp.text.trim().slice(0, 320) : "";
    const label = typeof sp.label === "string" ? sp.label.trim().slice(0, 60) : "";
    const blurMedia = sp.blurMedia === true;
    if (text.length > 0 || blurMedia) {
      out.spoiler = {
        ...(label ? { label } : {}),
        ...(text ? { text } : {}),
        ...(blurMedia ? { blurMedia: true } : {}),
      };
    }
  }

  if (
    obj.scratchVoucher &&
    typeof obj.scratchVoucher === "object" &&
    !Array.isArray(obj.scratchVoucher)
  ) {
    const sv = obj.scratchVoucher as Record<string, unknown>;
    const title = typeof sv.title === "string" ? sv.title.trim().slice(0, 60) : "";
    const code = typeof sv.code === "string" ? sv.code.trim().slice(0, 36) : "";
    const hint = typeof sv.hint === "string" ? sv.hint.trim().slice(0, 100) : "";
    if (title.length >= 2 && code.length >= 2) {
      out.scratchVoucher = {
        title,
        code,
        ...(hint ? { hint } : {}),
      };
    }
  }

  if (obj.beforeAfter && typeof obj.beforeAfter === "object" && !Array.isArray(obj.beforeAfter)) {
    const ba = obj.beforeAfter as Record<string, unknown>;
    const beforeUrl = typeof ba.beforeUrl === "string" ? ba.beforeUrl.trim() : "";
    const afterUrl = typeof ba.afterUrl === "string" ? ba.afterUrl.trim() : "";
    const beforeLabel = typeof ba.beforeLabel === "string" ? ba.beforeLabel.trim().slice(0, 24) : "";
    const afterLabel = typeof ba.afterLabel === "string" ? ba.afterLabel.trim().slice(0, 24) : "";
    if (
      beforeUrl.startsWith("/api/public/catalog-image/social/") &&
      afterUrl.startsWith("/api/public/catalog-image/social/")
    ) {
      out.beforeAfter = {
        beforeUrl,
        afterUrl,
        ...(beforeLabel ? { beforeLabel } : {}),
        ...(afterLabel ? { afterLabel } : {}),
      };
    }
  }

  if (Array.isArray(obj.photoHotspots)) {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const cleaned: ThreadPhotoHotspotInput[] = [];
    for (const rawPin of obj.photoHotspots.slice(0, 4)) {
      if (!rawPin || typeof rawPin !== "object" || Array.isArray(rawPin)) continue;
      const pin = rawPin as Record<string, unknown>;
      const x = Number(pin.x);
      const y = Number(pin.y);
      const itemKind = pin.itemKind === "service" ? "service" : pin.itemKind === "product" ? "product" : null;
      const itemId = typeof pin.itemId === "string" ? pin.itemId.trim() : "";
      const label = typeof pin.label === "string" ? pin.label.trim().slice(0, 40) : "";
      if (!itemKind || !uuidRe.test(itemId) || !Number.isFinite(x) || !Number.isFinite(y)) {
        continue;
      }
      cleaned.push({
        x: Math.round(Math.max(5, Math.min(95, x)) * 10) / 10,
        y: Math.round(Math.max(5, Math.min(95, y)) * 10) / 10,
        itemKind,
        itemId,
        ...(label ? { label } : {}),
      });
    }
    if (cleaned.length > 0) out.photoHotspots = cleaned;
  }

  if (obj.bounty && typeof obj.bounty === "object" && !Array.isArray(obj.bounty)) {
    const bn = obj.bounty as Record<string, unknown>;
    const title = typeof bn.title === "string" ? bn.title.trim().slice(0, 100) : "";
    const budgetMin = Math.round(Number(bn.budgetMin));
    const budgetMax = Math.round(Number(bn.budgetMax));
    const category =
      typeof bn.category === "string" && TERAS_BOUNTY_CATEGORY_SET.has(bn.category)
        ? (bn.category as TerasBountyCategory)
        : "lainnya";
    const deadlineRaw = bn.deadlineDays !== undefined && bn.deadlineDays !== null ? Math.round(Number(bn.deadlineDays)) : undefined;
    const deadlineDays =
      deadlineRaw && Number.isFinite(deadlineRaw) && deadlineRaw >= 1 && deadlineRaw <= 90
        ? deadlineRaw
        : undefined;
    if (
      title.length >= 4 &&
      Number.isFinite(budgetMin) &&
      Number.isFinite(budgetMax) &&
      budgetMin >= 5_000 &&
      budgetMax >= budgetMin &&
      budgetMax <= 50_000_000
    ) {
      out.bounty = {
        title,
        budgetMin,
        budgetMax,
        category,
        ...(deadlineDays ? { deadlineDays } : {}),
      };
    }
  }

  return out.spoiler || out.scratchVoucher || out.beforeAfter || out.photoHotspots?.length || out.bounty
    ? out
    : null;
}

/** Deterministic optimistic update helper for multi-emoji post reactions. */
export function applyOptimisticReaction(
  current: ThreadReactionSummary | null | undefined,
  key: ThreadReactionKey,
): ThreadReactionSummary {
  const prev = current ?? { counts: {}, total: 0, viewerReaction: null };
  const nextCounts: Partial<Record<ThreadReactionKey, number>> = { ...prev.counts };
  let nextTotal = prev.total;
  let nextViewer: ThreadReactionKey | null = key;

  if (prev.viewerReaction === key) {
    const dec = Math.max(0, (nextCounts[key] ?? 0) - 1);
    if (dec === 0) delete nextCounts[key];
    else nextCounts[key] = dec;
    nextTotal = Math.max(0, nextTotal - 1);
    nextViewer = null;
  } else {
    if (prev.viewerReaction) {
      const oldKey = prev.viewerReaction;
      const dec = Math.max(0, (nextCounts[oldKey] ?? 0) - 1);
      if (dec === 0) delete nextCounts[oldKey];
      else nextCounts[oldKey] = dec;
      nextTotal = Math.max(0, nextTotal - 1);
    }
    nextCounts[key] = (nextCounts[key] ?? 0) + 1;
    nextTotal += 1;
  }

  return { counts: nextCounts, total: nextTotal, viewerReaction: nextViewer };
}

export function formatNoteRemainingTime(expiresAtIso: string, nowMs = Date.now()): string {
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return "";
  const diffMin = Math.max(1, Math.floor((expMs - nowMs) / 60_000));
  if (diffMin < 60) return `tersisa ${diffMin}m`;
  const diffHour = Math.floor(diffMin / 60);
  return `tersisa ${diffHour}j`;
}
