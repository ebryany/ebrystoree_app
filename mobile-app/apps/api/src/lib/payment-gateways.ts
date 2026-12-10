import type { SupabaseClient } from "@supabase/supabase-js";
import type { ManualPaymentAccountDTO, TopupMethodDTO } from "@ebrystore/shared";
import { decryptSettingSecret } from "./crypto.js";
import { triggerDigiflazzFulfillmentForOrder } from "./digiflazz.js";

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;

export const DIGITALPEDIA_DEFAULT_BASE_URL = "https://pay.digitalpedia.id";
export const DIGITALPEDIA_MIN_AMOUNT = 500;
export const DIGITALPEDIA_MAX_AMOUNT = 1_000_000;
export const DIGITALPEDIA_STATUS_COOLDOWN_MS = 30_000;

export const SENNPAYY_DEFAULT_BASE_URL = "https://sennpayy.com/api/v1";
export const SENNPAYY_MIN_AMOUNT = 1_000;
export const SENNPAYY_MAX_AMOUNT = 10_000_000;

const CONFIG_TTL_MS = 20_000;
const REQUEST_TIMEOUT_MS = 15_000;

export type DigitalpediaConfig = {
  source: "database" | "environment";
  enabled: boolean;
  topupEnabled: boolean;
  apiKey: string;
  baseUrl: string;
};

export type SennpayyFeeBearer = "merchant" | "customer";
export type SennpayyKeyMode = "live" | "sandbox" | "unknown";

export type SennpayyConfig = {
  source: "database" | "environment";
  enabled: boolean;
  topupEnabled: boolean;
  apiKey: string;
  baseUrl: string;
  provider: string;
  feeBearer: SennpayyFeeBearer;
  projectId: string;
  expiryMinutes: number;
  callbackUrl: string;
  mode: SennpayyKeyMode;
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
  references?: string[];
  amount: number;
  fee: number;
  uniqueCode: number;
  totalPayment: number;
  total: number;
  payUrl: string;
  qrImageUrl: string;
  expiredAt: string;
};

export type SennpayyIssuedRef = {
  invoiceId: string;
  externalId: string;
};

