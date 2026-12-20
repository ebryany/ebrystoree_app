/**
 * Server-only Security Engine untuk Studio Promosi Ebrystore.
 *
 * Mengimplementasikan kontrol OWASP terbaru secara terpusat:
 * - OWASP Top 10:2025 A01 (Access Control + SSRF), A04 (Crypto Fail-Closed),
 *   A05 (Injection), A10 (Mishandling of Exceptional Conditions)
 * - OWASP API Security Top 10:2023 API7 (SSRF), API10 (Unsafe API Consumption)
 * - OWASP Top 10 for LLM Applications 2025 LLM02 (PII Scrubbing)
 * - OWASP ASVS v5.0 V1 (URL/SSRF), V5 (Magic-Bytes File Handling), V11 (Crypto)
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import net from "node:net";

const TOKEN_KEY_VERSION = "k1";

export class PromoSecurityError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * 1. OAuth Token Vault Fail-Closed (OWASP A04:2025, A10:2025, ASVS V11).
 *
 * Sengaja TIDAK memakai fallback SUPABASE_SERVICE_ROLE_KEY seperti `crypto.server.ts`:
 * token OAuth akun sosmed resmi Ebrystore wajib memakai kunci terdedikasi
 * `PROMO_TOKEN_ENCRYPTION_KEY` (32 byte base64). Bila tidak siap, operasi ditolak.
 */
