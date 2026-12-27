/**
 * Autentikasi & Sesi Admin Khusus NataGamestore (100% Terisolasi dari Ebrystore).
 *
 * Prinsip Keamanan:
 * - Memakai tabel `public.nata_admins` dan `public.nata_admin_sessions` dengan
 *   cookie HttpOnly terpisah `nata_admin_session`.
 * - Password di-hash menggunakan `scrypt` + salt acak 16 byte + perbandingan
 *   `timingSafeEqual`.
 * - Sesi disimpan sebagai SHA-256 hash di DB (token mentah hanya ada di cookie
 *   HttpOnly) dan terikat ke fingerprint User-Agent.
 * - Zero privilege crossover: akun admin NataGamestore TIDAK memiliki akses apa pun
 *   ke `/admin`, `/see`, `/as/*`, Marketplace, Seller, maupun Ledger Ebrystore.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { deleteCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  ADMIN_PORTAL_COOKIE_NAME,
  hashUserAgent,
  parseCookieFromHeader,
  verifyAdminPortalCookieValue,
} from "../admin-portal.server";
import { clientIpFrom } from "../client-ip.server";

export const NATA_ADMIN_COOKIE_NAME = "nata_admin_session" as const;
export const NATA_ADMIN_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 jam

export type NataAdminRole = "owner" | "operator";

export interface NataAdminSessionUser {
  id: string;
  email: string;
  fullName: string;
  role: NataAdminRole;
  sessionId: string;
  permissions: Record<string, boolean>;
}

export class NataUnauthorizedError extends Error {
  constructor(message = "UNAUTHENTICATED") {
    super(message);
  }
}

export class NataForbiddenError extends Error {
  constructor(message = "FORBIDDEN") {
    super(message);
  }
}

function sb() {
  return supabaseAdmin as any;
}

export function hashNataPassword(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plain, salt, 64).toString("hex");
  return `scrypt:v1:${salt}:${derived}`;
}

/** Hash scrypt dummy untuk proteksi timing side-channel saat akun tidak ditemukan. */
export const DUMMY_NATA_SCRYPT_HASH =
  "scrypt:v1:0123456789abcdef0123456789abcdef:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export function verifyNataPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 4 || parts[0] !== "scrypt" || parts[1] !== "v1") return false;
  const [, , salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = scryptSync(plain, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function sha256Hex(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function getNataClientIp(): string | null {
  try {
    return clientIpFrom((name) => getRequestHeader(name));
  } catch {
    return null;
  }
}

export function getNataUserAgent(): string {
  try {
    return getRequestHeader("user-agent") ?? "";
  } catch {
    return "";
  }
}

export async function createNataAdminSession(adminId: string): Promise<{ expiresAt: string }> {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const uaHash = hashUserAgent(getNataUserAgent());
  const ip = getNataClientIp();
  const expiresAt = new Date(Date.now() + NATA_ADMIN_SESSION_TTL_SECONDS * 1000).toISOString();

  const { error } = await sb().from("nata_admin_sessions").insert({
    admin_id: adminId,
    token_hash: tokenHash,
    ua_hash: uaHash,
    ip_address: ip,
    expires_at: expiresAt,
  });

  if (error) {
    throw new Error("SESSION_CREATE_FAILED");
  }

  setCookie(NATA_ADMIN_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: NATA_ADMIN_SESSION_TTL_SECONDS,
  });

  return { expiresAt };
}

export async function clearNataAdminSession(): Promise<void> {
  try {
    const cookieHeader = getRequestHeader("cookie");
    const rawToken = parseCookieFromHeader(cookieHeader, NATA_ADMIN_COOKIE_NAME);
    if (rawToken) {
      await sb()
        .from("nata_admin_sessions")
        .update({ revoked_at: new Date().toISOString() })
        .eq("token_hash", sha256Hex(rawToken));
    }
  } catch {
    // Abaikan bila di luar siklus request
  }

  try {
    deleteCookie(NATA_ADMIN_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  } catch {
    // Abaikan
  }
}

export async function readCurrentNataAdmin(): Promise<NataAdminSessionUser | null> {
  try {
    const cookieHeader = getRequestHeader("cookie");
    const rawToken = parseCookieFromHeader(cookieHeader, NATA_ADMIN_COOKIE_NAME);
    if (!rawToken || rawToken.length < 24) return null;

    const tokenHash = sha256Hex(rawToken);
    const uaHash = hashUserAgent(getNataUserAgent());

    let { data, error } = await sb()
      .from("nata_admin_sessions")
      .select(
        "id, admin_id, ua_hash, expires_at, revoked_at, nata_admins!inner(id, email, full_name, role, is_active, permissions_json)",
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error && String(error.message || "").includes("permissions_json")) {
      const fallback = await sb()
        .from("nata_admin_sessions")
        .select(
          "id, admin_id, ua_hash, expires_at, revoked_at, nata_admins!inner(id, email, full_name, role, is_active)",
        )
        .eq("token_hash", tokenHash)
        .maybeSingle();
      data = fallback.data;
      error = fallback.error;
    }

    if (error || !data) return null;
    if (data.revoked_at) return null;
    if (new Date(data.expires_at).getTime() <= Date.now()) return null;
    if (data.ua_hash !== uaHash) return null;

    const admin = Array.isArray(data.nata_admins) ? data.nata_admins[0] : data.nata_admins;
    if (!admin || !admin.is_active) return null;

    const role = (admin.role === "owner" ? "owner" : "operator") as NataAdminRole;
    const rawPerms =
      admin.permissions_json && typeof admin.permissions_json === "object"
        ? (admin.permissions_json as Record<string, boolean>)
        : { all: true };

    return {
      id: String(admin.id),
      email: String(admin.email),
      fullName: String(admin.full_name),
      role,
      sessionId: String(data.id),
      permissions: role === "owner" ? { all: true } : rawPerms,
    };
  } catch {
    return null;
  }
}

export async function requireNataAdmin(requiredRole?: NataAdminRole): Promise<NataAdminSessionUser> {
  const user = await readCurrentNataAdmin();
  if (!user) {
    throw new NataUnauthorizedError();
  }
  if (requiredRole === "owner" && user.role !== "owner") {
    throw new NataForbiddenError("Hanya Owner NataGamestore yang dapat melakukan tindakan ini.");
  }
  return user;
}

export async function requireNataPermission(domain: string): Promise<NataAdminSessionUser> {
  const user = await requireNataAdmin();
  if (user.role === "owner") return user;
  if (user.permissions?.all === true || user.permissions?.[domain] === true) return user;
  throw new NataForbiddenError(`Akun operator Anda tidak memiliki izin pada domain "${domain}".`);
}

export async function writeNataAuditLog(params: {
  admin: Pick<NataAdminSessionUser, "id" | "email"> | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
}): Promise<void> {
  try {
    await sb().from("nata_audit_logs").insert({
      admin_id: params.admin?.id ?? null,
      admin_email: params.admin?.email ?? null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      before_data: params.beforeData ?? null,
      after_data: params.afterData ?? null,
      ip_address: getNataClientIp(),
    });
  } catch {
    console.error("[nata-audit] gagal mencatat log:", params.action);
  }
}

export async function checkNataRateLimit(
  bucket: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  try {
    const { data, error } = await sb().rpc("check_rate_limit", {
      _bucket: `nata.${bucket}`,
      _subject: subject,
      _limit: limit,
      _window_seconds: windowSeconds,
    });
    if (error) return false; // fail-closed
    return Boolean((data as { allowed?: boolean } | null)?.allowed);
  } catch {
    return false;
  }
}

/** Cek apakah pemanggil saat ini adalah super_admin Ebrystore (hanya untuk bootstrap owner pertama). */
export async function isCurrentRequestEbrystoreSuperAdmin(): Promise<boolean> {
  try {
    const cookieHeader = getRequestHeader("cookie");
    const rawPortal = parseCookieFromHeader(cookieHeader, ADMIN_PORTAL_COOKIE_NAME);
    if (!rawPortal || !rawPortal.includes(".")) return false;
    const encoded = rawPortal.slice(0, rawPortal.indexOf("."));
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      uid?: string;
    };
    if (!parsed?.uid || typeof parsed.uid !== "string") return false;
    const verified = verifyAdminPortalCookieValue(rawPortal, parsed.uid, getNataUserAgent());
    if (!verified.adminVerified) return false;
    const { data: roleRows } = await sb()
      .from("user_roles")
      .select("role")
      .eq("user_id", parsed.uid)
      .eq("role", "super_admin")
      .limit(1);
    return Array.isArray(roleRows) && roleRows.length > 0;
  } catch {
    return false;
  }
}
