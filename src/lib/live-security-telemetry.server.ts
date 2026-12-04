/**
 * Engine Telemetri Keamanan & Detektor DDoS Real-Time (in-process sliding window 60 detik).
 *
 * Dirancang untuk overhead O(1) per HTTP request di `src/server.ts`:
 * - Ring buffer 60 detik (RPS total, 2xx, 401, 403, 429, 5xx, honeypot, blocked IP).
 * - Pelacak burst per-IP 10 detik dengan batas memori ketat (max 2.000 entri).
 * - Cache in-memory `security_ip_blocks` & `security_soc_settings` (TTL 15 detik, refresh async).
 * - Perangkap Honeypot (`/.env`, `/wp-login.php`, `/phpmyadmin`, `/.git/config`, `/xmlrpc.php`).
 * - Pencatatan deduplikasi otomatis ke `security_events` + Telegram Alert bila DDoS / Honeypot terdeteksi.
 */

import { recordSecurityEvent } from "./security-event.server";
import { sendTelegramSecurityAlert } from "./security-telegram.server";

export type DdosStatusLevel = "NORMAL" | "ELEVATED" | "UNDER_ATTACK";

export type LiveSecondBucket = {
  tsSec: number;
  total: number;
  ok2xx: number;
  auth401: number;
  forbidden403: number;
  rateLimit429: number;
  error5xx: number;
  honeypot: number;
  blocked: number;
};

export type LiveSecurityTickerItem = {
  id: string;
  ts: string;
  kind: "DDOS_BURST" | "HONEYPOT" | "IP_BLOCKED" | "RATE_LIMIT_SPIKE" | "AUTH_FAIL_SPIKE";
  severity: "MEDIUM" | "HIGH" | "CRITICAL";
  ip: string;
  path: string;
  detail: string;
};

export type SocRuntimeSettings = {
  ddos_rps_warn: number;
  ddos_rps_critical: number;
  ddos_ip_burst_10s: number;
  honeypot_enabled: boolean;
  honeypot_auto_block: boolean;
  freeze_registration: boolean;
  hibp_password_check_enabled: boolean;
  telegram_alerts_enabled: boolean;
  telegram_min_severity: "MEDIUM" | "HIGH" | "CRITICAL";
  telegram_chat_id: string | null;
  security_txt_contact: string;
  security_txt_policy_url: string;
  security_txt_preferred_languages: string;
  security_txt_canonical: string;
  security_txt_expires_at: string;
};

export const DEFAULT_SOC_SETTINGS: SocRuntimeSettings = {
  ddos_rps_warn: 25,
  ddos_rps_critical: 60,
  ddos_ip_burst_10s: 80,
  honeypot_enabled: true,
  honeypot_auto_block: false,
  freeze_registration: false,
  hibp_password_check_enabled: true,
  telegram_alerts_enabled: false,
  telegram_min_severity: "HIGH",
  telegram_chat_id: null,
  security_txt_contact: "mailto:security@ebrystore.my.id",
  security_txt_policy_url: "https://app.ebrystore.my.id/kebijakan-privasi",
  security_txt_preferred_languages: "id, en",
  security_txt_canonical: "https://app.ebrystore.my.id/.well-known/security.txt",
  security_txt_expires_at: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
};

const WINDOW_SECONDS = 60;
const IP_WINDOW_MS = 10_000;
const MAX_TRACKED_IPS = 2000;
const MAX_TICKER_ITEMS = 80;
const CACHE_TTL_MS = 15_000;
const ALERT_DEDUP_MS = 60_000;

const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"]);

const HONEYPOT_EXACT_PATHS = new Set([
  "/.env",
  "/.env.local",
  "/.env.production",
  "/.env.bak",
  "/.env.example",
  "/wp-login.php",
  "/wp-config.php",
  "/xmlrpc.php",
  "/phpmyadmin",
  "/pma",
  "/adminer.php",
  "/.git/config",
  "/.git/head",
  "/config.php",
  "/shell.php",
  "/eval-stdin.php",
  "/backup.sql",
  "/db.sql",
]);

const HONEYPOT_PREFIXES = ["/.env.", "/phpmyadmin/", "/pma/", "/.git/"];

type IpWindowEntry = {
  windowStartMs: number;
  count: number;
  honeypot: number;
  blocked: number;
  rateLimited: number;
  forbidden: number;
  authFail: number;
  lastPath: string;
  lastSeenMs: number;
};

type CachedBlockEntry = {
  reason: string;
  expiresAtMs: number | null;
};

