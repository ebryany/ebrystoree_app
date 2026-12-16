/**
 * Tiket tantangan MFA TOTP terenkripsi AES-256-GCM di sisi server (TTL 3 menit).
 *
 * Keamanan (`SEC-001`):
 * - Menahan token AAL1 (`accessToken` + `refreshToken`) di ciphertext terautentikasi
 *   sehingga klien tidak pernah menerima token aktif sebelum kode TOTP 6 digit diverifikasi.
 * - Terikat ke `userId`, `portalScope` ("admin" | "see"), `uaHash`, `factorId`, dan `challengeId`.
 * - Perlindungan replay lapis ganda: GoTrue membakar `challengeId` pada verifikasi, dan
 *   `consumedNonces` mencegah pemakaian ulang tiket pada proses yang sama.
 */

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

import type { PortalScope } from "./admin-portal.server";
import type { InternalPortalKind } from "./portal-domains";

const MFA_TICKET_TTL_MS = 180_000; // 3 menit
const MAX_CONSUMED_NONCES = 2000;
const consumedNonces = new Map<string, number>();

export interface MfaChallengePayload {
  userId: string;
  accessToken: string;
  refreshToken: string;
  factorId: string;
  challengeId: string;
  portalScope: PortalScope;
  targetPortal: InternalPortalKind;
  uaHash: string;
  exp: number;
  nonce: string;
}

function deriveMfaTicketKey(): Buffer {
  const secret =
    process.env.ADMIN_PORTAL_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    (process.env.VITEST ? "vitest-admin-mfa-ticket-encryption-key" : "");
  if (!secret) {
    throw new Error("MFA challenge encryption secret is not configured");
  }
  return createHmac("sha256", secret).update("ebrystore:admin-mfa-ticket-aes256gcm:v1").digest();
}

function pruneConsumedNonces(now: number): void {
  if (consumedNonces.size < MAX_CONSUMED_NONCES / 2) return;
  for (const [key, exp] of consumedNonces.entries()) {
    if (exp <= now) consumedNonces.delete(key);
  }
  if (consumedNonces.size > MAX_CONSUMED_NONCES) {
    const excess = consumedNonces.size - MAX_CONSUMED_NONCES;
    let removed = 0;
    for (const key of consumedNonces.keys()) {
      consumedNonces.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function createMfaChallengeTicket(
  input: Omit<MfaChallengePayload, "exp" | "nonce">,
  ttlMs = MFA_TICKET_TTL_MS,
): string {
  const payload: MfaChallengePayload = {
    ...input,
    exp: Date.now() + ttlMs,
    nonce: randomBytes(16).toString("hex"),
  };
  const key = deriveMfaTicketKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `mfa1:${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function readMfaChallengeTicket(
  ticket: string,
  expectedUaHash: string,
): { ok: true; payload: MfaChallengePayload } | { ok: false; reason: string } {
  try {
    if (!ticket.startsWith("mfa1:")) return { ok: false, reason: "BAD_PREFIX" };
    const parts = ticket.slice(5).split(".");
    if (parts.length !== 3) return { ok: false, reason: "BAD_FORMAT" };
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveMfaTicketKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    if (iv.length !== 12 || tag.length !== 16) return { ok: false, reason: "BAD_TAG" };

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as Partial<MfaChallengePayload>;

    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.accessToken !== "string" ||
      typeof parsed.refreshToken !== "string" ||
      typeof parsed.factorId !== "string" ||
      typeof parsed.challengeId !== "string" ||
      (parsed.portalScope !== "admin" && parsed.portalScope !== "see") ||
      (parsed.targetPortal !== "admin" &&
        parsed.targetPortal !== "studio" &&
        parsed.targetPortal !== "security" &&
        parsed.targetPortal !== "scale" &&
        parsed.targetPortal !== "ai" &&
        parsed.targetPortal !== "finance" &&
        parsed.targetPortal !== "trences") ||
      typeof parsed.uaHash !== "string" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.nonce !== "string"
    ) {
      return { ok: false, reason: "MALFORMED_PAYLOAD" };
    }

    const now = Date.now();
    if (parsed.exp <= now) {
      return { ok: false, reason: "EXPIRED" };
    }
    if (parsed.uaHash !== expectedUaHash) {
      return { ok: false, reason: "UA_MISMATCH" };
    }
    if (consumedNonces.has(parsed.nonce)) {
      return { ok: false, reason: "REPLAYED" };
    }

    return { ok: true, payload: parsed as MfaChallengePayload };
  } catch {
    return { ok: false, reason: "DECRYPT_FAILED" };
  }
}

export function markMfaTicketConsumed(nonce: string, exp: number): void {
  const now = Date.now();
  pruneConsumedNonces(now);
  consumedNonces.set(nonce, Math.max(exp, now + 60_000));
}