export type SennpayyInvoice = {
  id: string;
  externalId: string;
  status: string;
  amount: number;
  feeAmount: number;
  feeBearer: SennpayyFeeBearer;
  payableAmount: number;
  netAmount: number;
  uniqueCode: number;
  provider: string;
  paymentUrl: string;
  qrImageUrl: string | null;
  expiresAt: string;
  paidAt: string | null;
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

type CacheEntry<T> = { value: T; expiresAt: number };
const configCache = new Map<string, CacheEntry<unknown>>();
const dpStatusCache = new Map<
  string,
  { checkedAt: number; status: "pending" | "success" | "expired" | "canceled"; message: string }
>();

function getCached<T>(key: string): T | undefined {
  const hit = configCache.get(key);
  if (!hit || hit.expiresAt <= Date.now()) {
    configCache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T): T {
  configCache.set(key, { value, expiresAt: Date.now() + CONFIG_TTL_MS });
  return value;
}

export function clearPaymentGatewayCache(): void {
  configCache.clear();
  dpStatusCache.clear();
}

export function isSafePublicHttpsUrl(value: unknown): value is string {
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

export function normalizePublicBaseUrl(raw: string | null | undefined, fallback: string): string | null {
  const input = (raw ?? "").trim();
  if (!input) return fallback;
  if (!isSafePublicHttpsUrl(input)) return null;
  const u = new URL(input);
  return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
}

export function normalizeDigitalpediaExpiredAt(raw: unknown, fallbackMinutes = 15): string {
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

export function normalizeDigitalpediaStatus(
  raw: unknown,
): "pending" | "success" | "expired" | "canceled" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "success" || s === "paid" || s === "completed") return "success";
  if (s === "expired") return "expired";
  if (s === "canceled" || s === "cancelled") return "canceled";
  return "pending";
}

export function detectSennpayyKeyMode(apiKey: string): SennpayyKeyMode {
  const trimmed = apiKey.trim();
  if (trimmed.startsWith("sp_live_")) return "live";
  if (trimmed.startsWith("sp_test_")) return "sandbox";
  return "unknown";
}

function clampExpiryMinutes(value: unknown, fallback = 60): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(10_080, Math.max(5, Math.floor(num)));
}

function defaultSennpayyCallbackUrl(): string {
  const site = (process.env.SITE_URL?.trim() || "https://app.ebrystore.my.id").replace(/\/+$/, "");
  return `${site}/api/public/payments/webhook/sennpayy`;
}

export function parseTopupMethods(raw: unknown): TopupMethodDTO[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
    .filter((m) => m.active !== false)
    .map((m) => ({
      id: String(m.id ?? ""),
      name: String(m.name ?? m.label ?? "Transfer Manual"),
      type: String(m.type ?? "bank"),
      accountNumber: String(m.account_number ?? ""),
      accountName: String(m.account_name ?? ""),
      instructions: typeof m.instructions === "string" ? m.instructions : null,
    }))
    .filter((m) => Boolean(m.id));
}

export async function loadDigitalpediaConfig(
  admin: SupabaseClient | null,
): Promise<DigitalpediaConfig | null> {
  const cached = getCached<DigitalpediaConfig | null>("digitalpedia");
  if (cached !== undefined) return cached;

  const envApiKey = (process.env.DIGITALPEDIA_API_KEY ?? "").trim();
  const envEnabled = (process.env.DIGITALPEDIA_ENABLED ?? "").trim().toLowerCase() !== "false";
  const envTopup = (process.env.DIGITALPEDIA_TOPUP_ENABLED ?? "").trim().toLowerCase() !== "false";
  const envBase =
    normalizePublicBaseUrl(process.env.DIGITALPEDIA_BASE_URL, DIGITALPEDIA_DEFAULT_BASE_URL) ??
    DIGITALPEDIA_DEFAULT_BASE_URL;

  const envFallback: DigitalpediaConfig | null = envApiKey
    ? {
        source: "environment",
        enabled: envEnabled,
        topupEnabled: envTopup,
        apiKey: envApiKey,
        baseUrl: envBase,
      }
    : null;

  if (!admin) return setCached("digitalpedia", envFallback);

  try {
    const { data, error } = await admin
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "digitalpedia_enabled",
        "digitalpedia_topup_enabled",
        "digitalpedia_api_key_enc",
        "digitalpedia_base_url",
      ]);

    if (error) return setCached("digitalpedia", envFallback);
    const map = new Map<string, unknown>(
      ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );

    const encRaw =
      typeof map.get("digitalpedia_api_key_enc") === "string"
        ? String(map.get("digitalpedia_api_key_enc"))
        : "";
    const dbKey = encRaw ? (decryptSettingSecret(encRaw) ?? "").trim() : "";
    const effectiveKey = dbKey || envApiKey;
    if (!effectiveKey) return setCached("digitalpedia", null);

    const enabledRaw = map.get("digitalpedia_enabled");
    const enabled =
      enabledRaw !== undefined ? enabledRaw !== false && enabledRaw !== "false" : envEnabled;

    const topupRaw = map.get("digitalpedia_topup_enabled");
    const topupEnabled =
      topupRaw !== undefined ? topupRaw !== false && topupRaw !== "false" : envTopup;

    const baseRaw =
      typeof map.get("digitalpedia_base_url") === "string"
        ? String(map.get("digitalpedia_base_url"))
        : "";
    const baseUrl = normalizePublicBaseUrl(baseRaw, envBase) ?? envBase;

    return setCached("digitalpedia", {
      source: dbKey ? "database" : "environment",
      enabled,
      topupEnabled,
      apiKey: effectiveKey,
      baseUrl,
    });
  } catch {
    return setCached("digitalpedia", envFallback);
  }
}

