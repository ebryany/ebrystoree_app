/**
 * Adapter ShopeePay QRIS Mutasi (0% MDR UMI <= Rp500.000) — Server-only.
 *
 * Arsitektur keamanan & integritas finansial:
 * 1. Provider key terpisah (`"shopeepay_qris"`), 100% terisolasi dari adapter resmi
 *    ShopeePay SNAP (`"shopeepay"` di `src/lib/shopeepay.server.ts`).
 * 2. Konfigurasi rahasia (`apiKey`, `staticQris`) terenkripsi AES-256-GCM di
 *    `system_settings` (`is_public: false`) dan cache L1-only (`"shopeepay-qris-cfg"`,
 *    tidak pernah disimpan ke Valkey L2).
 * 3. QRIS dinamis dibangun lokal dengan standar EMVCo MPM (Tag 01=12, Tag 54 nominal,
 *    Tag 63 CRC16-CCITT) tanpa pernah mengekspos endpoint internal/loopback ke browser.
 * 4. Anti-kolisi & idempotensi lintas order + top-up ditegakkan keras oleh PostgreSQL
 *    (`allocate_qris_mutation_reservation` & `claim_qris_mutation_reservation`).
 * 5. Pelunasan selalu meneruskan `baseAmount` (bukan `baseAmount + uniqueCode`) ke
 *    `settle_gateway_payment` / `settle_credit_topup` agar kode unik tidak dikreditkan
 *    sebagai kelebihan bayar maupun memicu `AMOUNT_MISMATCH`.
 */
import { clearServerCache, getOrLoad } from "./server-cache.server";
import { recordGatewayOutcome } from "./payment-gateway-health.server";

export const SHOPEEPAY_QRIS_DEFAULT_BASE_URL = "http://127.0.0.1:3045";
export const SHOPEEPAY_QRIS_MIN_AMOUNT = 500;
export const SHOPEEPAY_QRIS_DEFAULT_MAX_AMOUNT = 500_000;
export const SHOPEEPAY_QRIS_ABSOLUTE_MAX_AMOUNT = 10_000_000;
export const SHOPEEPAY_QRIS_DEFAULT_EXPIRY_MINUTES = 15;
export const SHOPEEPAY_QRIS_CHECK_COOLDOWN_MS = 8_000;
const REQUEST_TIMEOUT_MS = 12_000;
const CONFIG_TTL_MS = 20_000;
const CFG_CACHE_NS = "shopeepay-qris-cfg";

export const SHOPEEPAY_QRIS_SETTING_KEYS = [
  "shopeepay_qris_enabled",
  "shopeepay_qris_topup_enabled",
  "shopeepay_qris_base_url",
  "shopeepay_qris_api_key_enc",
  "shopeepay_qris_static_qris_enc",
  "shopeepay_qris_max_amount",
  "shopeepay_qris_expiry_minutes",
] as const;

export type ShopeepayQrisConfig = {
  source: "database" | "environment";
  enabled: boolean;
  topupEnabled: boolean;
  baseUrl: string;
  apiKey: string;
  staticQris: string;
  maxAmount: number;
  expiryMinutes: number;
};

export type ShopeepayQrisStoredPayment = {
  provider: "shopeepay_qris";
  reservationId: string;
  amount: number;
  fee: number;
  uniqueCode: number;
  totalPayment: number;
  qrString: string;
  createdAt: string;
  expiredAt: string;
  references: Array<{
    reservationId: string;
    boundAmount: number;
    payableAmount: number;
    uniqueCode: number;
    createdAt: string;
    expiredAt: string;
  }>;
};

export type ShopeepayQrisApiError = {
  ok: false;
  code: string;
  message: string;
  httpStatus?: number;
  retryable: boolean;
  tokenInvalid?: boolean;
};

type CheckCooldownEntry = {
  checkedAt: number;
  paid: boolean;
};

const checkCooldownCache = new Map<string, CheckCooldownEntry>();
const MAX_COOLDOWN_CACHE_SIZE = 500;

const PRIVATE_NON_LOOPBACK_RE =
  /^(10\.|192\.168\.|169\.254\.|0\.|::1$|\[::1\]$|fc00:|fd00:|fe80:|172\.(1[6-9]|2\d|3[01])\.)/i;

/* -------------------------------------------------------------------------- */
/* 1. EMVCo MPM QRIS Dynamic Payload Builder (ISO 18004 / CRC-16/CCITT-FALSE) */
/* -------------------------------------------------------------------------- */

/** Hitung CRC-16/CCITT-FALSE (polinomial 0x1021, init 0xFFFF) dalam 4 karakter heksadesimal kapital. */
export function computeEmvCrc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

type EmvTlv = { tag: string; value: string };

