/**
 * Adapter DigitalPedia H2H QRIS API (Server-only).
 *
 * Referensi kontrak (https://pay.digitalpedia.id):
 * - Auth: header `x-api-key: YOUR_API_KEY` (wajib HTTPS, HTTP ditolak otomatis).
 * - Create deposit: `POST /api/deposit/create` body `{ amount }` (min 500, max 1.000.000).
 *   Response: `{ success: true, deposit: { id, amount, fee, total_payment, qr_image, status, expired_at } }`.
 * - Cek status: `POST /api/deposit/status` body `{ deposit_id }` (cooldown 30 detik per deposit_id).
 *   Response: `{ success: true, status: "pending" | "success" | "expired" | "canceled", message }`.
 * - Batalkan: `POST /api/deposit/cancel` body `{ deposit_id }` (hanya status pending).
 * - Saldo aktif: `GET /api/balance` -> `{ success: true, balance }`.
 *
 * Invarian keamanan & finansial:
 * - Kredensial disimpan terenkripsi AES-256-GCM di `system_settings` (`digitalpedia_api_key_enc`)
 *   dengan fallback ke environment server (`DIGITALPEDIA_API_KEY`). Tidak pernah dikirim ke klien.
 * - `POST /api/deposit/status` tidak mengembalikan nominal maupun ID pesanan lokal; karena itu
 *   server WAJIB hanya melunasi `deposit_id` yang benar-benar diterbitkan server kita sendiri
 *   dan tercatat pada `payments.qr_reference` / `payment_events` (`deposit.issued`) atau `credit_topups`,
 *   dengan mencocokkan `stored.amount === expectedAmount`.
 * - Nominal yang diteruskan ke `settle_gateway_payment` / `settle_credit_topup` adalah `expectedAmount`
 *   (harga jual/nominal top-up), BUKAN `total_payment`, agar fee + kode unik tidak dikreditkan sebagai overpay.
 * - Cooldown 30 detik per `deposit_id` dijaga di server agar polling beberapa tab / tombol cek manual
 *   tidak memicu `429 Rate limit (max 10 req/menit)`.
 */
import { clearServerCache, getOrLoad } from "./server-cache.server";

export const DIGITALPEDIA_DEFAULT_BASE_URL = "https://pay.digitalpedia.id";
export const DIGITALPEDIA_MIN_AMOUNT = 500;
export const DIGITALPEDIA_MAX_AMOUNT = 1_000_000;
export const DIGITALPEDIA_STATUS_COOLDOWN_MS = 30_000;
export const DIGITALPEDIA_DEFAULT_EXPIRY_MINUTES = 15;

export const DIGITALPEDIA_SETTING_KEYS = [
  "digitalpedia_enabled",
  "digitalpedia_topup_enabled",
  "digitalpedia_api_key_enc",
  "digitalpedia_base_url",
] as const;

export type DigitalpediaConfig = {
  source: "database" | "environment";
  enabled: boolean;
  topupEnabled: boolean;
  apiKey: string;
  baseUrl: string;
};

export type DigitalpediaDeposit = {
  id: string;
  amount: number;
  fee: number;
  uniqueCode: number;
  totalPayment: number;
  qrImageUrl: string;
  status: string;
  expiredAt: string;
};

export type DigitalpediaStoredPayment = {
  provider: "digitalpedia";
  depositId: string;
  references: string[];
  amount: number;
  fee: number;
  uniqueCode: number;
  totalPayment: number;
  total: number;
  payUrl: string;
  qrImageUrl: string;
  expiredAt: string;
};

export type DigitalpediaStatusValue = "pending" | "success" | "expired" | "canceled";

export type DigitalpediaStatusResult =
  | {
      ok: true;
      status: DigitalpediaStatusValue;
      message: string;
      cached: boolean;
      cooldownSecondsLeft: number;
    }
  | {
      ok: false;
      code: string;
      message: string;
      retryable: boolean;
      httpStatus?: number;
    };

export type DigitalpediaApiError = {
  ok: false;
  code: string;
  message: string;
  retryable: boolean;
  httpStatus?: number;
};

const CONFIG_CACHE_NS = "digitalpedia-cfg";
const CONFIG_TTL_MS = 20_000;
const REQUEST_TIMEOUT_MS = 15_000;

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;

type StatusCacheEntry = {
  checkedAt: number;
  status: DigitalpediaStatusValue;
  message: string;
};

const statusCooldownCache = new Map<string, StatusCacheEntry>();
const MAX_STATUS_CACHE_SIZE = 500;

export function clearDigitalpediaConfigCache() {
  clearServerCache(CONFIG_CACHE_NS);
  clearServerCache("tx-settings");
}

export function clearDigitalpediaStatusCache(depositId?: string) {
  if (depositId) {
    statusCooldownCache.delete(depositId);
    return;
  }
  statusCooldownCache.clear();
}

