import crypto from "node:crypto";

export type SniffedImageKind = "jpeg" | "png" | "webp";

export interface ValidatedImagePayload {
  kind: SniffedImageKind;
  ext: "jpg" | "png" | "webp";
  mime: "image/jpeg" | "image/png" | "image/webp";
  bytes: Buffer;
}

/**
 * Validasi magic-byte ketat dan pembersihan metadata EXIF/GPS/XMP serta trailing polyglot bytes.
 * Tidak pernah mempercayai MIME dari klien (Security by Design #3).
 */
export function validateAndStripImageBase64(
  rawBase64: string,
  maxBytes = 3 * 1024 * 1024,
): { ok: true; value: ValidatedImagePayload } | { ok: false; error: string } {
  const cleaned = rawBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
  if (!cleaned) {
    return { ok: false, error: "Berkas gambar kosong." };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(cleaned, "base64");
  } catch {
    return { ok: false, error: "Format base64 gambar tidak valid." };
  }

  if (bytes.length < 16) {
    return { ok: false, error: "Berkas gambar rusak atau terlalu kecil." };
  }
  if (bytes.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { ok: false, error: `Ukuran gambar melebihi batas maksimal ${maxMb} MB.` };
  }

  // 1. JPEG: FF D8 FF ... FF D9 (strip APP1..APP15 & COM untuk buang EXIF/GPS/XMP, potong byte setelah EOI)
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const stripped = stripJpegMetadata(bytes);
    if (!stripped) {
      return { ok: false, error: "Struktur berkas JPEG tidak valid." };
    }
    return {
      ok: true,
      value: {
        kind: "jpeg",
        ext: "jpg",
        mime: "image/jpeg",
        bytes: stripped,
      },
    };
  }

  // 2. PNG: 89 50 4E 47 0D 0A 1A 0A (strip eXIf, tEXt, zTXt, iTXt, tIME, potong byte setelah IEND)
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
    const stripped = stripPngMetadata(bytes);
    if (!stripped) {
      return { ok: false, error: "Struktur berkas PNG tidak valid." };
    }
    return {
      ok: true,
      value: {
        kind: "png",
        ext: "png",
        mime: "image/png",
        bytes: stripped,
      },
    };
  }

  // 3. WEBP: RIFF....WEBP (strip chunk EXIF & XMP, potong byte setelah ukuran RIFF)
  if (
    bytes.subarray(0, 4).toString("latin1") === "RIFF" &&
    bytes.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    const stripped = stripWebpMetadata(bytes);
    if (!stripped) {
      return { ok: false, error: "Struktur berkas WEBP tidak valid." };
    }
    return {
      ok: true,
      value: {
        kind: "webp",
        ext: "webp",
        mime: "image/webp",
        bytes: stripped,
      },
    };
  }

  return { ok: false, error: "Format gambar harus JPG, PNG, atau WEBP." };
}

const MAX_IMAGE_DIM = 8000;
const MAX_IMAGE_PIXELS = 16_000_000;

function isSafeImageBounds(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_IMAGE_DIM &&
    height <= MAX_IMAGE_DIM &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

function stripJpegMetadata(src: Buffer): Buffer | null {
  const chunks: Buffer[] = [src.subarray(0, 2)];
  let offset = 2;
  let sawSof = false;

  while (offset < src.length) {
    if (src[offset] !== 0xff) return null;
    while (offset < src.length && src[offset] === 0xff) offset += 1;
    if (offset >= src.length) return null;
    const marker = src[offset]!;
    offset += 1;

    // EOI: potong trailing bytes
    if (marker === 0xd9) {
      if (!sawSof) return null;
      chunks.push(Buffer.from([0xff, 0xd9]));
      return Buffer.concat(chunks);
    }

    // Standalone markers tanpa panjang payload
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (offset + 2 > src.length) return null;
    const segLen = src.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > src.length) return null;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15: cek batas dimensi anti decompression bomb
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (segLen < 7) return null;
      const height = src.readUInt16BE(offset + 3);
      const width = src.readUInt16BE(offset + 5);
      if (!isSafeImageBounds(width, height)) return null;
      sawSof = true;
    }

    // SOS: salin header SOS + entropy-coded scan sampai marker non-stuffed berikutnya (mendukung progressive JPEG!)
    if (marker === 0xda) {
      let scanPos = offset + segLen;
      while (scanPos < src.length - 1) {
        if (src[scanPos] === 0xff) {
          const nextByte = src[scanPos + 1]!;
          if (nextByte === 0x00 || (nextByte >= 0xd0 && nextByte <= 0xd7)) {
            scanPos += 2;
            continue;
          }
          if (nextByte === 0xff) {
            scanPos += 1;
            continue;
          }
          break;
        }
        scanPos += 1;
      }
      if (scanPos >= src.length - 1) return null;
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(src.subarray(offset, scanPos));
      offset = scanPos;
      continue;
    }

    // Buang APP1..APP15 (EXIF/GPS/XMP) dan COM (0xFE) termasuk di antara scan progressive JPEG
    const isMetadataMarker = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadataMarker) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(src.subarray(offset, offset + segLen));
    }
    offset += segLen;
  }

  return null;
}

