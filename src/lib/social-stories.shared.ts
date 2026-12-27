import type { AttachedCommerceItem, SocialAuthor } from "./social-threads.shared";

/** Konstanta domain Story Teras Fase 1 (terverifikasi sesuai keputusan pemilik). */
export const STORY_MAX_ACTIVE_PER_DAY = 10;
export const STORY_MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const STORY_MAX_VIDEO_BYTES = 15 * 1024 * 1024;
export const STORY_MAX_VIDEO_DURATION_SEC = 30;
export const STORY_DEFAULT_IMAGE_DURATION_SEC = 5;
export const STORY_DEFAULT_TEXT_DURATION_SEC = 6;
export const STORY_MAX_CAPTION_CHARS = 280;
export const STORY_MAX_TEXT_CHARS = 220;
export const STORY_MAX_STICKERS = 4;

export type StoryMediaType = "image" | "video" | "text";
export type StoryAudience = "public" | "followers" | "close_friends";
export type StoryReactionKey = "heart" | "fire" | "clap" | "bulb" | "wow" | "curious";
export type StoryCanvasPresetId = "ink_teal" | "obsidian" | "paper" | "amber_sand" | "slate";
export type StoryCanvasFont = "display" | "sans" | "mono";
export type StoryCanvasAlign = "center" | "left";

export const STORY_REACTIONS: ReadonlyArray<{
  key: StoryReactionKey;
  emoji: string;
  label: string;
}> = [
  { key: "heart", emoji: "❤️", label: "Suka" },
  { key: "fire", emoji: "🔥", label: "Keren" },
  { key: "clap", emoji: "👏", label: "Apresiasi" },
  { key: "bulb", emoji: "💡", label: "Bermanfaat" },
  { key: "wow", emoji: "🤩", label: "Mantap" },
  { key: "curious", emoji: "👀", label: "Penasaran" },
] as const;

/** 5 preset kanvas teks editorial matte khas Ebrystore (bebas gradasi neon AI slop). */
export const STORY_CANVAS_PRESETS: ReadonlyArray<{
  id: StoryCanvasPresetId;
  label: string;
  bgClass: string;
  swatch: string;
  textClass: string;
  mutedClass: string;
  accentHex: string;
}> = [
  {
    id: "ink_teal",
    label: "Ink Teal",
    bgClass: "bg-[#0B3532]",
    swatch: "#0B3532",
    textClass: "text-[#F4FAF9]",
    mutedClass: "text-[#A7D3CE]",
    accentHex: "#4CD4C0",
  },
  {
    id: "obsidian",
    label: "Obsidian",
    bgClass: "bg-[#111518]",
    swatch: "#111518",
    textClass: "text-[#F5F7F9]",
    mutedClass: "text-[#95A4AC]",
    accentHex: "#38CBB8",
  },
  {
    id: "paper",
    label: "Kertas",
    bgClass: "bg-[#F3F5F7]",
    swatch: "#F3F5F7",
    textClass: "text-[#0F191C]",
    mutedClass: "text-[#586A70]",
    accentHex: "#0E6F64",
  },
  {
    id: "amber_sand",
    label: "Pasir Hangat",
    bgClass: "bg-[#2C2418]",
    swatch: "#2C2418",
    textClass: "text-[#FCF8F0]",
    mutedClass: "text-[#D9C7A3]",
    accentHex: "#F4B93C",
  },
  {
    id: "slate",
    label: "Slate",
    bgClass: "bg-[#1A242D]",
    swatch: "#1A242D",
    textClass: "text-[#F1F5F8]",
    mutedClass: "text-[#9AB0BF]",
    accentHex: "#5BC4B8",
  },
] as const;

export const STORY_AUDIENCE_OPTIONS: ReadonlyArray<{
  value: StoryAudience;
  label: string;
  hint: string;
}> = [
  {
    value: "public",
    label: "Publik Teras",
    hint: "Tampil untuk semua anggota komunitas Teras",
  },
  {
    value: "followers",
    label: "Hanya Pengikut",
    hint: "Hanya akun yang mengikuti Anda yang bisa menonton",
  },
] as const;

export interface StoryTextStyle {
  preset: StoryCanvasPresetId;
  font: StoryCanvasFont;
  align: StoryCanvasAlign;
}

export interface StoryPollOptionState {
  label: string;
  votes: number;
}

export interface StoryPollState {
  question: string;
  options: StoryPollOptionState[];
  totalVotes: number;
  viewerVoteIndex: number | null;
}

export type StorySticker =
  | {
      type: "poll";
      question: string;
      options: string[];
    }
  | {
      type: "voucher";
      title: string;
      code: string;
      hint?: string;
    }
  | {
      type: "mention";
      handle: string;
    }
  | {
      type: "link";
      label: string;
      url: string;
    };