export function maskDigitalpediaKey(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 10) return "dp_••••";
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

/** Validasi ketat base URL API (wajib HTTPS publik, tanpa kredensial atau host privat). */
export function normalizeDigitalpediaBaseUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return DIGITALPEDIA_DEFAULT_BASE_URL;
  try {
    const u = new URL(input);
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (!u.hostname || PRIVATE_HOST_RE.test(u.hostname) || u.hostname.endsWith(".local")) {
      return null;
    }
    return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** Pastikan URL gambar QRIS publik dari respons DigitalPedia valid HTTPS publik. */
export function isSafeDigitalpediaPublicUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (!u.hostname || PRIVATE_HOST_RE.test(u.hostname) || u.hostname.endsWith(".local")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Normalisasi timestamp `expired_at` (Unix milidetik, Unix detik, atau ISO string). */
export function normalizeDigitalpediaExpiredAt(
  raw: unknown,
  fallbackMinutes = DIGITALPEDIA_DEFAULT_EXPIRY_MINUTES,
): string {
  const fallback = () => new Date(Date.now() + fallbackMinutes * 60_000).toISOString();
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : fallback();
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        const ms = num < 1e12 ? num * 1000 : num;
        const d = new Date(ms);
        return Number.isFinite(d.getTime()) ? d.toISOString() : fallback();
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return fallback();
}

/** Hitung kode unik bersih dari respons DigitalPedia (`total_payment - amount - fee`). */
export function computeDigitalpediaUniqueCode(
  amount: number,
  fee: number,
  totalPayment: number,
): number {
  const diff = Math.round(totalPayment - amount - fee);
  return diff > 0 ? diff : 0;
}

/** Konfigurasi dari environment server (fallback bila belum disimpan di database). */
export function digitalpediaConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): DigitalpediaConfig | null {
  const apiKey = env["DIGITALPEDIA_API_KEY"]?.trim() ?? "";
  if (!apiKey) return null;
  const enabledFlag = env["DIGITALPEDIA_ENABLED"]?.trim().toLowerCase();
  const enabled = enabledFlag !== "false";
  const topupEnabled = env["DIGITALPEDIA_TOPUP_ENABLED"]?.trim().toLowerCase() !== "false";
  const baseUrl =
    normalizeDigitalpediaBaseUrl(env["DIGITALPEDIA_BASE_URL"]) ?? DIGITALPEDIA_DEFAULT_BASE_URL;

  return {
    source: "environment",
    enabled,
    topupEnabled,
    apiKey,
    baseUrl,
  };
}

/**
 * Membaca konfigurasi efektif DigitalPedia: database (`system_settings` terenkripsi)
 * terlebih dahulu, lalu fallback ke environment server.
 */
export async function loadDigitalpediaConfig(): Promise<DigitalpediaConfig | null> {
  const load = async (): Promise<DigitalpediaConfig | null> => {
    const envCfg = digitalpediaConfigFromEnv();
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { decryptSecret } = await import("./crypto.server");
      const { data, error } = await supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...DIGITALPEDIA_SETTING_KEYS]);
      if (error) {
        console.error("[digitalpedia] baca pengaturan gagal:", error.message);
        return envCfg;
      }

      const map = new Map<string, unknown>(
        ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
      );

      const apiKeyEnc =
        typeof map.get("digitalpedia_api_key_enc") === "string"
          ? String(map.get("digitalpedia_api_key_enc"))
          : "";
      const dbApiKey = apiKeyEnc ? (decryptSecret(apiKeyEnc) ?? "").trim() : "";

      const effectiveApiKey = dbApiKey || envCfg?.apiKey || "";
      if (!effectiveApiKey) return null;

      const enabledRaw = map.get("digitalpedia_enabled");
      const enabled = enabledRaw !== undefined ? enabledRaw !== false : (envCfg?.enabled ?? true);

      const topupRaw = map.get("digitalpedia_topup_enabled");
      const topupEnabled =
        topupRaw !== undefined ? topupRaw !== false : (envCfg?.topupEnabled ?? true);

      const baseUrlRaw =
        typeof map.get("digitalpedia_base_url") === "string"
          ? String(map.get("digitalpedia_base_url"))
          : "";
      const baseUrl =
        normalizeDigitalpediaBaseUrl(baseUrlRaw) ??
        envCfg?.baseUrl ??
        DIGITALPEDIA_DEFAULT_BASE_URL;

      return {
        source: dbApiKey ? "database" : "environment",
        enabled,
        topupEnabled,
        apiKey: effectiveApiKey,
        baseUrl,
      };
    } catch (err) {
      console.error("[digitalpedia] gagal memuat config:", (err as Error).message);
      return envCfg;
    }
  };

  if (process.env.VITEST) return load();
  return getOrLoad(CONFIG_CACHE_NS, "effective", CONFIG_TTL_MS, load);
}

