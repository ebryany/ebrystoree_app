import { z } from "zod";

/**
 * Kontrak data, validasi ketat, dan sanitasi privasi untuk:
 * 1. Notifikasi sosial aktivitas pesanan nyata (Live Order Scroll Toast).
 * 2. Fitur rating publik platform Ebrystore di halaman beranda (Home).
 */

export const PLATFORM_RATING_TAG_KEYS = [
  "transaksi_cepat",
  "escrow_aman",
  "produk_berkualitas",
  "ppob_instan",
  "cs_responsif",
  "tampilan_nyaman",
] as const;

export type PlatformRatingTagKey = (typeof PLATFORM_RATING_TAG_KEYS)[number];

export const PLATFORM_RATING_TAG_META: Record<
  PlatformRatingTagKey,
  { label: string; shortLabel: string }
> = {
  transaksi_cepat: { label: "Transaksi Cepat", shortLabel: "Cepat" },
  escrow_aman: { label: "Escrow Aman", shortLabel: "Escrow Aman" },
  produk_berkualitas: { label: "Produk Berkualitas", shortLabel: "Kualitas Oke" },
  ppob_instan: { label: "TerasPPOB Instan", shortLabel: "PPOB Instan" },
  cs_responsif: { label: "Admin Responsif", shortLabel: "Responsif" },
  tampilan_nyaman: { label: "Tampilan Nyaman", shortLabel: "UI Nyaman" },
};

export const PLATFORM_RATING_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Perlu banyak perbaikan",
  2: "Kurang memuaskan",
  3: "Cukup baik",
  4: "Bagus & memuaskan",
  5: "Sangat puas",
};

export type PublicRecentOrderKind = "product" | "service" | "ppob";

export type PublicRecentOrder = {
  /** ID sintetis publik (BUKAN UUID order atau nomor transaksi asli). */
  id: string;
  /** Nama pembeli yang sudah disamarkan secara privasi (mis. "Andi P."). */
  buyerName: string;
  /** Judul item yang sudah dibersihkan dari nomor HP, ID meter PLN, dan email. */
  itemTitle: string;
  itemKind: PublicRecentOrderKind;
  storeName: string | null;
  href: string | null;
  thumbnailUrl: string | null;
  occurredAt: string;
};

