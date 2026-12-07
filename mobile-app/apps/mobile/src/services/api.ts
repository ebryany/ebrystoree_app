import { toSafeUiErrorMessage, type ApiResponse } from "@ebrystore/shared";
import { supabase } from "./supabase";

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:3100").replace(/\/+$/, "");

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
  },
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options?.auth !== false) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const timeoutCtrl = new AbortController();
  const timeoutId = setTimeout(() => timeoutCtrl.abort(), 12_000);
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
      method: options?.method ?? "GET",
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: timeoutCtrl.signal,
    });
  } catch {
    throw new ApiClientError(
      "NETWORK_ERROR",
      "Tidak dapat terhubung ke server Ebrystore. Periksa koneksi internet Anda lalu coba lagi.",
      0,
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await res.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload || !payload.ok) {
    const code = payload && !payload.ok ? payload.error.code : "HTTP_ERROR";
    const msg =
      res.status === 401
        ? "Sesi login diperlukan. Silakan masuk ke akun Ebrystore Anda terlebih dahulu."
        : payload && !payload.ok
          ? payload.error.message
          : toSafeUiErrorMessage(null, "Permintaan ke server gagal. Coba lagi.");
    throw new ApiClientError(code, msg, res.status);
  }

  return { data: payload.data, meta: payload.meta };
}
