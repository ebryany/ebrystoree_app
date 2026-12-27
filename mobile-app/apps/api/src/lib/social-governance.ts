import type { Context } from "hono";
import type { SocialGovernanceFlagsDTO } from "@ebrystore/shared";
import type { DbClient } from "./supabase.js";
import { emitMobileSecurityEvent } from "./soc-telemetry.js";

export const DEFAULT_SOCIAL_FLAGS: SocialGovernanceFlagsDTO = {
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

const FLAG_KEYS = Object.keys(DEFAULT_SOCIAL_FLAGS) as Array<keyof SocialGovernanceFlagsDTO>;
const FLAGS_TTL_MS = 5_000;
const RULES_TTL_MS = 10_000;

let flagsCache: { loadedAt: number; value: SocialGovernanceFlagsDTO } | null = null;
let rulesCache: {
  loadedAt: number;
  blockedDomains: Array<{ pattern: string; action: "block" | "flag" }>;
  blockedKeywords: Array<{ pattern: string; action: "block" | "flag" }>;
  reservedHandles: Set<string>;
} | null = null;

function parseBoolFlag(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "true" || lower === "1") return true;
    if (lower === "false" || lower === "0") return false;
  }
  return fallback;
}

/**
 * Memuat 9 kill-switch governance Social Studio (`public.system_settings`) secara sinkron
 * dengan `/see/as/socialadmin/pengaturan`.
 * Mode `strict: true` bersifat fail-closed bila terjadi gangguan DB pada mutasi tulis.
 */
export async function loadMobileSocialFlags(
  admin: DbClient | null,
  opts?: { strict?: boolean },
): Promise<SocialGovernanceFlagsDTO> {
  if (!admin) {
    if (opts?.strict) throw new Error("SOCIAL_GOVERNANCE_UNAVAILABLE");
    return { ...DEFAULT_SOCIAL_FLAGS };
  }
  const now = Date.now();
  if (flagsCache && now - flagsCache.loadedAt < FLAGS_TTL_MS) {
    return flagsCache.value;
  }

  const { data, error } = await (admin as any)
    .from("system_settings")
    .select("key, value")
    .in("key", FLAG_KEYS);

  if (error) {
    if (opts?.strict) {
      throw new Error("SOCIAL_GOVERNANCE_UNAVAILABLE");
    }
    return flagsCache?.value ?? { ...DEFAULT_SOCIAL_FLAGS };
  }

  const next: SocialGovernanceFlagsDTO = { ...DEFAULT_SOCIAL_FLAGS };
  for (const row of (data ?? []) as Array<{ key?: string; value?: unknown }>) {
    const k = row.key as keyof SocialGovernanceFlagsDTO | undefined;
    if (k && k in DEFAULT_SOCIAL_FLAGS) {
      next[k] = parseBoolFlag(row.value, DEFAULT_SOCIAL_FLAGS[k]);
    }
  }
  flagsCache = { loadedAt: now, value: next };
  return next;
}

async function loadModerationRules(admin: DbClient, strict: boolean) {
  const now = Date.now();
  if (rulesCache && now - rulesCache.loadedAt < RULES_TTL_MS) {
    return rulesCache;
  }
  const { data, error } = await (admin as any)
    .from("social_moderation_rules")
    .select("rule_type, pattern, action")
    .eq("is_active", true)
    .limit(200);

  if (error) {
    // Jika tabel belum tersedia di target test, biarkan kosong; selain itu fail-closed saat strict.
    const msg = String(error.message ?? "");
    if (strict && !msg.includes("does not exist")) {
      throw new Error("SOCIAL_MODERATION_RULES_UNAVAILABLE");
    }
    return {
      loadedAt: now,
      blockedDomains: [],
      blockedKeywords: [],
      reservedHandles: new Set<string>(),
    };
  }

  const blockedDomains: Array<{ pattern: string; action: "block" | "flag" }> = [];
  const blockedKeywords: Array<{ pattern: string; action: "block" | "flag" }> = [];
  const reservedHandles = new Set<string>();

  for (const row of (data ?? []) as Array<{ rule_type?: string; pattern?: string; action?: string }>) {
    const pattern = String(row.pattern ?? "").trim().toLowerCase();
    if (!pattern) continue;
    const action = row.action === "flag" ? "flag" : "block";
    if (row.rule_type === "blocked_domain") blockedDomains.push({ pattern, action });
    else if (row.rule_type === "blocked_keyword") blockedKeywords.push({ pattern, action });
    else if (row.rule_type === "reserved_handle") reservedHandles.add(pattern);
  }

  rulesCache = { loadedAt: now, blockedDomains, blockedKeywords, reservedHandles };
  return rulesCache;
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi);
  return matches ? matches.slice(0, 100) : [];
}