// State singleton (dipertahankan lintas modul pada runtime Node/Nitro)
const buckets: LiveSecondBucket[] = Array.from({ length: WINDOW_SECONDS }, () => ({
  tsSec: 0,
  total: 0,
  ok2xx: 0,
  auth401: 0,
  forbidden403: 0,
  rateLimit429: 0,
  error5xx: 0,
  honeypot: 0,
  blocked: 0,
}));

const ipWindows = new Map<string, IpWindowEntry>();
const ticker: LiveSecurityTickerItem[] = [];
const alertDedup = new Map<string, number>();

let cachedBlocks = new Map<string, CachedBlockEntry>();
let cachedSettings: SocRuntimeSettings = { ...DEFAULT_SOC_SETTINGS };
let cacheLoadedAtMs = 0;
let refreshInFlight: Promise<void> | null = null;
let tickerSeq = 0;

/** Normalisasi IP untuk lookup & penyimpanan (tolak string aneh / terlalu panjang). */
export function normalizeIpAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^::ffff:/i, "");
  if (!trimmed || trimmed.length > 64) return null;
  if (!/^[0-9a-fA-F.:]+$/.test(trimmed)) return null;
  return trimmed;
}

export function isLoopbackIp(ip: string | null | undefined): boolean {
  if (!ip) return true;
  return LOOPBACK_IPS.has(ip.trim().toLowerCase());
}

/** Periksa apakah path merupakan perangkap Honeypot scanner/exploit. */
export function isHoneypotPath(pathname: string): boolean {
  const lower = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (HONEYPOT_EXACT_PATHS.has(lower)) return true;
  return HONEYPOT_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function getBucket(tsSec: number): LiveSecondBucket {
  const idx = ((tsSec % WINDOW_SECONDS) + WINDOW_SECONDS) % WINDOW_SECONDS;
  const b = buckets[idx];
  if (b.tsSec !== tsSec) {
    b.tsSec = tsSec;
    b.total = 0;
    b.ok2xx = 0;
    b.auth401 = 0;
    b.forbidden403 = 0;
    b.rateLimit429 = 0;
    b.error5xx = 0;
    b.honeypot = 0;
    b.blocked = 0;
  }
  return b;
}

function pushTicker(item: Omit<LiveSecurityTickerItem, "id" | "ts">) {
  tickerSeq += 1;
  ticker.unshift({
    id: `live-${Date.now().toString(36)}-${tickerSeq}`,
    ts: new Date().toISOString(),
    ...item,
  });
  if (ticker.length > MAX_TICKER_ITEMS) {
    ticker.length = MAX_TICKER_ITEMS;
  }
}

function shouldEmitAlert(key: string, nowMs: number): boolean {
  const prev = alertDedup.get(key);
  if (prev && nowMs - prev < ALERT_DEDUP_MS) return false;
  alertDedup.set(key, nowMs);
  if (alertDedup.size > 400) {
    for (const [k, ts] of alertDedup) {
      if (nowMs - ts > ALERT_DEDUP_MS * 2) alertDedup.delete(k);
    }
  }
  return true;
}

function touchIpWindow(ip: string, path: string, nowMs: number): IpWindowEntry {
  let entry = ipWindows.get(ip);
  if (!entry || nowMs - entry.windowStartMs >= IP_WINDOW_MS) {
    if (!entry && ipWindows.size >= MAX_TRACKED_IPS) {
      // Evict entri paling tua / kadaluarsa (O(k) kecil, tidak blokir)
      let removed = 0;
      for (const [k, v] of ipWindows) {
        if (nowMs - v.lastSeenMs > IP_WINDOW_MS || removed < 50) {
          ipWindows.delete(k);
          removed += 1;
          if (removed >= 100) break;
        }
      }
    }
    entry = {
      windowStartMs: nowMs,
      count: 0,
      honeypot: 0,
      blocked: 0,
      rateLimited: 0,
      forbidden: 0,
      authFail: 0,
      lastPath: path,
      lastSeenMs: nowMs,
    };
    ipWindows.set(ip, entry);
  }
  entry.count += 1;
  entry.lastPath = path.slice(0, 140);
  entry.lastSeenMs = nowMs;
  return entry;
}

/** Muat ulang cache blocklist & pengaturan SOC secara async tanpa memblokir request. */
export function triggerSocCacheRefresh(force = false): void {
  if (process.env.VITEST) return;
  const nowMs = Date.now();
  if (!force && nowMs - cacheLoadedAtMs < CACHE_TTL_MS) return;
  if (refreshInFlight) return;

  refreshInFlight = (async () => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const sb = supabaseAdmin as any;
      const [blocksRes, settingsRes] = await Promise.all([
        sb
          .from("security_ip_blocks")
          .select("ip_address, reason, expires_at")
          .eq("is_active", true)
          .limit(500),
        sb
          .from("security_soc_settings")
          .select("*")
          .eq("id", "default")
          .maybeSingle(),
      ]);

      if (!blocksRes.error && Array.isArray(blocksRes.data)) {
        const nextBlocks = new Map<string, CachedBlockEntry>();
        const nowCheck = Date.now();
        for (const row of blocksRes.data as Array<{
          ip_address: string;
          reason: string;
          expires_at: string | null;
        }>) {
          const norm = normalizeIpAddress(row.ip_address);
          if (!norm || isLoopbackIp(norm)) continue;
          const expMs = row.expires_at ? Date.parse(row.expires_at) : null;
          if (expMs !== null && (!Number.isFinite(expMs) || expMs <= nowCheck)) continue;
          nextBlocks.set(norm, { reason: row.reason || "Blocked by SOC", expiresAtMs: expMs });
        }
        cachedBlocks = nextBlocks;
      }

      if (!settingsRes.error && settingsRes.data) {
        const s = settingsRes.data as Partial<SocRuntimeSettings>;
        cachedSettings = {
          ...DEFAULT_SOC_SETTINGS,
          ...s,
          ddos_rps_warn: Math.max(5, Number(s.ddos_rps_warn ?? DEFAULT_SOC_SETTINGS.ddos_rps_warn)),
          ddos_rps_critical: Math.max(
            10,
            Number(s.ddos_rps_critical ?? DEFAULT_SOC_SETTINGS.ddos_rps_critical),
          ),
          ddos_ip_burst_10s: Math.max(
            10,
            Number(s.ddos_ip_burst_10s ?? DEFAULT_SOC_SETTINGS.ddos_ip_burst_10s),
          ),
        };
      }
      cacheLoadedAtMs = Date.now();
    } catch {
      // Fail-safe: pertahankan cache terakhir bila DB sementara tidak terjangkau.
      cacheLoadedAtMs = Date.now();
    } finally {
      refreshInFlight = null;
    }
  })();
}

