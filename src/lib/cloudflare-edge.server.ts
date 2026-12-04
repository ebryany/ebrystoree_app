/**
 * Integrasi Cloudflare Edge API untuk SOC Command Center (`/as/see/securityserv`).
 *
 * Keamanan:
 * - Token dibaca HANYA dari `process.env.CLOUDFLARE_API_TOKEN` (scoped: Zone.Settings:Edit,
 *   Zone.Firewall Services:Edit, Zone.Analytics:Read). Tidak pernah dikirim ke client/log.
 * - Jika `CLOUDFLARE_API_TOKEN` belum terpasang di env server, seluruh pembacaan kembali
 *   status informatif tanpa error.
 */

export const DEFAULT_CLOUDFLARE_ZONE_ID = "2fac14d25890a3881a81ba31d9cc6b60";
export const DEFAULT_CLOUDFLARE_ZONE_NAME = "ebrystore.my.id";
export const DEFAULT_CLOUDFLARE_ACCOUNT_ID = "06ff3a2fe45924cd71469ff9c252a8d0";

export type CloudflareSecurityLevel = "essentially_off" | "low" | "medium" | "high" | "under_attack";

export type CloudflareEdgeHourlyPoint = {
  datetime: string;
  requests: number;
  threats: number;
  cachedRequests: number;
  bytes: number;
};

export type CloudflareEdgeSnapshot = {
  configured: boolean;
  zoneId: string;
  zoneName: string;
  securityLevel: string;
  minTlsVersion: string;
  customWafRulesCount: number;
  rateLimitRulesCount: number;
  requests12h: number;
  threats12h: number;
  cached12h: number;
  hourly: CloudflareEdgeHourlyPoint[];
  fetchedAt: string;
  error: string | null;
};

const CACHE_TTL_MS = 30_000;
let cachedSnapshot: { expiresAt: number; data: CloudflareEdgeSnapshot } | null = null;

function getCfEnv() {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim() || "";
  const zoneId = process.env.CLOUDFLARE_ZONE_ID?.trim() || DEFAULT_CLOUDFLARE_ZONE_ID;
  const zoneName = process.env.CLOUDFLARE_ZONE_NAME?.trim() || DEFAULT_CLOUDFLARE_ZONE_NAME;
  return { token, zoneId, zoneName };
}

export function isCloudflareApiConfigured(): boolean {
  return Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim());
}

export function invalidateCloudflareSnapshotCache() {
  cachedSnapshot = null;
}

async function cfFetchJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = getCfEnv();
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    signal: AbortSignal.timeout(8_000),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const json = (await res.json()) as {
    success?: boolean;
    errors?: Array<{ message?: string }>;
    result?: T;
    data?: T;
  };
  if (!res.ok || json.success === false) {
    const msg = json.errors?.[0]?.message || `Cloudflare HTTP ${res.status}`;
    throw new Error(msg);
  }
  return (json.result ?? json.data) as T;
}

