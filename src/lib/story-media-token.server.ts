import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_SEC = 15 * 60;

function deriveStorySigningKey(): Buffer | null {
  const raw =
    process.env["STORY_MEDIA_SIGNING_SECRET"] ||
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["JOBS_CRON_TOKEN"] ||
    "";
  if (!raw.trim()) return null;
  return createHash("sha256").update(`ebrystore:story-media:v1:${raw}`).digest();
}

/**
 * Buat URL proxy media Story (`/api/public/social-story/<path>`) lengkap dengan token HMAC
 * berumur 15 menit saat Story bersifat non-publik (`followers` / `close_friends`).
 */
export function buildSignedStoryMediaUrl(
  mediaPath: string,
  storyId: string,
  audience: string,
): string {
  const baseUrl = `/api/public/social-story/${mediaPath}`;
  if (audience === "public") return baseUrl;
  const key = deriveStorySigningKey();
  if (!key) return baseUrl;
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC;
  const payload = `${storyId}:${mediaPath}:${exp}`;
  const sig = createHmac("sha256", key).update(payload).digest("base64url");
  return `${baseUrl}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

/**
 * Verifikasi token HMAC secara constant-time (fail-closed bila secret kosong atau kedaluwarsa).
 */
export function verifyStoryMediaToken(
  mediaPath: string,
  storyId: string,
  expRaw: string | null,
  sigRaw: string | null,
): boolean {
  if (!expRaw || !sigRaw) return false;
  const exp = Number.parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const key = deriveStorySigningKey();
  if (!key) return false;

  const payload = `${storyId}:${mediaPath}:${exp}`;
  const expected = createHmac("sha256", key).update(payload).digest("base64url");
  const a = Buffer.from(sigRaw, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