/** Parsing TLV sederhana untuk payload QRIS root (tag 2 digit + panjang 2 digit + nilai). */
export function parseEmvQrisTlvs(raw: string): EmvTlv[] | null {
  const s = raw.trim();
  if (s.length < 24 || s.length > 1024 || !s.startsWith("000201")) return null;
  const out: EmvTlv[] = [];
  let idx = 0;
  while (idx < s.length) {
    if (idx + 4 > s.length) return null;
    const tag = s.slice(idx, idx + 2);
    const lenStr = s.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) return null;
    const len = Number(lenStr);
    const valueStart = idx + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > s.length) return null;
    const value = s.slice(valueStart, valueEnd);
    out.push({ tag, value });
    idx = valueEnd;
    if (tag === "63") break;
  }
  if (out.length < 4) return null;
  const hasPayloadIndicator = out[0]?.tag === "00" && out[0]?.value === "01";
  const hasCurrencyOrCountry = out.some((t) => t.tag === "53" || t.tag === "58");
  if (!hasPayloadIndicator || !hasCurrencyOrCountry) return null;
  return out;
}

/** Validasi string QRIS statis merchant sebelum disimpan ke database. */
export function isValidStaticQrisString(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  const tlvs = parseEmvQrisTlvs(trimmed);
  if (!tlvs) return false;
  const crcTlv = tlvs.find((t) => t.tag === "63");
  if (crcTlv) {
    if (!/^[0-9A-Fa-f]{4}$/.test(crcTlv.value)) return false;
    const withoutCrcValue = trimmed.slice(0, trimmed.length - 4);
    const expected = computeEmvCrc16(withoutCrcValue);
    if (expected !== crcTlv.value.toUpperCase()) return false;
  }
  return true;
}

function encodeTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${tag}${len}${value}`;
}

/**
 * Suntikkan nominal Rupiah utuh (Tag 54) ke QRIS statis merchant, ubah Tag 01 menjadi
 * "12" (dinamis), dan hitung ulang Tag 63 (CRC16-CCITT) secara lokal di server.
 */
export function buildDynamicQrisPayload(staticQris: string, payableAmountIdr: number): string {
  if (!Number.isSafeInteger(payableAmountIdr) || payableAmountIdr <= 0) {
    throw new Error("INVALID_PAYABLE_AMOUNT");
  }
  const tlvs = parseEmvQrisTlvs(staticQris);
  if (!tlvs) {
    throw new Error("INVALID_STATIC_QRIS");
  }

  const amountStr = String(payableAmountIdr);
  const filtered = tlvs.filter((t) => t.tag !== "54" && t.tag !== "63");
  const rebuilt: EmvTlv[] = [];
  let hasTag01 = false;
  let insertedAmount = false;

  for (const item of filtered) {
    if (item.tag === "01") {
      hasTag01 = true;
      rebuilt.push({ tag: "01", value: "12" });
      continue;
    }
    if (!insertedAmount && item.tag === "58") {
      rebuilt.push({ tag: "54", value: amountStr });
      insertedAmount = true;
    }
    rebuilt.push(item);
  }

  if (!hasTag01 && rebuilt.length >= 1) {
    rebuilt.splice(1, 0, { tag: "01", value: "12" });
  }
  if (!insertedAmount) {
    rebuilt.push({ tag: "54", value: amountStr });
  }

  const bodyWithoutCrc = `${rebuilt.map((t) => encodeTlv(t.tag, t.value)).join("")}6304`;
  return `${bodyWithoutCrc}${computeEmvCrc16(bodyWithoutCrc)}`;
}

/* -------------------------------------------------------------------------- */
/* 2. URL Guard, Masking, & Config Loader (L1-only, AES-256-GCM)              */
/* -------------------------------------------------------------------------- */

/**
 * Validasi URL gateway ShopeePay Mutasi (anti-SSRF):
 * - Mengizinkan loopback eksplisit `http://127.0.0.1:<port>` (port 1024..65535)
 *   untuk sidecar lokal co-located di VPS produksi.
 * - Atau URL `https://` publik (menolak RFC1918, metadata cloud 169.254.169.254,
 *   `.local`, `.internal`, serta userinfo kredensial).
 */
export function normalizeShopeepayQrisBaseUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim() || SHOPEEPAY_QRIS_DEFAULT_BASE_URL;
  try {
    const u = new URL(input);
    if (u.username || u.password) return null;
    if (u.search || u.hash) return null;
    const host = u.hostname.toLowerCase();

    if (u.protocol === "http:") {
      if (host !== "127.0.0.1") return null;
      const port = Number(u.port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
      return `http://127.0.0.1:${port}${u.pathname.replace(/\/+$/, "")}`;
    }

    if (u.protocol !== "https:") return null;
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      PRIVATE_NON_LOOPBACK_RE.test(host)
    ) {
      return null;
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function maskSecretPreview(secret: string | null | undefined): string | null {
  const s = (secret ?? "").trim();
  if (!s) return null;
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function clampMaxAmount(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return SHOPEEPAY_QRIS_DEFAULT_MAX_AMOUNT;
  return Math.min(Math.max(Math.round(n), 10_000), SHOPEEPAY_QRIS_ABSOLUTE_MAX_AMOUNT);
}

export function clampExpiryMinutes(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return SHOPEEPAY_QRIS_DEFAULT_EXPIRY_MINUTES;
  return Math.min(Math.max(Math.round(n), 5), 30);
}

export function clearShopeepayQrisConfigCache(): void {
  clearServerCache(CFG_CACHE_NS);
  clearServerCache("tx-settings");
}

export function clearShopeepayQrisCheckCache(reservationId?: string): void {
  if (reservationId) {
    checkCooldownCache.delete(reservationId);
    return;
  }
  checkCooldownCache.clear();
}

export function shopeepayQrisConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): ShopeepayQrisConfig | null {
  const apiKey = (env["SHOPEEPAY_QRIS_API_KEY"] ?? "").trim();
  const staticQris = (env["SHOPEEPAY_QRIS_STATIC"] ?? "").trim();
  if (!apiKey || !staticQris || !isValidStaticQrisString(staticQris)) return null;
  const baseUrl = normalizeShopeepayQrisBaseUrl(env["SHOPEEPAY_QRIS_BASE_URL"]);
  if (!baseUrl) return null;

  const enabled = (env["SHOPEEPAY_QRIS_ENABLED"] ?? "").trim().toLowerCase() === "true";
  const topupEnabled = (env["SHOPEEPAY_QRIS_TOPUP_ENABLED"] ?? "true").trim().toLowerCase() !== "false";

  return {
    source: "environment",
    enabled,
    topupEnabled,
    baseUrl,
    apiKey,
    staticQris,
    maxAmount: clampMaxAmount(env["SHOPEEPAY_QRIS_MAX_AMOUNT"]),
    expiryMinutes: clampExpiryMinutes(env["SHOPEEPAY_QRIS_EXPIRY_MINUTES"]),
  };
}

export async function loadShopeepayQrisConfig(): Promise<ShopeepayQrisConfig | null> {
  const loader = async (): Promise<ShopeepayQrisConfig | null> => {
    const envFallback = shopeepayQrisConfigFromEnv();
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { decryptSecret } = await import("./crypto.server");
      const { data } = await supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...SHOPEEPAY_QRIS_SETTING_KEYS]);

      const rows = (data ?? []) as Array<{ key: string; value: unknown }>;
      if (rows.length === 0) return envFallback;

      const map = new Map<string, unknown>(rows.map((r) => [r.key, r.value]));
      const encKey = typeof map.get("shopeepay_qris_api_key_enc") === "string"
        ? String(map.get("shopeepay_qris_api_key_enc"))
        : "";
      const encStatic = typeof map.get("shopeepay_qris_static_qris_enc") === "string"
        ? String(map.get("shopeepay_qris_static_qris_enc"))
        : "";

      const apiKey = (encKey ? decryptSecret(encKey) : null) || envFallback?.apiKey || "";
      const staticQris =
        (encStatic ? decryptSecret(encStatic) : null) || envFallback?.staticQris || "";

      if (!apiKey || !staticQris || !isValidStaticQrisString(staticQris)) {
        return envFallback;
      }

      const rawUrl =
        typeof map.get("shopeepay_qris_base_url") === "string"
          ? String(map.get("shopeepay_qris_base_url"))
          : envFallback?.baseUrl;
      const baseUrl = normalizeShopeepayQrisBaseUrl(rawUrl);
      if (!baseUrl) return null;

      const enabled = map.has("shopeepay_qris_enabled")
        ? map.get("shopeepay_qris_enabled") === true
        : Boolean(envFallback?.enabled);
      const topupEnabled = map.has("shopeepay_qris_topup_enabled")
        ? map.get("shopeepay_qris_topup_enabled") !== false
        : envFallback?.topupEnabled ?? true;

      return {
        source: encKey || encStatic ? "database" : envFallback ? "environment" : "database",
        enabled,
        topupEnabled,
        baseUrl,
        apiKey,
        staticQris,
        maxAmount: clampMaxAmount(map.get("shopeepay_qris_max_amount") ?? envFallback?.maxAmount),
        expiryMinutes: clampExpiryMinutes(
          map.get("shopeepay_qris_expiry_minutes") ?? envFallback?.expiryMinutes,
        ),
      };
    } catch (err) {
      console.error("[shopeepay-qris] gagal memuat konfigurasi:", (err as Error)?.message);
      return envFallback;
    }
  };

  if (process.env.VITEST) return loader();
  return getOrLoad(CFG_CACHE_NS, "active", CONFIG_TTL_MS, loader);
}

/* -------------------------------------------------------------------------- */
/* 3. HTTP Client ke Gateway Sidecar (/token-status, /check-payment, /update) */
/* -------------------------------------------------------------------------- */

