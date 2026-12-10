/**
 * Server-only: pemrosesan media aman & deterministik untuk WA Commerce:
 * 1. Normalisasi gambar katalog (`catalog-images`) & media jasa (`service-media`) ke JPEG <= 500 KB
 *    via `sharp` agar tidak berubah menjadi stiker (WebP) atau gagal (AVIF) di WhatsApp Baileys.
 * 2. Render QRIS (`qrString` via `qrcode` atau `qrImageUrl` dari host provider terverifikasi) menjadi
 *    PNG base64 siap kirim lewat `sendOpenWaImage` tanpa file temporer disk dan tanpa SSRF.
 * 3. Derivasi UUID v5-deterministik untuk guest checkout WhatsApp (zero junk rows di `auth.users`).
 */
import { createHash } from "node:crypto";
import { verifySafeAiOutboundUrl } from "./ai-product-image.server";

const SAFE_CATALOG_PATH_RE = /^[A-Za-z0-9/_-]+\.(jpg|jpeg|png|webp|avif)$/i;
const SAFE_SERVICE_MEDIA_PATH_RE = /^[A-Za-z0-9/_-]+\.(jpg|jpeg|png|webp)$/i;
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const ALLOWED_QRIS_IMAGE_HOSTS = new Set([
  "pay.digitalpedia.id",
  "api.digitalpedia.id",
  "digitalpedia.id",
  "cdn.digitalpedia.id",
  "qris.digitalpedia.id",
  "cdn.zpr0.com",
  "api.qrserver.com",
  "quickchart.io",
  "pay.sumopod.com",
]);

/**
 * Buat UUID deterministik (format RFC 4122 versi 5) untuk pembeli guest WhatsApp
 * berdasarkan nomor telepon tervalidasi. Tidak pernah bertabrakan antar nomor berbeda.
 */
export function deriveWaGuestUserId(phoneDigits: string): string {
  const digits = phoneDigits.replace(/[^0-9]/g, "");
  if (digits.length < 9 || digits.length > 16) {
    throw new Error("INVALID_GUEST_PHONE");
  }
  const hash = createHash("sha256").update(`ebrystore-wa-guest-v1:${digits}`).digest();
  // Set version 5 & variant RFC 4122 bits
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Ekstrak path aman di bucket `catalog-images` dari URL/path thumbnail produk. */
export function extractSafeCatalogImagePath(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;

  let candidate = value;
  const publicPrefix = "/api/public/catalog-image/";
  const idxPublic = value.indexOf(publicPrefix);
  if (idxPublic >= 0) {
    candidate = value.slice(idxPublic + publicPrefix.length).split("?")[0] ?? "";
  } else if (value.includes("/storage/v1/object/public/catalog-images/")) {
    candidate = value.split("/storage/v1/object/public/catalog-images/")[1]?.split("?")[0] ?? "";
  } else if (value.startsWith("http://") || value.startsWith("https://")) {
    return null;
  }

  try {
    candidate = decodeURIComponent(candidate).replace(/^\/+/, "");
  } catch {
    return null;
  }

  if (!candidate || candidate.includes("..") || !SAFE_CATALOG_PATH_RE.test(candidate)) {
    return null;
  }
  return candidate;
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // WEBP (RIFF....WEBP)
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return true;
  }
  // AVIF/HEIF (....ftyp)
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") return true;
  return false;
}