/** Paksa pembaruan cache segera setelah admin mengubah blocklist atau pengaturan SOC. */
export async function forceReloadSocRuntimeCache(): Promise<void> {
  cacheLoadedAtMs = 0;
  triggerSocCacheRefresh(true);
  if (refreshInFlight) await refreshInFlight;
}

export function getCachedSocSettings(): SocRuntimeSettings {
  triggerSocCacheRefresh();
  return cachedSettings;
}

/** Helper test & mutasi instan agar blokir berlaku seketika sebelum query ulang selesai. */
export function setInMemoryIpBlock(ip: string, reason: string, expiresAtMs: number | null = null) {
  const norm = normalizeIpAddress(ip);
  if (!norm || isLoopbackIp(norm)) return;
  cachedBlocks.set(norm, { reason, expiresAtMs });
}

export function removeInMemoryIpBlock(ip: string) {
  const norm = normalizeIpAddress(ip);
  if (!norm) return;
  cachedBlocks.delete(norm);
}

export function setInMemorySocSettingsForTest(partial: Partial<SocRuntimeSettings>) {
  cachedSettings = { ...cachedSettings, ...partial };
}

export function resetLiveTelemetryForTest() {
  for (const b of buckets) {
    b.tsSec = 0;
    b.total = 0;
    b.ok2xx = 0;
    b.auth401 = 0;
    b.forbidden403 = 0;
    b.rateLimit429 = 0;
    b.error5xx = 0;
    b.honeypot = 0;
    b.blocked = 0;
  }
  ipWindows.clear();
  ticker.length = 0;
  alertDedup.clear();
  cachedBlocks.clear();
  cachedSettings = { ...DEFAULT_SOC_SETTINGS };
}

/** Cek sinkron O(1) apakah IP sedang diblokir aktif. */
export function checkBlockedIp(rawIp: string | null | undefined): { blocked: boolean; reason: string | null } {
  triggerSocCacheRefresh();
  const ip = normalizeIpAddress(rawIp);
  if (!ip || isLoopbackIp(ip)) return { blocked: false, reason: null };
  const entry = cachedBlocks.get(ip);
  if (!entry) return { blocked: false, reason: null };
  if (entry.expiresAtMs !== null && entry.expiresAtMs <= Date.now()) {
    cachedBlocks.delete(ip);
    return { blocked: false, reason: null };
  }
  return { blocked: true, reason: entry.reason };
}

