import { toSafeUiErrorMessage, type ApiResponse } from "@ebrystore/shared";
import { supabase } from "./supabase";

const PROD_API_URL = "https://api.ebrystore.my.id";
const rawEnvApiUrl = (process.env.EXPO_PUBLIC_API_URL ?? "").trim();
const isLoopbackUrl = /^https?:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2)(:\d+)?$/i.test(rawEnvApiUrl);
const isDevRuntime = typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";

/**
 * Fail-safe URL API produksi: pada build rilis (`!__DEV__`), nilai `.env` lokal
 * seperti `http://127.0.0.1:3100` tidak boleh pernah masuk ke perangkat pengguna dan
 * otomatis diarahkan ke origin HTTPS produksi `https://api.ebrystore.my.id`.
 */
const API_BASE = (
  !isDevRuntime && (!rawEnvApiUrl || isLoopbackUrl)
    ? PROD_API_URL
    : rawEnvApiUrl || PROD_API_URL
).replace(/\/+$/, "");

export const APP_VERSION = "1.5.0";

/**
 * Cache token akses di RAM (0ms) yang disinkronkan oleh SessionBridge lewat `onAuthStateChange`.
 * Menghilangkan overhead pembacaan SecureStore/AsyncStorage (~20-80ms) pada setiap request API.
 */
let cachedAccessToken: string | null = null;
let tokenInitialized = false;

export function setCachedApiAccessToken(token: string | null): void {
  cachedAccessToken = token;
  tokenInitialized = true;
}

async function resolveFastAccessToken(): Promise<string | null> {
  if (tokenInitialized) return cachedAccessToken;
  try {
    const { data } = await supabase.auth.getSession();
    cachedAccessToken = data.session?.access_token ?? null;
    tokenInitialized = true;
    return cachedAccessToken;
  } catch {
    return null;
  }
}

export class ApiClientError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    auth?: boolean;
    signal?: AbortSignal;
    idempotencyKey?: string;
    timeoutMs?: number;
  },
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  const method = options?.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-App-Version": APP_VERSION,
  };

  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  if (options?.auth !== false) {
    const token = await resolveFastAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const timeoutCtrl = new AbortController();
  const effectiveTimeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.min(90_000, Math.max(3_000, Math.round(options.timeoutMs)))
      : 12_000;
  const timeoutId = setTimeout(() => timeoutCtrl.abort(), effectiveTimeoutMs);
  if (options?.signal) {
    if (options.signal.aborted) {
      timeoutCtrl.abort();
    } else {
      options.signal.addEventListener("abort", () => timeoutCtrl.abort(), { once: true });
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: timeoutCtrl.signal,
    });
  } catch {
    throw new ApiClientError(
      "NETWORK_ERROR",
      "Tidak dapat terhubung ke server Teras Sosial. Periksa koneksi internet Anda lalu coba lagi.",
      0,
    );
  } finally {
    clearTimeout(timeoutId);
  }

  // Jika 401 terjadi karena token RAM kedaluwarsa, sinkronkan ulang 1x dari sesi Supabase
  if (res.status === 401 && options?.auth !== false) {
    try {
      const { data } = await supabase.auth.getSession();
      const freshToken = data.session?.access_token ?? null;
      cachedAccessToken = freshToken;
      if (freshToken && freshToken !== headers.Authorization?.slice(7)) {
        headers.Authorization = `Bearer ${freshToken}`;
        const retryRes = await fetch(`${API_BASE}${path}`, {
          method,
          headers,
          body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        res = retryRes;
      }
    } catch {
      // Lanjutkan ke penanganan 401 normal
    }
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await res.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload || !payload.ok) {
    const code = payload && !payload.ok ? payload.error.code : "HTTP_ERROR";
    const serverMsg = payload && !payload.ok ? payload.error.message : "";
    const msg =
      res.status === 401 && options?.auth !== false
        ? "Sesi login diperlukan. Silakan masuk ke akun Teras Sosial Anda terlebih dahulu."
        : serverMsg || toSafeUiErrorMessage(null, "Permintaan ke server gagal. Coba lagi.");
    throw new ApiClientError(code, msg, res.status);
  }

  return { data: payload.data, meta: payload.meta };
}
