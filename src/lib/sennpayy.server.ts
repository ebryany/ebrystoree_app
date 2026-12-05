/**
 * Adapter SennPayy API v1 (Server-only).
 *
 * Referensi kontrak:
 * - Auth: `Authorization: Bearer sp_live_... | sp_test_...`
 * - Create invoice: `POST /api/v1/invoices` (`external_id` sebagai idempotency key)
 * - Get invoice: `GET /api/v1/invoices/:id` (sumber kebenaran status server-to-server)
 * - Cancel invoice: `POST /api/v1/invoices/:id/cancel`
 * - Webhook: `x-sennpayy-signature` = HMAC-SHA256(secret, `${timestamp}.${rawBody}`),
 *   `x-sennpayy-timestamp` (Unix detik, toleransi 300 dtk), `x-sennpayy-delivery-id`.
 *
 * Invarian keamanan & finansial:
 * - Kredensial dibaca dari `system_settings` (terenkripsi AES-256-GCM via crypto.server.ts)
 *   dengan fallback ke environment server (`SENNPAYY_*`). Tidak pernah dikirim ke client.
 * - Pelunasan WAJIB memverifikasi ulang ke `GET /invoices/:id` (fail-closed),
 *   mencocokkan referensi terbit, exact `amount === expectedAmount`, dan isolasi sandbox vs live.
 * - `amount` (harga jual) yang diteruskan ke `settle_gateway_payment` / `settle_credit_topup`,
 *   bukan `payable_amount`, agar kode unik / fee kanal tidak dikreditkan sebagai overpay.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getOrLoad, clearServerCache } from "./server-cache.server";

export const SENNPAYY_DEFAULT_BASE_URL = "https://sennpayy.com/api/v1";
export const SENNPAYY_MIN_AMOUNT = 1_000;
export const SENNPAYY_MAX_AMOUNT = 10_000_000;
export const SENNPAYY_WEBHOOK_TOLERANCE_SECONDS = 300;

export const SENNPAYY_SETTING_KEYS = [
  "sennpayy_enabled",
  "sennpayy_topup_enabled",
  "sennpayy_api_key_enc",
  "sennpayy_webhook_secret_enc",
  "sennpayy_base_url",
  "sennpayy_provider",
  "sennpayy_fee_bearer",
  "sennpayy_project_id",
  "sennpayy_expiry_minutes",
  "sennpayy_callback_url",
] as const;

export type SennpayyFeeBearer = "merchant" | "customer";
export type SennpayyKeyMode = "live" | "sandbox" | "unknown";

export type SennpayyConfig = {
  source: "database" | "environment";
  enabled: boolean;
  topupEnabled: boolean;
  apiKey: string;
  webhookSecret: string;
  baseUrl: string;
  /** Kosong = ikuti preferensi akun SennPayy. Nilai contoh: "manual", "binderpay". */
  provider: string;
  feeBearer: SennpayyFeeBearer;
  projectId: string;
  expiryMinutes: number;
  callbackUrl: string;
  mode: SennpayyKeyMode;
};

export type SennpayyDbSummary = {
  hasDbConfig: boolean;
  enabled: boolean;
  topupEnabled: boolean;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  apiKeyPreview: string | null;
  baseUrl: string;
  provider: string;
  feeBearer: SennpayyFeeBearer;
  projectId: string;
  expiryMinutes: number;
  callbackUrl: string;
  mode: SennpayyKeyMode;
};

export type SennpayyInvoice = {
  id: string;
  externalId: string;
  merchantCode: string;
  status: string;
  amount: number;
  feeAmount: number;
  feeBearer: SennpayyFeeBearer;
  payableAmount: number;
  netAmount: number;
  uniqueCode: number;
  provider: string;
  providerExpiresAt: string | null;
  paymentUrl: string;
  qrImageUrl: string | null;
  expiresAt: string;
  createdAt: string | null;
  paidAt: string | null;
  created?: boolean;
};

export type SennpayyIssuedRef = {
  invoiceId: string;
  externalId: string;
};

export type SennpayyStoredPayment = {
  provider: "sennpayy";
  invoiceId: string;
  externalId: string;
  references: SennpayyIssuedRef[];
  sennpayyProvider: string;
  amount: number;
  fee: number;
  feeBearer: SennpayyFeeBearer;
  payableAmount: number;
  netAmount: number;
  uniqueCode: number;
  total: number;
  payUrl: string;
  qrImageUrl: string | null;
  expiredAt: string;
  invoiceExpiresAt: string;
  isSandbox: boolean;
};

const CONFIG_CACHE_NS = "sennpayy-cfg";
const CONFIG_TTL_MS = 20_000;
const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;

export function clearSennpayyConfigCache() {
  clearServerCache(CONFIG_CACHE_NS);
  clearServerCache("tx-settings");
}

export function detectSennpayyKeyMode(apiKey: string): SennpayyKeyMode {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith("sp_live_")) return "live";
  if (trimmed.startsWith("sp_test_")) return "sandbox";
  return "unknown";
}

