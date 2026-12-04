/**
 * Konstanta, tipe DTO, dan helper isomorfik (aman untuk SSR & browser)
 * milik seluruh modul Studio Promosi Ebrystore (P1 + P2 + P3).
 */

export type PromoPillar = "edukasi" | "demo" | "testimoni" | "balik_layar" | "promo" | "hiburan";
export type PromoTargetFormat = "reels" | "shorts" | "carousel" | "story" | "teras";
export type PromoIdeaStatus = "mentah" | "disetujui" | "produksi" | "terbit" | "arsip";
export type PromoTrendPlatform = "tiktok" | "instagram" | "youtube" | "threads" | "teras" | "facebook";
export type PromoTrendLifecycle = "baru" | "naik" | "puncak" | "menurun" | "kedaluwarsa";
export type PromoAssetKind = "video" | "image" | "audio";
export type PromoAssetOrientation = "vertical" | "square" | "portrait" | "landscape" | "audio";
export type PromoLicenseStatus = "cleared" | "needs_review" | "restricted";
export type PromoChannel =
  | "teras"
  | "facebook_page"
  | "instagram"
  | "youtube"
  | "tiktok"
  | "threads"
  | "x";
export type PromoScriptStatus = "draft" | "review" | "approved" | "archived";
export type PromoPostStatus =
  | "draft"
  | "review"
  | "approved"
  | "scheduled"
  | "published"
  | "paused"
  | "archived";
export type PromoTargetStatus =
  | "draft"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "cancelled";
export type PromoRenderStatus = "queued" | "rendering" | "completed" | "failed" | "cancelled";
export type PromoMomentCategory = "nasional" | "belanja" | "akademik" | "musiman" | "internal";
export type PromoCommentTag = "pertanyaan" | "keluhan" | "minat_beli" | "spam" | "sebutan";
export type PromoCommentStatus =
  | "baru"
  | "ditugaskan"
  | "dibalas"
  | "selesai"
  | "disembunyikan"
  | "eskalasi_cs";

export const PROMO_PILLAR_LABELS: Record<PromoPillar, string> = {
  edukasi: "Edukasi",
  demo: "Demo Produk",
  testimoni: "Testimoni",
  balik_layar: "Di Balik Layar",
  promo: "Promo & Diskon",
  hiburan: "Hiburan / Relatable",
};

export const PROMO_FORMAT_LABELS: Record<PromoTargetFormat, string> = {
  reels: "Reels (9:16)",
  shorts: "YouTube Shorts",
  carousel: "Carousel (4:5)",
  story: "Story (9:16)",
  teras: "Reels / Utas Teras",
};

export const PROMO_IDEA_STATUS_LABELS: Record<PromoIdeaStatus, string> = {
  mentah: "Mentah",
  disetujui: "Disetujui",
  produksi: "Produksi",
  terbit: "Terbit",
  arsip: "Arsip",
};

export const PROMO_TREND_PLATFORM_LABELS: Record<PromoTrendPlatform, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube Shorts",
  threads: "Threads",
  teras: "Teras",
  facebook: "Facebook",
};

export const PROMO_CHANNEL_LABELS: Record<PromoChannel, string> = {
  teras: "Teras Ebrystore",
  facebook_page: "Facebook Page",
  instagram: "Instagram Reels",
  youtube: "YouTube Shorts",
  tiktok: "TikTok",
  threads: "Threads",
  x: "X",
};

export const PROMO_CHANNEL_CAPTION_LIMITS: Record<PromoChannel, number> = {
  teras: 500,
  facebook_page: 2200,
  instagram: 2200,
  youtube: 100,
  tiktok: 2200,
  threads: 500,
  x: 280,
};

export const PROMO_CHANNEL_SPEC_RULES: Record<
  PromoChannel,
  { maxDurationSec: number; maxSizeMb: number; ratios: string[]; notes: string }
