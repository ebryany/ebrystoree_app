import {
  createHash,
  createPublicKey,
  createVerify,
  timingSafeEqual,
  type JsonWebKey as CryptoJsonWebKey,
} from "node:crypto";

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ALLOWED_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/**
 * Web Client IDs resmi Ebrystore yang diizinkan sebagai `aud` pada Google ID Token:
 * - Firebase project `cdcd-c86fb` (Android Native Credential Manager + Release SHA-1)
 * - Web OAuth Client ID Ebrystore di Supabase Auth
 * Dapat dioverride/ditambah melalui env `GOOGLE_MOBILE_WEB_CLIENT_IDS` (dipisah koma).
 */
export const DEFAULT_GOOGLE_WEB_CLIENT_IDS = [
  "854623138349-doh95gn4uun28ncpgph7o71idkqjhtln.apps.googleusercontent.com",
  "118618337630-ohg5j1c45k9kopslovtbd26csapvg60u.apps.googleusercontent.com",
] as const;

export const PRIMARY_MOBILE_GOOGLE_WEB_CLIENT_ID = DEFAULT_GOOGLE_WEB_CLIENT_IDS[0];

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  fullName: string | null;
  avatarUrl: string | null;
  aud: string;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

interface JwksCache {
  keys: Map<string, GoogleJwk>;
  expiresAtMs: number;
}

let jwksCache: JwksCache | null = null;

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const rem = padded.length % 4;
  const suffix = rem === 0 ? "" : "=".repeat(4 - rem);
  return Buffer.from(padded + suffix, "base64");
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function getAllowedGoogleWebClientIds(): string[] {
  const raw = (process.env.GOOGLE_MOBILE_WEB_CLIENT_IDS ?? process.env.GOOGLE_MOBILE_WEB_CLIENT_ID ?? "").trim();
  if (!raw) return [...DEFAULT_GOOGLE_WEB_CLIENT_IDS];
  const parsed = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_GOOGLE_WEB_CLIENT_IDS];
}

async function fetchGoogleJwks(
  forceRefresh = false,
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, GoogleJwk>> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAtMs > now) {
    return jwksCache.keys;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetchFn(GOOGLE_JWKS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`GOOGLE_JWKS_HTTP_${res.status}`);
    }
    const json = (await res.json()) as { keys?: GoogleJwk[] };
    const map = new Map<string, GoogleJwk>();
    for (const k of json.keys ?? []) {
      if (k && typeof k.kid === "string" && k.kty === "RSA") {
        map.set(k.kid, k);
      }
    }
    if (map.size === 0) {
      throw new Error("GOOGLE_JWKS_EMPTY");
    }

    const cacheControl = res.headers.get("cache-control") ?? "";
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch ? Math.min(Math.max(Number(maxAgeMatch[1]), 300), 21_600) : 3_600;
    jwksCache = {
      keys: map,
      expiresAtMs: now + maxAgeSec * 1000,
    };
    return map;
  } finally {
    clearTimeout(timer);
  }
}

export function clearGoogleJwksCacheForTest(): void {
  jwksCache = null;
}

/**
 * Verifikasi kriptografis RS256 Google OIDC ID Token tanpa bergantung pihak ketiga:
 * - Memeriksa header `alg=RS256` & kunci publik `kid` dari Google JWKS resmi
 * - Memverifikasi tanda tangan RSA-SHA256
 * - Memeriksa `iss`, `aud` terhadap daftar Web Client ID terpercaya, `exp`/`iat`, `email_verified === true`
 * - Memeriksa `nonce` terhadap `sha256(rawNonce)` secara constant-time untuk mencegah replay attack
 */
export async function verifyGoogleIdToken(params: {
  idToken: string;
  rawNonce?: string;
  allowedAudiences?: string[];
  fetchFn?: typeof fetch;
  nowSec?: number;
}): Promise<
  | { ok: true; identity: VerifiedGoogleIdentity }
  | { ok: false; code: string; message: string }