export function maskSennpayyKey(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 12) return "sp_••••";
  return `${trimmed.slice(0, 8)}••••${trimmed.slice(-4)}`;
}

/** Validasi ketat base URL API (wajib HTTPS publik, tanpa kredensial atau host privat). */
export function normalizeSennpayyBaseUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return SENNPAYY_DEFAULT_BASE_URL;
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

/** Validasi URL callback publik HTTPS. */
export function normalizeSennpayyCallbackUrl(raw: string | null | undefined): string | null {
  const input = (raw ?? "").trim();
  if (!input) return "";
  try {
    const u = new URL(input);
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (!u.hostname || PRIVATE_HOST_RE.test(u.hostname) || u.hostname.endsWith(".local")) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

/** Pastikan URL publik dari respons SennPayy (payment_url / qr_image_url) valid HTTPS publik. */
export function isSafeSennpayyPublicUrl(value: unknown): value is string {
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

export function defaultSennpayyCallbackUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const site = (env["SITE_URL"]?.trim() || "https://app.ebrystore.my.id").replace(/\/+$/, "");
  return `${site}/api/public/payments/webhook/sennpayy`;
}

export function clampExpiryMinutes(value: unknown, fallback = 60): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(10_080, Math.max(5, Math.floor(num)));
}

/** Konfigurasi dari environment server (fallback bila belum disimpan di database). */
export function sennpayyConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): SennpayyConfig | null {
  const apiKey = env["SENNPAYY_API_KEY"]?.trim() ?? "";
  if (!apiKey) return null;
  const enabledFlag = env["SENNPAYY_ENABLED"]?.trim().toLowerCase();
  const enabled = enabledFlag !== "false";
  const topupEnabled = env["SENNPAYY_TOPUP_ENABLED"]?.trim().toLowerCase() !== "false";
  const baseUrl = normalizeSennpayyBaseUrl(env["SENNPAYY_BASE_URL"]) ?? SENNPAYY_DEFAULT_BASE_URL;
  const webhookSecret = env["SENNPAYY_WEBHOOK_SECRET"]?.trim() ?? "";
  const feeBearer: SennpayyFeeBearer =
    env["SENNPAYY_FEE_BEARER"]?.trim().toLowerCase() === "customer" ? "customer" : "merchant";
  const callbackUrl =
    normalizeSennpayyCallbackUrl(env["SENNPAYY_CALLBACK_URL"]) || defaultSennpayyCallbackUrl(env);

  return {
    source: "environment",
    enabled,
    topupEnabled,
    apiKey,
    webhookSecret,
    baseUrl,
    provider: env["SENNPAYY_PROVIDER"]?.trim() ?? "",
    feeBearer,
    projectId: env["SENNPAYY_PROJECT_ID"]?.trim().slice(0, 64) ?? "",
    expiryMinutes: clampExpiryMinutes(env["SENNPAYY_EXPIRY_MINUTES"], 60),
    callbackUrl,
    mode: detectSennpayyKeyMode(apiKey),
  };
}

/**
 * Membaca konfigurasi efektif SennPayy: database (`system_settings` terenkripsi)
 * terlebih dahulu, lalu fallback ke environment server.
 */