function mapHttpError(status: number, bodyMessage?: string): DigitalpediaApiError {
  if (status === 401) {
    return {
      ok: false,
      code: "DIGITALPEDIA_UNAUTHORIZED",
      message: "API Key DigitalPedia tidak valid atau tidak terotorisasi.",
      retryable: false,
      httpStatus: status,
    };
  }
  if (status === 403) {
    return {
      ok: false,
      code: "DIGITALPEDIA_FORBIDDEN",
      message: "Akun merchant DigitalPedia sedang ditangguhkan.",
      retryable: false,
      httpStatus: status,
    };
  }
  if (status === 429) {
    return {
      ok: false,
      code: "DIGITALPEDIA_RATE_LIMITED",
      message:
        "Permintaan QRIS sedang padat atau terlalu banyak tagihan menunggu. Tunggu sebentar lalu coba lagi.",
      retryable: true,
      httpStatus: status,
    };
  }
  if (status === 400) {
    return {
      ok: false,
      code: "DIGITALPEDIA_BAD_REQUEST",
      message: bodyMessage || "Nominal atau parameter deposit DigitalPedia tidak valid.",
      retryable: false,
      httpStatus: status,
    };
  }
  return {
    ok: false,
    code: `DIGITALPEDIA_HTTP_${status}`,
    message: "Server DigitalPedia sedang tidak merespons. Coba lagi sebentar lagi.",
    retryable: status >= 500,
    httpStatus: status,
  };
}

async function callDigitalpediaJson<T>(
  cfg: DigitalpediaConfig,
  path: string,
  options: { method: "GET" | "POST"; body?: Record<string, unknown> },
): Promise<{ ok: true; data: T } | DigitalpediaApiError> {
  const base = normalizeDigitalpediaBaseUrl(cfg.baseUrl);
  if (!base) {
    return {
      ok: false,
      code: "INVALID_BASE_URL",
      message: "Konfigurasi Base URL DigitalPedia tidak valid.",
      retryable: false,
    };
  }

  try {
    const res = await fetch(`${base}${path}`, {
      method: options.method,
      headers: {
        "x-api-key": cfg.apiKey,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    const bodyMsg =
      typeof parsed?.message === "string"
        ? parsed.message.slice(0, 180)
        : typeof parsed?.error === "string"
          ? parsed.error.slice(0, 180)
          : undefined;

    if (!res.ok) {
      return mapHttpError(res.status, bodyMsg);
    }

    if (!parsed || parsed.success !== true) {
      return {
        ok: false,
        code: "DIGITALPEDIA_REJECTED",
        message: bodyMsg || "DigitalPedia menolak permintaan pembayaran.",
        retryable: false,
        httpStatus: res.status,
      };
    }

    return { ok: true, data: parsed as T };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return {
      ok: false,
      code: isTimeout ? "DIGITALPEDIA_TIMEOUT" : "DIGITALPEDIA_NETWORK_ERROR",
      message: "Koneksi ke server DigitalPedia terputus atau timeout. Coba lagi sebentar lagi.",
      retryable: true,
    };
  }
}

/** Membuat invoice QRIS baru melalui `POST /api/deposit/create`. */
export async function createDigitalpediaDeposit(
  cfg: DigitalpediaConfig,
  amount: number,
): Promise<{ ok: true; deposit: DigitalpediaDeposit } | DigitalpediaApiError> {
  if (
    !Number.isSafeInteger(amount) ||
    amount < DIGITALPEDIA_MIN_AMOUNT ||
    amount > DIGITALPEDIA_MAX_AMOUNT
  ) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Nominal QRIS DigitalPedia harus antara Rp500 hingga Rp1.000.000.",
      retryable: false,
    };
  }

  const res = await callDigitalpediaJson<{
    success: true;
    deposit?: {
      id?: unknown;
      amount?: unknown;
      fee?: unknown;
      total_payment?: unknown;
      qr_image?: unknown;
      status?: unknown;
      expired_at?: unknown;
    };
  }>(cfg, "/api/deposit/create", {
    method: "POST",
    body: { amount },
  });

  if (!res.ok) return res;

  const d = res.data.deposit;
  const id = typeof d?.id === "string" ? d.id.trim() : "";
  const respAmount = Number(d?.amount ?? amount);
  const fee = Math.max(0, Math.round(Number(d?.fee ?? 0) || 0));
  const totalPayment = Math.round(Number(d?.total_payment ?? respAmount + fee));
  const qrImageUrl = isSafeDigitalpediaPublicUrl(d?.qr_image) ? d.qr_image.trim() : "";

  if (!id || id.length > 128) {
    return {
      ok: false,
      code: "INVALID_PROVIDER_RESPONSE",
      message: "ID deposit dari DigitalPedia tidak valid.",
      retryable: true,
    };
  }
  if (!Number.isFinite(respAmount) || respAmount !== amount) {
    return {
      ok: false,
      code: "AMOUNT_MISMATCH_ON_CREATE",
      message: "Nominal invoice DigitalPedia tidak cocok dengan tagihan.",
      retryable: false,
    };
  }
  if (!Number.isFinite(totalPayment) || totalPayment < amount) {
    return {
      ok: false,
      code: "INVALID_TOTAL_PAYMENT",
      message: "Total pembayaran dari DigitalPedia tidak valid.",
      retryable: false,
    };
  }
  if (!qrImageUrl) {
    return {
      ok: false,
      code: "INVALID_QR_IMAGE",
      message: "URL gambar QRIS DigitalPedia tidak valid.",
      retryable: true,
    };
  }

  const uniqueCode = computeDigitalpediaUniqueCode(respAmount, fee, totalPayment);
  const expiredAt = normalizeDigitalpediaExpiredAt(d?.expired_at);

  return {
    ok: true,
    deposit: {
      id,
      amount: respAmount,
      fee,
      uniqueCode,
      totalPayment,
      qrImageUrl,
      status: typeof d?.status === "string" ? d.status.toLowerCase() : "pending",
      expiredAt,
    },
  };
}

function normalizeStatusValue(raw: unknown): DigitalpediaStatusValue {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "success" || s === "paid" || s === "completed") return "success";
  if (s === "expired") return "expired";
  if (s === "canceled" || s === "cancelled") return "canceled";
  return "pending";
}

