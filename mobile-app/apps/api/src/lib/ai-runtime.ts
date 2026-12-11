/**
 * Pembaca konfigurasi runtime AI terpusat untuk Mobile API (`api.ebrystore.my.id`).
 *
 * - Membaca `public.ai_get_runtime_snapshot()` melalui client `service_role` dengan cache 10 detik.
 * - Tidak pernah mengembalikan API key atau rahasia ke respons HTTP klien.
 * - Mengendalikan Path A (langsung berpengaruh pada APK v1.4.2 tanpa reinstall) serta
 *   `AppRuntimeConfigDTO.aiFlags` untuk APK v1.5+.
 */
import type { MobileAiFlagsDTO, TerasPostDTO } from "@ebrystore/shared";
import type { DbClient } from "./supabase.js";

export interface MobilePathAFlags {
  ftsSearchUpgrade: boolean;
  smartFeedRanking: boolean;
  chatAntiScamSystemPill: boolean;
  dynamicModerationSync: boolean;
  aiEnrichedCatalog: boolean;
}

export interface MobileReleaseConfig {
  latestVersion: string;
  minVersion: string;
  apkDownloadUrl: string;
}

export interface MobileAiRuntimeConfig {
  killSwitch: boolean;
  mobileEnabled: boolean;
  pathAFlags: MobilePathAFlags;
  aiFlags: MobileAiFlagsDTO;
  releaseConfig: MobileReleaseConfig;
}

const DEFAULT_PATH_A: MobilePathAFlags = {
  ftsSearchUpgrade: true,
  smartFeedRanking: true,
  chatAntiScamSystemPill: true,
  dynamicModerationSync: true,
  aiEnrichedCatalog: true,
};

const DEFAULT_AI_FLAGS: MobileAiFlagsDTO = {
  enabled: false,
  omniSearchAi: false,
  chatSmartReply: false,
  sellerCopilot: false,
  sellerCoverGen: false,
  threadPolisher: false,
  productQa: false,
  orderTroubleshooter: false,
  voiceTranscription: false,
};

const DEFAULT_RELEASE: MobileReleaseConfig = {
  latestVersion: "1.5.0",
  minVersion: "1.0.0",
  apkDownloadUrl: "https://app.ebrystore.my.id/downloads/TerasSosial-v1.5.0-arm64.apk",
};

const CACHE_TTL_MS = 10_000;
let cachedRuntime: { loadedAt: number; value: MobileAiRuntimeConfig } | null = null;
let inflightLoad: Promise<MobileAiRuntimeConfig> | null = null;

function mergeBools<T extends object>(raw: unknown, defaults: T): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(defaults)) {
      const val = (raw as Record<string, unknown>)[key];
      if (typeof val === "boolean") out[key] = val;
    }
  }
  return out as T;
}

function parseRelease(raw: unknown): MobileReleaseConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_RELEASE };
  const obj = raw as Record<string, unknown>;
  const latestVersion =
    typeof obj.latestVersion === "string" && /^\d+\.\d+\.\d+$/.test(obj.latestVersion.trim())
      ? obj.latestVersion.trim()
      : DEFAULT_RELEASE.latestVersion;
  const minVersion =
    typeof obj.minVersion === "string" && /^\d+\.\d+\.\d+$/.test(obj.minVersion.trim())
      ? obj.minVersion.trim()
      : DEFAULT_RELEASE.minVersion;
  const apkDownloadUrl =
    typeof obj.apkDownloadUrl === "string" &&
    /^https:\/\/app\.ebrystore\.my\.id\/downloads\/[A-Za-z0-9._-]+\.apk$/.test(obj.apkDownloadUrl.trim())
      ? obj.apkDownloadUrl.trim()
      : DEFAULT_RELEASE.apkDownloadUrl;
  return { latestVersion, minVersion, apkDownloadUrl };
}

export function clearMobileAiRuntimeCache(): void {
  cachedRuntime = null;
}

