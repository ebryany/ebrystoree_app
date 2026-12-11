import fs from "node:fs";
import path from "node:path";

export interface ApiEnv {
  port: number;
  host: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string | null;
  settingsEncryptionKey: string | null;
  siteUrl: string;
  allowedOrigins: string[];
  digitalpediaApiKey: string | null;
  digitalpediaBaseUrl: string;
  sennpayyApiKey: string | null;
  sennpayyBaseUrl: string;
}

function loadDotEnvFallback(): Record<string, string> {
  const out: Record<string, string> = {};
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(process.cwd(), "../../../.env"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
        if (!m) continue;
        const key = m[1]!;
        const val = (m[2] ?? "").trim().replace(/^["']|["']$/g, "");
        if (val && out[key] === undefined) {
          out[key] = val;
        }
      }
    } catch {
      // Abaikan kegagalan baca file .env opsional
    }
  }
  return out;
}

export function loadApiEnv(source?: Record<string, string | undefined>): ApiEnv {
  const merged: Record<string, string | undefined> =
    source !== undefined ? source : { ...loadDotEnvFallback(), ...process.env };

  const supabaseUrl = (merged.SUPABASE_URL ?? merged.VITE_SUPABASE_URL ?? "").trim();
  const supabaseAnonKey = (
    merged.SUPABASE_ANON_KEY ??
    merged.SUPABASE_PUBLISHABLE_KEY ??
    merged.VITE_SUPABASE_PUBLISHABLE_KEY ??
    ""
  ).trim();
  const supabaseServiceRoleKey = (merged.SUPABASE_SERVICE_ROLE_KEY ?? "").trim() || null;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("MISSING_SUPABASE_ENV: SUPABASE_URL dan SUPABASE_ANON_KEY wajib diisi.");
  }

  const port = Number(merged.PORT ?? 3100);
  const host = (merged.HOST ?? "127.0.0.1").trim() || "127.0.0.1";
  const isLocalHost = host === "127.0.0.1" || host === "localhost";
  const defaultOrigins = isLocalHost
    ? "https://app.ebrystore.my.id,http://localhost:8081,http://127.0.0.1:8081,http://localhost:8082,http://127.0.0.1:8082"
    : "https://app.ebrystore.my.id";
  const allowedOrigins = (merged.ALLOWED_ORIGINS ?? defaultOrigins)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const settingsEncryptionKey = (merged.SETTINGS_ENCRYPTION_KEY ?? "").trim() || null;
  const siteUrl = (merged.SITE_URL ?? "https://app.ebrystore.my.id").trim().replace(/\/+$/, "");
  const digitalpediaApiKey = (merged.DIGITALPEDIA_API_KEY ?? "").trim() || null;
  const digitalpediaBaseUrl = (
    merged.DIGITALPEDIA_BASE_URL ?? "https://pay.digitalpedia.id"
  )
    .trim()
    .replace(/\/+$/, "");
  const sennpayyApiKey = (merged.SENNPAYY_API_KEY ?? "").trim() || null;
  const sennpayyBaseUrl = (
    merged.SENNPAYY_BASE_URL ?? "https://sennpayy.com/api/v1"
  )
    .trim()
    .replace(/\/+$/, "");

  // Pastikan kunci env turunan (termasuk SMTP & OpenWA OTP) terbaca oleh helper saat dijalankan dari .env lokal
  const forwardEnvKeys = [
    "SUPABASE_SERVICE_ROLE_KEY",
    "SETTINGS_ENCRYPTION_KEY",
    "SITE_URL",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_PASS",
    "SMTP_FROM",
    "SMTP_FROM_NAME",
    "OPENWA_API_KEY",
    "OPENWA_BASE_URL",
  ] as const;
  for (const key of forwardEnvKeys) {
    const val = merged[key]?.trim();
    if (val && !process.env[key]) {
      process.env[key] = val;
    }
  }

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3100,
    host,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    settingsEncryptionKey,
    siteUrl,
    allowedOrigins,
    digitalpediaApiKey,
    digitalpediaBaseUrl,
    sennpayyApiKey,
    sennpayyBaseUrl,
  };
}
