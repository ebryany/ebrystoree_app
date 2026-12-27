import crypto from "node:crypto";
import type { Context } from "hono";
import type { DbClient } from "./supabase.js";

export type SocSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SocCategory = "access_denial" | "suspicious_activity" | "security_violation";

export interface MobileSecurityEventInput {
  admin: DbClient | null;
  c?: Context;
  eventType: string;
  severity: SocSeverity;
  category: SocCategory;
  endpoint?: string;
  reasonCode: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  actorEmail?: string | null;
  actionName?: string | null;
  targetResourceType?: string | null;
  targetResourceId?: string | null;
  statusCode?: number;
  dedupKey?: string | null;
  metadata?: Record<string, unknown>;
}

const SENSITIVE_KEY_RE =
  /pass(word|phrase)?|token|secret|cookie|authorization|auth_header|api[_-]?key|signature|jwt|session|card|cvv|pin|private[_-]?key|credential/i;

const HONEYPOT_EXACT = new Set([
  "/.env",
  "/wp-login.php",
  "/wp-admin",
  "/phpmyadmin",
  "/.git/config",
  "/xmlrpc.php",
  "/backup.sql",
  "/mcp",
  "/config.json",
  "/admin",
  "/as/ai",
  "/as/scale",
]);

const HONEYPOT_PREFIXES = [
  "/.env.",
  "/phpmyadmin/",
  "/pma/",
  "/.git/",
  "/as/see/",
  "/as/ai/",
  "/as/scale/",
  "/see/as/",
  "/wp-admin/",
];

const IP_BLOCK_CACHE_TTL_MS = 15_000;
let ipBlockCache: { loadedAt: number; ips: Set<string> } = { loadedAt: 0, ips: new Set() };
let ipBlockLoading: Promise<Set<string>> | null = null;

export function generateMobileRequestId(): string {
  const ts = Date.now().toString(36);
  const hex = crypto.randomBytes(4).toString("hex");
  return `mob-${ts}-${hex}`;
}

export function extractClientIp(c?: Context): string | null {
  if (!c) return null;
  const cf = c.req.header("cf-connecting-ip")?.trim();
  if (cf) return cf.slice(0, 80);
  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 80);
  const xff = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff.slice(0, 80);
  return null;
}

export function maskEmailSafe(email: string | null | undefined): string | null {
  if (!email || typeof email !== "string") return null;
  const trimmed = email.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!domain) return null;
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`.slice(0, 120);
}

function redactStr(raw: string): string {
  const cleaned = raw
    .replace(/Bearer\s+[A-Za-z0-9\-_.~+/=]+/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, "[REDACTED_JWT]");
  return cleaned.length > 280 ? `${cleaned.slice(0, 277)}...` : cleaned;
}

function sanitizeVal(val: unknown, depth: number): unknown {
  if (val === null || val === undefined) return null;
  if (typeof val === "string") return redactStr(val);
  if (typeof val === "number" || typeof val === "boolean") return val;
  if (depth >= 3) return "[TRUNCATED]";
  if (Array.isArray(val)) return val.slice(0, 16).map((v) => sanitizeVal(v, depth + 1));
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>).slice(0, 24)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : sanitizeVal(v, depth + 1);
    }
    return out;
  }
  return String(val).slice(0, 120);
}

export function isMobileHoneypotPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (HONEYPOT_EXACT.has(lower)) return true;
  return HONEYPOT_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Sinkronisasi IP Blocklist SOC (`public.security_ip_blocks`) dengan cache 15 detik
 * sehingga pemblokiran IP dari Dashboard SOC langsung efektif di `api.ebrystore.my.id`.
 */
export async function isIpBlockedInSoc(admin: DbClient | null, ip: string | null): Promise<boolean> {
  if (!admin || !ip) return false;
  const now = Date.now();
  if (now - ipBlockCache.loadedAt < IP_BLOCK_CACHE_TTL_MS) {
    return ipBlockCache.ips.has(ip);
  }
  if (!ipBlockLoading) {
    ipBlockLoading = (async () => {
      try {
        const nowIso = new Date().toISOString();
        const { data, error } = await (admin as any)
          .from("security_ip_blocks")
          .select("ip_address, expires_at")
          .eq("is_active", true)
          .limit(500);
        if (!error && Array.isArray(data)) {
          const nextSet = new Set<string>();
          for (const row of data as Array<{ ip_address?: string; expires_at?: string | null }>) {
            if (!row.ip_address) continue;
            if (row.expires_at && String(row.expires_at) <= nowIso) continue;
            nextSet.add(String(row.ip_address).trim());
          }
          ipBlockCache = { loadedAt: Date.now(), ips: nextSet };
        }
      } catch {
        // Fail-open pada gangguan query blocklist agar pengguna sah tidak terblokir
      } finally {
        ipBlockLoading = null;
      }
      return ipBlockCache.ips;
    })();
  }
  const ips = await ipBlockLoading;
  return ips.has(ip);
}

export function clearSocIpBlockCache(): void {
  ipBlockCache = { loadedAt: 0, ips: new Set() };
}

/**
 * Catat security event dari Mobile API langsung ke `public.record_security_event`
 * agar tampil real-time di Dashboard SOC (`/as/see/securityserv/*`) beserta korelasi alert otomatis.
 * Non-blocking & fail-safe: tidak menambah latensi respons API.
 */
