/**
 * Server-side governance enforcement for Teras & Klip.
 * Shared between public social mutations (`social-threads.functions.ts`)
 * and Super Admin controls (`social-admin.functions.ts`).
 */
import {
  DEFAULT_SOCIAL_GOVERNANCE_FLAGS,
  extractUrlHostname,
  findMatchedBlockedKeyword,
  isHostnameBlocked,
  type SocialGovernanceFlags,
  type SocialSanctionType,
} from "./social-threads.shared";

export type ActiveUserSanction = {
  id: string;
  sanctionType: SocialSanctionType;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
};

export type ActiveModerationRuleSets = {
  blockedDomains: string[];
  blockedKeywords: string[];
  reservedHandles: string[];
};

const FLAG_KEYS = Object.keys(DEFAULT_SOCIAL_GOVERNANCE_FLAGS) as Array<
  keyof SocialGovernanceFlags
>;

let cachedFlags: { value: SocialGovernanceFlags; expiresAt: number } | null = null;
let cachedRulesExt: { value: ExtendedRuleSets; expiresAt: number } | null = null;

export function invalidateSocialGovernanceCache(): void {
  cachedFlags = null;
  cachedRulesExt = null;
}

function parseBoolSetting(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const norm = raw.trim().toLowerCase();
    if (norm === "true" || norm === "1") return true;
    if (norm === "false" || norm === "0") return false;
  }
  return fallback;
}

function isMissingGovernanceRelation(err: unknown): boolean {
  const code = String((err as any)?.code ?? "");
  // Jangan anggap PGRST205 (reload cache skema sesaat) sebagai tabel hilang agar tetap fail-closed saat strict=true.
  return code === "42P01";
}

type ExtendedRuleSets = ActiveModerationRuleSets & {
  flaggedDomains?: string[];
  flaggedKeywords?: string[];
};

/** Load global social kill-switches & feature flags from `system_settings` (5s in-memory cache; never caches failed reads). */
export async function loadSocialGovernanceFlags(
  supabaseAdmin: any,
  opts?: { strict?: boolean },
): Promise<SocialGovernanceFlags> {
  const now = Date.now();
  if (cachedFlags && cachedFlags.expiresAt > now) return cachedFlags.value;

  const flags: SocialGovernanceFlags = { ...DEFAULT_SOCIAL_GOVERNANCE_FLAGS };
  const { data, error } = await supabaseAdmin
    .from("system_settings")
    .select("key, value")
    .in("key", FLAG_KEYS);
  if (error) {
    if (opts?.strict && !isMissingGovernanceRelation(error)) {
      throw new Error("GOVERNANCE_FLAGS_UNAVAILABLE");
    }
    // Jangan cache hasil gagal!
    return flags;
  }
  if (Array.isArray(data)) {
    for (const row of data as Array<{ key?: string; value?: unknown }>) {
      const key = row.key as keyof SocialGovernanceFlags | undefined;
      if (key && key in flags) {
        flags[key] = parseBoolSetting(row.value, DEFAULT_SOCIAL_GOVERNANCE_FLAGS[key]);
      }
    }
  }

  cachedFlags = { value: flags, expiresAt: now + 5_000 };
  return flags;
}

/** Load active moderation rules (`blocked_domain`, `blocked_keyword`, `reserved_handle`, plus `flag` rules). */
export async function loadActiveSocialRules(
  supabaseAdmin: any,
  opts?: { strict?: boolean },
): Promise<ExtendedRuleSets> {
  const now = Date.now();
  if (cachedRulesExt && cachedRulesExt.expiresAt > now) return cachedRulesExt.value;

  const result: ExtendedRuleSets = {
    blockedDomains: [],
    blockedKeywords: [],
    flaggedDomains: [],
    flaggedKeywords: [],
    reservedHandles: [
      "admin",
      "superadmin",
      "ebrystore",
      "official",
      "support",
      "moderator",
      "cs_ebrystore",
    ],
  };

  const { data, error } = await supabaseAdmin
    .from("social_moderation_rules")
    .select("rule_type, pattern, action")
    .eq("is_active", true);
  if (error) {
    if (opts?.strict && !isMissingGovernanceRelation(error)) {
      throw new Error("GOVERNANCE_RULES_UNAVAILABLE");
    }
    return result;
  }
  if (Array.isArray(data)) {
    const reservedSet = new Set<string>(result.reservedHandles);
    for (const row of data as Array<{ rule_type?: string; pattern?: string; action?: string }>) {
      const pat = String(row.pattern ?? "")
        .trim()
        .toLowerCase();
      if (!pat) continue;
      if (row.rule_type === "blocked_domain") {
        if (row.action === "flag") result.flaggedDomains!.push(pat);
        else result.blockedDomains.push(pat);
      } else if (row.rule_type === "blocked_keyword") {
        if (row.action === "flag") result.flaggedKeywords!.push(pat);
        else result.blockedKeywords.push(pat);
      } else if (row.rule_type === "reserved_handle") {
        reservedSet.add(pat);
      }
    }
    result.reservedHandles = Array.from(reservedSet);
  }

  cachedRulesExt = { value: result, expiresAt: now + 10_000 };
  return result;
}