async function callGatewayJson<T>(
  cfg: ShopeepayQrisConfig,
  path: string,
  init: { method: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<{ ok: true; data: T; latencyMs: number } | ShopeepayQrisApiError> {
  const safeBase = normalizeShopeepayQrisBaseUrl(cfg.baseUrl);
  if (!safeBase) {
    return {
      ok: false,
      code: "INVALID_GATEWAY_URL",
      message: "URL gateway ShopeePay QRIS tidak valid.",
      retryable: false,
    };
  }
  const url = `${safeBase}${path.startsWith("/") ? path : `/${path}`}`;
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: init.method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": cfg.apiKey,
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - t0;
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (res.status === 401 || res.status === 403) {
      const tokenExpired = /token|cookie|session|expired|unauthorized/i.test(
        String(parsed?.message ?? parsed?.error ?? rawText),
      );
      recordGatewayOutcome("shopeepay_qris", false, latencyMs, `HTTP ${res.status}`);
      return {
        ok: false,
        code: tokenExpired ? "GATEWAY_TOKEN_INVALID" : "GATEWAY_UNAUTHORIZED",
        message: tokenExpired
          ? "Token sesi ShopeePay kedaluwarsa atau API Key ditolak."
          : "API Key gateway ShopeePay ditolak.",
        httpStatus: res.status,
        retryable: false,
        tokenInvalid: tokenExpired,
      };
    }

    if (!res.ok || !parsed || typeof parsed !== "object") {
      recordGatewayOutcome("shopeepay_qris", false, latencyMs, `HTTP ${res.status}`);
      return {
        ok: false,
        code: `GATEWAY_HTTP_${res.status}`,
        message: "Gateway ShopeePay QRIS sedang tidak merespons dengan baik.",
        httpStatus: res.status,
        retryable: res.status >= 500 || res.status === 429,
      };
    }

    return { ok: true, data: parsed as T, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const msg = (err as Error)?.message ?? "Network error";
    recordGatewayOutcome("shopeepay_qris", false, latencyMs, msg);
    return {
      ok: false,
      code: "GATEWAY_UNREACHABLE",
      message: "Gateway ShopeePay QRIS tidak dapat dihubungi.",
      retryable: true,
    };
  }
}

export async function checkShopeepayQrisTokenStatus(
  cfg: ShopeepayQrisConfig,
): Promise<
  | { ok: true; valid: boolean; message: string; latencyMs: number }
  | ShopeepayQrisApiError
> {
  const res = await callGatewayJson<{
    success?: boolean;
    message?: string;
    data?: { token_status?: string; message?: string };
  }>(cfg, "/token-status", { method: "GET" });

  if (!res.ok) return res;
  const statusStr = String(res.data?.data?.token_status ?? "").trim().toLowerCase();
  const valid = res.data?.success === true && statusStr === "valid";
  const message =
    String(res.data?.data?.message ?? res.data?.message ?? "").trim().slice(0, 180) ||
    (valid ? "Token ShopeePay aktif dan siap menerima pembayaran." : "Token ShopeePay tidak valid atau kedaluwarsa.");

  recordGatewayOutcome("shopeepay_qris", valid, res.latencyMs, valid ? null : "Token sesi expired");
  return { ok: true, valid, message, latencyMs: res.latencyMs };
}

export async function updateShopeepayQrisGatewayToken(
  cfg: ShopeepayQrisConfig,
  nextToken: string,
): Promise<{ ok: true; message: string } | ShopeepayQrisApiError> {
  const clean = nextToken.trim();
  if (clean.length < 16 || clean.length > 4096) {
    return {
      ok: false,
      code: "INVALID_TOKEN_FORMAT",
      message: "Format token sesi ShopeePay tidak valid.",
      retryable: false,
    };
  }
  const res = await callGatewayJson<{ success?: boolean; message?: string }>(
    cfg,
    "/update-token",
    { method: "POST", body: { token: clean } },
  );
  if (!res.ok) return res;
  if (res.data?.success === false) {
    return {
      ok: false,
      code: "TOKEN_UPDATE_REJECTED",
      message: String(res.data?.message ?? "Gateway menolak pembaruan token.").slice(0, 180),
      retryable: false,
    };
  }
  return {
    ok: true,
    message: String(res.data?.message ?? "Token sesi ShopeePay berhasil diperbarui.").slice(0, 180),
  };
}

export type ShopeepayMutationCheckResult =
  | {
      ok: true;
      paid: false;
      cached: boolean;
      cooldownSecondsLeft: number;
    }
  | {
      ok: true;
      paid: true;
      transactionId: string;
      payableAmount: number;
      issuer: string | null;
      paidAt: string | null;
    }
  | ShopeepayQrisApiError;

function writeCheckCache(reservationId: string, entry: CheckCooldownEntry) {
  if (checkCooldownCache.size >= MAX_COOLDOWN_CACHE_SIZE) {
    const oldest = checkCooldownCache.keys().next().value;
    if (oldest) checkCooldownCache.delete(oldest);
  }
  checkCooldownCache.set(reservationId, entry);
}

/**
 * Verifikasi mutasi pembayaran masuk via `POST /check-payment`.
 * Menerapkan cooldown 8 detik per reservasi untuk menjaga akun merchant bebas rate-limit.
 */
export async function queryShopeepayQrisMutation(
  cfg: ShopeepayQrisConfig,
  params: {
    reservationId: string;
    payableAmount: number;
    startTimeSec: number;
    nowMs?: number;
    bypassCooldown?: boolean;
  },
): Promise<ShopeepayMutationCheckResult> {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.bypassCooldown) {
    const cached = checkCooldownCache.get(params.reservationId);
    if (cached && !cached.paid) {
      const elapsed = nowMs - cached.checkedAt;
      if (elapsed < SHOPEEPAY_QRIS_CHECK_COOLDOWN_MS) {
        return {
          ok: true,
          paid: false,
          cached: true,
          cooldownSecondsLeft: Math.max(
            1,
            Math.ceil((SHOPEEPAY_QRIS_CHECK_COOLDOWN_MS - elapsed) / 1000),
          ),
        };
      }
    }
  }

  const res = await callGatewayJson<{
    success?: boolean;
    paid?: boolean;
    message?: string;
    transaction?: {
      transactionId?: unknown;
      amount?: unknown;
      status?: unknown;
      time?: unknown;
      issuer?: unknown;
    };
  }>(cfg, "/check-payment", {
    method: "POST",
    body: {
      amount: params.payableAmount,
      startTime: Math.max(0, Math.floor(params.startTimeSec)),
    },
  });

  if (!res.ok) return res;

  if (res.data?.success === false) {
    const msg = String(res.data?.message ?? "Gateway mengembalikan status gagal.");
    const tokenInvalid = /token|cookie|expired|logout|unauthorized/i.test(msg);
    recordGatewayOutcome("shopeepay_qris", false, res.latencyMs, msg);
    return {
      ok: false,
      code: tokenInvalid ? "GATEWAY_TOKEN_INVALID" : "GATEWAY_CHECK_FAILED",
      message: msg.slice(0, 180),
      retryable: !tokenInvalid,
      tokenInvalid,
    };
  }

  recordGatewayOutcome("shopeepay_qris", true, res.latencyMs);

  const tx = res.data?.transaction;
  const txId = typeof tx?.transactionId === "string" || typeof tx?.transactionId === "number"
    ? String(tx.transactionId).trim()
    : "";
  const txAmount = Number(tx?.amount);
  const txStatus = String(tx?.status ?? "").trim().toLowerCase();

  if (
    res.data?.paid === true &&
    txId.length >= 4 &&
    txId.length <= 128 &&
    Number.isFinite(txAmount) &&
    Math.round(txAmount) === params.payableAmount &&
    (txStatus === "success" || txStatus === "paid" || txStatus === "completed" || txStatus === "")
  ) {
    writeCheckCache(params.reservationId, { checkedAt: nowMs, paid: true });
    return {
      ok: true,
      paid: true,
      transactionId: txId,
      payableAmount: Math.round(txAmount),
      issuer: typeof tx?.issuer === "string" ? tx.issuer.trim().slice(0, 80) : null,
      paidAt: typeof tx?.time === "string" ? tx.time.trim().slice(0, 64) : null,
    };
  }

  writeCheckCache(params.reservationId, { checkedAt: nowMs, paid: false });
  return {
    ok: true,
    paid: false,
    cached: false,
    cooldownSecondsLeft: Math.ceil(SHOPEEPAY_QRIS_CHECK_COOLDOWN_MS / 1000),
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Stored Payload Parsing, Reservation Allocation, & Settlement            */
/* -------------------------------------------------------------------------- */

export function parseStoredShopeepayQris(
  value: string | null | undefined,
): ShopeepayQrisStoredPayment | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (
      parsed &&
      parsed.provider === "shopeepay_qris" &&
      typeof parsed.reservationId === "string" &&
      typeof parsed.qrString === "string" &&
      typeof parsed.expiredAt === "string" &&
      Number.isFinite(Number(parsed.amount)) &&
      Number.isFinite(Number(parsed.totalPayment))
    ) {
      return parsed as ShopeepayQrisStoredPayment;
    }
  } catch {
    return null;
  }
  return null;
}

export async function recordShopeepayQrisEvent(params: {
  externalEventId: string;
  eventType: string;
  paymentId?: string | null;
  amount?: number | null;
  providerTxnId?: string | null;
  paymentStatus?: string | null;
  processingStatus: "received" | "processed" | "duplicate" | "rejected" | "failed";
  error?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("payment_events").upsert(
      {
        provider: "shopeepay_qris",
        external_event_id: params.externalEventId,
        event_type: params.eventType,
        payment_id: params.paymentId ?? null,
        amount: params.amount ?? null,
        currency: "IDR",
        provider_transaction_id: params.providerTxnId ?? null,
        payment_status: params.paymentStatus ?? null,
        processing_status: params.processingStatus,
        error: params.error ? params.error.slice(0, 240) : null,
        event_at: new Date().toISOString(),
        metadata: params.metadata ?? {},
      },
      { onConflict: "provider,external_event_id" },
    );
  } catch (err) {
    console.error("[shopeepay-qris] gagal mencatat payment_events:", (err as Error)?.message);
  }
}

export type IssuedShopeepayQrisResult =
  | {
      ok: true;
      stored: ShopeepayQrisStoredPayment;
    }
  | {
      ok: false;
      code: string;
      message: string;
      shouldFailover: boolean;
    };

/**
 * Alokasikan kode unik anti-kolisi via RPC PostgreSQL + bangun QRIS EMVCo dinamis secara lokal.
 * Sebelum alokasi, memeriksa apakah nominal masih dalam batas UMI (<= maxAmount) dan gateway sehat.
 */
export async function issueShopeepayQrisPayment(params: {
  cfg: ShopeepayQrisConfig;
  targetType: "order_payment" | "credit_topup";
  targetId: string;
  baseAmount: number;
  ttlSeconds?: number;
  previousStored?: ShopeepayQrisStoredPayment | null;
  verifyTokenBeforeIssue?: boolean;
}): Promise<IssuedShopeepayQrisResult> {
  const { cfg, targetType, targetId, baseAmount } = params;
  if (!Number.isSafeInteger(baseAmount) || baseAmount < SHOPEEPAY_QRIS_MIN_AMOUNT) {
    return {
      ok: false,
      code: "AMOUNT_TOO_SMALL",
      message: "Nominal tagihan terlalu kecil untuk QRIS ShopeePay.",
      shouldFailover: false,
    };
  }
  if (baseAmount > cfg.maxAmount) {
    return {
      ok: false,
      code: "AMOUNT_EXCEEDS_CAP",
      message: `Nominal melebihi batas QRIS 0% fee (Rp${cfg.maxAmount.toLocaleString("id-ID")}).`,
      shouldFailover: true,
    };
  }

  if (params.verifyTokenBeforeIssue !== false) {
    const probe = await checkShopeepayQrisTokenStatus(cfg);
    if (!probe.ok || !probe.valid) {
      return {
        ok: false,
        code: !probe.ok ? probe.code : "GATEWAY_TOKEN_INVALID",
        message: !probe.ok ? probe.message : probe.message,
        shouldFailover: true,
      };
    }
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const ttlSec = Math.min(
    Math.max(params.ttlSeconds ?? cfg.expiryMinutes * 60, 180),
    3600,
  );
  const { data: alloc, error: allocErr } = await (supabaseAdmin as any).rpc(
    "allocate_qris_mutation_reservation",
    {
      _provider: "shopeepay_qris",
      _target_type: targetType,
      _target_id: targetId,
      _base_amount: baseAmount,
      _max_amount: cfg.maxAmount,
      _ttl_seconds: ttlSec,
    },
  );

  if (allocErr || !alloc) {
    const msg = allocErr?.message ?? "ALLOCATION_FAILED";
    const poolOrCap = msg.includes("AMOUNT_EXCEEDS_CAP") || msg.includes("UNIQUE_CODE_POOL_EXHAUSTED");
    return {
      ok: false,
      code: poolOrCap ? msg : "RESERVATION_ERROR",
      message: "Kode unik QRIS ShopeePay sedang penuh atau melewati batas.",
      shouldFailover: true,
    };
  }

  const reservationId = String(alloc.id);
  const uniqueCode = Number(alloc.unique_code);
  const payableAmount = Number(alloc.payable_amount);
  const createdAt = String(alloc.created_at ?? new Date().toISOString());
  const expiredAt = String(alloc.expires_at);

  let qrString: string;
  try {
    qrString = buildDynamicQrisPayload(cfg.staticQris, payableAmount);
  } catch {
    await cancelShopeepayQrisReservation(targetType, targetId);
    return {
      ok: false,
      code: "INVALID_STATIC_QRIS",
      message: "QRIS statis merchant tidak valid.",
      shouldFailover: true,
    };
  }

  const prevRefs = params.previousStored?.references ?? [];
  const nextRefs = [
    ...prevRefs.filter((r) => r.reservationId !== reservationId).slice(-5),
    {
      reservationId,
      boundAmount: baseAmount,
      payableAmount,
      uniqueCode,
      createdAt,
      expiredAt,
    },
  ];

  const stored: ShopeepayQrisStoredPayment = {
    provider: "shopeepay_qris",
    reservationId,
    amount: baseAmount,
    fee: 0,
    uniqueCode,
    totalPayment: payableAmount,
    qrString,
    createdAt,
    expiredAt,
    references: nextRefs,
  };

  await recordShopeepayQrisEvent({
    externalEventId: `qris-issued:${reservationId}`,
    eventType: "qris.issued",
    paymentId: targetType === "order_payment" ? targetId : null,
    amount: baseAmount,
    providerTxnId: reservationId,
    paymentStatus: "pending",
    processingStatus: "processed",
    metadata: {
      targetType,
      targetId,
      uniqueCode,
      payableAmount,
      expiredAt,
    },
  });

  return { ok: true, stored };
}

export async function cancelShopeepayQrisReservation(
  targetType: "order_payment" | "credit_topup",
  targetId: string,
): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).rpc("cancel_qris_mutation_reservation", {
      _provider: "shopeepay_qris",
      _target_type: targetType,
      _target_id: targetId,
    });
  } catch (err) {
    console.error("[shopeepay-qris] gagal melepas reservasi:", (err as Error)?.message);
  }
}