export function emitMobileSecurityEvent(input: MobileSecurityEventInput): void {
  const admin = input.admin;
  if (!admin) return;

  const c = input.c;
  const requestId = (
    (c?.get("requestId" as never) as string | undefined) ||
    c?.req.header("x-request-id")?.trim() ||
    generateMobileRequestId()
  ).slice(0, 80);
  const ipAddress = extractClientIp(c);
  const uaRaw = c?.req.header("user-agent") ?? "";
  const userAgent = uaRaw.replace(/[\r\n\t]/g, " ").trim().slice(0, 300) || null;
  const httpMethod = (c?.req.method || "POST").toUpperCase().slice(0, 16);
  const endpoint = String(input.endpoint || c?.req.path || "/").slice(0, 240);
  const actorUserId = input.actorUserId ?? (c?.get("userId" as never) as string | undefined) ?? null;
  const actorEmail = input.actorEmail ?? (c?.get("userEmail" as never) as string | undefined) ?? null;
  const appVersion = c?.req.header("x-app-version")?.trim().slice(0, 32) ?? null;

  const sanitizedMetadata = sanitizeVal(
    {
      channel: "mobile_api",
      ...(appVersion ? { appVersion } : {}),
      ...(input.metadata ?? {}),
    },
    0,
  ) as Record<string, unknown>;

  const dedupKey = (
    input.dedupKey ||
    `${input.eventType}:${actorUserId ?? ipAddress ?? "anon"}:${endpoint}:${input.reasonCode}`
  ).slice(0, 240);

  void (async () => {
    try {
      const sb = admin as any;
      const { error } = await sb.rpc("record_security_event", {
        _event_type: input.eventType.slice(0, 80),
        _severity: input.severity,
        _category: input.category,
        _endpoint: endpoint,
        _reason_code: input.reasonCode.slice(0, 80),
        _request_id: requestId,
        _actor_user_id: actorUserId,
        _actor_role: input.actorRole?.slice(0, 80) ?? null,
        _actor_email_masked: maskEmailSafe(actorEmail),
        _ip_address: ipAddress,
        _user_agent: userAgent,
        _http_method: httpMethod,
        _route_template: endpoint,
        _action_name: input.actionName?.slice(0, 120) ?? null,
        _target_resource_type: input.targetResourceType?.slice(0, 80) ?? null,
        _target_resource_id: input.targetResourceId?.slice(0, 120) ?? null,
        _status_code: input.statusCode ?? 403,
        _source_system: "mobile_api",
        _dedup_key: dedupKey,
        _sanitized_metadata: sanitizedMetadata,
      });
      if (error) {
        await sb.from("security_events").insert({
          event_type: input.eventType.slice(0, 80),
          severity: input.severity,
          category: input.category,
          actor_user_id: actorUserId,
          actor_role: input.actorRole?.slice(0, 80) ?? null,
          actor_email_masked: maskEmailSafe(actorEmail),
          ip_address: ipAddress,
          user_agent: userAgent,
          http_method: httpMethod,
          endpoint,
          route_template: endpoint,
          action_name: input.actionName?.slice(0, 120) ?? null,
          target_resource_type: input.targetResourceType?.slice(0, 80) ?? null,
          target_resource_id: input.targetResourceId?.slice(0, 120) ?? null,
          status_code: input.statusCode ?? 403,
          reason_code: input.reasonCode.slice(0, 80),
          request_id: requestId,
          source_system: "mobile_api",
          dedup_key: dedupKey,
          sanitized_metadata: sanitizedMetadata,
        });
      }
    } catch {
      // Fail-safe: kegagalan telemetri tidak pernah mengganggu respons user
    }
  })();
}

/**
 * Atomic PostgreSQL rate limiter (`public.check_rate_limit`) yang sinkron langsung dengan
 * Dashboard SOC (`/as/see/securityserv/ratelimit`).
 * Untuk bucket finansial (`failClosed = true`), gangguan DB menolak request secara aman.
 */
export async function checkAtomicDbRateLimit(params: {
  admin: DbClient | null;
  bucket: string;
  subject: string;
  limit: number;
  windowSeconds: number;
  failClosed?: boolean;
}): Promise<{ allowed: boolean; unavailable?: boolean }> {
  const { admin, bucket, subject, limit, windowSeconds, failClosed = false } = params;
  if (!admin) return failClosed ? { allowed: false, unavailable: true } : { allowed: true };
  try {
    const { data, error } = await (admin as any).rpc("check_rate_limit", {
      _bucket: bucket,
      _subject: subject,
      _limit: limit,
      _window_seconds: windowSeconds,
    });
    if (error) {
      return failClosed ? { allowed: false, unavailable: true } : { allowed: true };
    }
    if (!data || typeof (data as { allowed?: unknown }).allowed !== "boolean") {
      return failClosed ? { allowed: false, unavailable: true } : { allowed: true };
    }
    return { allowed: Boolean((data as { allowed: boolean }).allowed) };
  } catch {
    return failClosed ? { allowed: false, unavailable: true } : { allowed: true };
  }
}