function readPromoTokenKey(): Buffer | null {
  const raw = process.env["PROMO_TOKEN_ENCRYPTION_KEY"]?.trim();
  if (!raw) return null;
  try {
    const key = Buffer.from(raw, "base64");
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

export function isPromoTokenVaultReady(): boolean {
  return readPromoTokenKey() !== null;
}

export function encryptPromoToken(plain: string): string {
  const key = readPromoTokenKey();
  if (!key) {
    throw new PromoSecurityError(
      "PROMO_VAULT_KEY_MISSING",
      "Kunci enkripsi token OAuth belum dikonfigurasi di server.",
    );
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    TOKEN_KEY_VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

export function decryptPromoToken(payload: string): string {
  const key = readPromoTokenKey();
  if (!key) {
    throw new PromoSecurityError(
      "PROMO_VAULT_KEY_MISSING",
      "Kunci enkripsi token OAuth belum dikonfigurasi di server.",
    );
  }
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== TOKEN_KEY_VERSION) {
    throw new PromoSecurityError("PROMO_TOKEN_CORRUPTED", "Format ciphertext token tidak valid.");
  }
  try {
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const data = Buffer.from(parts[3], "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new PromoSecurityError(
      "PROMO_TOKEN_DECRYPT_FAILED",
      "Token OAuth gagal didekripsi. Hubungkan ulang akun terkait.",
    );
  }
}

/**
 * 2. Anti-SSRF Guard Berlapis (OWASP A01:2025, API7:2023, ASVS V1).
 */
export const STOCK_MEDIA_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "api.pexels.com",
  "videos.pexels.com",
  "images.pexels.com",
  "player.vimeo.com",
  "pixabay.com",
  "cdn.pixabay.com",
]);

export const TREND_REFERENCE_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "instagram.com",
  "www.instagram.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "threads.net",
  "www.threads.net",
  "threads.com",
  "www.threads.com",
  "facebook.com",
  "www.facebook.com",
  "fb.watch",
  "ebrystore.com",
  "www.ebrystore.com",
  "app.ebrystore.my.id",
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().toLowerCase();
  if (!trimmed) return true;

  // Tangani IPv4-mapped IPv6 seperti ::ffff:127.0.0.1 atau ::ffff:7f00:1
  if (trimmed.startsWith("::ffff:")) {
    const mapped = trimmed.slice(7);
    if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    return true;
  }

  const version = net.isIP(trimmed);
  if (version === 4) {
    const parts = trimmed.split(".").map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    if (trimmed === "::" || trimmed === "::1") return true;
    if (trimmed.startsWith("fc") || trimmed.startsWith("fd")) return true; // fc00::/7 ULA
    if (
      trimmed.startsWith("fe8") ||
      trimmed.startsWith("fe9") ||
      trimmed.startsWith("fea") ||
      trimmed.startsWith("feb")
    ) {
      return true; // fe80::/10 link-local
    }
    if (trimmed.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

export type DnsResolver = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultDnsResolver: DnsResolver = async (hostname) => {
  const results = await lookup(hostname, { all: true });
  return results.map((r) => ({ address: r.address }));
};

/** Validasi ketat URL eksternal dengan allowlist host + DNS lookup + blokir IP privat. */
export async function assertSafeExternalUrl(
  rawUrl: string,
  allowedHosts: ReadonlySet<string>,
  resolver: DnsResolver = defaultDnsResolver,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new PromoSecurityError("SSRF_INVALID_URL", "Format URL tidak valid.");
  }

  if (parsed.protocol !== "https:") {
    throw new PromoSecurityError("SSRF_HTTPS_ONLY", "Hanya URL berprotokol HTTPS yang diizinkan.");
  }
  if (parsed.username || parsed.password) {
    throw new PromoSecurityError("SSRF_CREDENTIALS_FORBIDDEN", "URL tidak boleh memuat kredensial.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new PromoSecurityError("SSRF_PORT_FORBIDDEN", "Hanya port standar HTTPS (443) yang diizinkan.");
  }

  const host = parsed.hostname.toLowerCase();
  if (net.isIP(host) !== 0 || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new PromoSecurityError("SSRF_HOST_BLOCKED", "Host lokal atau alamat IP langsung ditolak.");
  }
  if (!allowedHosts.has(host)) {
    throw new PromoSecurityError("SSRF_HOST_NOT_ALLOWED", `Domain ${host} tidak ada dalam daftar yang diizinkan.`);
  }

  const records = await resolver(host).catch(() => []);
  if (records.length === 0) {
    throw new PromoSecurityError("SSRF_DNS_FAILED", "Gagal memverifikasi alamat DNS domain tujuan.");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new PromoSecurityError("SSRF_PRIVATE_IP_BLOCKED", "Tujuan mengarah ke jaringan internal yang diblokir.");
    }
  }

  return parsed;
}

/** Validasi tautan referensi tren manual (tanpa fetch jaringan, anti-XSS & anti open redirect). */
export function assertSafeTrendReferenceUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new PromoSecurityError("INVALID_TREND_URL", "Tautan referensi tren tidak valid.");
  }
  if (parsed.protocol !== "https:") {
    throw new PromoSecurityError("INVALID_TREND_URL", "Tautan referensi wajib memakai HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new PromoSecurityError("INVALID_TREND_URL", "Tautan referensi tidak boleh berisi kredensial.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!TREND_REFERENCE_ALLOWED_HOSTS.has(host)) {
    throw new PromoSecurityError(
      "UNSUPPORTED_TREND_HOST",
      "Tautan referensi hanya diizinkan dari TikTok, Instagram, YouTube, Threads, Facebook, atau Ebrystore.",
    );
  }
  return parsed.toString();
}

/** Unduh media stok eksternal secara aman: allowlist + DNS check + anti-redirect liar + hard size cap. */
export async function fetchSafeStockMedia(
  rawUrl: string,
  maxBytes = 50 * 1024 * 1024,
): Promise<{ bytes: Uint8Array; sha256: string; finalUrl: string }> {
  let currentUrl = (await assertSafeExternalUrl(rawUrl, STOCK_MEDIA_ALLOWED_HOSTS)).toString();

  for (let hop = 0; hop < 3; hop += 1) {
    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": "EbrystorePromoStudio/1.0" },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) {
        throw new PromoSecurityError("SSRF_REDIRECT_INVALID", "Redirect eksternal tidak valid.");
      }
      const nextAbsolute = new URL(loc, currentUrl).toString();
      currentUrl = (await assertSafeExternalUrl(nextAbsolute, STOCK_MEDIA_ALLOWED_HOSTS)).toString();
      continue;
    }

    if (!res.ok) {
      throw new PromoSecurityError(
        "STOCK_DOWNLOAD_FAILED",
        `Gagal mengunduh berkas stok (HTTP ${res.status}).`,
      );
    }

    const declaredLen = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      throw new PromoSecurityError("MEDIA_TOO_LARGE", "Ukuran berkas melebihi batas aman server.");
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new PromoSecurityError("STOCK_EMPTY_BODY", "Berkas stok kosong.");
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    const hasher = createHash("sha256");

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PromoSecurityError("MEDIA_TOO_LARGE", "Ukuran berkas melebihi batas aman server.");
      }
      hasher.update(value);
      chunks.push(value);
    }

    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes: combined, sha256: hasher.digest("hex"), finalUrl: currentUrl };
  }

  throw new PromoSecurityError("SSRF_TOO_MANY_REDIRECTS", "Terlalu banyak pengalihan saat mengunduh media.");
}

