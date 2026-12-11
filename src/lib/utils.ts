import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Hanya tautan http/https absolut (menolak `javascript:`, `data:`, dll.). */
export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/[^/?#\s]/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

/**
 * Mengembalikan URL eksternal http/https yang aman untuk `<a href>`, atau `null`
 * jika skema/format tidak valid (`javascript:`, `data:`, karakter kontrol, kredensial di URL).
 */
export function safeExternalHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || /[\p{Cc}]/u.test(trimmed)) return null;
  return isHttpUrl(trimmed) ? trimmed : null;
}

const INTERNAL_ERROR_PATTERN =
  /(postgrest|pgrst\d*|postgres|supabase|sqlstate|syntax error|duplicate key|violates|relation\s+"|column\s+"|permission denied|jwt|bearer|token|econn|etimedout|enotfound|fetch failed|networkerror|unexpected token|cannot read|undefined is not|typeerror|referenceerror|rangeerror|status\s+[45]\d\d|https?:\/\/|\n\s*at\s)/i;

/**
 * Saring pesan galat mentah dari SDK/jaringan sebelum ditampilkan ke toast/UI
 * agar detail internal server atau stack trace tidak bocor ke pengguna.
 */
export function toSafeUiErrorMessage(error: unknown, fallback: string): string {
  const raw =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : typeof (error as { message?: unknown } | null)?.message === "string"
          ? String((error as { message: string }).message)
          : "";
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 180 || INTERNAL_ERROR_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

const USER_SCOPED_STORAGE_PREFIXES = [
  "ebrystore.chat.pins.",
  "ebrystore.chat.draft.",
  "ebrystore.chat.outbox.",
  "ebry:jasa-req:",
  "ebry:recently-viewed",
  "ebry:last-auth-method",
  "ebrystore.checkout.",
];

/**
 * Bersihkan data pribadi sementara (draft chat/checkout, antrean offline, pin chat, riwayat)
 * dari `localStorage` dan `sessionStorage` saat pengguna keluar agar perangkat bersama tetap aman.
 */
export function clearUserBrowserStorage(): void {
  if (typeof window === "undefined") return;
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && USER_SCOPED_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        store.removeItem(key);
      }
    } catch {
      /* abaikan bila browser membatasi akses storage */
    }
  }
}

/**
 * Kata kunci aman untuk filter PostgREST `.or(...ilike...)`. Koma, titik,
 * kurung, dan kutip bisa menambah klausa filter; `%`/`_` adalah wildcard LIKE.
 */
export function sanitizeSearchTerm(value: string): string {
  return value
    .replace(/[%_,.()"'\\*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Path internal yang aman untuk redirect setelah login (`?next=`).
 * Browser memperlakukan `\` sebagai `/` dan membuang tab/newline, jadi
 * `/\evil.com` atau `/%09/evil.com` bisa jadi open redirect kalau hanya dicek
 * dengan `startsWith("/")`. Nilai di-resolve terhadap origin tiruan; yang
 * keluar dari origin itu ditolak.
 */
export function safeInternalPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  if (/[\\\p{Cc}]/u.test(value)) return null;
  try {
    const decoded = decodeURIComponent(value);
    if (/[\\\p{Cc}]/u.test(decoded) || decoded.startsWith("//")) return null;
    const base = "https://internal.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * Sama seperti `safeInternalPath`, tetapi menolak tujuan rute portal admin/internal
 * agar halaman login user (`/auth` & `/auth/callback`) tidak pernah mengarahkan ke `/admin`.
 */
export function safeUserNextPath(value: unknown): string | null {
  const safe = safeInternalPath(value);
  if (!safe) return null;
  const rawPathname = safe.split(/[?#]/)[0] ?? "";
  let decodedPathname = rawPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  for (const candidate of [rawPathname.toLowerCase(), decodedPathname.toLowerCase()]) {
    if (
      candidate === "/admin" ||
      candidate.startsWith("/admin/") ||
      candidate === "/as" ||
      candidate.startsWith("/as/") ||
      candidate === "/see" ||
      candidate.startsWith("/see/")
    ) {
      return null;
    }
  }
  return safe;
}

export function isRenderableImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || /[\s\p{Cc}\\]/u.test(value)) return false;
  try {
    if (value.startsWith("/api/public/catalog-image/")) {
      const path = value.slice("/api/public/catalog-image/".length);
      return (
        !/[?#]/.test(path) &&
        path.split("/").every((segment) => {
          const decoded = decodeURIComponent(segment);
          return (
            decoded !== "" &&
            decoded !== "." &&
            decoded !== ".." &&
            !/[\s\p{Cc}/\\%]/u.test(decoded)
          );
        })
      );
    }
    if (!/^https?:\/\/[^/?#]/i.test(value)) return false;
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export type ImageWidthPreset = 96 | 128 | 240 | 360 | 480 | 640 | 800 | 1200;

export function isOptimizableMediaUrl(url: string): boolean {
  if (
    !url.startsWith("/api/public/catalog-image/") &&
    !url.startsWith("/api/public/service-media/")
  ) {
    return false;
  }
  return !/\.(mp4|webm)(\?|$)/i.test(url);
}

/**
 * Minta varian WebP/AVIF terukur untuk URL proxy media internal (`/api/public/catalog-image/*`
 * dan `/api/public/service-media/*`). URL eksternal atau video dikembalikan apa adanya.
 */
export function optimizedMediaUrl(
  url: string,
  width: ImageWidthPreset,
  format: "webp" | "avif" = "webp",
): string {
  if (!isOptimizableMediaUrl(url)) return url;
  if (/[?&]w=\d+/.test(url)) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}w=${width}&f=${format}`;
}

/** Bangun atribut `srcSet` responsif untuk gambar proxy media internal (AVIF/WebP). */
export function optimizedMediaSrcSet(
  url: string,
  widths: readonly ImageWidthPreset[],
  format: "webp" | "avif" = "webp",
): string | undefined {
  if (!isOptimizableMediaUrl(url) || /[?&]w=\d+/.test(url)) return undefined;
  return widths.map((w) => `${optimizedMediaUrl(url, w, format)} ${w}w`).join(", ");
}