function normalizeDomainPattern(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "")
    .replace(/\.+$/, "");
}

function hostMatchesDomain(rawUrl: string, domainPattern: string): boolean {
  const cleanPattern = normalizeDomainPattern(domainPattern);
  if (!cleanPattern) return false;
  try {
    const host = new URL(rawUrl)
      .hostname.toLowerCase()
      .replace(/^www\./, "")
      .replace(/\.+$/, "");
    return host === cleanPattern || host.endsWith(`.${cleanPattern}`);
  } catch {
    return rawUrl.toLowerCase().includes(cleanPattern);
  }
}

export type SocialGuardAction = "post" | "reel_upload" | "interact" | "profile_update";

export type SocialGuardResult =
  | { ok: true }
  | { ok: false; code: string; message: string; status: 403 | 503 };

/**
 * Penjaga tulis Teras Mobile 1:1 dengan `src/lib/social-governance.server.ts`:
 * - Fail-closed pada error DB governance.
 * - Menerapkan kill-switch Social Studio (`social_enabled`, `social_read_only`, `social_posting_enabled`, `social_reels_upload_enabled`).
 * - Menerapkan sanksi kreator (`social_suspend`, `mute_post`, `ban_reel`).
 * - Menerapkan aturan moderasi dinamis (`blocked_domain`, `blocked_keyword`, `reserved_handle`).
 * - Mengirim sinyal `teras_*` langsung ke Dashboard SOC (`/as/see/securityserv/teras`).
 */