export async function loadSennpayyConfig(
  admin: SupabaseClient | null,
): Promise<SennpayyConfig | null> {
  const cached = getCached<SennpayyConfig | null>("sennpayy");
  if (cached !== undefined) return cached;

  const envApiKey = (process.env.SENNPAYY_API_KEY ?? "").trim();
  const envEnabled = (process.env.SENNPAYY_ENABLED ?? "").trim().toLowerCase() !== "false";
  const envTopup = (process.env.SENNPAYY_TOPUP_ENABLED ?? "").trim().toLowerCase() !== "false";
  const envBase =
    normalizePublicBaseUrl(process.env.SENNPAYY_BASE_URL, SENNPAYY_DEFAULT_BASE_URL) ??
    SENNPAYY_DEFAULT_BASE_URL;
  const envFeeBearer: SennpayyFeeBearer =
    (process.env.SENNPAYY_FEE_BEARER ?? "").trim().toLowerCase() === "customer"
      ? "customer"
      : "merchant";
  const envCallback =
    isSafePublicHttpsUrl(process.env.SENNPAYY_CALLBACK_URL)
      ? process.env.SENNPAYY_CALLBACK_URL.trim()
      : defaultSennpayyCallbackUrl();

  const envFallback: SennpayyConfig | null = envApiKey
    ? {
        source: "environment",
        enabled: envEnabled,
        topupEnabled: envTopup,
        apiKey: envApiKey,
        baseUrl: envBase,
        provider: (process.env.SENNPAYY_PROVIDER ?? "").trim(),
        feeBearer: envFeeBearer,
        projectId: (process.env.SENNPAYY_PROJECT_ID ?? "").trim().slice(0, 64),
        expiryMinutes: clampExpiryMinutes(process.env.SENNPAYY_EXPIRY_MINUTES, 60),
        callbackUrl: envCallback,
        mode: detectSennpayyKeyMode(envApiKey),
      }
    : null;

  if (!admin) return setCached("sennpayy", envFallback);

  try {
    const { data, error } = await admin
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "sennpayy_enabled",
        "sennpayy_topup_enabled",
        "sennpayy_api_key_enc",
        "sennpayy_base_url",
        "sennpayy_provider",
        "sennpayy_fee_bearer",
        "sennpayy_project_id",
        "sennpayy_expiry_minutes",
        "sennpayy_callback_url",
      ]);

    if (error) return setCached("sennpayy", envFallback);
    const map = new Map<string, unknown>(
      ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );

    const encRaw =
      typeof map.get("sennpayy_api_key_enc") === "string"
        ? String(map.get("sennpayy_api_key_enc"))
        : "";
    const dbKey = encRaw ? (decryptSettingSecret(encRaw) ?? "").trim() : "";
    const effectiveKey = dbKey || envApiKey;
    if (!effectiveKey) return setCached("sennpayy", null);

    const enabledRaw = map.get("sennpayy_enabled");
    const enabled =
      enabledRaw !== undefined ? enabledRaw !== false && enabledRaw !== "false" : envEnabled;

    const topupRaw = map.get("sennpayy_topup_enabled");
    const topupEnabled =
      topupRaw !== undefined ? topupRaw !== false && topupRaw !== "false" : envTopup;

    const baseRaw =
      typeof map.get("sennpayy_base_url") === "string" ? String(map.get("sennpayy_base_url")) : "";
    const baseUrl = normalizePublicBaseUrl(baseRaw, envBase) ?? envBase;

    const providerRaw =
      typeof map.get("sennpayy_provider") === "string"
        ? String(map.get("sennpayy_provider")).trim()
        : "";
    const feeRaw =
      typeof map.get("sennpayy_fee_bearer") === "string"
        ? String(map.get("sennpayy_fee_bearer")).trim().toLowerCase()
        : "";
    const feeBearer: SennpayyFeeBearer =
      feeRaw === "customer" ? "customer" : feeRaw === "merchant" ? "merchant" : envFeeBearer;

    const projectRaw =
      typeof map.get("sennpayy_project_id") === "string"
        ? String(map.get("sennpayy_project_id")).trim().slice(0, 64)
        : "";
    const expiryMinutes =
      map.get("sennpayy_expiry_minutes") !== undefined
        ? clampExpiryMinutes(map.get("sennpayy_expiry_minutes"), 60)
        : clampExpiryMinutes(process.env.SENNPAYY_EXPIRY_MINUTES, 60);

    const callbackRaw =
      typeof map.get("sennpayy_callback_url") === "string"
        ? String(map.get("sennpayy_callback_url")).trim()
        : "";
    const callbackUrl = isSafePublicHttpsUrl(callbackRaw) ? callbackRaw : envCallback;

    return setCached("sennpayy", {
      source: dbKey ? "database" : "environment",
      enabled,
      topupEnabled,
      apiKey: effectiveKey,
      baseUrl,
      provider: providerRaw,
      feeBearer,
      projectId: projectRaw,
      expiryMinutes,
      callbackUrl,
      mode: detectSennpayyKeyMode(effectiveKey),
    });
  } catch {
    return setCached("sennpayy", envFallback);
  }
}

