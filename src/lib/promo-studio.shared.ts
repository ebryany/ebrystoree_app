/**
 * Fondasi shared Studio Promosi Ebrystore (isomorphic client/server).
 * Berisi tipe, konstanta, validator non-rahasia, dan kalkulator kontras WCAG AA/AAA.
 */

export type PromoPillar = "edukasi" | "demo" | "testimoni" | "balik_layar" | "promo" | "hiburan";
export type PromoTargetFormat = "reels" | "shorts" | "carousel" | "story" | "teras";
export type PromoIdeaStatus = "mentah" | "disetujui" | "produksi" | "terbit" | "arsip";
export type PromoTrendPlatform = "tiktok" | "instagram" | "youtube" | "threads" | "teras" | "facebook";
export type PromoTrendLifecycle = "baru" | "naik" | "puncak" | "menurun" | "kedaluwarsa";
export type PromoAssetKind = "video" | "image" | "audio";
export type PromoAssetOrientation = "vertical" | "square" | "portrait" | "landscape" | "audio";
export type PromoLicenseStatus = "cleared" | "needs_review" | "restricted";

export const PROMO_PILLAR_LABELS: Record<PromoPillar, string> = {
  edukasi: "Edukasi",
  demo: "Demo produk",
  testimoni: "Testimoni",
  balik_layar: "Di balik layar",
  promo: "Promo",
  hiburan: "Hiburan",
};

export const PROMO_FORMAT_LABELS: Record<PromoTargetFormat, string> = {
  reels: "Reels (9:16)",
  shorts: "YouTube Shorts",
  carousel: "Carousel (4:5)",
  story: "Story (9:16)",
  teras: "Reels Teras",
};

export const PROMO_IDEA_STATUS_LABELS: Record<PromoIdeaStatus, string> = {
  mentah: "Mentah",
  disetujui: "Disetujui",
  produksi: "Produksi",
  terbit: "Terbit",
  arsip: "Arsip",
};

export const PROMO_TREND_LIFECYCLE_LABELS: Record<PromoTrendLifecycle, string> = {
  baru: "Baru",
  naik: "Naik",
  puncak: "Puncak",
  menurun: "Menurun",
  kedaluwarsa: "Kedaluwarsa",
};

export const PROMO_TREND_PLATFORM_LABELS: Record<PromoTrendPlatform, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube Shorts",
  threads: "Threads",
  teras: "Teras",
  facebook: "Facebook Page",
};

export const PROMO_BRAND_KIT_DEFAULTS = {
  slug: "ebrystore",
  brand_name: "Ebrystore",
  logo_light_url: null as string | null,
  logo_dark_url: null as string | null,
  logo_monogram_url: null as string | null,
  primary_hex: "#0F5C5C",
  accent_hex: "#14B8A6",
  surface_light_hex: "#FFFFFF",
  surface_dark_hex: "#0A0A0A",
  ink_light_hex: "#111827",
  ink_dark_hex: "#F9FAFB",
  font_display: "Sora",
  font_body: "Plus Jakarta Sans",
  min_caption_px: 36,
  tone_of_voice: "Jelas, langsung ke manfaat produk, tanpa janji berlebihan.",
  required_terms: ["Ebrystore", "Teras", "Saldo Ebrystore"],
  forbidden_terms: [
    "dijamin lulus",
    "jamin nilai A",
    "100% pasti lulus",
    "kerjakan tugasmu",
  ],
  cta_templates: [
    "Cek detail produknya lewat tautan di bio.",
    "Tanya langsung lewat Chat Toko di Ebrystore.",
    "Checkout cepat pakai Saldo Ebrystore atau QRIS.",
  ],
  academic_disclaimer:
    "Layanan pendampingan akademik berfokus pada bimbingan, formatting, review tulisan, dan referensi belajar.",
  version: 1,
};

export type PromoBrandKitDTO = typeof PROMO_BRAND_KIT_DEFAULTS & {
  id?: string;
  updated_at?: string;
};

/** Hitung rasio kontras WCAG 2.1 antara dua warna hex `#RRGGBB`. */
export function computeWcagContrastRatio(hexA: string, hexB: string): number {
  const parse = (hex: string): [number, number, number] | null => {
    const clean = hex.trim().replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return [
      Number.parseInt(clean.slice(0, 2), 16) / 255,
      Number.parseInt(clean.slice(2, 4), 16) / 255,
      Number.parseInt(clean.slice(4, 6), 16) / 255,
    ];
  };
  const lum = (rgb: [number, number, number]) => {
    const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = parse(hexA);
  const b = parse(hexB);
  if (!a || !b) return 1;
  const la = lum(a);
  const lb = lum(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

/**
 * Daftar pola klaim terlarang untuk kepatuhan iklan & jasa akademik.
 * Dijalankan di server (wajib) dan di klien (umpan balik instan).
 */
export const DEFAULT_PROHIBITED_CLAIM_PATTERNS: readonly RegExp[] = [
  /\bdijamin\s+lulus\b/i,
  /\bjamin(an)?\s+(nilai\s*a|lulus|100%)\b/i,
  /\b100%\s*(pasti\s*)?(lulus|berhasil|aman)\b/i,
  /\bkerjakan\s+tugas(mu|ku|nya)?\b/i,
  /\bjoki\s+(skripsi|tugas|ujian)\s+(langsung\s+beres|terima\s+beres)\b/i,
];

export function detectProhibitedPromoClaims(
  text: string,
  extraForbiddenTerms: string[] = [],
): string[] {
  const hits: string[] = [];
  const normalized = text.trim();
  if (!normalized) return hits;

  for (const rx of DEFAULT_PROHIBITED_CLAIM_PATTERNS) {
    const m = normalized.match(rx);
    if (m?.[0]) hits.push(m[0]);
  }
  const lower = normalized.toLowerCase();
  for (const term of extraForbiddenTerms) {
    const clean = term.trim().toLowerCase();
    if (clean.length >= 3 && lower.includes(clean)) {
      if (!hits.some((h) => h.toLowerCase() === clean)) {
        hits.push(term.trim());
      }
    }
  }
  return hits;
}

/** Format ukuran berkas ringkas (KB / MB). */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