export interface StoryItem {
  id: string;
  authorId: string;
  storyType: StoryMediaType;
  mediaUrl: string | null;
  posterUrl: string | null;
  mediaMime: string | null;
  durationSec: number;
  caption: string;
  textStyle: StoryTextStyle | null;
  stickers: StorySticker[];
  attachedCommerce: AttachedCommerceItem | null;
  audience: StoryAudience;
  viewsCount: number;
  reactionsCount: number;
  repliesCount: number;
  viewerSeen: boolean;
  viewerReaction: StoryReactionKey | null;
  pollState: StoryPollState | null;
  createdAt: string;
  expiresAt: string;
}

export interface StoryGroup {
  author: SocialAuthor;
  stories: StoryItem[];
  totalCount: number;
  unseenCount: number;
  hasPromoHighlight: boolean;
  isMuted: boolean;
  latestAt: string;
}

export interface StoryViewerItem {
  viewer: SocialAuthor;
  viewedAt: string;
  reaction: StoryReactionKey | null;
}

export interface StoryReplyItem {
  id: string;
  storyId: string;
  sender: SocialAuthor;
  body: string;
  inquiryId: string | null;
  createdAt: string;
}

export const DEFAULT_STORY_TEXT_STYLE: StoryTextStyle = {
  preset: "ink_teal",
  font: "display",
  align: "center",
};

export function getStoryCanvasPreset(presetId?: string | null) {
  return STORY_CANVAS_PRESETS.find((p) => p.id === presetId) ?? STORY_CANVAS_PRESETS[0];
}

export function sanitizeStoryTextStyle(raw: unknown): StoryTextStyle | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const preset = STORY_CANVAS_PRESETS.some((p) => p.id === obj.preset)
    ? (obj.preset as StoryCanvasPresetId)
    : "ink_teal";
  const font: StoryCanvasFont =
    obj.font === "sans" || obj.font === "mono" || obj.font === "display" ? obj.font : "display";
  const align: StoryCanvasAlign = obj.align === "left" ? "left" : "center";
  return { preset, font, align };
}

export function sanitizeStoryStickers(raw: unknown): StorySticker[] {
  if (!Array.isArray(raw)) return [];
  const clean: StorySticker[] = [];
  for (const entry of raw.slice(0, STORY_MAX_STICKERS)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    if (obj.type === "poll") {
      const question = typeof obj.question === "string" ? obj.question.trim().slice(0, 120) : "";
      const options = Array.isArray(obj.options)
        ? obj.options
            .map((o) => (typeof o === "string" ? o.trim().slice(0, 48) : ""))
            .filter(Boolean)
            .slice(0, 4)
        : [];
      if (question.length >= 2 && options.length >= 2) {
        clean.push({ type: "poll", question, options });
      }
    } else if (obj.type === "voucher") {
      const title = typeof obj.title === "string" ? obj.title.trim().slice(0, 60) : "";
      const code = typeof obj.code === "string" ? obj.code.trim().toUpperCase().slice(0, 32) : "";
      const hint = typeof obj.hint === "string" ? obj.hint.trim().slice(0, 90) : undefined;
      if (title.length >= 2 && code.length >= 2) {
        clean.push({ type: "voucher", title, code, ...(hint ? { hint } : {}) });
      }
    } else if (obj.type === "mention") {
      const handle =
        typeof obj.handle === "string"
          ? obj.handle.trim().replace(/^@+/, "").toLowerCase().slice(0, 28)
          : "";
      if (/^[a-z0-9._]{3,28}$/.test(handle)) {
        clean.push({ type: "mention", handle });
      }
    } else if (obj.type === "link") {
      const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 44) : "";
      const url = typeof obj.url === "string" ? obj.url.trim().slice(0, 300) : "";
      if (label.length >= 2 && isStrictPublicHttpsStoryUrl(url)) {
        clean.push({ type: "link", label, url });
      }
    }
  }
  return clean;
}

/** Validasi URL stiker tautan Story: wajib HTTPS publik, bebas userinfo, loopback, atau IP privat. */
export function isStrictPublicHttpsStoryUrl(raw: string): boolean {
  if (!raw || raw.length > 300) return false;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  // Tolak IPv6 literal & IPv4 privat/loopback/link-local/unspecified
  if (host.startsWith("[") || host.includes(":")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split(".").map(Number);
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false;
    }
  }
  return true;
}

export function formatStoryRemainingTime(expiresAtIso: string, nowMs = Date.now()): string {
  const remainingMs = new Date(expiresAtIso).getTime() - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "berakhir";
  const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (mins < 60) return `tersisa ${mins}m`;
  const hrs = Math.ceil(mins / 60);
  return `tersisa ${hrs}j`;
}

export function isStoryMediaPathOwned(path: string, userId: string): boolean {
  const escapedUid = userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `^${escapedUid}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|jpeg|png|webp|avif|mp4|webm)$`,
    "i",
  );
  return re.test(path);
}