export async function loadManualAccount(
  admin: SupabaseClient | null,
): Promise<ManualPaymentAccountDTO> {
  const cached = getCached<ManualPaymentAccountDTO>("manual-account");
  if (cached !== undefined) return cached;

  const fallback: ManualPaymentAccountDTO = {
    method: "DANA",
    number: "",
    holder: "",
    active: false,
    reuploadLimit: 3,
    instruction: "Transfer sesuai nominal tepat, lalu unggah bukti pembayaran.",
  };
  if (!admin) return setCached("manual-account", fallback);

  try {
    const { data, error } = await admin
      .from("system_settings")
      .select("key, value")
      .in("key", [
        "manual_payment_method",
        "manual_payment_number",
        "manual_payment_holder",
        "manual_payment_active",
        "feature_manual_payment",
        "proof_reupload_limit",
        "manual_payment_instruction",
      ]);

    if (error) return setCached("manual-account", fallback);
    const map = new Map<string, unknown>(
      ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );

    const method = String(map.get("manual_payment_method") ?? "DANA").trim() || "DANA";
    const number = String(map.get("manual_payment_number") ?? "").trim();
    const holder = String(map.get("manual_payment_holder") ?? "").trim();
    const activeFlag =
      map.get("manual_payment_active") !== false &&
      map.get("manual_payment_active") !== "false" &&
      map.get("feature_manual_payment") !== false &&
      map.get("feature_manual_payment") !== "false";

    return setCached("manual-account", {
      method,
      number,
      holder,
      active: activeFlag && Boolean(number && holder),
      reuploadLimit: Math.max(1, Number(map.get("proof_reupload_limit") ?? 3) || 3),
      instruction:
        String(map.get("manual_payment_instruction") ?? "").trim() || fallback.instruction,
    });
  } catch {
    return setCached("manual-account", fallback);
  }
}