/** Catat penolakan IP terblokir di front door `src/server.ts`. */
export function recordBlockedIpHit(rawIp: string | null | undefined, path: string): void {
  const nowMs = Date.now();
  const tsSec = Math.floor(nowMs / 1000);
  const ip = normalizeIpAddress(rawIp) ?? "unknown";
  const b = getBucket(tsSec);
  b.total += 1;
  b.forbidden403 += 1;
  b.blocked += 1;

  const win = touchIpWindow(ip, path, nowMs);
  win.blocked += 1;

  if (shouldEmitAlert(`blocked:${ip}`, nowMs)) {
    pushTicker({
      kind: "IP_BLOCKED",
      severity: "MEDIUM",
      ip,
      path: path.slice(0, 140),
      detail: `Permintaan dari IP terblokir ditolak (403) di origin.`,
    });
  }
}

/** Catat & proses serangan ke rute Honeypot (`/.env`, `/wp-login.php`, `/phpmyadmin`, dll). */
export function recordHoneypotHit(params: {
  ip: string | null | undefined;
  path: string;
  method: string;
  userAgent?: string | null;
  requestId?: string | null;
}): void {
  const nowMs = Date.now();
  const tsSec = Math.floor(nowMs / 1000);
  const ip = normalizeIpAddress(params.ip) ?? "unknown";
  const path = params.path.slice(0, 180);

  const b = getBucket(tsSec);
  b.total += 1;
  b.honeypot += 1;

  const win = touchIpWindow(ip, path, nowMs);
  win.honeypot += 1;

  pushTicker({
    kind: "HONEYPOT",
    severity: "HIGH",
    ip,
    path,
    detail: `Scanner mencoba akses jebakan Honeypot (${params.method} ${path}).`,
  });

  if (process.env.VITEST) return;

  if (shouldEmitAlert(`honeypot:${ip}:${path}`, nowMs)) {
    const settings = cachedSettings;
    void recordSecurityEvent({
      eventType: "honeypot_scanner_hit",
      severity: "HIGH",
      category: "suspicious_activity",
      endpoint: path,
      reasonCode: "HONEYPOT_PATH_PROBE",
      ipAddress: ip,
      userAgent: params.userAgent,
      httpMethod: params.method,
      requestId: params.requestId,
      statusCode: 404,
      sourceSystem: "app_server",
      dedupKey: `honeypot:${ip}:${path}`,
      metadata: { honeypotHits10s: win.honeypot },
    });

    void sendTelegramSecurityAlert({
      severity: "HIGH",
      title: "Honeypot Scanner Terdeteksi",
      details: `Bot/scanner mengakses path jebakan ${path} (${win.honeypot}x dalam 10 detik).`,
      ip,
      endpoint: path,
      dedupKey: `tg:honeypot:${ip}`,
      enabled: settings.telegram_alerts_enabled,
      minSeverity: settings.telegram_min_severity,
      chatIdOverride: settings.telegram_chat_id,
    });
  }

  // Opsional auto-block jika diaktifkan di /as/see/securityserv/rules & IP >= 3 hit honeypot dalam 10 detik
  if (
    cachedSettings.honeypot_auto_block &&
    win.honeypot >= 3 &&
    !isLoopbackIp(ip) &&
    !cachedBlocks.has(ip)
  ) {
    const expiresAt = new Date(nowMs + 24 * 3600 * 1000).toISOString();
    setInMemoryIpBlock(ip, `Auto-block Honeypot (${path})`, nowMs + 24 * 3600 * 1000);
    void (async () => {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const sb = supabaseAdmin as any;
        await sb.from("security_ip_blocks").upsert(
          {
            ip_address: ip,
            reason: `Auto-block Honeypot (${path})`,
            source: "honeypot_auto",
            expires_at: expiresAt,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "ip_address" },
        );
      } catch {
        // fail-safe
      }
    })();
  }
}