export async function loadSennpayyConfig(): Promise<SennpayyConfig | null> {
  const load = async (): Promise<SennpayyConfig | null> => {
    const envCfg = sennpayyConfigFromEnv();
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { decryptSecret } = await import("./crypto.server");
      const { data, error } = await supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...SENNPAYY_SETTING_KEYS]);
      if (error) {
        console.error("[sennpayy] baca pengaturan gagal:", error.message);
        return envCfg;
      }

      const map = new Map<string, unknown>(
        ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
      );

      const apiKeyEnc =
        typeof map.get("sennpayy_api_key_enc") === "string"
          ? String(map.get("sennpayy_api_key_enc"))
          : "";
      const webhookSecretEnc =
        typeof map.get("sennpayy_webhook_secret_enc") === "string"
          ? String(map.get("sennpayy_webhook_secret_enc"))
          : "";

      const dbApiKey = apiKeyEnc ? (decryptSecret(apiKeyEnc) ?? "").trim() : "";
      const dbWebhookSecret = webhookSecretEnc
        ? (decryptSecret(webhookSecretEnc) ?? "").trim()
        : "";

      const effectiveApiKey = dbApiKey || envCfg?.apiKey || "";
      if (!effectiveApiKey) return null;

      const enabledRaw = map.get("sennpayy_enabled");
      const enabled = enabledRaw !== undefined ? enabledRaw !== false : (envCfg?.enabled ?? true);

      const topupRaw = map.get("sennpayy_topup_enabled");
      const topupEnabled =
        topupRaw !== undefined ? topupRaw !== false : (envCfg?.topupEnabled ?? true);

      const baseUrlRaw =
        typeof map.get("sennpayy_base_url") === "string"
          ? String(map.get("sennpayy_base_url"))
          : "";
      const baseUrl =
        normalizeSennpayyBaseUrl(baseUrlRaw) ?? envCfg?.baseUrl ?? SENNPAYY_DEFAULT_BASE_URL;

      const providerRaw =
        typeof map.get("sennpayy_provider") === "string"
          ? String(map.get("sennpayy_provider")).trim()
          : "";
      const provider =
        providerRaw || (map.has("sennpayy_provider") ? "" : (envCfg?.provider ?? ""));

      const feeBearerRaw =
        typeof map.get("sennpayy_fee_bearer") === "string"
          ? String(map.get("sennpayy_fee_bearer")).trim().toLowerCase()
          : "";
      const feeBearer: SennpayyFeeBearer =
        feeBearerRaw === "customer"
          ? "customer"
          : feeBearerRaw === "merchant"
            ? "merchant"
            : (envCfg?.feeBearer ?? "merchant");

      const projectIdRaw =
        typeof map.get("sennpayy_project_id") === "string"
          ? String(map.get("sennpayy_project_id")).trim().slice(0, 64)
          : "";
      const projectId =
        projectIdRaw || (map.has("sennpayy_project_id") ? "" : (envCfg?.projectId ?? ""));

      const expiryMinutes =
        map.get("sennpayy_expiry_minutes") !== undefined
          ? clampExpiryMinutes(map.get("sennpayy_expiry_minutes"), 60)
          : (envCfg?.expiryMinutes ?? 60);

      const callbackRaw =
        typeof map.get("sennpayy_callback_url") === "string"
          ? String(map.get("sennpayy_callback_url"))
          : "";
      const callbackUrl =
        normalizeSennpayyCallbackUrl(callbackRaw) ||
        envCfg?.callbackUrl ||
        defaultSennpayyCallbackUrl();

      return {
        source: dbApiKey ? "database" : "environment",
        enabled,
        topupEnabled,
        apiKey: effectiveApiKey,
        webhookSecret: dbWebhookSecret || envCfg?.webhookSecret || "",
        baseUrl,
        provider,
        feeBearer,
        projectId,
        expiryMinutes,
        callbackUrl,
        mode: detectSennpayyKeyMode(effectiveApiKey),
      };
    } catch (err) {
      console.error("[sennpayy] gagal memuat config:", (err as Error).message);
      return envCfg;
    }
  };

  if (process.env.VITEST) return load();
  return getOrLoad(CONFIG_CACHE_NS, "effective", CONFIG_TTL_MS, load);
}

/* ------------------------------ Signature & Webhook ------------------------------ */

export function sha256Hex(raw: string | Buffer): string {
  return createHash("sha256").update(raw).digest("hex").toLowerCase();
}

/**
 * Verifikasi signature webhook SennPayy atas byte mentah (`${timestamp}.${rawBody}`).
 * Menggunakan `timingSafeEqual` dan menolak timestamp di luar toleransi (default 5 menit).
 */
export function verifySennpayyWebhookSignature(input: {
  rawBody: Buffer;
  signature: string | null;
  timestamp: string | null;
  secret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}):
  | { ok: true; timestamp: number }
  | { ok: false; reason: "missing_secret" | "invalid_signature" | "stale_timestamp" } {
  const secret = input.secret.trim();
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!Buffer.isBuffer(input.rawBody)) return { ok: false, reason: "invalid_signature" };

  const signature = (input.signature ?? "").trim();
  if (!/^[0-9a-f]{64}$/i.test(signature)) return { ok: false, reason: "invalid_signature" };

  const ts = Number((input.timestamp ?? "").trim());
  if (!Number.isInteger(ts) || ts <= 0) return { ok: false, reason: "stale_timestamp" };

  const tolerance = input.toleranceSeconds ?? SENNPAYY_WEBHOOK_TOLERANCE_SECONDS;
  const nowSec = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > tolerance) return { ok: false, reason: "stale_timestamp" };

  const expected = createHmac("sha256", secret)
    .update(`${ts}.${input.rawBody.toString("utf8")}`)
    .digest();
  const received = Buffer.from(signature, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return { ok: false, reason: "invalid_signature" };
  }
  return { ok: true, timestamp: ts };
}

/* ------------------------------ Referensi & Mapping ------------------------------ */

export function buildSennpayyExternalId(baseNumber: string, attempt: number): string {
  const clean = baseNumber.trim();
  const ref = attempt <= 0 ? clean : `${clean}-R${attempt}`;
  if (ref.length < 1 || ref.length > 100) throw new Error("EXTERNAL_ID_INVALID");
  return ref;
}

export function paymentNumberFromSennpayyExternalId(externalId: string): string | null {
  const m = /^(PAY-\d{8}-\d{6})(?:-R\d{1,4})?$/.exec(externalId.trim());
  return m ? m[1] : null;
}

export function topupNumberFromSennpayyExternalId(externalId: string): string | null {
  const m = /^(TOP-\d{8}-\d{6})(?:-R\d{1,4})?$/.exec(externalId.trim());
  return m ? m[1] : null;
}

export function issuedEventId(externalId: string): string {
  return `${externalId}:invoice.issued`;
}

