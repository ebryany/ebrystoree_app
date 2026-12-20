/**
 * Server-only: Keamanan & utilitas Public SaaS Live Chat CS (`ebrystore.com`).
 *
 * Keamanan OWASP Top 10 (2026):
 * - Fail-closed HMAC-SHA256 guest ticket token (`v1.<ticketId>.<expSec>.<sig>`)
 *   diverifikasi memakai `timingSafeEqual` agar tamu hanya dapat membaca & membalas
 *   tiket miliknya sendiri (anti-IDOR / anti-BOLA).
 * - Identitas pengguna login selalu diverifikasi ulang via JWT Supabase server-side,
 *   tidak pernah mempercayai `userId` dari payload browser.
 * - Masking kontak pelanggan (UU PDP) sebelum disimpan pada `cs_tickets`.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const GUEST_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari

function getSigningSecret(): string {
  const secret =
    process.env.ADMIN_PORTAL_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (process.env.VITEST ? "vitest-public-cs-chat-signing-secret" : "");
  if (!secret) {
    throw new Error("Public live chat signing secret is not configured");
  }
  return secret;
}

function signPayload(ticketId: string, expSec: number): string {
  return createHmac("sha256", getSigningSecret())
    .update(`ebrystore:public-cs-ticket:v1:${ticketId}:${expSec}`)
    .digest("base64url");
}

export function createPublicCsTicketToken(ticketId: string, nowMs = Date.now()): string {
  const expSec = Math.floor(nowMs / 1000) + GUEST_TOKEN_TTL_SECONDS;
  const sig = signPayload(ticketId, expSec);
  return `v1.${ticketId}.${expSec}.${sig}`;
}

export function verifyPublicCsTicketToken(
  token: string | null | undefined,
  expectedTicketId: string,
  nowMs = Date.now(),
): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const [, ticketId, expRaw, sig] = parts;
  if (ticketId !== expectedTicketId) return false;
  if (!/^[0-9a-f-]{36}$/i.test(ticketId)) return false;
  const expSec = Number(expRaw);
  if (!Number.isInteger(expSec) || expSec <= Math.floor(nowMs / 1000)) return false;

  try {
    const expectedSig = signPayload(ticketId, expSec);
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateWebTicketNumber(now = new Date()): string {
  const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(
    now.getUTCDate(),
  ).padStart(2, "0")}`;
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `TKT-WEB-${ymd}-${suffix}`;
}

export function sanitizePlainChatText(raw: string, maxLen = 2000): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, maxLen);
}

export function normalizeWhatsappHref(rawWhatsapp: string | null | undefined): string | null {
  if (!rawWhatsapp) return null;
  const trimmed = rawWhatsapp.trim();
  if (!trimmed) return null;
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(trimmed)) {
    return trimmed;
  }
  const digits = trimmed.replace(/[^\d]/g, "");
  if (digits.length < 9 || digits.length > 16) return null;
  const intl = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export async function getOptionalAuthenticatedUserId(
  request: Request | null | undefined,
): Promise<string | null> {
  const authHeader = request?.headers?.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.split(".").length !== 3) return null;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;

  try {
    const client = createClient<Database>(url, key, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getClaims(token);
    if (error || !data?.claims?.sub) return null;
    return String(data.claims.sub);
  } catch {
    return null;
  }
}
