export interface ApiEnv {
  port: number;
  host: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string | null;
  allowedOrigins: string[];
  digitalpediaApiKey: string | null;
  digitalpediaBaseUrl: string;
}

export function loadApiEnv(source: Record<string, string | undefined> = process.env): ApiEnv {
  const supabaseUrl = (source.SUPABASE_URL ?? "").trim();
  const supabaseAnonKey = (source.SUPABASE_ANON_KEY ?? "").trim();
  const supabaseServiceRoleKey = (source.SUPABASE_SERVICE_ROLE_KEY ?? "").trim() || null;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("MISSING_SUPABASE_ENV: SUPABASE_URL dan SUPABASE_ANON_KEY wajib diisi.");
  }

  const port = Number(source.PORT ?? 3100);
  const host = (source.HOST ?? "127.0.0.1").trim() || "127.0.0.1";
  const allowedOrigins = (source.ALLOWED_ORIGINS ?? "https://app.ebrystore.my.id")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const digitalpediaApiKey = (source.DIGITALPEDIA_API_KEY ?? "").trim() || null;
  const digitalpediaBaseUrl = (
    source.DIGITALPEDIA_BASE_URL ?? "https://pay.digitalpedia.id"
  )
    .trim()
    .replace(/\/+$/, "");

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3100,
    host,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    allowedOrigins,
    digitalpediaApiKey,
    digitalpediaBaseUrl,
  };
}