/**
 * 3. Validasi Magic Bytes Berkas Media (OWASP ASVS v5.0 V5, A05:2025).
 * Menolak HTML, SVG, PHP, skrip teks, dan executable walau ekstensi/Content-Type dipalsukan.
 */
export type DetectedMediaType = {
  mime:
    | "video/mp4"
    | "video/webm"
    | "image/png"
    | "image/jpeg"
    | "image/webp"
    | "audio/mpeg"
    | "audio/wav"
    | "audio/ogg";
  ext: string;
  kind: "video" | "image" | "audio";
};

export function detectSafeMediaMagicBytes(bytes: Uint8Array): DetectedMediaType | null {
  if (!bytes || bytes.byteLength < 12) return null;

  // Tolak eksplisit teks HTML/SVG/XML/PHP/script pada awal berkas
  const headAscii = Buffer.from(bytes.subarray(0, Math.min(64, bytes.byteLength)))
    .toString("utf8")
    .trimStart()
    .toLowerCase();
  if (
    headAscii.startsWith("<?php") ||
    headAscii.startsWith("<!doctype") ||
    headAscii.startsWith("<html") ||
    headAscii.startsWith("<svg") ||
    headAscii.startsWith("<script") ||
    headAscii.startsWith("<?xml")
  ) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png", kind: "image" };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg", kind: "image" };
  }

  // RIFF container: WEBP atau WAV
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    const fourcc = Buffer.from(bytes.subarray(8, 12)).toString("ascii");
    if (fourcc === "WEBP") return { mime: "image/webp", ext: "webp", kind: "image" };
    if (fourcc === "WAVE") return { mime: "audio/wav", ext: "wav", kind: "audio" };
  }

  // WebM / Matroska EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mime: "video/webm", ext: "webm", kind: "video" };
  }

  // MP4 / ISO Base Media (`....ftyp`)
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = Buffer.from(bytes.subarray(8, 12)).toString("ascii").trim();
    if (brand === "M4A") {
      return { mime: "audio/mpeg", ext: "m4a", kind: "audio" };
    }
    return { mime: "video/mp4", ext: "mp4", kind: "video" };
  }

  // OGG: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { mime: "audio/ogg", ext: "ogg", kind: "audio" };
  }

  // MP3: ID3 tag atau frame sync FF FB / FF F3 / FF F2
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2))
  ) {
    return { mime: "audio/mpeg", ext: "mp3", kind: "audio" };
  }

  return null;
}

/**
 * 4. Redaksi PII sebelum data pembeli masuk prompt AI (OWASP LLM02:2025, ASVS V14).
 */
export function scrubPiiForPrompt(raw: string): string {
  return raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    .replace(/\b(?:\+62|62|0)8[1-9][0-9\s-]{6,13}\b/g, "[NOMOR_HP]")
    .replace(/\b(?:EBS|PAY|WDR|INV)-[A-Z0-9-]{4,24}\b/gi, "[KODE_TRANSAKSI]")
    .replace(/\b\d{12,19}\b/g, "[NOMOR_SENSITIF]")
    .trim();
}

/**
 * 5. Anti CSV Formula Injection (OWASP A05:2025).
 */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * 6. Anti Open Redirect untuk Tautan Pendek UTM (OWASP A01:2025 / A05:2025).
 */
export function assertInternalEbrystorePath(path: string): string {
  const clean = path.trim();
  if (!clean.startsWith("/") || clean.startsWith("//") || clean.includes("\\") || /[\r\n]/.test(clean)) {
    throw new PromoSecurityError(
      "OPEN_REDIRECT_BLOCKED",
      "Tujuan tautan harus berupa path internal Ebrystore (diawali '/').",
    );
  }
  return clean;
}