/** Rekam setiap request normal/error ke sliding window 60 detik & deteksi lonjakan DDoS. */
export function recordHttpRequestTelemetry(params: {
  ip: string | null | undefined;
  path: string;
  method: string;
  status: number;
  userAgent?: string | null;
  requestId?: string | null;
}): void {
  // Jangan ikutkan polling internal SOC ke detektor burst agar admin SOC tidak memicu false positive
  if (params.path.startsWith("/_build/") || params.path.startsWith("/assets/")) return;

  const nowMs = Date.now();
  const tsSec = Math.floor(nowMs / 1000);
  const ip = normalizeIpAddress(params.ip) ?? "unknown";
  const path = params.path.slice(0, 180);

  const b = getBucket(tsSec);
  b.total += 1;
  if (params.status >= 200 && params.status < 300) b.ok2xx += 1;
  else if (params.status === 401) b.auth401 += 1;
  else if (params.status === 403) b.forbidden403 += 1;
  else if (params.status === 429) b.rateLimit429 += 1;
  else if (params.status >= 500) b.error5xx += 1;

  const win = touchIpWindow(ip, path, nowMs);
  if (params.status === 429) win.rateLimited += 1;
  if (params.status === 403) win.forbidden += 1;
  if (params.status === 401) win.authFail += 1;

  const settings = cachedSettings;

  // Deteksi lonjakan L7 burst per-IP (DDoS / scraping agresif)
  if (!isLoopbackIp(ip) && win.count >= settings.ddos_ip_burst_10s) {
    if (shouldEmitAlert(`ddos_ip:${ip}`, nowMs)) {
      pushTicker({
        kind: "DDOS_BURST",
        severity: "CRITICAL",
        ip,
        path,
        detail: `Lonjakan burst L7 terdeteksi: ${win.count} req / 10 detik dari IP ${ip}.`,
      });
      if (!process.env.VITEST) {
        void recordSecurityEvent({
          eventType: "ddos_burst_detected",
          severity: "CRITICAL",
          category: "security_violation",
          endpoint: path,
          reasonCode: "IP_BURST_THRESHOLD_EXCEEDED",
          ipAddress: ip,
          userAgent: params.userAgent,
          httpMethod: params.method,
          requestId: params.requestId,
          statusCode: params.status,
          sourceSystem: "app_server",
          dedupKey: `ddos_burst:${ip}`,
          metadata: {
            requestsIn10s: win.count,
            threshold10s: settings.ddos_ip_burst_10s,
            rateLimited10s: win.rateLimited,
          },
        });
        void sendTelegramSecurityAlert({
          severity: "CRITICAL",
          title: "Indikasi DDoS / Flood Per-IP",
          details: `IP ${ip} mengirim ${win.count} request dalam 10 detik (ambang ${settings.ddos_ip_burst_10s}). Pertimbangkan Block IP atau aktifkan Under Attack Mode.`,
          ip,
          endpoint: path,
          dedupKey: `tg:ddos:${ip}`,
          enabled: settings.telegram_alerts_enabled,
          minSeverity: settings.telegram_min_severity,
          chatIdOverride: settings.telegram_chat_id,
        });
      }
    }
  } else if (params.status === 429 && win.rateLimited >= 5 && shouldEmitAlert(`rl_spike:${ip}`, nowMs)) {
    pushTicker({
      kind: "RATE_LIMIT_SPIKE",
      severity: "HIGH",
      ip,
      path,
      detail: `Rate limit 429 berulang (${win.rateLimited}x / 10 detik) dari IP ${ip}.`,
    });
  } else if (params.status === 401 && win.authFail >= 6 && shouldEmitAlert(`auth_spike:${ip}`, nowMs)) {
    pushTicker({
      kind: "AUTH_FAIL_SPIKE",
      severity: "HIGH",
      ip,
      path,
      detail: `Percobaan autentikasi gagal (401) berulang (${win.authFail}x / 10 detik).`,
    });
  }
}

export type LiveTelemetrySnapshot = {
  capturedAt: string;
  status: DdosStatusLevel;
  currentRps: number;
  peakRps60s: number;
  totalRequests60s: number;
  blocked60s: number;
  honeypot60s: number;
  rateLimited60s: number;
  authErrors60s: number;
  serverErrors60s: number;
  activeBlockedIpsCount: number;
  thresholds: {
    rpsWarn: number;
    rpsCritical: number;
    ipBurst10s: number;
  };
  series60s: Array<{
    tsSec: number;
    label: string;
    total: number;
    ok2xx: number;
    anomalies: number;
    honeypot: number;
    blocked: number;
  }>;
  topActiveIps10s: Array<{
    ip: string;
    requests10s: number;
    honeypot: number;
    rateLimited: number;
    forbidden: number;
    lastPath: string;
    isBlocked: boolean;
    suspicious: boolean;
  }>;
  liveTicker: LiveSecurityTickerItem[];
};