export function parseStoredSennpayy(value: string | null): SennpayyStoredPayment | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value);
    if (
      v &&
      v.provider === "sennpayy" &&
      typeof v.invoiceId === "string" &&
      typeof v.externalId === "string" &&
      typeof v.payUrl === "string"
    ) {
      return v as SennpayyStoredPayment;
    }
  } catch {
    return null;
  }
  return null;
}

function mapInvoice(raw: unknown): SennpayyInvoice | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const externalId = typeof r.external_id === "string" ? r.external_id.trim() : "";
  const status = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
  const paymentUrl = isSafeSennpayyPublicUrl(r.payment_url) ? r.payment_url.trim() : "";
  const amount = Number(r.amount);
  const payableAmount = Number(r.payable_amount ?? r.amount);
  if (!id || !externalId || !status || !paymentUrl || !Number.isSafeInteger(amount) || amount < 1) {
    return null;
  }
  const qrImageUrl = isSafeSennpayyPublicUrl(r.qr_image_url) ? r.qr_image_url.trim() : null;
  return {
    id,
    externalId,
    merchantCode: typeof r.merchant_code === "string" ? r.merchant_code.trim() : "",
    status,
    amount,
    feeAmount: Number.isFinite(Number(r.fee_amount))
      ? Math.max(0, Math.trunc(Number(r.fee_amount)))
      : 0,
    feeBearer: r.fee_bearer === "customer" ? "customer" : "merchant",
    payableAmount:
      Number.isSafeInteger(payableAmount) && payableAmount >= amount ? payableAmount : amount,
    netAmount: Number.isFinite(Number(r.net_amount))
      ? Math.max(0, Math.trunc(Number(r.net_amount)))
      : amount,
    uniqueCode: Number.isFinite(Number(r.unique_code))
      ? Math.max(0, Math.trunc(Number(r.unique_code)))
      : 0,
    provider: typeof r.provider === "string" ? r.provider.trim() : "manual",
    providerExpiresAt: typeof r.provider_expires_at === "string" ? r.provider_expires_at : null,
    paymentUrl,
    qrImageUrl,
    expiresAt:
      typeof r.expires_at === "string"
        ? r.expires_at
        : new Date(Date.now() + 3600_000).toISOString(),
    createdAt: typeof r.created_at === "string" ? r.created_at : null,
    paidAt: typeof r.paid_at === "string" ? r.paid_at : null,
    created: typeof r.created === "boolean" ? r.created : undefined,
  };
}

/**
 * Aturan pelunasan ketat SennPayy.
 * Pembayaran HANYA sah dilunasi bila:
 * 1. `externalId` atau `id` termasuk dalam referensi yang pernah diterbitkan untuk tagihan ini.
 * 2. `status === "paid"`.
 * 3. `amount === expectedAmount` (harga jual persis sama; bukan `payable_amount`).
 * 4. `payableAmount >= expectedAmount`.
 * 5. Isolasi sandbox: webhook/event `isSandbox === true` DITOLAK jika key aktif adalah `sp_live_`.
 */
