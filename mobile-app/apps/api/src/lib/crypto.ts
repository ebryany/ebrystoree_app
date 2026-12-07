import { createDecipheriv, createHash } from "node:crypto";

const VERSION = "v1";

/**
 * Dekripsi AES-256-GCM 100% kompatibel dengan `src/lib/crypto.server.ts`:
 * 1. Memakai `SETTINGS_ENCRYPTION_KEY` (base64 32 byte) bila dikonfigurasi.
 * 2. Fallback deterministik: SHA-256(`ebrystore:settings:v1:${SUPABASE_SERVICE_ROLE_KEY}`).
 * Fail-closed: mengembalikan null bila payload rusak atau kunci tidak tersedia.
 */
function deriveKey(env: {
  settingsEncryptionKey?: string | null;
  supabaseServiceRoleKey?: string | null;
}): Buffer | null {
  const explicit = (
    env.settingsEncryptionKey ??
    process.env.SETTINGS_ENCRYPTION_KEY ??
    ""
  ).trim();
  if (explicit) {
    try {
      const buf = Buffer.from(explicit, "base64");
      if (buf.length === 32) return buf;
    } catch {
      // Jatuh ke turunan service role key
    }
  }

  const serviceKey = (
    env.supabaseServiceRoleKey ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    ""
  ).trim();
  if (!serviceKey) return null;

  return createHash("sha256").update(`ebrystore:settings:v1:${serviceKey}`).digest();
}

export function decryptSettingSecret(
  payload: string | null | undefined,
  env: {
    settingsEncryptionKey?: string | null;
    supabaseServiceRoleKey?: string | null;
  } = {},
): string | null {
  if (!payload || typeof payload !== "string") return null;
  const key = deriveKey(env);
  if (!key) return null;

  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;

  try {
    const iv = Buffer.from(parts[1]!, "base64");
    const tag = Buffer.from(parts[2]!, "base64");
    const ciphertext = Buffer.from(parts[3]!, "base64");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