/** Ambil snapshot real-time 60 detik untuk Radar DDoS & Live Feed `/as/see/securityserv`. */
export function getLiveTelemetrySnapshot(): LiveTelemetrySnapshot {
  triggerSocCacheRefresh();
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const settings = cachedSettings;

  const series60s: LiveTelemetrySnapshot["series60s"] = [];
  let totalRequests60s = 0;
  let blocked60s = 0;
  let honeypot60s = 0;
  let rateLimited60s = 0;
  let authErrors60s = 0;
  let serverErrors60s = 0;
  let peakRps60s = 0;
  let recent3sSum = 0;

  for (let offset = WINDOW_SECONDS - 1; offset >= 0; offset -= 1) {
    const sec = nowSec - offset;
    const idx = ((sec % WINDOW_SECONDS) + WINDOW_SECONDS) % WINDOW_SECONDS;
    const raw = buckets[idx];
    const hit = raw.tsSec === sec ? raw : null;
    const total = hit?.total ?? 0;
    const ok2xx = hit?.ok2xx ?? 0;
    const auth401 = hit?.auth401 ?? 0;
    const forbidden403 = hit?.forbidden403 ?? 0;
    const rateLimit429 = hit?.rateLimit429 ?? 0;
    const error5xx = hit?.error5xx ?? 0;
    const honeypot = hit?.honeypot ?? 0;
    const blocked = hit?.blocked ?? 0;
    const anomalies = auth401 + forbidden403 + rateLimit429 + error5xx + honeypot;

    totalRequests60s += total;
    blocked60s += blocked;
    honeypot60s += honeypot;
    rateLimited60s += rateLimit429;
    authErrors60s += auth401 + forbidden403;
    serverErrors60s += error5xx;
    if (total > peakRps60s) peakRps60s = total;
    if (offset <= 3 && offset >= 1) recent3sSum += total;

    const d = new Date(sec * 1000);
    const label = `${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
    series60s.push({ tsSec: sec, label, total, ok2xx, anomalies, honeypot, blocked });
  }

  const currentSecTotal = series60s[series60s.length - 1]?.total ?? 0;
  const currentRps = Math.max(currentSecTotal, Math.round((recent3sSum / 3) * 10) / 10);

  const topActiveIps10s: LiveTelemetrySnapshot["topActiveIps10s"] = [];
  let hasIpBurst = false;
  for (const [ip, win] of ipWindows) {
    if (nowMs - win.lastSeenMs > IP_WINDOW_MS) {
      ipWindows.delete(ip);
      continue;
    }
    const suspicious =
      (!isLoopbackIp(ip) && win.count >= settings.ddos_ip_burst_10s) ||
      win.honeypot > 0 ||
      win.rateLimited >= 3;
    if (!isLoopbackIp(ip) && win.count >= settings.ddos_ip_burst_10s) {
      hasIpBurst = true;
    }
    topActiveIps10s.push({
      ip,
      requests10s: win.count,
      honeypot: win.honeypot,
      rateLimited: win.rateLimited,
      forbidden: win.forbidden,
      lastPath: win.lastPath,
      isBlocked: cachedBlocks.has(ip),
      suspicious,
    });
  }

  topActiveIps10s.sort((a, b) => {
    if (a.suspicious !== b.suspicious) return a.suspicious ? -1 : 1;
    return b.requests10s - a.requests10s;
  });

  let status: DdosStatusLevel = "NORMAL";
  if (currentRps >= settings.ddos_rps_critical || hasIpBurst || rateLimited60s >= 40) {
    status = "UNDER_ATTACK";
  } else if (
    currentRps >= settings.ddos_rps_warn ||
    honeypot60s >= 3 ||
    rateLimited60s >= 10 ||
    serverErrors60s >= 10
  ) {
    status = "ELEVATED";
  }

  return {
    capturedAt: new Date(nowMs).toISOString(),
    status,
    currentRps,
    peakRps60s,
    totalRequests60s,
    blocked60s,
    honeypot60s,
    rateLimited60s,
    authErrors60s,
    serverErrors60s,
    activeBlockedIpsCount: cachedBlocks.size,
    thresholds: {
      rpsWarn: settings.ddos_rps_warn,
      rpsCritical: settings.ddos_rps_critical,
      ipBurst10s: settings.ddos_ip_burst_10s,
    },
    series60s,
    topActiveIps10s: topActiveIps10s.slice(0, 12),
    liveTicker: ticker.slice(0, 30),
  };
}