async function normalizeBufferToWaJpeg(rawBuf: Buffer): Promise<{
  base64: string;
  mimetype: "image/jpeg";
  bytes: number;
} | null> {
  if (!rawBuf.length || rawBuf.length > MAX_MEDIA_BYTES || !hasValidImageMagicBytes(rawBuf)) {
    return null;
  }
  try {
    const sharpMod = await import("sharp");
    const sharp = sharpMod.default;
    const out = await sharp(rawBuf, { failOn: "error" })
      .rotate()
      .resize({ width: 1080, height: 1080, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    if (!out.length) return null;
    return {
      base64: out.toString("base64"),
      mimetype: "image/jpeg",
      bytes: out.length,
    };
  } catch (err) {
    console.error("[wa-media] sharp konversi JPEG gagal:", (err as Error)?.message);
    return null;
  }
}

/** Unduh thumbnail dari bucket `catalog-images` lalu normalkan jadi JPEG siap kirim ke OpenWA. */
export async function loadCatalogImageAsWaJpegBase64(thumbnailUrl: string | null | undefined): Promise<{
  base64: string;
  mimetype: "image/jpeg";
  filename: string;
} | null> {
  const path = extractSafeCatalogImagePath(thumbnailUrl);
  if (!path) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage.from("catalog-images").download(path);
  if (error || !data) return null;
  const buf = Buffer.from(await data.arrayBuffer());
  const normalized = await normalizeBufferToWaJpeg(buf);
  if (!normalized) return null;
  const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") || "produk";
  return {
    base64: normalized.base64,
    mimetype: "image/jpeg",
    filename: `${base.slice(0, 40)}.jpg`,
  };
}

/** Unduh media gambar jasa publik dari bucket `service-media` lalu normalkan ke JPEG. */
export async function loadServiceMediaAsWaJpegBase64(rawPath: string | null | undefined): Promise<{
  base64: string;
  mimetype: "image/jpeg";
  filename: string;
} | null> {
  const clean = (rawPath ?? "").trim().replace(/^\/+/, "");
  if (!clean || clean.includes("..") || !SAFE_SERVICE_MEDIA_PATH_RE.test(clean)) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage.from("service-media").download(clean);
  if (error || !data) return null;
  const buf = Buffer.from(await data.arrayBuffer());
  const normalized = await normalizeBufferToWaJpeg(buf);
  if (!normalized) return null;
  return {
    base64: normalized.base64,
    mimetype: "image/jpeg",
    filename: "pratinjau-jasa.jpg",
  };
}

export function isAllowedQrisImageUrl(rawUrl: string | null | undefined): boolean {
  const value = (rawUrl ?? "").trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (parsed.port && parsed.port !== "443") return false;
    if (ALLOWED_QRIS_IMAGE_HOSTS.has(host)) return true;
    if (host.endsWith(".digitalpedia.id")) return true;
    if (host.endsWith(".zpr0.com")) return true;
    if (host.endsWith(".sumopod.com")) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Render QRIS menjadi PNG base64 siap kirim ke WhatsApp:
 * - Memakai `qrcode` lokal bila tersedia `qrString`.
 * - Mengunduh secara aman (HTTPS allowlist + magic-byte + `sharp`) bila provider memberi `qrImageUrl`.
 */
export async function renderQrisToWaPngBase64(input: {
  qrString?: string | null;
  qrImageUrl?: string | null;
}): Promise<{ base64: string; mimetype: "image/png"; filename: string } | null> {
  if (input.qrString && input.qrString.trim().length > 20) {
    const QRCode = await import("qrcode");
    const pngBuf = await QRCode.toBuffer(input.qrString.trim(), {
      type: "png",
      width: 560,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0F172A", light: "#FFFFFF" },
    });
    return {
      base64: pngBuf.toString("base64"),
      mimetype: "image/png",
      filename: "qris-ebrystore.png",
    };
  }

  if (input.qrImageUrl && isAllowedQrisImageUrl(input.qrImageUrl)) {
    const safeUrl = await verifySafeAiOutboundUrl(input.qrImageUrl);
    if (!safeUrl.ok) {
      console.warn("[wa-media] URL gambar QRIS diblokir anti-SSRF:", safeUrl.error);
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(input.qrImageUrl, {
        method: "GET",
        redirect: "error",
        signal: controller.signal,
      });
      if (!res.ok) {
        console.warn(`[wa-media] gagal unduh gambar QRIS HTTP ${res.status}`);
        return null;
      }
      const rawBuf = Buffer.from(await res.arrayBuffer());
      if (!rawBuf.length || rawBuf.length > MAX_MEDIA_BYTES || !hasValidImageMagicBytes(rawBuf)) {
        return null;
      }
      try {
        const sharpMod = await import("sharp");
        const sharp = sharpMod.default;
        // Perbesar nearest-neighbor + quiet-zone putih 28px agar mudah dipindai di WhatsApp Dark Mode
        const pngBuf = await sharp(rawBuf, { failOn: "error" })
          .flatten({ background: "#ffffff" })
          .resize({ width: 600, height: 600, fit: "inside", kernel: "nearest" })
          .extend({ top: 28, bottom: 28, left: 28, right: 28, background: "#ffffff" })
          .png({ compressionLevel: 8 })
          .toBuffer();
        return {
          base64: pngBuf.toString("base64"),
          mimetype: "image/png",
          filename: "qris-ebrystore.png",
        };
      } catch (sharpErr) {
        console.warn("[wa-media] sharp QRIS gagal, pakai fallback PNG mentah:", (sharpErr as Error)?.message);
        const isRawPng =
          rawBuf.length >= 8 &&
          rawBuf.length <= 2 * 1024 * 1024 &&
          rawBuf[0] === 0x89 &&
          rawBuf[1] === 0x50 &&
          rawBuf[2] === 0x4e &&
          rawBuf[3] === 0x47;
        if (isRawPng) {
          return {
            base64: rawBuf.toString("base64"),
            mimetype: "image/png",
            filename: "qris-ebrystore.png",
          };
        }
        return null;
      }
    } catch (err) {
      console.error("[wa-media] gagal mengambil gambar QRIS:", (err as Error)?.message);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}