> = {
  teras: {
    maxDurationSec: 90,
    maxSizeMb: 30,
    ratios: ["9:16", "4:5", "1:1"],
    notes: "Pipeline Reels internal Ebrystore, otomatis penuh, maks 30 MB.",
  },
  facebook_page: {
    maxDurationSec: 90,
    maxSizeMb: 100,
    ratios: ["9:16"],
    notes: "Khusus Facebook Page Reels (3-90 dtk, ~30 Reels/24 jam).",
  },
  instagram: {
    maxDurationSec: 90,
    maxSizeMb: 100,
    ratios: ["9:16", "4:5"],
    notes: "Akun Business/Creator terhubung Facebook Page, 100 posting API/24 jam.",
  },
  youtube: {
    maxDurationSec: 60,
    maxSizeMb: 100,
    ratios: ["9:16"],
    notes: "YouTube Shorts vertikal <= 60 dtk, judul maks 100 karakter.",
  },
  tiktok: {
    maxDurationSec: 180,
    maxSizeMb: 100,
    ratios: ["9:16"],
    notes: "Upload to Inbox sebelum audit; Direct Post setelah audit (~15/hari).",
  },
  threads: {
    maxDurationSec: 90,
    maxSizeMb: 50,
    ratios: ["9:16", "4:5", "1:1"],
    notes: "250 posting API/24 jam, teks maks 500 karakter.",
  },
  x: {
    maxDurationSec: 140,
    maxSizeMb: 50,
    ratios: ["9:16", "16:9", "1:1"],
    notes: "Opsional berbayar per posting (~$0.20 untuk posting bertautan).",
  },
};

export const PROMO_TREND_LIFECYCLE_LABELS: Record<PromoTrendLifecycle, string> = {
  baru: "Baru",
  naik: "Sedang Naik",
  puncak: "Puncak",
  menurun: "Menurun",
  kedaluwarsa: "Kedaluwarsa",
};

export const PROMO_MOMENT_CATEGORY_LABELS: Record<PromoMomentCategory, string> = {
  nasional: "Hari Besar / Nasional",
  belanja: "Promo Belanja",
  akademik: "Kalender Akademik",
  musiman: "Musiman",
  internal: "Agenda Ebrystore",
};

export const PROMO_COMMENT_TAG_LABELS: Record<PromoCommentTag, string> = {
  pertanyaan: "Pertanyaan",
  keluhan: "Keluhan",
  minat_beli: "Minat Beli",
  spam: "Spam",
  sebutan: "Sebutan Merek",
};