export type PublicPlatformRating = {
  id: string;
  reviewerName: string;
  reviewerRole: string | null;
  rating: number;
  comment: string | null;
  tags: PlatformRatingTagKey[];
  isVerifiedBuyer: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PlatformRatingDistributionBin = {
  star: 5 | 4 | 3 | 2 | 1;
  count: number;
  percent: number;
};

export type PlatformRatingSummary = {
  average: number;
  total: number;
  verifiedCount: number;
  distribution: PlatformRatingDistributionBin[];
};

export type PublicPlatformRatingsPayload = {
  summary: PlatformRatingSummary;
  items: PublicPlatformRating[];
  myRating: PublicPlatformRating | null;
  setupPending: boolean;
  error: string | null;
};

/**
 * Bersihkan teks polos dari karakter kontrol, tanda kurung sudut HTML, dan spasi berlebih.
 * Mencegah injeksi markup/XSS sebelum disimpan atau ditampilkan.
 */
export function sanitizePlainText(raw: string, maxLength: number): string {
  const cleaned = raw
    // Hapus karakter kontrol ASCII (termasuk newline ganda di field 1 baris bila diinginkan)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLength);
}

const tagEnum = z.enum(PLATFORM_RATING_TAG_KEYS);

export const submitPlatformRatingSchema = z
  .object({
    rating: z.number().int().min(1, "Pilih minimal 1 bintang.").max(5, "Maksimal 5 bintang."),
    reviewerName: z
      .string()
      .transform((v) => sanitizePlainText(v, 60))
      .pipe(
        z
          .string()
          .min(2, "Nama minimal 2 karakter.")
          .max(60, "Nama maksimal 60 karakter."),
      ),
    reviewerRole: z
      .string()
      .optional()
      .transform((v) => {
        if (!v) return null;
        const cleaned = sanitizePlainText(v, 60);
        return cleaned.length > 0 ? cleaned : null;
      }),
    comment: z
      .string()
      .optional()
      .transform((v) => {
        if (!v) return null;
        const cleaned = sanitizePlainText(v, 500);
        return cleaned.length > 0 ? cleaned : null;
      }),
    tags: z
      .array(tagEnum)
      .max(4, "Pilih maksimal 4 sorotan.")
      .optional()
      .transform((list) => {
        if (!list?.length) return [] as PlatformRatingTagKey[];
        return Array.from(new Set(list)).slice(0, 4);
      }),
    /** Honeypot tersembunyi untuk menyaring bot otomatis. */
    website: z.string().max(200).optional(),
  })
  .strict();

export type SubmitPlatformRatingInput = z.input<typeof submitPlatformRatingSchema>;

const EMAIL_LIKE_RE = /\S+@\S+\.\S+/;
const PHONE_OR_ID_RE = /\b(?:\+?62|0)8\d{7,12}\b|\b\d{8,}\b/g;

/**
 * Samarkan nama pembeli untuk notifikasi publik:
 * - "Febryanto Pratama" -> "Febryanto P."
 * - "andi" -> "Andi"
 * - Email / nomor HP / kosong -> "Pembeli Ebrystore"
 */
export function maskPublicBuyerName(raw: string | null | undefined): string {
  if (!raw) return "Pembeli Ebrystore";
  const cleaned = sanitizePlainText(raw, 80);
  if (!cleaned || EMAIL_LIKE_RE.test(cleaned)) return "Pembeli Ebrystore";
  if (/^[\d+\s().-]+$/.test(cleaned)) return "Pembeli Ebrystore";

  // Ambil kata yang mengandung huruf dan bukan angka panjang
  const words = cleaned
    .replace(/^@+/, "")
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9'-]/g, ""))
    .filter((w) => w.length > 0 && /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(w) && !/\d{4,}/.test(w));

  if (!words.length) return "Pembeli Ebrystore";

  const cap = (word: string) =>
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

  const first = cap(words[0]).slice(0, 14);
  if (words.length === 1) {
    return first.length >= 2 ? first : "Pembeli Ebrystore";
  }

  const secondInitial = words[1].charAt(0).toUpperCase();
  return `${first} ${secondInitial}.`;
}

/**
 * Bersihkan judul item order publik agar tidak pernah membocorkan nomor HP,
 * ID meter PLN, email, maupun teks rahasia milik pembeli.
 */
export function sanitizePublicOrderItemTitle(
  raw: string | null | undefined,
  kind: PublicRecentOrderKind = "product",
): string {
  const fallback =
    kind === "ppob"
      ? "Produk TerasPPOB"
      : kind === "service"
        ? "Jasa Seller Ebrystore"
        : "Produk Digital Ebrystore";

  if (!raw) return fallback;

  let text = sanitizePlainText(raw, 120);
  // Hapus fragmen dalam tanda kurung yang memuat nomor tujuan / ID pelanggan (mis. "(0812...)" atau "(530000012345)")
  text = text.replace(/\([^)]*(?:\d{6,}|@)[^)]*\)/g, "");
  // Hapus pola "ke 0812..." / "- 0812..." / nomor panjang / email
  text = text.replace(/\b(?:ke|untuk|no\.?|id)\s*[:#-]?\s*(?:\+?62|0)?\d{6,}\b/gi, "");
  text = text.replace(/\S+@\S+\.\S+/g, "");
  text = text.replace(PHONE_OR_ID_RE, "");
  // Rapikan tanda baca sisa di ujung
  text = text
    .replace(/\s*[-|/:·]+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length < 3) return fallback;
  if (text.length > 56) {
    return `${text.slice(0, 53).trimEnd()}...`;
  }
  return text;
}

/**
 * Format waktu relatif berbahasa Indonesia yang wajar dan menjaga privasi
 * (tidak membocorkan stempel waktu presisi detik).
 */
export function formatRelativeTimeId(isoDate: string, nowMs = Date.now()): string {
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return "Baru-baru ini";

  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 120) return "Baru saja";

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;

  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek <= 4) return `${diffWeek} minggu lalu`;

  return "Baru-baru ini";
}

export function computePlatformRatingSummary(
  rows: ReadonlyArray<{ rating: number; isVerifiedBuyer?: boolean; is_verified_buyer?: boolean }>,
): PlatformRatingSummary {
  const counts: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let total = 0;
  let verifiedCount = 0;

  for (const row of rows) {
    const val = Math.round(Number(row.rating));
    if (val < 1 || val > 5) continue;
    counts[val as 1 | 2 | 3 | 4 | 5] += 1;
    sum += val;
    total += 1;
    if (row.isVerifiedBuyer || row.is_verified_buyer) {
      verifiedCount += 1;
    }
  }

  const average = total > 0 ? Number((sum / total).toFixed(1)) : 0;
  const distribution: PlatformRatingDistributionBin[] = ([5, 4, 3, 2, 1] as const).map((star) => ({
    star,
    count: counts[star],
    percent: total > 0 ? Math.round((counts[star] / total) * 100) : 0,
  }));

  return { average, total, verifiedCount, distribution };
}

export function normalizePlatformRatingTags(raw: unknown): PlatformRatingTagKey[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(PLATFORM_RATING_TAG_KEYS);
  const out: PlatformRatingTagKey[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && allowed.has(entry) && !out.includes(entry as PlatformRatingTagKey)) {
      out.push(entry as PlatformRatingTagKey);
    }
    if (out.length >= 4) break;
  }
  return out;
}