/** Load non-revoked, non-expired social sanctions for a user. */
export async function getActiveUserSanctions(
  supabaseAdmin: any,
  userId: string,
  opts?: { strict?: boolean },
): Promise<ActiveUserSanction[]> {
  const { data, error } = await supabaseAdmin
    .from("social_user_sanctions")
    .select("id, sanction_type, reason, expires_at, created_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    if (opts?.strict && !isMissingGovernanceRelation(error)) {
      throw new Error("GOVERNANCE_SANCTIONS_UNAVAILABLE");
    }
    return [];
  }
  if (!Array.isArray(data)) return [];
  const nowMs = Date.now();
  return data
    .filter((row: any) => !row.expires_at || Date.parse(row.expires_at) > nowMs)
    .map((row: any) => ({
      id: String(row.id),
      sanctionType: row.sanction_type as SocialSanctionType,
      reason: String(row.reason ?? ""),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      createdAt: String(row.created_at),
    }));
}

function formatExpiryLabel(expiresAt: string | null): string {
  if (!expiresAt) return "hingga dicabut oleh Super Admin";
  const d = new Date(expiresAt);
  if (Number.isNaN(d.getTime())) return "sementara";
  return `hingga ${d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
}

export type SocialWriteCheckInput = {
  action: "post" | "reel_upload" | "profile_update" | "verify_request" | "interact";
  texts?: string[];
  freebieUrls?: string[];
  hasPoll?: boolean;
  hasAutoDm?: boolean;
  hasFreebie?: boolean;
  hasActiveStore?: boolean;
  requestedHandle?: string | null;
};

/** Unified server-side guardrail check before any user social write mutation (FAIL-CLOSED on DB errors). */
export async function checkSocialWriteGuard(
  supabaseAdmin: any,
  userId: string,
  input: SocialWriteCheckInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let flags: SocialGovernanceFlags;
  let sanctions: ActiveUserSanction[];
  let rules: ExtendedRuleSets;
  try {
    [flags, sanctions, rules] = await Promise.all([
      loadSocialGovernanceFlags(supabaseAdmin, { strict: true }),
      getActiveUserSanctions(supabaseAdmin, userId, { strict: true }),
      loadActiveSocialRules(supabaseAdmin, { strict: true }),
    ]);
  } catch {
    return {
      ok: false,
      error: "Layanan moderasi keamanan sedang tidak tersedia sementara. Coba lagi sebentar.",
    };
  }

  if (!flags.social_enabled) {
    return {
      ok: false,
      error: "Fitur Teras & Klip sedang dinonaktifkan sementara oleh pengelola.",
    };
  }
  if (flags.social_read_only && input.action !== "verify_request") {
    return {
      ok: false,
      error:
        "Teras sedang dalam mode baca-saja sementara. Anda tetap dapat membaca kiriman, tetapi publikasi dijeda.",
    };
  }

  const suspend = sanctions.find((s) => s.sanctionType === "social_suspend");
  if (suspend) {
    const { recordSecurityEvent } = await import("./security-event.server");
    await recordSecurityEvent({
      eventType: "teras_suspended_write_attempt",
      severity: "MEDIUM",
      category: "access_denial",
      actorUserId: userId,
      endpoint: `serverFn:social:${input.action}`,
      actionName: `social.${input.action}`,
      statusCode: 403,
      reasonCode: "USER_SUSPENDED",
      sourceSystem: "server_fn",
    });
    return {
      ok: false,
      error: `Akses sosial akun Anda ditangguhkan ${formatExpiryLabel(suspend.expiresAt)}. Alasan: ${suspend.reason}`,
    };
  }

  if (input.action === "post" || input.action === "reel_upload") {
    if (!flags.social_posting_enabled) {
      return { ok: false, error: "Publikasi kiriman dan balasan baru sedang dijeda sementara." };
    }
    const mute = sanctions.find((s) => s.sanctionType === "mute_post");
    if (mute) {
      return {
        ok: false,
        error: `Akun Anda sedang dibatasi untuk membuat kiriman baru ${formatExpiryLabel(mute.expiresAt)}.`,
      };
    }
    if (input.hasPoll && !flags.social_polls_enabled) {
      return { ok: false, error: "Pembuatan polling sedang dinonaktifkan sementara." };
    }
    if (input.hasAutoDm) {
      if (!flags.social_autodm_enabled) {
        return { ok: false, error: "Fitur Auto-DM sedang dinonaktifkan sementara." };
      }
      if (flags.social_autodm_seller_only && !input.hasActiveStore) {
        return {
          ok: false,
          error: "Auto-DM hanya tersedia bagi akun yang memiliki Toko aktif di Ebrystore.",
        };
      }
      const banAutoDm = sanctions.find((s) => s.sanctionType === "ban_autodm");
      if (banAutoDm) {
        return {
          ok: false,
          error: `Fitur Auto-DM akun Anda sedang dibatasi ${formatExpiryLabel(banAutoDm.expiresAt)}.`,
        };
      }
    }
    if (input.hasFreebie) {
      if (!flags.social_freebie_enabled) {
        return { ok: false, error: "Tautan Freebie sedang dinonaktifkan sementara." };
      }
      const banFreebie = sanctions.find((s) => s.sanctionType === "ban_freebie");
      if (banFreebie) {
        return {
          ok: false,
          error: `Fitur tautan Freebie akun Anda sedang dibatasi ${formatExpiryLabel(banFreebie.expiresAt)}.`,
        };
      }
      for (const url of input.freebieUrls ?? []) {
        const host = extractUrlHostname(url);
        const blocked = isHostnameBlocked(host, rules.blockedDomains);
        if (blocked) {
          const { recordSecurityEvent } = await import("./security-event.server");
          await recordSecurityEvent({
            eventType: "teras_blocked_domain_attempt",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: userId,
            endpoint: `serverFn:social:${input.action}`,
            actionName: "social.freebie",
            statusCode: 400,
            reasonCode: "BLOCKED_DOMAIN_FREEBIE",
            sourceSystem: "server_fn",
            metadata: { domain: blocked },
          });
          return {
            ok: false,
            error: `Domain tautan Freebie (${blocked}) diblokir oleh kebijakan keamanan Ebrystore.`,
          };
        }
      }
    }
  }

  // Pindai teks untuk semua aksi yang membawa teks (post, reel_upload, maupun interact seperti catatan Tip)
  if (
    (input.action === "post" || input.action === "reel_upload" || input.action === "interact") &&
    Array.isArray(input.texts) &&
    input.texts.length > 0
  ) {
    for (const text of input.texts) {
      const embeddedUrls = text.match(/https?:\/\/[^\s<>")']+/gi) ?? [];
      for (const rawUrl of embeddedUrls) {
        const host = extractUrlHostname(rawUrl);
        const blocked = isHostnameBlocked(host, rules.blockedDomains);
        if (blocked) {
          const { recordSecurityEvent } = await import("./security-event.server");
          await recordSecurityEvent({
            eventType: "teras_blocked_domain_attempt",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: userId,
            endpoint: `serverFn:social:${input.action}`,
            actionName: `social.${input.action}`,
            statusCode: 400,
            reasonCode: "BLOCKED_DOMAIN_BODY",
            sourceSystem: "server_fn",
            metadata: { domain: blocked },
          });
          return {
            ok: false,
            error: `Tautan ke domain (${blocked}) diblokir oleh kebijakan keamanan Ebrystore.`,
          };
        }
      }
      const matched = findMatchedBlockedKeyword(text, rules.blockedKeywords);
      if (matched) {
        const { recordSecurityEvent } = await import("./security-event.server");
        await recordSecurityEvent({
          eventType: "teras_blocked_keyword_attempt",
          severity: "MEDIUM",
          category: "security_violation",
          actorUserId: userId,
          endpoint: `serverFn:social:${input.action}`,
          actionName: `social.${input.action}`,
          statusCode: 400,
          reasonCode: "BLOCKED_KEYWORD",
          sourceSystem: "server_fn",
          metadata: { matched },
        });
        return {
          ok: false,
          error: "Konten mengandung kata kunci yang dibatasi kebijakan keamanan komunitas.",
        };
      }
      const flaggedKw = findMatchedBlockedKeyword(text, rules.flaggedKeywords ?? []);
      const flaggedDom = embeddedUrls
        .map((u) => isHostnameBlocked(extractUrlHostname(u), rules.flaggedDomains ?? []))
        .find(Boolean);
      if (flaggedKw || flaggedDom) {
        const { recordSecurityEvent } = await import("./security-event.server");
        await recordSecurityEvent({
          eventType: "teras_content_flagged",
          severity: "MEDIUM",
          category: "suspicious_activity",
          actorUserId: userId,
          endpoint: `serverFn:social:${input.action}`,
          actionName: `social.${input.action}.flag`,
          statusCode: 200,
          reasonCode: flaggedDom ? "FLAGGED_DOMAIN" : "FLAGGED_KEYWORD",
          sourceSystem: "server_fn",
          metadata: { flaggedKw: flaggedKw ?? null, flaggedDom: flaggedDom ?? null },
        });
      }
    }
  }

  if (input.action === "reel_upload") {
    if (!flags.social_reels_upload_enabled) {
      return { ok: false, error: "Unggahan video Klip baru sedang dijeda sementara." };
    }
    const banReel = sanctions.find((s) => s.sanctionType === "ban_reel");
    if (banReel) {
      return {
        ok: false,
        error: `Unggahan video Klip akun Anda sedang dibatasi ${formatExpiryLabel(banReel.expiresAt)}.`,
      };
    }
  }

  if (input.action === "profile_update") {
    if (input.requestedHandle) {
      const clean = input.requestedHandle.trim().toLowerCase();
      if (rules.reservedHandles.includes(clean)) {
        const { recordSecurityEvent } = await import("./security-event.server");
        await recordSecurityEvent({
          eventType: "teras_reserved_handle_attempt",
          severity: "MEDIUM",
          category: "security_violation",
          actorUserId: userId,
          endpoint: "serverFn:social:profile_update",
          actionName: "social.profile.update",
          statusCode: 400,
          reasonCode: "RESERVED_HANDLE",
          sourceSystem: "server_fn",
          metadata: { requestedHandle: clean },
        });
        return {
          ok: false,
          error: "Handle ini dilindungi sistem dan tidak dapat digunakan.",
        };
      }
    }
    for (const text of input.texts ?? []) {
      const embeddedUrls = text.match(/https?:\/\/[^\s<>")']+/gi) ?? [];
      for (const rawUrl of embeddedUrls) {
        const blockedDom = isHostnameBlocked(extractUrlHostname(rawUrl), rules.blockedDomains);
        if (blockedDom) {
          return {
            ok: false,
            error: `Domain (${blockedDom}) diblokir oleh kebijakan keamanan komunitas.`,
          };
        }
      }
      const matched = findMatchedBlockedKeyword(text, rules.blockedKeywords);
      if (matched) {
        return {
          ok: false,
          error: "Profil mengandung kata yang dibatasi kebijakan keamanan komunitas.",
        };
      }
    }
  }

  if (input.action === "verify_request") {
    if (!flags.social_verification_applications_enabled) {
      return {
        ok: false,
        error: "Pengajuan verifikasi Centang Biru sedang ditutup sementara.",
      };
    }
    const blockingSanction = sanctions.find((s) => s.sanctionType !== "warning");
    if (blockingSanction) {
      return {
        ok: false,
        error: "Akun dengan pembatasan sosial aktif belum dapat mengajukan verifikasi.",
      };
    }
    for (const url of input.freebieUrls ?? []) {
      const blocked = isHostnameBlocked(extractUrlHostname(url), rules.blockedDomains);
      if (blocked) {
        return {
          ok: false,
          error: `Domain tautan bukti (${blocked}) diblokir oleh kebijakan keamanan.`,
        };
      }
    }
    for (const text of input.texts ?? []) {
      if (findMatchedBlockedKeyword(text, rules.blockedKeywords)) {
        return {
          ok: false,
          error: "Catatan pengajuan mengandung kata kunci yang dibatasi.",
        };
      }
    }
  }

  return { ok: true };
}