export async function loadFeatureFlags(admin: SupabaseClient | null): Promise<{
  checkout: boolean;
  digitalProducts: boolean;
  refund: boolean;
}> {
  const cached = getCached<{ checkout: boolean; digitalProducts: boolean; refund: boolean }>(
    "feature-flags",
  );
  if (cached !== undefined) return cached;

  const defaults = { checkout: true, digitalProducts: true, refund: true };
  if (!admin) return setCached("feature-flags", defaults);

  try {
    const { data, error } = await admin
      .from("system_settings")
      .select("key, value")
      .in("key", ["feature_checkout", "feature_digital_products", "feature_refund"]);
    if (error) return setCached("feature-flags", defaults);

    const map = new Map<string, unknown>(
      ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const enabled = (k: string) => map.get(k) !== false && map.get(k) !== "false";
    return setCached("feature-flags", {
      checkout: enabled("feature_checkout"),
      digitalProducts: enabled("feature_digital_products"),
      refund: enabled("feature_refund"),
    });
  } catch {
    return setCached("feature-flags", defaults);
  }
}

/* ------------------------------ DigitalPedia H2H ------------------------------ */

export async function createDigitalpediaDeposit(
  cfg: DigitalpediaConfig,
  amount: number,
): Promise<{ ok: true; deposit: DigitalpediaDeposit } | { ok: false; message: string }> {
  if (
    !Number.isSafeInteger(amount) ||
    amount < DIGITALPEDIA_MIN_AMOUNT ||
    amount > DIGITALPEDIA_MAX_AMOUNT
  ) {
    return {
      ok: false,
      message: "Nominal QRIS DigitalPedia harus antara Rp 500 hingga Rp 1.000.000.",
    };
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/api/deposit/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": cfg.apiKey,
      },
      body: JSON.stringify({ amount }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => null)) as Record<string, any> | null;
    if (!res.ok || !json?.success || !json?.deposit?.id) {
      if (res.status === 429) {
        return {
          ok: false,
          message: "Permintaan QRIS sedang padat. Tunggu beberapa detik lalu coba lagi.",
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          message: "Koneksi gateway QRIS memerlukan pengecekan admin. Coba metode lain.",
        };
      }
      return {
        ok: false,
        message: "Gagal membuat QRIS DigitalPedia saat ini. Coba lagi sebentar.",
      };
    }

    const dep = json.deposit;
    const id = String(dep.id).trim();
    const respAmount = Number(dep.amount ?? amount);
    const fee = Math.max(0, Math.round(Number(dep.fee ?? 0) || 0));
    const totalPayment = Math.round(Number(dep.total_payment ?? respAmount + fee));
    const qrImageUrl = isSafePublicHttpsUrl(dep.qr_image) ? dep.qr_image.trim() : "";

    if (!id || id.length > 128 || respAmount !== amount || totalPayment < amount || !qrImageUrl) {
      return {
        ok: false,
        message: "Respons QRIS dari DigitalPedia tidak valid. Coba lagi sebentar.",
      };
    }

    const uniqueCode = Math.max(0, Math.round(totalPayment - respAmount - fee));
    const expiredAt = normalizeDigitalpediaExpiredAt(dep.expired_at);

    return {
      ok: true,
      deposit: {
        id,
        amount: respAmount,
        fee,
        uniqueCode,
        totalPayment,
        qrImageUrl,
        status: normalizeDigitalpediaStatus(dep.status),
        expiredAt,
      },
    };
  } catch {
    return {
      ok: false,
      message: "Koneksi ke server QRIS DigitalPedia terputus atau timeout. Coba lagi.",
    };
  }
}

export async function checkDigitalpediaDepositStatus(
  cfg: DigitalpediaConfig,
  depositId: string,
): Promise<
  | {
      ok: true;
      status: "pending" | "success" | "expired" | "canceled";
      cached: boolean;
      cooldownSecondsLeft: number;
    }
  | { ok: false; retryable: boolean; message: string }