export async function loadMobileAiRuntimeConfig(
  admin: DbClient | null,
): Promise<MobileAiRuntimeConfig> {
  const fallback: MobileAiRuntimeConfig = {
    killSwitch: false,
    mobileEnabled: true,
    pathAFlags: { ...DEFAULT_PATH_A },
    aiFlags: { ...DEFAULT_AI_FLAGS },
    releaseConfig: { ...DEFAULT_RELEASE },
  };
  if (!admin) return fallback;

  const now = Date.now();
  if (cachedRuntime && now - cachedRuntime.loadedAt < CACHE_TTL_MS) {
    return cachedRuntime.value;
  }
  if (inflightLoad) return inflightLoad;

  inflightLoad = (async () => {
    try {
      const { data, error } = await (admin as any).rpc("ai_get_runtime_snapshot");
      if (error || !data || typeof data !== "object") {
        return cachedRuntime?.value ?? fallback;
      }
      const d = data as Record<string, unknown>;
      const killSwitch = Boolean(d.kill_switch);
      const mobileEnabled = d.mobile_enabled !== false;
      const rawAiFlags = mergeBools(d.mobile_ai_flags, DEFAULT_AI_FLAGS);
      const effectiveAiFlags: MobileAiFlagsDTO =
        killSwitch || !mobileEnabled
          ? {
              enabled: false,
              omniSearchAi: false,
              chatSmartReply: false,
              sellerCopilot: false,
              sellerCoverGen: false,
              threadPolisher: false,
              productQa: false,
              orderTroubleshooter: false,
              voiceTranscription: false,
            }
          : rawAiFlags;

      const parsed: MobileAiRuntimeConfig = {
        killSwitch,
        mobileEnabled,
        pathAFlags: mergeBools(d.mobile_path_a_flags, DEFAULT_PATH_A),
        aiFlags: effectiveAiFlags,
        releaseConfig: parseRelease(d.mobile_release_config),
      };
      cachedRuntime = { loadedAt: Date.now(), value: parsed };
      return parsed;
    } catch {
      return cachedRuntime?.value ?? fallback;
    } finally {
      inflightLoad = null;
    }
  })();

  return inflightLoad;
}

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const OBFUSCATED_SCAM_RE =
  /(?:w[\s._-]*a[\s._-]*\.[\s._-]*m[\s._-]*e|w[\s._-]*h[\s._-]*a[\s._-]*t[\s._-]*s[\s._-]*a[\s._-]*p[\s._-]*p|t[\s._-]*e[\s._-]*l[\s._-]*e[\s._-]*g[\s._-]*r[\s._-]*a[\s._-]*m|t[\s._-]*f\s+langsung|transfer\s+langsung|bayar\s+di\s+luar|rekening\s+pribadi|dana\s+pribadi|gopay\s+pribadi|ovo\s+pribadi|qris\s+pribadi|rekber\s+luar|0[\s._-]*8[\s._-]*[1-9](?:[\s._-]*[0-9oOlI]){7,10})/i;

export function detectObfuscatedOffPlatformScamMobile(text: string | null | undefined): boolean {
  if (!text) return false;
  const clean = text.replace(ZERO_WIDTH_RE, "").replace(/\s+/g, " ").trim();
  if (clean.length < 4) return false;
  return OBFUSCATED_SCAM_RE.test(clean);
}

/**
 * Path A Smart Feed Ranking untuk halaman pertama tab `for_you`:
 * - Mempertahankan post `isPinned` tetap di puncak.
 * - Mengurutkan post non-pinned berdasarkan skor kualitas interaksi ter-decay waktu (biaya token Rp0).
 * - Kontrak `TerasPostDTO[]` dan `nextCursor` tetap 100% identik untuk APK v1.4.2.
 */
export function rankForYouTerasPosts(items: TerasPostDTO[]): TerasPostDTO[] {
  if (items.length <= 2) return items;
  const nowMs = Date.now();
  const pinned: TerasPostDTO[] = [];
  const regular: Array<{ item: TerasPostDTO; score: number }> = [];

  for (const item of items) {
    if (item.isPinned) {
      pinned.push(item);
      continue;
    }
    const createdMs = Date.parse(item.createdAt);
    const ageHours = Number.isFinite(createdMs) ? Math.max(0.5, (nowMs - createdMs) / 3_600_000) : 24;
    const engagement =
      Number(item.likesCount ?? 0) * 2 +
      Number(item.repliesCount ?? 0) * 3 +
      Number(item.repostsCount ?? 0) * 2 +
      (item.attachedProduct || item.attachedService ? 3.5 : 0) +
      (item.isVerified ? 2 : 0) +
      1;
    const score = engagement / Math.pow(ageHours + 2, 1.15);
    regular.push({ item, score });
  }

  regular.sort((a, b) => b.score - a.score);
  return [...pinned, ...regular.map((r) => r.item)];
}