export async function checkMobileSocialWriteGuard(params: {
  admin: DbClient | null;
  c: Context;
  userId: string;
  action: SocialGuardAction;
  textToScan?: string;
  handle?: string;
  hasPoll?: boolean;
}): Promise<SocialGuardResult> {
  const { admin, c, userId, action, textToScan = "", handle, hasPoll = false } = params;
  if (!admin) {
    return {
      ok: false,
      code: "SOCIAL_GOVERNANCE_UNAVAILABLE",
      message: "Pemeriksaan keamanan Teras sedang tidak tersedia. Coba lagi sebentar.",
      status: 503,
    };
  }

  try {
    const nowIso = new Date().toISOString();
    const [flags, sanctionsRes, rules] = await Promise.all([
      loadMobileSocialFlags(admin, { strict: true }),
      (admin as any)
        .from("social_user_sanctions")
        .select("id, sanction_type, expires_at")
        .eq("user_id", userId)
        .is("revoked_at", null)
        .limit(10),
      loadModerationRules(admin, true),
    ]);

    if (sanctionsRes.error && !String(sanctionsRes.error.message ?? "").includes("does not exist")) {
      return {
        ok: false,
        code: "SOCIAL_GOVERNANCE_UNAVAILABLE",
        message: "Pemeriksaan keamanan Teras sedang sibuk. Coba lagi sebentar.",
        status: 503,
      };
    }

    if (!flags.social_enabled) {
      return {
        ok: false,
        code: "SOCIAL_DISABLED",
        message: "Fitur Teras sedang dinonaktifkan sementara oleh pengelola.",
        status: 403,
      };
    }

    if (flags.social_read_only) {
      return {
        ok: false,
        code: "SOCIAL_READ_ONLY",
        message: "Teras sedang dalam mode baca-saja sementara.",
        status: 403,
      };
    }

    if ((action === "post" || action === "reel_upload") && !flags.social_posting_enabled) {
      return {
        ok: false,
        code: "SOCIAL_POSTING_DISABLED",
        message: "Pembuatan utas baru sedang dijeda sementara oleh pengelola.",
        status: 403,
      };
    }

    if ((action === "post" || action === "reel_upload") && hasPoll && !flags.social_polls_enabled) {
      return {
        ok: false,
        code: "SOCIAL_POLLS_DISABLED",
        message: "Pembuatan polling sedang dinonaktifkan sementara oleh pengelola.",
        status: 403,
      };
    }

    if (action === "reel_upload" && !flags.social_reels_upload_enabled) {
      return {
        ok: false,
        code: "SOCIAL_REELS_DISABLED",
        message: "Unggah Klip Reels sedang dinonaktifkan sementara oleh pengelola.",
        status: 403,
      };
    }

    const activeSanctions = ((sanctionsRes.data ?? []) as Array<{
      sanction_type?: string;
      expires_at?: string | null;
    }>).filter((s) => !s.expires_at || String(s.expires_at) > nowIso);

    const hasSanction = (t: string) => activeSanctions.some((s) => s.sanction_type === t);

    if (hasSanction("social_suspend")) {
      emitMobileSecurityEvent({
        admin,
        c,
        eventType: "teras_suspended_write_attempt",
        severity: "MEDIUM",
        category: "access_denial",
        reasonCode: "USER_SUSPENDED",
        actionName: `social.${action}`,
        actorUserId: userId,
        statusCode: 403,
      });
      return {
        ok: false,
        code: "SOCIAL_SANCTION_ACTIVE",
        message: "Akun Teras Anda sedang ditangguhkan oleh tim moderasi.",
        status: 403,
      };
    }

    if ((action === "post" || action === "reel_upload") && hasSanction("mute_post")) {
      return {
        ok: false,
        code: "SOCIAL_SANCTION_ACTIVE",
        message: "Akun Teras Anda sedang dalam pembatasan pengiriman utas.",
        status: 403,
      };
    }

    if (action === "reel_upload" && hasSanction("ban_reel")) {
      return {
        ok: false,
        code: "SOCIAL_SANCTION_ACTIVE",
        message: "Akun Anda sedang tidak dapat mengunggah Klip Reels.",
        status: 403,
      };
    }

    if (handle) {
      const cleanHandle = handle.trim().toLowerCase().replace(/^@/, "");
      if (rules.reservedHandles.has(cleanHandle)) {
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "teras_reserved_handle_attempt",
          severity: "MEDIUM",
          category: "security_violation",
          reasonCode: "RESERVED_HANDLE",
          actionName: "social.profile_update",
          actorUserId: userId,
          statusCode: 403,
          metadata: { handle: cleanHandle },
        });
        return {
          ok: false,
          code: "RESERVED_HANDLE",
          message: "Username tersebut dicadangkan oleh sistem.",
          status: 403,
        };
      }
    }

    if (textToScan) {
      const lowerText = textToScan.toLowerCase();
      const urls = extractUrls(textToScan);

      for (const rule of rules.blockedDomains) {
        const matched = urls.some((u) => hostMatchesDomain(u, rule.pattern));
        if (!matched) continue;
        if (rule.action === "block") {
          emitMobileSecurityEvent({
            admin,
            c,
            eventType: "teras_blocked_domain_attempt",
            severity: "HIGH",
            category: "security_violation",
            reasonCode: "BLOCKED_DOMAIN",
            actionName: `social.${action}`,
            actorUserId: userId,
            statusCode: 403,
            metadata: { domain: rule.pattern },
          });
          return {
            ok: false,
            code: "BLOCKED_DOMAIN",
            message: "Tautan yang Anda masukkan tidak diizinkan oleh kebijakan moderasi.",
            status: 403,
          };
        }
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "teras_content_flagged",
          severity: "MEDIUM",
          category: "suspicious_activity",
          reasonCode: "FLAGGED_DOMAIN",
          actionName: `social.${action}`,
          actorUserId: userId,
          statusCode: 200,
          metadata: { domain: rule.pattern },
        });
      }

      for (const rule of rules.blockedKeywords) {
        if (!lowerText.includes(rule.pattern)) continue;
        if (rule.action === "block") {
          emitMobileSecurityEvent({
            admin,
            c,
            eventType: "teras_blocked_keyword_attempt",
            severity: "MEDIUM",
            category: "security_violation",
            reasonCode: "BLOCKED_KEYWORD",
            actionName: `social.${action}`,
            actorUserId: userId,
            statusCode: 403,
            metadata: { rulePattern: rule.pattern.slice(0, 32) },
          });
          return {
            ok: false,
            code: "BLOCKED_KEYWORD",
            message: "Konten mengandung kata yang dibatasi oleh aturan komunitas Teras.",
            status: 403,
          };
        }
        emitMobileSecurityEvent({
          admin,
          c,
          eventType: "teras_content_flagged",
          severity: "MEDIUM",
          category: "suspicious_activity",
          reasonCode: "FLAGGED_KEYWORD",
          actionName: `social.${action}`,
          actorUserId: userId,
          statusCode: 200,
          metadata: { rulePattern: rule.pattern.slice(0, 32) },
        });
      }
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      code: "SOCIAL_GOVERNANCE_UNAVAILABLE",
      message: "Pemeriksaan keamanan Teras sedang sibuk. Coba lagi sebentar.",
      status: 503,
    };
  }
}

export function clearSocialGovernanceCaches(): void {
  flagsCache = null;
  rulesCache = null;
}
