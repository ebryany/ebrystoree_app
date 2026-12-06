import { z } from "zod";

export const TESTIMONIAL_PROOF_SETTING_KEY = "ebrystore_testimonial_proofs" as const;
export const MAX_TESTIMONIAL_PROOFS = 60;

export const TESTIMONIAL_CATEGORY_VALUES = ["produk", "jasa", "reseller", "transaksi"] as const;
export type TestimonialCategory = (typeof TESTIMONIAL_CATEGORY_VALUES)[number];

export const TESTIMONIAL_CHANNEL_VALUES = ["whatsapp", "chat_toko", "qris", "ulasan"] as const;
export type TestimonialChannel = (typeof TESTIMONIAL_CHANNEL_VALUES)[number];

export const TESTIMONIAL_CATEGORY_META: Record<
  TestimonialCategory,
  { label: string; shortLabel: string }
> = {
  produk: { label: "Produk Digital", shortLabel: "Produk" },
  jasa: { label: "Layanan & Jasa", shortLabel: "Jasa" },
  reseller: { label: "Mitra Reseller", shortLabel: "Reseller" },
  transaksi: { label: "Bukti Transaksi", shortLabel: "Transaksi" },
};

export const TESTIMONIAL_CHANNEL_META: Record<TestimonialChannel, { label: string }> = {
  whatsapp: { label: "Chat WhatsApp" },
  chat_toko: { label: "Chat Toko" },
  qris: { label: "Bukti Transaksi" },
  ulasan: { label: "Ulasan Pembeli" },
};

const CATALOG_IMAGE_PATH_RE =
  /^\/api\/public\/catalog-image\/([A-Za-z0-9/_-]+\.(?:jpg|jpeg|png|webp|avif))$/i;
const PROOF_STORAGE_PATH_RE =
  /^\/api\/public\/catalog-image\/(testimonials\/proofs\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|avif))$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validasi URL gambar bukti testimoni: hanya mengizinkan path proxy internal
 * `/api/public/catalog-image/...` yang bersih tanpa traversal, atau URL `https://` valid.
 */
export function isSafeTestimonialImageUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500 || trimmed.includes("..") || /[\r\n\t\0]/.test(trimmed)) {
    return false;
  }
  if (CATALOG_IMAGE_PATH_RE.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Mengekstrak path storage khusus folder `testimonials/proofs/<uuid>.<ext>`
 * agar pembersihan file yatim hanya bisa menyentuh aset bukti testimoni.
 */
export function extractTestimonialStoragePath(url: string): string | null {
  const match = PROOF_STORAGE_PATH_RE.exec(url.trim());
  return match?.[1] ?? null;
}

export const testimonialProofInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    customerName: z
      .string()
      .trim()
      .min(2, "Nama pelanggan minimal 2 karakter.")
      .max(60, "Nama pelanggan maksimal 60 karakter."),
    customerRole: z
      .string()
      .trim()
      .max(60, "Keterangan pelanggan maksimal 60 karakter.")
      .optional()
      .default(""),
    productName: z
      .string()
      .trim()
      .min(2, "Nama produk atau layanan minimal 2 karakter.")
      .max(80, "Nama produk atau layanan maksimal 80 karakter."),
    category: z.enum(TESTIMONIAL_CATEGORY_VALUES).default("produk"),
    channel: z.enum(TESTIMONIAL_CHANNEL_VALUES).default("whatsapp"),
    rating: z.number().int().min(1).max(5).default(5),
    quote: z
      .string()
      .trim()
      .max(280, "Catatan atau kutipan maksimal 280 karakter.")
      .optional()
      .default(""),
    imageUrl: z
      .string()
      .trim()
      .refine((value) => isSafeTestimonialImageUrl(value), {
        message: "Unggah gambar bukti testimoni yang valid terlebih dahulu.",
      }),
    proofDate: z
      .string()
      .trim()
      .refine((v) => v === "" || ISO_DATE_RE.test(v), {
        message: "Format tanggal bukti harus YYYY-MM-DD.",
      })
      .optional()
      .default(""),
    isFeatured: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(9999).optional(),
  })
  .strict();

export type TestimonialProofInput = z.infer<typeof testimonialProofInputSchema>;

