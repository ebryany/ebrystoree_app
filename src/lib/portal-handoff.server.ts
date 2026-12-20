/**
 * Engine Single-Use Portal Handoff Token (AES-256-GCM + SHA-256 + TTL 30 detik).
 *
 * Keamanan:
 * - Memindahkan sesi autentikasi dari halaman login (`ebrystore.com` atau antar-portal)
 *   ke subdomain target (`dash-sysadmin`, `studio-sys`, `syssecurity-system`) TANPA
 *   wildcard cookie `.ebrystore.com` (mencegah kebocoran sesi lintas subdomain).
 * - Hanya kode opaque acak 64-hex yang melewati query string; access_token & refresh_token
 *   tidak pernah muncul di URL, log, atau Referer.
 * - Kode terikat ke `target_host` + `ua_hash`, berlaku 30 detik, dan hangus atomik setelah
 *   1x penukaran (`used_at IS NULL` check).
 * - Privilege boundary ketat: scope `see` HANYA boleh handoff ke `studio` (tidak pernah ke
 *   `admin` atau `security`).
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

import { hashUserAgent, setAdminPortalCookie, type PortalScope } from "./admin-portal.server";
import {
  PORTAL_HOSTS,
  normalizeHostname,
  safeTargetPathForPortal,
  type InternalPortalKind,
} from "./portal-domains";

const HANDOFF_TTL_MS = 30_000;

function deriveEncryptionKey(): Buffer {
  const secret =
    process.env.ADMIN_PORTAL_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (process.env.VITEST ? "vitest-portal-handoff-encryption-key" : "");
  if (!secret) {
    throw new Error("Portal handoff encryption secret is not configured");
  }
  return createHmac("sha256", secret).update("ebrystore:portal-handoff-aes256gcm:v1").digest();
}

export function encryptHandoffSession(payload: {
  accessToken: string;
  refreshToken: string;
}): string {
  const key = deriveEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptHandoffSession(
  ciphertext: string,
): { accessToken: string; refreshToken: string } | null {
  try {
    if (!ciphertext.startsWith("v1:")) return null;
    const parts = ciphertext.slice(3).split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveEncryptionKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as { accessToken?: unknown; refreshToken?: unknown };
    if (typeof parsed.accessToken !== "string" || typeof parsed.refreshToken !== "string") {
      return null;
    }
    return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
  } catch {
    return null;
  }
}

export function hashHandoffCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** Validasi batas hak istimewa lintas portal: scope `see` hanya ke `studio`, `staff` hanya ke `staff`. */
export function isScopeAllowedForTargetPortal(
  scope: PortalScope,
  targetPortal: InternalPortalKind,
): boolean {
  if (scope === "admin") return true;
  if (scope === "staff") return targetPortal === "staff";
  return targetPortal === "studio";
}

export async function createPortalHandoffToken(params: {
  userId: string;
  portalScope: PortalScope;
  targetPortal: InternalPortalKind;
  targetPath?: string | null;
  accessToken: string;
  refreshToken: string;
  userAgent: string | null | undefined;
}): Promise<{ ok: true; handoffUrl: string; targetHost: string; targetPath: string } | { ok: false; error: string }> {
  if (!isScopeAllowedForTargetPortal(params.portalScope, params.targetPortal)) {
    return { ok: false, error: "Cakupan sesi saat ini tidak diizinkan membuka portal tujuan." };
  }

  const targetHost = PORTAL_HOSTS[params.targetPortal];
  const targetPath = safeTargetPathForPortal(params.targetPortal, params.targetPath);
  const rawCode = randomBytes(32).toString("hex");
  const tokenHash = hashHandoffCode(rawCode);
  const uaHash = hashUserAgent(params.userAgent);
  const encryptedSession = encryptHandoffSession({
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
  });
  const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS).toISOString();

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    // Bersihkan token kedaluwarsa secara ringan (non-blocking)
    void (async () => {
      try {
        await sb
          .from("portal_handoff_tokens")
          .delete()
          .lt("expires_at", new Date(Date.now() - 5 * 60_000).toISOString());
      } catch {
        // abaikan
      }
    })();

    const { error } = await sb.from("portal_handoff_tokens").insert({
      token_hash: tokenHash,
      user_id: params.userId,
      portal_scope: params.portalScope,
      target_host: targetHost,
      target_path: targetPath,
      ua_hash: uaHash,
      encrypted_session: encryptedSession,
      expires_at: expiresAt,
    });

    if (error) {
      return { ok: false, error: "Gagal menyiapkan transisi sesi portal." };
    }

    return {
      ok: true,
      targetHost,
      targetPath,
      handoffUrl: `https://${targetHost}/as/portal-handoff?code=${rawCode}`,
    };
  } catch {
    return { ok: false, error: "Gagal membuat token transisi portal." };
  }
}

export async function redeemPortalHandoffToken(params: {
  code: string;
  requestHost: string | null | undefined;
  userAgent: string | null | undefined;
}): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      nextPath: string;
      portalScope: PortalScope;
    }
  | { ok: false; error: string }
> {
  const code = params.code.trim();
  if (!/^[0-9a-f]{64}$/.test(code)) {
    return { ok: false, error: "Kode transisi sesi tidak valid." };
  }

  const tokenHash = hashHandoffCode(code);
  const currentHost = normalizeHostname(params.requestHost);
  const currentUaHash = hashUserAgent(params.userAgent);
  const nowIso = new Date().toISOString();

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;

    // Konsumsi atomik sekali-pakai: hanya berhasil bila belum pernah dipakai dan belum kedaluwarsa
    const { data, error } = await sb
      .from("portal_handoff_tokens")
      .update({ used_at: nowIso })
      .eq("token_hash", tokenHash)
      .is("used_at", null)
      .gt("expires_at", nowIso)
      .select("user_id, portal_scope, target_host, target_path, ua_hash, encrypted_session")
      .maybeSingle();

    if (error || !data) {
      return { ok: false, error: "Sesi transisi sudah kedaluwarsa atau telah digunakan. Silakan masuk ulang." };
    }

    const row = data as {
      user_id: string;
      portal_scope: PortalScope;
      target_host: string;
      target_path: string;
      ua_hash: string;
      encrypted_session: string;
    };

    // Validasi ketat target host (di produksi wajib persis sama dengan target_host)
    if (process.env.NODE_ENV === "production" && currentHost !== row.target_host) {
      return { ok: false, error: "Domain tujuan transisi sesi tidak cocok." };
    }

    if (currentUaHash !== row.ua_hash) {
      return { ok: false, error: "Perangkat browser tidak cocok dengan sesi login asal." };
    }

    const session = decryptHandoffSession(row.encrypted_session);
    if (!session) {
      return { ok: false, error: "Payload sesi transisi rusak." };
    }

    // Terbitkan cookie HttpOnly host-only khusus subdomain tujuan!
    setAdminPortalCookie(row.user_id, row.portal_scope);

    return {
      ok: true,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      nextPath: row.target_path,
      portalScope: row.portal_scope,
    };
  } catch {
    return { ok: false, error: "Gagal menyelesaikan transisi sesi portal." };
  }
}