export const PROMO_COMMENT_STATUS_LABELS: Record<PromoCommentStatus, string> = {
  baru: "Baru",
  ditugaskan: "Ditugaskan",
  dibalas: "Dibalas",
  selesai: "Selesai",
  disembunyikan: "Disembunyikan",
  eskalasi_cs: "Eskalasi CS",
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
  forbidden_terms: ["dijamin lulus", "jamin nilai A", "100% pasti lulus", "kerjakan tugasmu"],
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

export const PROMO_GLOSSARY_TERMS = [
  { term: "Teras", meaning: "Ruang linimasa sosial-commerce internal Ebrystore (pengganti sebutan feed umum)." },
  { term: "Reels", meaning: "Format video pendek vertikal 9:16 di Teras dan media sosial (jangan gunakan 'Klip')." },
  { term: "Etalase", meaning: "Rak produk dan jasa digital yang tertaut pada profil kreator dan kiriman." },
  { term: "Saldo Ebrystore", meaning: "Dompet internal pengguna untuk checkout cepat dan top up terverifikasi." },
  { term: "Bantuan Tugas", meaning: "Layanan bimbingan, formatting, review tulisan, dan referensi belajar (bukan joki curang)." },
];

export const PROMO_VISUAL_BANS = [
  "Gradien ungu/magenta neon bertuliskan 'AI Magic'",
  "Ikon kilau bintang atau efek glow bayangan berat",
  "Teks terlalu kecil (< 36px pada kanvas 1080x1920) atau tertimpa UI tombol kanan TikTok/Reels",
  "Harga diketik manual yang berbeda dari katalog database Ebrystore",
];

export const PROMO_OFFICIAL_HANDLES = [
  { platform: "Teras", handle: "@admin_ebrystore", bio: "Produk digital, template siap pakai, dan bimbingan rapi. Checkout cepat pakai Saldo Ebrystore." },
  { platform: "Instagram", handle: "@ebrystore.id", bio: "Template produktivitas, akun digital terverifikasi & review tulisan. Tautan katalog di bawah." },
  { platform: "YouTube Shorts", handle: "@EbrystoreOfficial", bio: "Demo cepat produk digital, tips kerja rapi, dan info promo Ebrystore setiap minggu." },
  { platform: "TikTok", handle: "@ebrystore.official", bio: "Hemat jam kerja & kuliah dengan produk digital pilihan. Cek katalog resmi di tautan bio." },
];

export const PROMO_TEMPLATE_CATALOG_FALLBACK = [
  {
    slug: "kinetic-typography-9x16",
    name: "Kinetic Typography 9:16",
    category: "kinetic_typography",
    aspect_ratio: "9:16",
    default_duration_sec: 18,
    summary: "Teks bergerak tegas per kata untuk hook cepat, promo harga, dan 3 poin manfaat.",
  },
  {
    slug: "mockup-25d-product",
    name: "Mockup Produk 2.5D",
    category: "mockup_25d",
    aspect_ratio: "9:16",
    default_duration_sec: 22,
    summary: "Bingkai layar HP/laptop 2.5D menampilkan tangkapan layar produk digital nyata.",
  },
  {
    slug: "promo-price-countdown",
    name: "Harga & Hitung Mundur Promo",
    category: "promo_countdown",
    aspect_ratio: "9:16",
    default_duration_sec: 15,
    summary: "Kartu harga katalog otomatis {harga} vs {diskon} dengan hitung mundur batas promo.",
  },
  {
    slug: "social-proof-testimonial",
    name: "Testimoni Pembeli Bergerak",
    category: "testimonial",
    aspect_ratio: "9:16",
    default_duration_sec: 16,
    summary: "Kutipan ulasan bintang 5 anonim dari database lengkap rating dan CTA katalog.",
  },
  {
    slug: "before-after-9x16",
    name: "Before vs After Split",
    category: "before_after",
    aspect_ratio: "9:16",
    default_duration_sec: 18,
    summary: "Perbandingan layar atas-bawah sebelum dan sesudah pakai template atau formatting.",
  },
  {
    slug: "tutorial-3-steps",
    name: "Tutorial 3 Langkah Cepat",
    category: "tutorial_steps",
    aspect_ratio: "9:16",
    default_duration_sec: 24,
    summary: "Alur langkah 1-2-3 bernomor jelas untuk demo fitur atau cara checkout.",
  },
  {
    slug: "listicle-5-reasons",
    name: "Listicle 5 Alasan",
    category: "listicle",
    aspect_ratio: "9:16",
    default_duration_sec: 25,
    summary: "Daftar cepat 5 poin manfaat produk dengan tempo pergantian tiap 4 detik.",
  },
  {
    slug: "meme-top-bottom",
    name: "Meme Teks Atas & Bawah",
    category: "meme",
    aspect_ratio: "9:16",
    default_duration_sec: 12,
    summary: "Format organik relatable untuk jangkauan TikTok dan Reels dengan audio CML.",
  },
  {
    slug: "pov-story-9x16",
    name: "POV Cerita Singkat",
    category: "pov",
    aspect_ratio: "9:16",
    default_duration_sec: 16,
    summary: "Sudut pandang orang pertama (mahasiswa/freelancer) menuju solusi Ebrystore.",
  },
  {
    slug: "mixed-media-textured",
    name: "Mixed Media Bertekstur",
    category: "mixed_media",
    aspect_ratio: "9:16",
    default_duration_sec: 20,
    summary: "Gaya kolase kertas editorial yang membedakan brand dari video AI generik.",
  },
  {
    slug: "carousel-4x5-slides",
    name: "Carousel Edukasi 4:5 (1080x1350)",
    category: "carousel",
    aspect_ratio: "4:5",
    default_duration_sec: 15,
    summary: "Slide 1080x1350 untuk Instagram, Threads, dan Teras dengan ritme baca rapi.",
  },
  {
    slug: "story-safe-9x16",
    name: "Story Promo Safe Area (1080x1920)",
    category: "story",
    aspect_ratio: "9:16",
    default_duration_sec: 10,
    summary: "Format cepat 10 detik khusus IG/FB Story dengan zona stiker tautan aman.",
  },
] as const;

/** Hitung rasio kontras WCAG 2.1 antara dua warna hex (#RRGGBB). */
export function computeWcagContrastRatio(hexA: string, hexB: string): number {
  const toLum = (hex: string) => {
    const clean = hex.replace("#", "").trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
    const channels = [0, 2, 4].map((idx) => {
      const c = parseInt(clean.slice(idx, idx + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const l1 = toLum(hexA);
  const l2 = toLum(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

/** Deteksi klaim terlarang (jasa akademik / janji 100% / kata terlarang brand kit). */
export function detectProhibitedPromoClaims(
  text: string,
  extraForbiddenTerms: string[] = [],
): string[] {
  const lowered = text.toLowerCase();
  const hits = new Set<string>();

  const builtinPatterns: Array<{ label: string; regex: RegExp }> = [
    { label: "janji lulus (dijamin/pasti lulus)", regex: /\b(dijamin|pasti|garansi)\s+lulus\b/i },
    { label: "janji nilai (jamin nilai A/100)", regex: /\b(jamin|dijamin|pasti)\s+(dapat\s+)?nilai\s*(a|100|sempurna)\b/i },
    { label: "klaim absolut 100%", regex: /\b100%\s*(pasti|jamin|lulus|ampuh|berhasil)\b/i },
    { label: "frasa joki curang (kerjakan tugasmu/joki ujian)", regex: /\b(kerjakan\s+tugasmu|joki\s+(ujian|skripsi|tugas)|terima\s+beres\s+ujian)\b/i },
  ];

  for (const rule of builtinPatterns) {
    if (rule.regex.test(text)) hits.add(rule.label);
  }
  for (const term of extraForbiddenTerms) {
    const clean = term.trim().toLowerCase();
    if (clean.length >= 3 && lowered.includes(clean)) {
      hits.add(`kata dilarang: "${term.trim()}"`);
    }
  }
  return Array.from(hits);
}

/** Estimasi durasi baca bahasa Indonesia (~2.4 kata/detik untuk video pendek). */
export function estimateReadingSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  return Math.max(3, Math.ceil(words / 2.4));
}

/** Skor keterbacaan sederhana 0-100 untuk caption pendek (kalimat singkat & bebas spam). */
export function computeCaptionReadability(text: string): { score: number; note: string } {
  const trimmed = text.trim();
  if (!trimmed) return { score: 0, note: "Belum ada teks caption." };
  const words = trimmed.split(/\s+/).filter(Boolean);
  const sentences = trimmed.split(/[.!?\n]+/).filter((s) => s.trim().length > 0);
  const avgWords = sentences.length > 0 ? words.length / sentences.length : words.length;
  const hashtags = (trimmed.match(/#[a-z0-9_]+/gi) ?? []).length;

  let score = 92;
  if (avgWords > 18) score -= 18;
  else if (avgWords > 13) score -= 8;
  if (hashtags > 6) score -= 20;
  if (trimmed.length > 420) score -= 8;
  score = Math.max(25, Math.min(100, Math.round(score)));

  const note =
    hashtags > 6
      ? "Terlalu banyak hashtag; pertahankan 3-5 hashtag relevan."
      : avgWords > 18
        ? "Kalimat agak panjang; pecah agar nyaman dibaca di layar HP."
        : "Ringkas, mudah dipindai di layar HP.";
  return { score, note };
}

/** Format waktu eksplisit dalam WIB (Asia/Jakarta). */
export function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d)} WIB`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRupiah(amount: number): string {
  return `Rp ${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;
}