export type TestimonialProofRecord = {
  id: string;
  customer_name: string;
  customer_role: string;
  product_name: string;
  category: TestimonialCategory;
  channel: TestimonialChannel;
  rating: number;
  quote: string;
  image_url: string;
  proof_date: string;
  is_featured: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type PublicTestimonialProof = {
  id: string;
  customerName: string;
  customerRole: string;
  productName: string;
  category: TestimonialCategory;
  channel: TestimonialChannel;
  rating: number;
  quote: string;
  imageUrl: string;
  proofDate: string;
  isFeatured: boolean;
};

export function sortTestimonialProofs(
  items: ReadonlyArray<TestimonialProofRecord>,
): TestimonialProofRecord[] {
  return [...items].sort((a, b) => {
    if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return b.created_at.localeCompare(a.created_at);
  });
}

function asCategory(value: unknown): TestimonialCategory {
  return typeof value === "string" &&
    (TESTIMONIAL_CATEGORY_VALUES as readonly string[]).includes(value)
    ? (value as TestimonialCategory)
    : "produk";
}

function asChannel(value: unknown): TestimonialChannel {
  return typeof value === "string" &&
    (TESTIMONIAL_CHANNEL_VALUES as readonly string[]).includes(value)
    ? (value as TestimonialChannel)
    : "whatsapp";
}

/** Menormalkan JSON mentah dari `system_settings` secara defensif. */
export function normalizeStoredTestimonialProofs(raw: unknown): TestimonialProofRecord[] {
  if (!Array.isArray(raw)) return [];
  const normalized: TestimonialProofRecord[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "string" && row.id.trim().length >= 8 ? row.id.trim() : "";
    if (!id || seen.has(id)) continue;
    const customerName = typeof row.customer_name === "string" ? row.customer_name.trim() : "";
    const productName = typeof row.product_name === "string" ? row.product_name.trim() : "";
    const imageUrl = typeof row.image_url === "string" ? row.image_url.trim() : "";
    if (!customerName || !productName || !isSafeTestimonialImageUrl(imageUrl)) continue;

    seen.add(id);
    const ratingNum = Number(row.rating);
    const rating = Number.isFinite(ratingNum) ? Math.min(5, Math.max(1, Math.round(ratingNum))) : 5;
    const sortNum = Number(row.sort_order);
    const sortOrder =
      Number.isFinite(sortNum) && sortNum >= 0 ? Math.min(9999, Math.round(sortNum)) : i;
    const proofDate =
      typeof row.proof_date === "string" && ISO_DATE_RE.test(row.proof_date.trim())
        ? row.proof_date.trim()
        : "";
    const nowIso = new Date().toISOString();

    normalized.push({
      id,
      customer_name: customerName.slice(0, 60),
      customer_role:
        typeof row.customer_role === "string" ? row.customer_role.trim().slice(0, 60) : "",
      product_name: productName.slice(0, 80),
      category: asCategory(row.category),
      channel: asChannel(row.channel),
      rating,
      quote: typeof row.quote === "string" ? row.quote.trim().slice(0, 280) : "",
      image_url: imageUrl,
      proof_date: proofDate,
      is_featured: Boolean(row.is_featured),
      is_active: row.is_active !== false,
      sort_order: sortOrder,
      created_at:
        typeof row.created_at === "string" && row.created_at ? row.created_at : nowIso,
      updated_at:
        typeof row.updated_at === "string" && row.updated_at ? row.updated_at : nowIso,
    });
  }

  return sortTestimonialProofs(normalized).slice(0, MAX_TESTIMONIAL_PROOFS);
}

/** Proyeksi publik ketat: hanya field aman yang dibutuhkan halaman Home. */
export function toPublicTestimonialProof(row: TestimonialProofRecord): PublicTestimonialProof {
  return {
    id: row.id,
    customerName: row.customer_name,
    customerRole: row.customer_role,
    productName: row.product_name,
    category: row.category,
    channel: row.channel,
    rating: row.rating,
    quote: row.quote,
    imageUrl: row.image_url,
    proofDate: row.proof_date,
    isFeatured: row.is_featured,
  };
}

export function formatProofDateId(isoDate: string): string {
  if (!isoDate) return "";
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