export function assessSennpayySettlement(input: {
  invoice: Pick<SennpayyInvoice, "id" | "externalId" | "status" | "amount" | "payableAmount">;
  expectedAmount: number;
  issuedRefs: SennpayyIssuedRef[];
  configMode: SennpayyKeyMode;
  webhookIsSandbox?: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (input.configMode === "live" && input.webhookIsSandbox === true) {
    return { ok: false, reason: "sandbox event rejected on live key" };
  }
  const refMatched = input.issuedRefs.some(
    (r) =>
      r.externalId === input.invoice.externalId ||
      (r.invoiceId && r.invoiceId === input.invoice.id),
  );
  if (!refMatched) return { ok: false, reason: "reference not issued" };
  if (input.invoice.status !== "paid")
    return { ok: false, reason: `status ${input.invoice.status}` };
  if (input.invoice.amount !== input.expectedAmount)
    return { ok: false, reason: "amount mismatch" };
  if (input.invoice.payableAmount < input.expectedAmount) {
    return { ok: false, reason: "payable below expected" };
  }
  return { ok: true };
}

/* ------------------------------ HTTP Client ------------------------------ */

export type SennpayyCreateResult =
  | { ok: true; invoice: SennpayyInvoice }
  | { ok: false; status: number; code: string; message: string };

export async function createSennpayyInvoice(
  cfg: SennpayyConfig,
  input: {
    externalId: string;
    amount: number;
    title: string;
    expiresInMinutes?: number;
  },
): Promise<SennpayyCreateResult> {
  if (
    !Number.isSafeInteger(input.amount) ||
    input.amount < SENNPAYY_MIN_AMOUNT ||
    input.amount > SENNPAYY_MAX_AMOUNT
  ) {
    return {
      ok: false,
      status: 400,
      code: "AMOUNT_OUT_OF_RANGE",
      message: "Nominal pembayaran SennPayy harus antara Rp1.000 hingga Rp10.000.000.",
    };
  }

  const body: Record<string, unknown> = {
    external_id: input.externalId.trim().slice(0, 100),
    amount: input.amount,
    title: input.title.trim().slice(0, 120) || "Pembayaran Ebrystore",
    fee_bearer: cfg.feeBearer,
    expires_in_minutes: clampExpiryMinutes(input.expiresInMinutes ?? cfg.expiryMinutes, 60),
  };
  if (cfg.provider) body.provider = cfg.provider;
  if (cfg.projectId) body.project_id = cfg.projectId;
  if (cfg.callbackUrl) body.callback_url = cfg.callbackUrl;

  try {
    const res = await fetch(`${cfg.baseUrl}/invoices`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const code = String(json?.code ?? json?.error ?? `HTTP_${res.status}`);
      console.error("[sennpayy] create invoice gagal", res.status, code);
      return {
        ok: false,
        status: res.status,
        code,
        message: friendlyCreateError(res.status, code),
      };
    }
    const invoice = mapInvoice(json);
    if (!invoice) {
      console.error("[sennpayy] respons create invoice tidak valid");
      return {
        ok: false,
        status: 502,
        code: "INVALID_RESPONSE",
        message: "Respons pembayaran SennPayy tidak lengkap. Coba lagi sebentar lagi.",
      };
    }
    return { ok: true, invoice };
  } catch (err) {
    console.error("[sennpayy] create invoice error:", (err as Error).name);
    return {
      ok: false,
      status: 504,
      code: "NETWORK_ERROR",
      message: "Koneksi ke SennPayy terganggu. Coba lagi sebentar lagi.",
    };
  }
}

function friendlyCreateError(status: number, code: string): string {
  if (code === "CUSTOMER_FEE_DISABLED") {
    return "Kebijakan biaya pembayar belum aktif di akun SennPayy. Hubungi admin.";
  }
  if (
    code === "MERCHANT_SERVICE_DISABLED" ||
    code === "BINDERPAY_DISABLED" ||
    code === "PROVIDER_RETIRED"
  ) {
    return "Layanan pembayaran SennPayy sedang nonaktif. Pilih metode lain atau hubungi admin.";
  }
  if (code === "ACCOUNT_UNAVAILABLE" || status === 401 || status === 403) {
    return "Konfigurasi akun SennPayy memerlukan pemeriksaan admin. Gunakan metode pembayaran lain.";
  }
  if (status === 429) {
    return "Permintaan pembayaran sedang padat. Tunggu beberapa detik lalu coba lagi.";
  }
  return "Gagal membuat pembayaran SennPayy. Coba lagi sebentar lagi.";
}

export async function getSennpayyInvoice(
  cfg: SennpayyConfig,
  invoiceId: string,
): Promise<
  { ok: true; invoice: SennpayyInvoice } | { ok: false; status: number; retryable: boolean }
> {
  try {
    const res = await fetch(`${cfg.baseUrl}/invoices/${encodeURIComponent(invoiceId)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      if (res.status !== 404) console.error("[sennpayy] get invoice gagal", res.status);
      return { ok: false, status: res.status, retryable: res.status >= 500 || res.status === 429 };
    }
    const json = await res.json().catch(() => null);
    const invoice = mapInvoice(json);
    if (!invoice) return { ok: false, status: 502, retryable: true };
    return { ok: true, invoice };
  } catch (err) {
    console.error("[sennpayy] get invoice error:", (err as Error).name);
    return { ok: false, status: 504, retryable: true };
  }
}

/** Membatalkan invoice terbuka (`waiting_payment`). Aman dipanggil pada status terminal. */
export async function cancelSennpayyInvoice(
  cfg: SennpayyConfig,
  invoiceId: string,
): Promise<{ ok: boolean; cancelled: boolean; code?: string }> {
  try {
    const res = await fetch(`${cfg.baseUrl}/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok) {
      return { ok: true, cancelled: json?.cancelled === true };
    }
    return { ok: false, cancelled: false, code: String(json?.code ?? `HTTP_${res.status}`) };
  } catch (err) {
    console.warn("[sennpayy] cancel invoice error:", (err as Error).name);
    return { ok: false, cancelled: false, code: "NETWORK_ERROR" };
  }
}

/**
 * Uji autentikasi read-only tanpa membuat invoice (memanggil GET /invoices/:nonexistent).
 * Sesuai kontrak SennPayy:
 * - 404 = API key valid & akun aktif onboarding
 * - 401 = key tidak valid / dicabut / akun belum selesai onboarding
 * - 403 = akun tidak tersedia
 */
export async function probeSennpayyConnection(
  cfg: Pick<SennpayyConfig, "baseUrl" | "apiKey" | "mode">,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${cfg.baseUrl}/invoices/inv_ebrystore_health_probe`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 404 || res.ok) {
      const modeLabel =
        cfg.mode === "live"
          ? "Produksi (sp_live_)"
          : cfg.mode === "sandbox"
            ? "Sandbox (sp_test_)"
            : "Aktif";
      return { ok: true, message: `Koneksi SennPayy berhasil (${modeLabel}).` };
    }
    if (res.status === 401) {
      return {
        ok: false,
        error:
          "API key ditolak (401). Pastikan key benar, aktif, dan akun SennPayy sudah selesai onboarding.",
      };
    }
    if (res.status === 403) {
      return { ok: false, error: "Akun SennPayy tidak tersedia atau dibatasi (403)." };
    }
    if (res.status === 429) {
      return { ok: false, error: "Rate limit SennPayy tercapai (429). Coba lagi sebentar lagi." };
    }
    return { ok: false, error: `Server SennPayy merespons status ${res.status}.` };
  } catch (err) {
    console.error("[sennpayy] probe koneksi gagal:", (err as Error).name);
    return { ok: false, error: "Tidak dapat terhubung ke server SennPayy (timeout/jaringan)." };
  }
}

/* ------------------------------ Persistensi & Audit ------------------------------ */

export type SennpayyEventStatus = "received" | "processed" | "duplicate" | "rejected" | "failed";

export async function recordSennpayyEvent(input: {
  eventId: string;
  paymentId: string | null;
  eventType: string;
  signatureValid: boolean;
  payloadHash: string | null;
  status: SennpayyEventStatus;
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
    provider: "sennpayy",
    external_event_id: input.eventId.slice(0, 200),
    payment_id: input.paymentId,
    event_type: input.eventType.slice(0, 60),
    signature_valid: input.signatureValid,
    payload_hash: input.payloadHash,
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
    console.error("[sennpayy] catat payment_events gagal:", error.code ?? "", error.message);
    return "error";
  }
  return data && data.length ? "inserted" : "duplicate";
}

export async function updateSennpayyEvent(
  eventId: string,
  patch: {
    status: SennpayyEventStatus;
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
    .eq("provider", "sennpayy")
    .eq("external_event_id", eventId.slice(0, 200));
  if (error) console.error("[sennpayy] update payment_events gagal:", error.message);
}

/**
 * Mengumpulkan seluruh pasangan (invoiceId, externalId) yang pernah diterbitkan
 * untuk suatu pembayaran pesanan dari `payments.qr_reference` DAN `payment_events`.
 */
export async function issuedOrderReferences(payment: {
  id: string;
  payment_number: string;
  qr_reference: string | null;
  external_transaction_id?: string | null;
}): Promise<SennpayyIssuedRef[]> {
  const byExternal = new Map<string, SennpayyIssuedRef>();
  const stored = parseStoredSennpayy(payment.qr_reference);
  if (stored) {
    for (const ref of stored.references ?? []) {
      if (paymentNumberFromSennpayyExternalId(ref.externalId) === payment.payment_number) {
        byExternal.set(ref.externalId, ref);
      }
    }
    if (paymentNumberFromSennpayyExternalId(stored.externalId) === payment.payment_number) {
      byExternal.set(stored.externalId, {
        invoiceId: stored.invoiceId,
        externalId: stored.externalId,
      });
    }
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await (supabaseAdmin as any)
    .from("payment_events")
    .select("external_event_id, provider_transaction_id, metadata")
    .eq("provider", "sennpayy")
    .eq("payment_id", payment.id)
    .eq("event_type", "invoice.issued")
    .order("created_at", { ascending: true })
    .limit(50);

  for (const row of (data ?? []) as unknown as {
    external_event_id: string;
    provider_transaction_id: string | null;
    metadata: Record<string, unknown> | null;
  }[]) {
    const extId = row.external_event_id.replace(/:invoice\.issued$/, "");
    if (paymentNumberFromSennpayyExternalId(extId) !== payment.payment_number) continue;
    const invId =
      row.provider_transaction_id ||
      (typeof row.metadata?.invoiceId === "string" ? row.metadata.invoiceId : "");
    const prev = byExternal.get(extId);
    byExternal.set(extId, {
      externalId: extId,
      invoiceId: invId || prev?.invoiceId || "",
    });
  }

  return [...byExternal.values()].filter((r) => Boolean(r.invoiceId));
}

async function afterOrderSettled(paymentId: string) {
  try {
    const { dispatchServiceOrderAlerts } = await import("@/lib/telegram.server");
    await dispatchServiceOrderAlerts();
  } catch (err) {
    console.error("[telegram] dispatch gagal:", (err as Error).message);
  }
  try {
    const { dispatchEmails } = await import("@/lib/email-dispatch.server");
    await dispatchEmails(10);
  } catch (err) {
    console.error("[email] dispatch gagal:", (err as Error).message);
  }
  try {
    const { dispatchWhatsAppOrders } = await import("@/lib/wa-dispatch.server");
    await dispatchWhatsAppOrders(10);
  } catch (err) {
    console.error("[whatsapp] dispatch gagal:", (err as Error).message);
  }
  try {
    const { recordServerEvent } = await import("@/lib/analytics.server");
    await recordServerEvent({ event: "payment_success", path: `/pembayaran/${paymentId}` });
  } catch (err) {
    console.error("[analytics] catat konversi gagal:", (err as Error).message);
  }
}

async function createLatePaymentTask(
  paymentId: string,
  paymentNumber: string,
  amount: number,
  reason: string,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("admin_tasks").insert({
    task_type: "late_payment_reconciliation",
    source_type: "payment",
    source_id: paymentId,
    title: `Rekonsiliasi pembayaran terlambat ${paymentNumber}`,
    description: `Dana SennPayy Rp${amount} masuk untuk tagihan ${paymentNumber}, namun status tidak dapat dilunasi (${reason}). Periksa dan kembalikan ke saldo pembeli bila sah.`,
    priority: "urgent",
  });
  if (error && error.code !== "23505") {
    console.error("[sennpayy] catat task rekonsiliasi gagal:", error.message);
  }
}

export async function settleSennpayyOrderPayment(
  paymentId: string,
  invoiceId: string,
  expectedAmount: number,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc(
    "settle_gateway_payment" as never,
    {
      _payment_id: paymentId,
      _provider: "sennpayy",
      _provider_ref: invoiceId,
      _paid_amount: expectedAmount,
      _method: "qris",
    } as never,
  );
  if (error) {
    console.error("[sennpayy] settle order gagal:", error.message);
    return { ok: false as const, error: error.message };
  }
  const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
  await triggerLhieAutoFulfillment({ paymentId });
  return { ok: true as const, result: data };
}

export type SennpayyVerifyOutcome = {
  status: "paid" | "pending" | "under_review" | "expired" | "failed" | "error";
  reason?: string;
};

/**
 * Jalur tunggal verifikasi server-to-server & pelunasan pesanan SennPayy.
 * Dipakai oleh webhook, tombol cek pembeli, Mobile API, dan cron rekonsiliasi.
 */
export async function verifyAndSettleSennpayyOrder(
  cfg: SennpayyConfig,
  payment: {
    id: string;
    payment_number: string;
    status: string;
    expected_amount: number | string;
    qr_reference: string | null;
    external_transaction_id?: string | null;
  },
  options?: { preferredInvoiceId?: string; webhookIsSandbox?: boolean },
): Promise<SennpayyVerifyOutcome> {
  if (payment.status === "paid") return { status: "paid" };

  const refs = await issuedOrderReferences(payment);
  if (!refs.length) return { status: "pending", reason: "no sennpayy reference" };

  // Cek invoice terbaru (atau preferredInvoiceId dari webhook) lebih dulu.
  const ordered = [...refs].reverse();
  if (options?.preferredInvoiceId) {
    ordered.sort((a, b) =>
      a.invoiceId === options.preferredInvoiceId
        ? -1
        : b.invoiceId === options.preferredInvoiceId
          ? 1
          : 0,
    );
  }

  const expectedAmount = Number(payment.expected_amount);
  let sawUnderReview = false;
  let sawExpired = false;
  let sawRetryableError = false;

  for (const ref of ordered) {
    const res = await getSennpayyInvoice(cfg, ref.invoiceId);
    if (!res.ok) {
      if (res.retryable) sawRetryableError = true;
      continue;
    }
    const inv = res.invoice;
    if (inv.status === "under_review") {
      sawUnderReview = true;
      continue;
    }
    if (inv.status === "expired" || inv.status === "cancelled") {
      sawExpired = true;
      continue;
    }
    if (inv.status !== "paid") continue;

    const verdict = assessSennpayySettlement({
      invoice: inv,
      expectedAmount,
      issuedRefs: refs,
      configMode: cfg.mode,
      webhookIsSandbox: options?.webhookIsSandbox,
    });

    const details = {
      amount: inv.amount,
      currency: "IDR",
      providerTransactionId: inv.id,
      paymentStatus: inv.status,
      eventAt: inv.paidAt,
      metadata: {
        externalId: inv.externalId,
        merchantCode: inv.merchantCode,
        sennpayyProvider: inv.provider,
        feeAmount: inv.feeAmount,
        feeBearer: inv.feeBearer,
        payableAmount: inv.payableAmount,
        netAmount: inv.netAmount,
        uniqueCode: inv.uniqueCode,
      },
    };

    if (!verdict.ok) {
      await recordSennpayyEvent({
        eventId: `${inv.id}:query:rejected:${verdict.reason}`,
        paymentId: payment.id,
        eventType: "payment.query",
        signatureValid: true,
        payloadHash: null,
        status: "rejected",
        error: verdict.reason,
        details,
      });
      return { status: "failed", reason: verdict.reason };
    }

    const settled = await settleSennpayyOrderPayment(payment.id, inv.id, inv.amount);
    const already =
      settled.ok && (settled.result as { already_settled?: boolean })?.already_settled === true;
    await recordSennpayyEvent({
      eventId: settled.ok ? `${inv.id}:settle` : `${inv.id}:settle:failed:${Date.now()}`,
      paymentId: payment.id,
      eventType: "payment.settled",
      signatureValid: true,
      payloadHash: null,
      status: !settled.ok ? "failed" : already ? "duplicate" : "processed",
      error: settled.ok ? undefined : settled.error,
      details,
    });

    if (!settled.ok) {
      if (settled.error.includes("ORDER_NOT_PAYABLE") || settled.error.includes("INVALID_STATE")) {
        await createLatePaymentTask(payment.id, payment.payment_number, inv.amount, settled.error);
      }
      return { status: "error", reason: settled.error };
    }

    if (!already) await afterOrderSettled(payment.id);
    return { status: "paid" };
  }

  if (sawRetryableError) return { status: "error", reason: "query failed" };
  if (sawUnderReview) return { status: "under_review" };
  if (sawExpired) return { status: "expired" };
  return { status: "pending" };
}

/**
 * Jalur tunggal verifikasi server-to-server & pelunasan Top-Up Saldo SennPayy.
 */
export async function verifyAndSettleSennpayyTopup(
  cfg: SennpayyConfig,
  topup: {
    id: string;
    topup_number: string;
    status: string;
    amount: number | string;
    provider_payment_id: string | null;
    qr_reference: string | null;
  },
  options?: { webhookIsSandbox?: boolean },
): Promise<SennpayyVerifyOutcome> {
  if (topup.status === "paid") return { status: "paid" };
  if (topup.status !== "waiting_payment") {
    // Jika invoice ternyata sudah terbayar di SennPayy padahal top-up lokal kedaluwarsa/batal,
    // buat tiket rekonsiliasi darurat agar dana pengguna tidak hilang.
    const storedLate = parseStoredSennpayy(topup.qr_reference);
    const lateInvoiceId = storedLate?.invoiceId ?? topup.provider_payment_id;
    if (lateInvoiceId) {
      const checkLate = await getSennpayyInvoice(cfg, lateInvoiceId);
      if (checkLate.ok && checkLate.invoice.status === "paid") {
        const { createLatePaymentReconciliationTask } = await import(
          "./payment-reconciliation.server"
        );
        await createLatePaymentReconciliationTask({
          sourceType: "credit_topup",
          sourceId: topup.id,
          referenceNumber: topup.topup_number,
          provider: "sennpayy",
          amount: checkLate.invoice.amount,
          reason: `topup status ${topup.status}`,
          providerRef: checkLate.invoice.id,
        });
      }
    }
    return { status: "failed", reason: `topup status ${topup.status}` };
  }

  const stored = parseStoredSennpayy(topup.qr_reference);
  const invoiceId = stored?.invoiceId ?? topup.provider_payment_id;
  if (!invoiceId) return { status: "pending", reason: "no invoice id" };

  const res = await getSennpayyInvoice(cfg, invoiceId);
  if (!res.ok) {
    return res.retryable ? { status: "error", reason: "query failed" } : { status: "pending" };
  }

  const inv = res.invoice;
  if (inv.status === "under_review") return { status: "under_review" };
  if (inv.status === "expired" || inv.status === "cancelled") return { status: "expired" };
  if (inv.status !== "paid") return { status: "pending" };

  const expectedAmount = Number(topup.amount);
  const refs: SennpayyIssuedRef[] = [
    {
      invoiceId,
      externalId: stored?.externalId ?? topup.topup_number,
    },
  ];
  const verdict = assessSennpayySettlement({
    invoice: inv,
    expectedAmount,
    issuedRefs: refs,
    configMode: cfg.mode,
    webhookIsSandbox: options?.webhookIsSandbox,
  });
  if (!verdict.ok) {
    await recordSennpayyEvent({
      eventId: `${inv.id}:topup:rejected:${verdict.reason}`,
      paymentId: null,
      eventType: "topup.query",
      signatureValid: true,
      payloadHash: null,
      status: "rejected",
      error: verdict.reason,
      details: {
        amount: inv.amount,
        currency: "IDR",
        providerTransactionId: inv.id,
        paymentStatus: inv.status,
        metadata: {
          topupId: topup.id,
          topupNumber: topup.topup_number,
          payableAmount: inv.payableAmount,
        },
      },
    });
    return { status: "failed", reason: verdict.reason };
  }

  const { settleCreditTopup } = await import("./credit-topup.server");
  const settled = await settleCreditTopup(topup.id, inv.id, inv.amount, "sennpayy");
  await recordSennpayyEvent({
    eventId: settled.ok ? `${inv.id}:topup:settle` : `${inv.id}:topup:failed:${Date.now()}`,
    paymentId: null,
    eventType: "topup.settled",
    signatureValid: true,
    payloadHash: null,
    status: settled.ok ? "processed" : "failed",
    error: settled.ok ? undefined : settled.error,
    details: {
      amount: inv.amount,
      currency: "IDR",
      providerTransactionId: inv.id,
      paymentStatus: inv.status,
      eventAt: inv.paidAt,
      metadata: {
        topupId: topup.id,
        topupNumber: topup.topup_number,
        feeAmount: inv.feeAmount,
        payableAmount: inv.payableAmount,
        uniqueCode: inv.uniqueCode,
      },
    },
  });
  if (!settled.ok) return { status: "error", reason: settled.error };
  return { status: "paid" };
}