export type VerifyOrderOutcome =
  | { status: "paid"; alreadySettled: boolean; mutationId: string }
  | { status: "waiting_payment"; cooldownSecondsLeft?: number }
  | { status: "expired" }
  | { status: "under_review" }
  | { status: "failed"; error: string };

/**
 * Verifikasi pembayaran order lewat mutasi ShopeePay + klaim atomik di PostgreSQL +
 * pelunasan lewat `settle_gateway_payment` dengan `base_amount` (bukan `payable_amount`).
 */
export async function verifyAndSettleShopeepayQrisOrder(
  cfg: ShopeepayQrisConfig,
  payment: {
    id: string;
    order_id: string;
    status: string;
    expected_amount: number;
    qr_reference: string | null;
    external_transaction_id?: string | null;
  },
  orderNumber?: string | null,
  options?: { bypassCooldown?: boolean },
): Promise<VerifyOrderOutcome> {
  if (payment.status === "paid") {
    return {
      status: "paid",
      alreadySettled: true,
      mutationId: payment.external_transaction_id ?? "",
    };
  }

  const stored = parseStoredShopeepayQris(payment.qr_reference);
  if (!stored) return { status: "waiting_payment" };

  const expectedBase = Math.round(Number(payment.expected_amount));
  if (stored.amount !== expectedBase) {
    return { status: "waiting_payment" };
  }

  // Beri toleransi 60 detik sebelum waktu pembuatan untuk mengantisipasi selisih jam server
  const createdMs = Date.parse(stored.createdAt);
  const startTimeSec = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((createdMs - 60_000) / 1000))
    : Math.max(0, Math.floor((Date.now() - 3600_000) / 1000));

  const check = await queryShopeepayQrisMutation(cfg, {
    reservationId: stored.reservationId,
    payableAmount: stored.totalPayment,
    startTimeSec,
    bypassCooldown: options?.bypassCooldown,
  });

  if (!check.ok) {
    return { status: "waiting_payment" };
  }

  if (!check.paid) {
    const expMs = Date.parse(stored.expiredAt);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      await cancelShopeepayQrisReservation("order_payment", payment.id);
      return { status: "expired" };
    }
    return { status: "waiting_payment", cooldownSecondsLeft: check.cooldownSecondsLeft };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: claim, error: claimErr } = await (supabaseAdmin as any).rpc(
    "claim_qris_mutation_reservation",
    {
      _reservation_id: stored.reservationId,
      _provider: "shopeepay_qris",
      _mutation_id: check.transactionId,
      _paid_payable_amount: check.payableAmount,
      _issuer: check.issuer,
    },
  );

  if (claimErr || !claim?.ok) {
    const reason = claimErr?.message ?? "CLAIM_FAILED";
    await recordShopeepayQrisEvent({
      externalEventId: `mut-reject:${check.transactionId}:${stored.reservationId}`,
      eventType: "mutation.rejected",
      paymentId: payment.id,
      amount: expectedBase,
      providerTxnId: check.transactionId,
      paymentStatus: "rejected",
      processingStatus: "rejected",
      error: reason,
    });
    if (reason.includes("MUTATION_ALREADY_USED")) {
      return { status: "waiting_payment" };
    }
    return { status: "under_review" };
  }

  const { data: settled, error: settleErr } = await (supabaseAdmin as any).rpc(
    "settle_gateway_payment",
    {
      _payment_id: payment.id,
      _provider: "shopeepay_qris",
      _provider_ref: check.transactionId,
      // WAJIB base_amount (bukan payableAmount) agar kode unik tidak dikreditkan sebagai overpay!
      _paid_amount: expectedBase,
      _method: "qris",
    },
  );

  if (settleErr) {
    const msg = settleErr.message ?? "SETTLE_FAILED";
    await recordShopeepayQrisEvent({
      externalEventId: `mut-err:${check.transactionId}`,
      eventType: "mutation.matched",
      paymentId: payment.id,
      amount: expectedBase,
      providerTxnId: check.transactionId,
      paymentStatus: "paid",
      processingStatus: "failed",
      error: msg,
    });
    if (msg.includes("ORDER_NOT_PAYABLE") || msg.includes("INVALID_STATE")) {
      const { createLatePaymentReconciliationTask } = await import(
        "./payment-reconciliation.server"
      );
      await createLatePaymentReconciliationTask({
        sourceType: "payment",
        sourceId: payment.id,
        referenceNumber: orderNumber ?? payment.order_id,
        provider: "shopeepay_qris",
        amount: check.payableAmount,
        reason: msg,
        providerRef: check.transactionId,
      });
      return { status: "under_review" };
    }
    return { status: "failed", error: "Pembayaran terdeteksi namun gagal dilunasi." };
  }

  await recordShopeepayQrisEvent({
    externalEventId: `mut-paid:${check.transactionId}`,
    eventType: "mutation.matched",
    paymentId: payment.id,
    amount: expectedBase,
    providerTxnId: check.transactionId,
    paymentStatus: "paid",
    processingStatus: "processed",
    metadata: {
      reservationId: stored.reservationId,
      uniqueCode: stored.uniqueCode,
      payableAmount: check.payableAmount,
      issuer: check.issuer,
      paidAt: check.paidAt,
    },
  });

  const alreadySettled = Boolean(settled?.already_settled);
  try {
    const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
    await triggerLhieAutoFulfillment({ paymentId: payment.id });
  } catch (err) {
    console.error("[shopeepay-qris] auto-fulfill gagal:", (err as Error)?.message);
  }
  if (!alreadySettled) {
    const { runPostOrderSettlementHooks } = await import("./payment-reconciliation.server");
    await runPostOrderSettlementHooks({ orderId: payment.order_id, paymentId: payment.id });
  }

  return { status: "paid", alreadySettled, mutationId: check.transactionId };
}