function stripPngMetadata(src: Buffer): Buffer | null {
  const out: Buffer[] = [src.subarray(0, 8)];
  let offset = 8;
  const DROP_CHUNKS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);
  let sawIhdr = false;

  while (offset + 12 <= src.length) {
    const dataLen = src.readUInt32BE(offset);
    const totalChunkLen = 12 + dataLen;
    if (offset + totalChunkLen > src.length) return null;
    const type = src.subarray(offset + 4, offset + 8).toString("latin1");
    if (!sawIhdr) {
      if (type !== "IHDR" || dataLen < 8) return null;
      const width = src.readUInt32BE(offset + 8);
      const height = src.readUInt32BE(offset + 12);
      if (!isSafeImageBounds(width, height)) return null;
      sawIhdr = true;
    }

    if (!DROP_CHUNKS.has(type)) {
      out.push(src.subarray(offset, offset + totalChunkLen));
    }

    if (type === "IEND") {
      return Buffer.concat(out);
    }
    offset += totalChunkLen;
  }

  return null;
}

function stripWebpMetadata(src: Buffer): Buffer | null {
  if (src.length < 20) return null;
  const riffSize = src.readUInt32LE(4);
  const declaredEnd = Math.min(src.length, 8 + riffSize);
  if (declaredEnd < 16) return null;

  const ALLOWED_CHUNKS = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ICCP", "ANIM", "ANMF"]);
  const keptChunks: Buffer[] = [];
  let offset = 12;
  let sawDimensions = false;

  while (offset + 8 <= declaredEnd) {
    const fourCC = src.subarray(offset, offset + 4).toString("latin1");
    const chunkSize = src.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    if (offset + 8 + paddedSize > declaredEnd) return null;

    const payloadStart = offset + 8;
    if (fourCC === "VP8X") {
      if (chunkSize < 10) return null;
      const width =
        (src[payloadStart + 4] | (src[payloadStart + 5] << 8) | (src[payloadStart + 6] << 16)) + 1;
      const height =
        (src[payloadStart + 7] | (src[payloadStart + 8] << 8) | (src[payloadStart + 9] << 16)) + 1;
      if (!isSafeImageBounds(width, height)) return null;
      sawDimensions = true;
      // Bersihkan flag bit EXIF (0x08) dan XMP (0x04) agar header VP8X konsisten
      const cloned = Buffer.from(src.subarray(offset, offset + 8 + paddedSize));
      cloned[8] = cloned[8] & ~0x0c;
      keptChunks.push(cloned);
      offset += 8 + paddedSize;
      continue;
    }

    if (fourCC === "VP8 " && !sawDimensions) {
      if (chunkSize < 10) return null;
      if (
        src[payloadStart + 3] === 0x9d &&
        src[payloadStart + 4] === 0x01 &&
        src[payloadStart + 5] === 0x2a
      ) {
        const width = src.readUInt16LE(payloadStart + 6) & 0x3fff;
        const height = src.readUInt16LE(payloadStart + 8) & 0x3fff;
        if (!isSafeImageBounds(width, height)) return null;
        sawDimensions = true;
      }
    } else if (fourCC === "VP8L" && !sawDimensions) {
      if (chunkSize < 5 || src[payloadStart] !== 0x2f) return null;
      const bits = src.readUInt32LE(payloadStart + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (!isSafeImageBounds(width, height)) return null;
      sawDimensions = true;
    }

    if (ALLOWED_CHUNKS.has(fourCC)) {
      keptChunks.push(src.subarray(offset, offset + 8 + paddedSize));
    }
    offset += 8 + paddedSize;
  }

  if (keptChunks.length === 0 || !sawDimensions) return null;
  const body = Buffer.concat(keptChunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, "latin1");
  return Buffer.concat([header, body]);
}

export async function uploadValidatedImageToBucket(opts: {
  adminClient: any;
  bucket: "catalog-images" | "avatars" | "service-media" | "social-stories";
  pathPrefix: string;
  filenamePrefix?: string;
  rawBase64: string;
  maxBytes?: number;
}): Promise<
  | {
      ok: true;
      path: string;
      mime: "image/jpeg" | "image/png" | "image/webp";
      size: number;
    }
  | { ok: false; error: string }
> {
  if (!opts.adminClient) {
    return {
      ok: false,
      error: "Layanan penyimpanan media belum terkonfigurasi di server API.",
    };
  }

  const parsed = validateAndStripImageBase64(opts.rawBase64, opts.maxBytes);
  if (!parsed.ok) return parsed;

  const cleanPrefix = opts.pathPrefix.replace(/^\/+|\/+$/g, "");
  const safeFilePrefix = opts.filenamePrefix
    ? opts.filenamePrefix.replace(/[^a-zA-Z0-9_-]/g, "")
    : "";
  const path = `${cleanPrefix}/${safeFilePrefix}${crypto.randomUUID()}.${parsed.value.ext}`;

  const { error } = await opts.adminClient.storage
    .from(opts.bucket)
    .upload(path, parsed.value.bytes, {
      contentType: parsed.value.mime,
      upsert: false,
    });

  if (error) {
    return { ok: false, error: "Penyimpanan gambar ke server gagal. Coba lagi." };
  }

  return {
    ok: true,
    path,
    mime: parsed.value.mime,
    size: parsed.value.bytes.length,
  };
}

/** Validasi bahwa URL gambar katalog adalah path proxy resmi atau URL HTTPS publik yang aman. */
export function normalizeCatalogImagePath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const webPrefix = "https://app.ebrystore.my.id/api/public/catalog-image/";
  if (trimmed.startsWith(webPrefix)) {
    const rel = trimmed.slice("https://app.ebrystore.my.id".length);
    return !rel.includes("..") ? rel : null;
  }
  if (trimmed.startsWith("/api/public/catalog-image/") && !trimmed.includes("..")) {
    return trimmed;
  }
  if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}