> {
  const token = params.idToken.trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, code: "INVALID_GOOGLE_TOKEN_FORMAT", message: "Token Google tidak valid." };
  }

  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  let header: { alg?: unknown; kid?: unknown; typ?: unknown };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlToBuffer(headerB64).toString("utf8")) as {
      alg?: unknown;
      kid?: unknown;
      typ?: unknown;
    };
    payload = JSON.parse(base64UrlToBuffer(payloadB64).toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, code: "INVALID_GOOGLE_TOKEN_JSON", message: "Token Google tidak dapat dibaca." };
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return { ok: false, code: "UNSUPPORTED_GOOGLE_ALG", message: "Algoritma token Google tidak didukung." };
  }

  const audiences = params.allowedAudiences ?? getAllowedGoogleWebClientIds();
  if (audiences.length === 0) {
    return {
      ok: false,
      code: "GOOGLE_CLIENT_NOT_CONFIGURED",
      message: "Konfigurasi Google Sign-In server belum tersedia.",
    };
  }

  let keys: Map<string, GoogleJwk>;
  try {
    keys = await fetchGoogleJwks(false, params.fetchFn);
    if (!keys.has(header.kid)) {
      keys = await fetchGoogleJwks(true, params.fetchFn);
    }
  } catch {
    return {
      ok: false,
      code: "GOOGLE_JWKS_UNAVAILABLE",
      message: "Gagal menghubungi server verifikasi Google. Coba lagi sebentar.",
    };
  }

  const jwk = keys.get(header.kid);
  if (!jwk) {
    return { ok: false, code: "GOOGLE_KEY_NOT_FOUND", message: "Kunci verifikasi token Google tidak dikenali." };
  }

  try {
    const publicKey = createPublicKey({
      key: jwk as unknown as CryptoJsonWebKey,
      format: "jwk",
    });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(publicKey, base64UrlToBuffer(sigB64));
    if (!signatureValid) {
      return { ok: false, code: "GOOGLE_SIGNATURE_INVALID", message: "Tanda tangan token Google tidak sah." };
    }
  } catch {
    return { ok: false, code: "GOOGLE_VERIFY_ERROR", message: "Gagal memverifikasi tanda tangan Google." };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  const aud = typeof payload.aud === "string" ? payload.aud : "";
  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const emailVerified = payload.email_verified === true || payload.email_verified === "true";
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;

  if (!ALLOWED_ISSUERS.has(iss)) {
    return { ok: false, code: "GOOGLE_ISSUER_INVALID", message: "Penerbit token Google tidak sah." };
  }
  if (!audiences.includes(aud)) {
    return { ok: false, code: "GOOGLE_AUDIENCE_MISMATCH", message: "Token Google tidak ditujukan untuk aplikasi Ebrystore." };
  }
  if (!exp || exp <= nowSec - 30) {
    return { ok: false, code: "GOOGLE_TOKEN_EXPIRED", message: "Sesi pilihan akun Google kedaluwarsa. Coba pilih akun lagi." };
  }
  if (iat > nowSec + 300) {
    return { ok: false, code: "GOOGLE_TOKEN_FUTURE", message: "Waktu token Google tidak valid." };
  }
  if (!sub || !email || !email.includes("@")) {
    return { ok: false, code: "GOOGLE_EMAIL_MISSING", message: "Akun Google tidak menyertakan alamat email yang valid." };
  }
  if (!emailVerified) {
    return { ok: false, code: "GOOGLE_EMAIL_UNVERIFIED", message: "Email akun Google ini belum terverifikasi oleh Google." };
  }

  const tokenNonce = typeof payload.nonce === "string" ? payload.nonce.trim() : "";
  if (params.rawNonce) {
    const expectedHashedNonce = createHash("sha256").update(params.rawNonce).digest("hex");
    const matchesHashed = tokenNonce.length > 0 && safeEqualStrings(tokenNonce, expectedHashedNonce);
    const matchesRaw = tokenNonce.length > 0 && safeEqualStrings(tokenNonce, params.rawNonce);
    if (!matchesHashed && !matchesRaw) {
      return { ok: false, code: "GOOGLE_NONCE_MISMATCH", message: "Validasi keamanan login Google tidak cocok. Coba lagi." };
    }
  } else if (tokenNonce) {
    // Token berisi nonce namun klien tidak mengirim rawNonce -> fail-closed
    return { ok: false, code: "GOOGLE_NONCE_REQUIRED", message: "Parameter keamanan login Google tidak lengkap." };
  }

  const rawName = typeof payload.name === "string" ? payload.name.trim() : "";
  const rawPicture = typeof payload.picture === "string" ? payload.picture.trim() : "";
  const avatarUrl =
    rawPicture && (rawPicture.startsWith("https://") || rawPicture.startsWith("http://"))
      ? rawPicture.slice(0, 500)
      : null;

  return {
    ok: true,
    identity: {
      sub,
      email,
      emailVerified: true,
      fullName: rawName ? rawName.slice(0, 120) : null,
      avatarUrl,
      aud,
    },
  };
}