> {
  const cleanId = depositId.trim();
  if (!cleanId || cleanId.length > 128) {
    return { ok: false, retryable: false, message: "ID deposit tidak valid." };
  }

  const now = Date.now();
  const hit = dpStatusCache.get(cleanId);
  if (hit) {
    const elapsed = now - hit.checkedAt;
    if (hit.status === "pending" && elapsed < DIGITALPEDIA_STATUS_COOLDOWN_MS) {
      return {
        ok: true,
        status: "pending",
        cached: true,
        cooldownSecondsLeft: Math.max(
          1,
          Math.ceil((DIGITALPEDIA_STATUS_COOLDOWN_MS - elapsed) / 1000),
        ),
      };
    }
    if (hit.status === "expired" || hit.status === "canceled") {
      return { ok: true, status: hit.status, cached: true, cooldownSecondsLeft: 0 };
    }
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/api/deposit/status`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": cfg.apiKey,
      },
      body: JSON.stringify({ deposit_id: cleanId }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => null)) as Record<string, any> | null;
    if (!res.ok || !json?.success) {
      return {
        ok: false,
        retryable: res.status >= 500 || res.status === 429,
        message: "Gagal memeriksa status DigitalPedia.",
      };
    }

    const status = normalizeDigitalpediaStatus(json.status);
    if (dpStatusCache.size >= 500) {
      const oldest = dpStatusCache.keys().next().value;
      if (oldest) dpStatusCache.delete(oldest);
    }
    dpStatusCache.set(cleanId, {
      checkedAt: now,
      status,
      message: typeof json.message === "string" ? json.message.slice(0, 120) : "",
    });

    return {
      ok: true,
      status,
      cached: false,
      cooldownSecondsLeft:
        status === "pending" ? Math.ceil(DIGITALPEDIA_STATUS_COOLDOWN_MS / 1000) : 0,
    };
  } catch {
    return {
      ok: false,
      retryable: true,
      message: "Koneksi ke server DigitalPedia terganggu.",
    };
  }
}

export async function cancelDigitalpediaDeposit(
  cfg: DigitalpediaConfig,
  depositId: string,
): Promise<boolean> {
  const cleanId = depositId.trim();
  if (!cleanId || cleanId.length > 128) return false;
  try {
    const res = await fetch(`${cfg.baseUrl}/api/deposit/cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": cfg.apiKey,
      },
      body: JSON.stringify({ deposit_id: cleanId }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      dpStatusCache.set(cleanId, {
        checkedAt: Date.now(),
        status: "canceled",
        message: "Deposit dibatalkan.",
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/* ------------------------------ SennPayy API v1 ------------------------------ */

function mapSennpayyInvoice(raw: unknown): SennpayyInvoice | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const externalId = typeof r.external_id === "string" ? r.external_id.trim() : "";
  const status = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
  const paymentUrl = isSafePublicHttpsUrl(r.payment_url) ? r.payment_url.trim() : "";
  const amount = Number(r.amount);
  const payableAmount = Number(r.payable_amount ?? r.amount);
  if (!id || !externalId || !status || !paymentUrl || !Number.isSafeInteger(amount) || amount < 1) {
    return null;
  }
  const qrImageUrl = isSafePublicHttpsUrl(r.qr_image_url) ? r.qr_image_url.trim() : null;
  return {
    id,
    externalId,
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
    paymentUrl,
    qrImageUrl,
    expiresAt:
      typeof r.expires_at === "string"
        ? r.expires_at
        : new Date(Date.now() + 3600_000).toISOString(),
    paidAt: typeof r.paid_at === "string" ? r.paid_at : null,
  };
}

export async function createSennpayyInvoice(
  cfg: SennpayyConfig,
  input: {
    externalId: string;
    amount: number;
    title: string;
    expiresInMinutes?: number;
  },
): Promise<{ ok: true; invoice: SennpayyInvoice } | { ok: false; message: string }> {
  if (
    !Number.isSafeInteger(input.amount) ||
    input.amount < SENNPAYY_MIN_AMOUNT ||
    input.amount > SENNPAYY_MAX_AMOUNT
  ) {
    return {
      ok: false,
      message: "Nominal pembayaran SennPayy harus antara Rp 1.000 hingga Rp 10.000.000.",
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
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      if (res.status === 429) {
        return {
          ok: false,
          message: "Permintaan pembayaran SennPayy sedang padat. Coba lagi sebentar.",
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          message: "Konfigurasi akun SennPayy memerlukan pemeriksaan admin. Pilih metode lain.",
        };
      }
      return { ok: false, message: "Gagal membuat invoice QRIS SennPayy. Coba lagi sebentar." };
    }

    const invoice = mapSennpayyInvoice(json);
    if (!invoice) {
      return { ok: false, message: "Respons pembayaran SennPayy tidak lengkap. Coba lagi." };
    }
    return { ok: true, invoice };
  } catch {
    return { ok: false, message: "Koneksi ke server SennPayy terganggu. Coba lagi." };
  }
}

export async function getSennpayyInvoice(
  cfg: SennpayyConfig,
  invoiceId: string,
): Promise<{ ok: true; invoice: SennpayyInvoice } | { ok: false; retryable: boolean }> {
  try {
    const res = await fetch(`${cfg.baseUrl}/invoices/${encodeURIComponent(invoiceId)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { ok: false, retryable: res.status >= 500 || res.status === 429 };
    }
    const json = await res.json().catch(() => null);
    const invoice = mapSennpayyInvoice(json);
    if (!invoice) return { ok: false, retryable: true };
    return { ok: true, invoice };
  } catch {
    return { ok: false, retryable: true };
  }
}

export async function cancelSennpayyInvoice(
  cfg: SennpayyConfig,
  invoiceId: string,
): Promise<boolean> {
  try {
    const res = await fetch(`${cfg.baseUrl}/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/* ------------------------------ Reconciliation & Post-Settlement ------------------------------ */

export function parseStoredJson(raw: string | null | undefined): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, any>) : null;
  } catch {
    return null;
  }
}

export async function cancelActiveGatewayQr(
  admin: SupabaseClient | null,
  payment: {
    provider?: string | null;
    qr_reference?: string | null;
    external_transaction_id?: string | null;
    provider_payment_id?: string | null;
  } | null,
  _reason: string,
): Promise<void> {
  if (!payment?.provider) return;
  try {
    const stored = parseStoredJson(payment.qr_reference);
    if (payment.provider === "digitalpedia") {
      const cfg = await loadDigitalpediaConfig(admin);
      const depositId = String(
        stored?.depositId ?? payment.external_transaction_id ?? payment.provider_payment_id ?? "",
      ).trim();
      if (cfg && depositId) {
        await cancelDigitalpediaDeposit(cfg, depositId);
      }
    } else if (payment.provider === "sennpayy") {
      const cfg = await loadSennpayyConfig(admin);
      const invoiceId = String(
        stored?.invoiceId ?? payment.external_transaction_id ?? payment.provider_payment_id ?? "",
      ).trim();
      if (cfg && invoiceId) {
        await cancelSennpayyInvoice(cfg, invoiceId);
      }
    }
  } catch {
    // Pembatalan QR gateway bersifat best-effort; tidak memblokir alur utama
  }
}

export async function createLatePaymentReconciliationTask(
  admin: SupabaseClient | null,
  params: {
    sourceType: "payment" | "credit_topup";
    sourceId: string;
    referenceNumber: string;
    provider: string;
    amount: number;
    reason: string;
    providerRef?: string | null;
  },
): Promise<void> {
  if (!admin) return;
  try {
    const isTopup = params.sourceType === "credit_topup";
    const title = isTopup
      ? `Rekonsiliasi top-up terlambat/ganda ${params.referenceNumber}`
      : `Rekonsiliasi pembayaran terlambat/ganda ${params.referenceNumber}`;
    const refText = params.providerRef ? ` (ref ${params.providerRef})` : "";
    const description = `Dana ${params.provider.toUpperCase()} Rp${Math.trunc(params.amount)}${refText} terkonfirmasi masuk untuk ${params.referenceNumber}, namun tidak dapat dilunasi otomatis (${params.reason}). Periksa mutasi gateway lalu kembalikan ke saldo pembeli jika sah.`;

    const { error } = await admin.from("admin_tasks").insert({
      task_type: "late_payment_reconciliation",
      source_type: params.sourceType,
      source_id: params.sourceId,
      title,
      description,
      priority: "urgent",
    });
    if (error && error.code !== "23505") {
      console.error("[mobile-api:reconcile] gagal membuat admin_task:", error.message);
    }
  } catch {
    // Jangan menjatuhkan response jika pencatatan task gagal
  }
}

export async function runPostSettlementHooks(
  admin: SupabaseClient | null,
  opts: { orderId?: string | null; paymentId?: string | null },
): Promise<void> {
  if (!admin) return;
  try {
    let orderId = opts.orderId ?? null;
    if (!orderId && opts.paymentId) {
      const { data: pay } = await admin
        .from("payments")
        .select("order_id")
        .eq("id", opts.paymentId)
        .maybeSingle();
      orderId = (pay?.order_id as string | null) ?? null;
    }
    if (!orderId) return;

    // Bersihkan badge notifikasi `order.created` usang agar tidak dobel dengan `order.paid`
    await admin
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("related_type", "order")
      .eq("related_id", orderId)
      .in("type", ["order.created", "academic.order_created"])
      .is("read_at", null);

    // Picu fulfillment TerasPPOB Digiflazz segera saat order PPOB lunas (skip aman bila non-PPOB)
    await triggerDigiflazzFulfillmentForOrder(admin, orderId);
  } catch {
    // Non-fatal post-settlement cleanup
  }
}
