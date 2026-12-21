/**
 * Sesi & Autentikasi Member NataGamestore (Opsional — Guest Checkout tetap 100% bebas login).
 * Menerapkan OWASP Top 10 (2025/2026):
 * - A01: Isolasi penuh terhadap admin NataGamestore & akun Ebrystore
 * - A04: Password scrypt tersalt acak + token sesi di-hash SHA-256 sebelum disimpan di DB
 * - A07: HttpOnly + Secure + SameSite=Lax cookie terikat fingerprint User-Agent + rate limit
 */
import { randomBytes } from "node:crypto";
import { deleteCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { hashUserAgent, parseCookieFromHeader } from "../admin-portal.server";
import {
  getNataClientIp,
  getNataUserAgent,
  hashNataPassword,
  sha256Hex,
  verifyNataPassword,
} from "./auth.server";
import { maskWhatsappNumber, type NataMemberSessionUser } from "./types";

export const NATA_MEMBER_COOKIE_NAME = "nata_member_session" as const;
export const NATA_MEMBER_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 hari

function sb() {
  return supabaseAdmin as any;
}

export async function createNataMemberSession(memberId: string): Promise<void> {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const uaHash = hashUserAgent(getNataUserAgent());
  const ip = getNataClientIp();
  const expiresAt = new Date(Date.now() + NATA_MEMBER_SESSION_TTL_SECONDS * 1000).toISOString();

  const { error } = await sb().from("nata_member_sessions").insert({
    member_id: memberId,
    token_hash: tokenHash,
    ua_hash: uaHash,
    ip_address: ip,
    expires_at: expiresAt,
  });

  if (error) {
    throw new Error("MEMBER_SESSION_CREATE_FAILED");
  }

  setCookie(NATA_MEMBER_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: NATA_MEMBER_SESSION_TTL_SECONDS,
  });
}

export async function clearNataMemberSession(): Promise<void> {
  try {
    const cookieHeader = getRequestHeader("cookie");
    const rawToken = parseCookieFromHeader(cookieHeader, NATA_MEMBER_COOKIE_NAME);
    if (rawToken) {
      await sb()
        .from("nata_member_sessions")
        .update({ revoked_at: new Date().toISOString() })
        .eq("token_hash", sha256Hex(rawToken));
    }
  } catch {
    // Abaikan di luar siklus request
  }

  try {
    deleteCookie(NATA_MEMBER_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  } catch {
    // Abaikan
  }
}

export async function readCurrentNataMember(): Promise<NataMemberSessionUser | null> {
  try {
    const cookieHeader = getRequestHeader("cookie");
    const rawToken = parseCookieFromHeader(cookieHeader, NATA_MEMBER_COOKIE_NAME);
    if (!rawToken || rawToken.length < 24) return null;

    const tokenHash = sha256Hex(rawToken);
    const uaHash = hashUserAgent(getNataUserAgent());

    let { data, error } = await sb()
      .from("nata_member_sessions")
      .select(
        "id, member_id, ua_hash, expires_at, revoked_at, nata_members!inner(id, whatsapp, email, display_name, points, balance_idr, is_active)",
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error && /balance_idr/i.test(String(error.message ?? ""))) {
      const retry = await sb()
        .from("nata_member_sessions")
        .select(
          "id, member_id, ua_hash, expires_at, revoked_at, nata_members!inner(id, whatsapp, email, display_name, points, is_active)",
        )
        .eq("token_hash", tokenHash)
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data || data.revoked_at) return null;
    if (new Date(data.expires_at).getTime() <= Date.now()) return null;
    if (data.ua_hash !== uaHash) return null;

    const m = Array.isArray(data.nata_members) ? data.nata_members[0] : data.nata_members;
    if (!m || !m.is_active) return null;

    return {
      id: String(m.id),
      whatsapp: String(m.whatsapp),
      whatsappMasked: maskWhatsappNumber(String(m.whatsapp)),
      email: typeof m.email === "string" ? m.email : null,
      displayName: String(m.display_name),
      points: Number(m.points ?? 0),
      balanceIdr: Math.max(0, Number(m.balance_idr ?? 0)),
    };
  } catch {
    return null;
  }
}

export { hashNataPassword, verifyNataPassword };