function writeStatusCache(depositId: string, entry: StatusCacheEntry) {
  if (statusCooldownCache.size >= MAX_STATUS_CACHE_SIZE) {
    const oldest = statusCooldownCache.keys().next().value;
    if (oldest) statusCooldownCache.delete(oldest);
  }
  statusCooldownCache.set(depositId, entry);
}

/**
 * Cek status deposit via `POST /api/deposit/status`.
 * Mematuhi cooldown resmi 30 detik per `deposit_id` di sisi server agar
 * klik manual / multi-tab / cron tidak memicu HTTP 429.
 */
export async function checkDigitalpediaDepositStatus(
  cfg: DigitalpediaConfig,
  depositId: string,
  options?: { nowMs?: number },
): Promise<DigitalpediaStatusResult> {
  const cleanId = depositId.trim();
  if (!cleanId || cleanId.length > 128) {
    return {
      ok: false,
      code: "INVALID_DEPOSIT_ID",
      message: "ID deposit tidak valid.",
      retryable: false,
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const cached = statusCooldownCache.get(cleanId);
  if (cached) {
    const elapsed = nowMs - cached.checkedAt;
    if (cached.status === "pending" && elapsed < DIGITALPEDIA_STATUS_COOLDOWN_MS) {
      const remainingSec = Math.max(1, Math.ceil((DIGITALPEDIA_STATUS_COOLDOWN_MS - elapsed) / 1000));
      return {
        ok: true,
        status: "pending",
        message: cached.message,
        cached: true,
        cooldownSecondsLeft: remainingSec,
      };
    }
    if (cached.status === "expired" || cached.status === "canceled") {
      return {
        ok: true,
        status: cached.status,
        message: cached.message,
        cached: true,
        cooldownSecondsLeft: 0,
      };
    }
  }

  const res = await callDigitalpediaJson<{
    success: true;
    status?: unknown;
    message?: unknown;
  }>(cfg, "/api/deposit/status", {
    method: "POST",
    body: { deposit_id: cleanId },
  });

  if (!res.ok) return res;

  const status = normalizeStatusValue(res.data.status);
  const message =
    typeof res.data.message === "string" && res.data.message.trim()
      ? res.data.message.trim().slice(0, 180)
      : status === "success"
        ? "Pembayaran berhasil."
        : status === "expired"
          ? "Deposit kedaluwarsa."
          : status === "canceled"
            ? "Deposit dibatalkan."
            : "Menunggu pembayaran.";

  writeStatusCache(cleanId, { checkedAt: nowMs, status, message });

  return {
    ok: true,
    status,
    message,
    cached: false,
    cooldownSecondsLeft: status === "pending" ? Math.ceil(DIGITALPEDIA_STATUS_COOLDOWN_MS / 1000) : 0,
  };
}

/** Membatalkan deposit pending via `POST /api/deposit/cancel`. */
export async function cancelDigitalpediaDeposit(
  cfg: DigitalpediaConfig,
  depositId: string,
): Promise<{ ok: true; message: string } | DigitalpediaApiError> {
  const cleanId = depositId.trim();
  if (!cleanId || cleanId.length > 128) {
    return {
      ok: false,
      code: "INVALID_DEPOSIT_ID",
      message: "ID deposit tidak valid.",
      retryable: false,
    };
  }

  const res = await callDigitalpediaJson<{ success: true; message?: unknown }>(
    cfg,
    "/api/deposit/cancel",
    {
      method: "POST",
      body: { deposit_id: cleanId },
    },
  );
  if (!res.ok) return res;

  statusCooldownCache.set(cleanId, {
    checkedAt: Date.now(),
    status: "canceled",
    message: "Deposit dibatalkan.",
  });

  return {
    ok: true,
    message:
      typeof res.data.message === "string" && res.data.message.trim()
        ? res.data.message.trim().slice(0, 180)
        : "Deposit berhasil dibatalkan.",
  };
}

/** Membaca saldo aktif merchant via `GET /api/balance` (read-only, aman untuk uji koneksi). */
export async function getDigitalpediaBalance(
  cfg: DigitalpediaConfig,
): Promise<{ ok: true; balance: number } | DigitalpediaApiError> {
  const res = await callDigitalpediaJson<{ success: true; balance?: unknown }>(
    cfg,
    "/api/balance",
    { method: "GET" },
  );
  if (!res.ok) return res;

  const balance = Number(res.data.balance);
  if (!Number.isFinite(balance) || balance < 0) {
    return {
      ok: false,
      code: "INVALID_BALANCE_RESPONSE",
      message: "Format saldo dari DigitalPedia tidak valid.",
      retryable: true,
    };
  }
  return { ok: true, balance: Math.round(balance) };
}

export type DigitalpediaConnectionResult =
  | { ok: true; balance: number; method: "balance" }
  | { ok: true; balance: null; method: "deposit_status_probe" }
  | DigitalpediaApiError;

/**
 * Verifikasi koneksi & keaslian `x-api-key` DigitalPedia secara read-only (tanpa membuat deposit):
 * 1. Coba `GET /api/balance` terlebih dahulu agar saldo tampil bila penyedia mengizinkan `x-api-key`.
 * 2. Bila `/api/balance` membalas 401 (perilaku diketahui di `pay.digitalpedia.id` saat `/api/balance`
 *    meminta sesi browser), fallback read-only ke `POST /api/deposit/status` memakai ID probe:
 *    - HTTP 404 (`Deposit not found`) membuktikan `x-api-key` lolos autentikasi & valid.
 *    - HTTP 401 (`Invalid API Key`), 403, 429, atau 5xx tetap ditolak secara fail-closed.
 */
export async function verifyDigitalpediaConnection(
  cfg: DigitalpediaConfig,
): Promise<DigitalpediaConnectionResult> {
  const bal = await getDigitalpediaBalance(cfg);
  if (bal.ok) {
    return { ok: true, balance: bal.balance, method: "balance" };
  }
  if (bal.code !== "DIGITALPEDIA_UNAUTHORIZED") {
    return bal;
  }

  const base = normalizeDigitalpediaBaseUrl(cfg.baseUrl);
  if (!base) {
    return {
      ok: false,
      code: "INVALID_BASE_URL",
      message: "Konfigurasi Base URL DigitalPedia tidak valid.",
      retryable: false,
    };
  }

  try {
    const res = await fetch(`${base}/api/deposit/status`, {
      method: "POST",
      headers: {
        "x-api-key": cfg.apiKey,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ deposit_id: "ebry-conn-probe-nonexistent" }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    const bodyMsg =
      typeof parsed?.message === "string"
        ? parsed.message.slice(0, 180)
        : typeof parsed?.error === "string"
          ? parsed.error.slice(0, 180)
          : undefined;

    if (res.status === 404 && parsed?.success === false) {
      return { ok: true, balance: null, method: "deposit_status_probe" };
    }
    if (res.ok && parsed?.success === true) {
      return { ok: true, balance: null, method: "deposit_status_probe" };
    }

    return mapHttpError(res.status, bodyMsg);
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return {
      ok: false,
      code: isTimeout ? "DIGITALPEDIA_TIMEOUT" : "DIGITALPEDIA_NETWORK_ERROR",
      message: "Koneksi ke server DigitalPedia terputus atau timeout. Coba lagi sebentar lagi.",
      retryable: true,
    };
  }
}

export function parseStoredDigitalpedia(
  value: string | null | undefined,
): DigitalpediaStoredPayment | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (
      parsed &&
      parsed.provider === "digitalpedia" &&
      typeof parsed.depositId === "string" &&
      parsed.depositId.length > 0 &&
      typeof parsed.expiredAt === "string" &&
      typeof parsed.qrImageUrl === "string"
    ) {
      return parsed as DigitalpediaStoredPayment;
    }
  } catch {
    return null;
  }
  return null;
}

export function digitalpediaIssuedEventId(depositId: string): string {
  return `${depositId}:deposit.issued`;
}

export type DigitalpediaEventStatus =
  | "received"
  | "processed"
  | "duplicate"
  | "rejected"
  | "failed";

export async function recordDigitalpediaEvent(input: {
  eventId: string;
  paymentId: string | null;
  eventType: string;
  status: DigitalpediaEventStatus;
  error?: string;
  details?: {
    amount?: number | null;
    currency?: string | null;
    providerTransactionId?: string | null;
    paymentStatus?: string | null;
    eventAt?: string | null;
    metadata?: Record<string, unknown>;
  };
}): Promise<"inserted" | "duplicate" | "error"> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const base = {
    provider: "digitalpedia",
    external_event_id: input.eventId.slice(0, 200),
    payment_id: input.paymentId,
    event_type: input.eventType.slice(0, 60),
    signature_valid: true,
    payload_hash: null,
    processing_status: input.status,
    processed_at: new Date().toISOString(),
    error: input.error?.slice(0, 500) ?? null,
  };
  const d = input.details;
  const extended = d
    ? {
        ...base,
        amount: d.amount ?? null,
        currency: d.currency ?? null,
        provider_transaction_id: d.providerTransactionId?.slice(0, 128) ?? null,
        payment_status: d.paymentStatus ?? null,
        event_at: d.eventAt ?? null,
        metadata: d.metadata ?? {},
      }
    : base;

  const write = (row: Record<string, unknown>) =>
    supabaseAdmin
      .from("payment_events")
      .upsert(row as never, { onConflict: "provider,external_event_id", ignoreDuplicates: true })
      .select("id");

  let { data, error } = await write(extended);
  if (error && d && (error.code === "42703" || error.code === "PGRST204")) {
    ({ data, error } = await write(base));
  }
  if (error) {
    console.error("[digitalpedia] catat payment_events gagal:", error.code ?? "", error.message);
    return "error";
  }
  return data && data.length ? "inserted" : "duplicate";
}

export async function updateDigitalpediaEvent(
  eventId: string,
  patch: {
    status: DigitalpediaEventStatus;
    error?: string | null;
    providerTransactionId?: string | null;
    paymentStatus?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const payload: Record<string, unknown> = {
    processing_status: patch.status,
    processed_at: new Date().toISOString(),
    error: patch.error ? patch.error.slice(0, 500) : null,
  };
  if (patch.providerTransactionId !== undefined) {
    payload.provider_transaction_id = patch.providerTransactionId;
  }
  if (patch.paymentStatus !== undefined) payload.payment_status = patch.paymentStatus;
  if (patch.metadata !== undefined) payload.metadata = patch.metadata;

  const { error } = await supabaseAdmin
    .from("payment_events")
    .update(payload as never)
    .eq("provider", "digitalpedia")
    .eq("external_event_id", eventId.slice(0, 200));
  if (error) console.error("[digitalpedia] update payment_events gagal:", error.message);
}

/**
 * Mengumpulkan seluruh `deposit_id` yang benar-benar diterbitkan server untuk suatu `payment`
 * beserta nominal yang diikat saat penerbitan. Fail-closed bila nominal tidak sesuai.
 */
export async function issuedDigitalpediaOrderRefs(payment: {
  id: string;
  expected_amount: number | string;
  qr_reference: string | null;
  external_transaction_id?: string | null;
}): Promise<Array<{ depositId: string; boundAmount: number }>> {
  const refs = new Map<string, number>();
  const stored = parseStoredDigitalpedia(payment.qr_reference);
  if (stored && Number.isFinite(stored.amount) && stored.amount > 0) {
    refs.set(stored.depositId, stored.amount);
    for (const prevId of stored.references ?? []) {
      if (typeof prevId === "string" && prevId.trim() && !refs.has(prevId.trim())) {
        refs.set(prevId.trim(), stored.amount);
      }
    }
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any)
    .from("payment_events")
    .select("provider_transaction_id, amount, metadata")
    .eq("provider", "digitalpedia")
    .eq("payment_id", payment.id)
    .eq("event_type", "deposit.issued")
    .order("created_at", { ascending: true })
    .limit(30);

  for (const row of (data ?? []) as Array<{
    provider_transaction_id: string | null;
    amount: number | null;
    metadata: Record<string, unknown> | null;
  }>) {
    const depId =
      row.provider_transaction_id ||
      (typeof row.metadata?.depositId === "string" ? row.metadata.depositId : "");
    const amt = Number(row.amount ?? 0);
    if (depId && Number.isFinite(amt) && amt > 0) {
      refs.set(depId, amt);
    }
  }

  return Array.from(refs.entries()).map(([depositId, boundAmount]) => ({
    depositId,
    boundAmount,
  }));
}

/** Keputusan kelayakan pelunasan DigitalPedia (pure, fail-closed, mudah diuji). */
export function assessDigitalpediaSettlement(params: {
  depositId: string;
  providerStatus: DigitalpediaStatusValue;
  expectedAmount: number;
  issuedRefs: Array<{ depositId: string; boundAmount: number }>;
}): { ok: true } | { ok: false; reason: string } {
  if (params.providerStatus !== "success") {
    return { ok: false, reason: `status ${params.providerStatus}` };
  }
  if (!Number.isSafeInteger(params.expectedAmount) || params.expectedAmount < DIGITALPEDIA_MIN_AMOUNT) {
    return { ok: false, reason: "invalid expected amount" };
  }
  const matched = params.issuedRefs.find((r) => r.depositId === params.depositId);
  if (!matched) {
    return { ok: false, reason: "unissued deposit id" };
  }
  if (matched.boundAmount !== params.expectedAmount) {
    return {
      ok: false,
      reason: `amount mismatch (${matched.boundAmount} vs ${params.expectedAmount})`,
    };
  }
  return { ok: true };
}

export async function settleDigitalpediaOrderPayment(
  paymentId: string,
  depositId: string,
  expectedAmount: number,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc(
    "settle_gateway_payment" as never,
    {
      _payment_id: paymentId,
      _provider: "digitalpedia",
      _provider_ref: depositId,
      _paid_amount: expectedAmount,
      _method: "qris",
    } as never,
  );
  if (error) {
    console.error("[digitalpedia] settle order gagal:", error.message);
    return { ok: false as const, error: error.message };
  }
  const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
  await triggerLhieAutoFulfillment({ paymentId });
  return { ok: true as const, result: data };
}

export type DigitalpediaVerifyOutcome = {
  status: "paid" | "pending" | "expired" | "failed" | "error";
  reason?: string;
  cooldownSecondsLeft?: number;
};

/**
 * Jalur tunggal verifikasi server-to-server & pelunasan pesanan DigitalPedia.
 * Dipakai tombol cek pembeli, polling frontend, dan cron rekonsiliasi.
 */
export async function verifyAndSettleDigitalpediaOrder(
  cfg: DigitalpediaConfig,
  payment: {
    id: string;
    payment_number: string;
    status: string;
    expected_amount: number | string;
    qr_reference: string | null;
    external_transaction_id?: string | null;
  },
): Promise<DigitalpediaVerifyOutcome> {
  if (payment.status === "paid") return { status: "paid" };

  const refs = await issuedDigitalpediaOrderRefs(payment);
  if (!refs.length) return { status: "pending", reason: "no digitalpedia reference" };

  const expectedAmount = Number(payment.expected_amount);
  const ordered = [...refs].reverse();
  let sawExpired = false;
  let sawRetryableError = false;
  let lastCooldown = 0;

  for (const ref of ordered) {
    const res = await checkDigitalpediaDepositStatus(cfg, ref.depositId);
    if (!res.ok) {
      if (res.retryable) sawRetryableError = true;
      continue;
    }

    if (res.status === "expired" || res.status === "canceled") {
      sawExpired = true;
      continue;
    }
    if (res.status !== "success") {
      if (res.cached && res.cooldownSecondsLeft > 0) {
        lastCooldown = Math.max(lastCooldown, res.cooldownSecondsLeft);
      }
      continue;
    }

    const verdict = assessDigitalpediaSettlement({
      depositId: ref.depositId,
      providerStatus: res.status,
      expectedAmount,
      issuedRefs: refs,
    });

    if (!verdict.ok) {
      await recordDigitalpediaEvent({
        eventId: `${ref.depositId}:query:rejected:${verdict.reason}`,
        paymentId: payment.id,
        eventType: "payment.query",
        status: "rejected",
        error: verdict.reason,
        details: {
          amount: ref.boundAmount,
          currency: "IDR",
          providerTransactionId: ref.depositId,
          paymentStatus: res.status,
        },
      });
      const { createLatePaymentReconciliationTask } = await import(
        "./payment-reconciliation.server"
      );
      await createLatePaymentReconciliationTask({
        sourceType: "payment",
        sourceId: payment.id,
        referenceNumber: payment.payment_number,
        provider: "digitalpedia",
        amount: ref.boundAmount ?? expectedAmount,
        reason: verdict.reason,
        providerRef: ref.depositId,
      });
      return { status: "failed", reason: verdict.reason };
    }

    const settled = await settleDigitalpediaOrderPayment(payment.id, ref.depositId, expectedAmount);
    const already =
      settled.ok && (settled.result as { already_settled?: boolean })?.already_settled === true;

    await recordDigitalpediaEvent({
      eventId: settled.ok ? `${ref.depositId}:settle` : `${ref.depositId}:settle:failed:${Date.now()}`,
      paymentId: payment.id,
      eventType: "payment.settled",
      status: !settled.ok ? "failed" : already ? "duplicate" : "processed",
      error: settled.ok ? undefined : settled.error,
      details: {
        amount: expectedAmount,
        currency: "IDR",
        providerTransactionId: ref.depositId,
        paymentStatus: "success",
      },
    });

    if (!settled.ok) {
      if (
        settled.error.includes("ORDER_NOT_PAYABLE") ||
        settled.error.includes("INVALID_STATE")
      ) {
        const { createLatePaymentReconciliationTask } = await import(
          "./payment-reconciliation.server"
        );
        await createLatePaymentReconciliationTask({
          sourceType: "payment",
          sourceId: payment.id,
          referenceNumber: payment.payment_number,
          provider: "digitalpedia",
          amount: expectedAmount,
          reason: settled.error,
          providerRef: ref.depositId,
        });
      }
      return { status: "error", reason: settled.error };
    }

    if (!already) {
      const { runPostOrderSettlementHooks } = await import("./payment-reconciliation.server");
      await runPostOrderSettlementHooks({ paymentId: payment.id });
    }
    return { status: "paid" };
  }

  if (sawRetryableError) return { status: "error", reason: "query failed" };
  if (sawExpired && lastCooldown === 0) return { status: "expired" };
  return {
    status: "pending",
    ...(lastCooldown > 0 ? { cooldownSecondsLeft: lastCooldown } : {}),
  };
}

/**
 * Jalur tunggal verifikasi server-to-server & pelunasan Top-Up Saldo DigitalPedia.
 */
export async function verifyAndSettleDigitalpediaTopup(
  cfg: DigitalpediaConfig,
  topup: {
    id: string;
    topup_number: string;
    status: string;
    amount: number | string;
    provider_payment_id: string | null;
    qr_reference: string | null;
  },
): Promise<DigitalpediaVerifyOutcome> {
  if (topup.status === "paid") return { status: "paid" };

  const stored = parseStoredDigitalpedia(topup.qr_reference);
  const depositId = stored?.depositId ?? topup.provider_payment_id;
  if (!depositId) return { status: "pending", reason: "no deposit id" };

  const expectedAmount = Number(topup.amount);
  const boundAmount = stored?.amount ?? expectedAmount;

  if (topup.status !== "waiting_payment") {
    const checkLate = await checkDigitalpediaDepositStatus(cfg, depositId);
    if (checkLate.ok && checkLate.status === "success") {
      const { createLatePaymentReconciliationTask } = await import(
        "./payment-reconciliation.server"
      );
      await createLatePaymentReconciliationTask({
        sourceType: "credit_topup",
        sourceId: topup.id,
        referenceNumber: topup.topup_number,
        provider: "digitalpedia",
        amount: expectedAmount,
        reason: `topup status ${topup.status}`,
        providerRef: depositId,
      });
    }
    return { status: "failed", reason: `topup status ${topup.status}` };
  }

  const res = await checkDigitalpediaDepositStatus(cfg, depositId);
  if (!res.ok) {
    return res.retryable ? { status: "error", reason: res.code } : { status: "pending" };
  }
  if (res.status === "expired" || res.status === "canceled") return { status: "expired" };
  if (res.status !== "success") {
    return {
      status: "pending",
      ...(res.cached && res.cooldownSecondsLeft > 0
        ? { cooldownSecondsLeft: res.cooldownSecondsLeft }
        : {}),
    };
  }

  const verdict = assessDigitalpediaSettlement({
    depositId,
    providerStatus: res.status,
    expectedAmount,
    issuedRefs: [{ depositId, boundAmount }],
  });
  if (!verdict.ok) {
    await recordDigitalpediaEvent({
      eventId: `${depositId}:topup:rejected:${verdict.reason}`,
      paymentId: null,
      eventType: "topup.query",
      status: "rejected",
      error: verdict.reason,
      details: {
        amount: boundAmount,
        currency: "IDR",
        providerTransactionId: depositId,
        paymentStatus: res.status,
        metadata: { topupId: topup.id, topupNumber: topup.topup_number },
      },
    });
    return { status: "failed", reason: verdict.reason };
  }

  const { settleCreditTopup } = await import("./credit-topup.server");
  const settled = await settleCreditTopup(topup.id, depositId, expectedAmount, "digitalpedia");
  await recordDigitalpediaEvent({
    eventId: settled.ok ? `${depositId}:topup:settle` : `${depositId}:topup:failed:${Date.now()}`,
    paymentId: null,
    eventType: "topup.settled",
    status: settled.ok ? "processed" : "failed",
    error: settled.ok ? undefined : settled.error,
    details: {
      amount: expectedAmount,
      currency: "IDR",
      providerTransactionId: depositId,
      paymentStatus: "success",
      metadata: {
        topupId: topup.id,
        topupNumber: topup.topup_number,
        fee: stored?.fee ?? 0,
        uniqueCode: stored?.uniqueCode ?? 0,
        totalPayment: stored?.totalPayment ?? expectedAmount,
      },
    },
  });

  if (!settled.ok) return { status: "error", reason: settled.error };
  return { status: "paid" };
}