/** Verifikasi & pelunasan top-up saldo Ebrystore lewat ShopeePay QRIS Mutasi. */
export async function verifyAndSettleShopeepayQrisTopup(
  cfg: ShopeepayQrisConfig,
  topup: {
    id: string;
    status: string;
    amount: number;
    qr_reference: string | null;
    provider_payment_id?: string | null;
  },
  options?: { bypassCooldown?: boolean },
): Promise<VerifyOrderOutcome> {
  if (topup.status === "paid") {
    return {
      status: "paid",
      alreadySettled: true,
      mutationId: topup.provider_payment_id ?? "",
    };
  }

  const stored = parseStoredShopeepayQris(topup.qr_reference);
  if (!stored) return { status: "waiting_payment" };

  const expectedBase = Math.round(Number(topup.amount));
  if (stored.amount !== expectedBase) return { status: "waiting_payment" };

  const createdMs = Date.parse(stored.createdAt);
  const startTimeSec = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((createdMs - 60_000) / 1000))
    : Math.max(0, Math.floor((Date.now() - 3600_000) / 1000));

  const check = await queryShopeepayQrisMutation(cfg, {
    reservationId: stored.reservationId,
    payableAmount: stored.totalPayment,
    startTimeSec,
    bypassCooldown: options?.bypassCooldown,
  });

  if (!check.ok) return { status: "waiting_payment" };

  if (!check.paid) {
    const expMs = Date.parse(stored.expiredAt);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      await cancelShopeepayQrisReservation("credit_topup", topup.id);
      return { status: "expired" };
    }
    return { status: "waiting_payment", cooldownSecondsLeft: check.cooldownSecondsLeft };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: claim, error: claimErr } = await (supabaseAdmin as any).rpc(
    "claim_qris_mutation_reservation",
    {
      _reservation_id: stored.reservationId,
      _provider: "shopeepay_qris",
      _mutation_id: check.transactionId,
      _paid_payable_amount: check.payableAmount,
      _issuer: check.issuer,
    },
  );

  if (claimErr || !claim?.ok) {
    const reason = claimErr?.message ?? "CLAIM_FAILED";
    if (reason.includes("MUTATION_ALREADY_USED")) {
      return { status: "waiting_payment" };
    }
    return { status: "under_review" };
  }

  if (topup.status !== "waiting_payment") {
    const { createLatePaymentReconciliationTask } = await import(
      "./payment-reconciliation.server"
    );
    await createLatePaymentReconciliationTask({
      sourceType: "credit_topup",
      sourceId: topup.id,
      referenceNumber: `TOPUP-${topup.id.slice(0, 8)}`,
      provider: "shopeepay_qris",
      amount: check.payableAmount,
      reason: `TOPUP_STATUS_${topup.status.toUpperCase()}`,
      providerRef: check.transactionId,
    });
    return { status: "under_review" };
  }

  const { settleCreditTopup } = await import("./credit-topup.server");
  // WAJIB expectedBase (bukan payableAmount) karena settle_credit_topup mewajibkan _paid_amount = t.amount!
  const settled = await settleCreditTopup(
    topup.id,
    check.transactionId,
    expectedBase,
    "shopeepay_qris",
  );
  if (!settled.ok) {
    return { status: "failed", error: "Pembayaran terdeteksi namun saldo gagal ditambahkan." };
  }

  await recordShopeepayQrisEvent({
    externalEventId: `topup-paid:${check.transactionId}`,
    eventType: "topup.mutation.matched",
    paymentId: null,
    amount: expectedBase,
    providerTxnId: check.transactionId,
    paymentStatus: "paid",
    processingStatus: "processed",
    metadata: {
      topupId: topup.id,
      reservationId: stored.reservationId,
      uniqueCode: stored.uniqueCode,
      payableAmount: check.payableAmount,
      issuer: check.issuer,
    },
  });

  return { status: "paid", alreadySettled: false, mutationId: check.transactionId };
}