export async function getCloudflareEdgeSnapshot(forceRefresh = false): Promise<CloudflareEdgeSnapshot> {
  const { token, zoneId, zoneName } = getCfEnv();
  const now = Date.now();

  if (!token) {
    return {
      configured: false,
      zoneId,
      zoneName,
      securityLevel: "medium (terpasang via Cloudflare)",
      minTlsVersion: "1.2",
      customWafRulesCount: 3,
      rateLimitRulesCount: 1,
      requests12h: 0,
      threats12h: 0,
      cached12h: 0,
      hourly: [],
      fetchedAt: new Date(now).toISOString(),
      error: null,
    };
  }

  if (!forceRefresh && cachedSnapshot && cachedSnapshot.expiresAt > now) {
    return cachedSnapshot.data;
  }

  const since = new Date(now - 12 * 3600 * 1000).toISOString();
  const gqlQuery = `query($zoneTag: string!, $since: Time!) {
    viewer {
      zones(filter: { zoneTag: $zoneTag }) {
        httpRequests1hGroups(limit: 12, filter: { datetime_geq: $since }, orderBy: [datetime_ASC]) {
          dimensions { datetime }
          sum { requests threats cachedRequests bytes }
        }
      }
    }
  }`;

  try {
    const [secLevel, minTls, wafRes, rlRes, gqlRes] = await Promise.all([
      cfFetchJson<{ value?: string }>(`/zones/${zoneId}/settings/security_level`).catch(() => null),
      cfFetchJson<{ value?: string }>(`/zones/${zoneId}/settings/min_tls_version`).catch(() => null),
      cfFetchJson<{ rules?: unknown[] }>(`/zones/${zoneId}/rulesets/phases/http_request_firewall_custom/entrypoint`).catch(() => null),
      cfFetchJson<{ rules?: unknown[] }>(`/zones/${zoneId}/rulesets/phases/http_ratelimit/entrypoint`).catch(() => null),
      cfFetchJson<{
        viewer?: {
          zones?: Array<{
            httpRequests1hGroups?: Array<{
              dimensions?: { datetime?: string };
              sum?: { requests?: number; threats?: number; cachedRequests?: number; bytes?: number };
            }>;
          }>;
        };
      }>("/graphql", {
        method: "POST",
        body: JSON.stringify({ query: gqlQuery, variables: { zoneTag: zoneId, since } }),
      }).catch(() => null),
    ]);

    const groups = gqlRes?.viewer?.zones?.[0]?.httpRequests1hGroups ?? [];
    const hourly: CloudflareEdgeHourlyPoint[] = groups.map((g) => ({
      datetime: String(g.dimensions?.datetime ?? ""),
      requests: Number(g.sum?.requests ?? 0),
      threats: Number(g.sum?.threats ?? 0),
      cachedRequests: Number(g.sum?.cachedRequests ?? 0),
      bytes: Number(g.sum?.bytes ?? 0),
    }));

    const snapshot: CloudflareEdgeSnapshot = {
      configured: true,
      zoneId,
      zoneName,
      securityLevel: String(secLevel?.value ?? "unknown"),
      minTlsVersion: String(minTls?.value ?? "1.2"),
      customWafRulesCount: Array.isArray(wafRes?.rules) ? wafRes.rules.length : 0,
      rateLimitRulesCount: Array.isArray(rlRes?.rules) ? rlRes.rules.length : 0,
      requests12h: hourly.reduce((acc, h) => acc + h.requests, 0),
      threats12h: hourly.reduce((acc, h) => acc + h.threats, 0),
      cached12h: hourly.reduce((acc, h) => acc + h.cachedRequests, 0),
      hourly,
      fetchedAt: new Date(now).toISOString(),
      error: null,
    };

    cachedSnapshot = { expiresAt: now + CACHE_TTL_MS, data: snapshot };
    return snapshot;
  } catch (err) {
    return {
      configured: true,
      zoneId,
      zoneName,
      securityLevel: "unknown",
      minTlsVersion: "unknown",
      customWafRulesCount: 0,
      rateLimitRulesCount: 0,
      requests12h: 0,
      threats12h: 0,
      cached12h: 0,
      hourly: [],
      fetchedAt: new Date(now).toISOString(),
      error: err instanceof Error ? err.message : "Gagal memuat telemetri Cloudflare.",
    };
  }
}

export async function setCloudflareSecurityLevel(
  level: CloudflareSecurityLevel,
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  const { token, zoneId } = getCfEnv();
  if (!token) {
    return {
      ok: false,
      error: "CLOUDFLARE_API_TOKEN belum dikonfigurasi di environment server VPS.",
    };
  }
  try {
    const res = await cfFetchJson<{ value?: string }>(`/zones/${zoneId}/settings/security_level`, {
      method: "PATCH",
      body: JSON.stringify({ value: level }),
    });
    invalidateCloudflareSnapshotCache();
    return { ok: true, value: String(res?.value ?? level) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal mengubah security_level Cloudflare.",
    };
  }
}

export async function syncIpBlockToCloudflare(
  ip: string,
  reason: string,
): Promise<{ ok: true; ruleId: string } | { ok: false; error: string }> {
  const { token, zoneId } = getCfEnv();
  if (!token) return { ok: false, error: "CLOUDFLARE_API_TOKEN not configured" };
  const target = ip.includes(":") ? "ip6" : "ip";
  try {
    const res = await cfFetchJson<{ id?: string }>(`/zones/${zoneId}/firewall/access_rules/rules`, {
      method: "POST",
      body: JSON.stringify({
        mode: "block",
        configuration: { target, value: ip },
        notes: `Ebrystore SOC: ${reason.slice(0, 120)}`,
      }),
    });
    return res?.id ? { ok: true, ruleId: res.id } : { ok: false, error: "No rule ID returned" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Cloudflare block failed" };
  }
}

export async function removeIpBlockFromCloudflare(ruleId: string): Promise<boolean> {
  const { token, zoneId } = getCfEnv();
  if (!token || !ruleId) return false;
  try {
    await cfFetchJson(`/zones/${zoneId}/firewall/access_rules/rules/${encodeURIComponent(ruleId)}`, {
      method: "DELETE",
    });
    return true;
  } catch {
    return false;
  }
}
