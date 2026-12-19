import {
  Activity,
  BarChart3,
  Calendar,
  CalendarClock,
  CheckSquare,
  Clapperboard,
  Cpu,
  FilePenLine,
  FileSpreadsheet,
  Film,
  Flame,
  FolderOpen,
  Inbox,
  Layers,
  Lightbulb,
  Link2,
  Megaphone,
  Music,
  Palette,
  Radar,
  Send,
  Settings,
  Users,
} from "@/components/icons/lucide-compat";

export type PromoBadgeKey =
  | "pendingApprovals"
  | "failedTargets"
  | "expiringAccounts"
  | "unreadComments"
  | "assetsNeedLicenseReview";

export type PromoNavItem = {
  to: string;
  label: string;
  description: string;
  icon: typeof Radar;
  exact?: boolean;
  badgeKey?: PromoBadgeKey;
  keywords?: string[];
};

export type PromoNavGroup = {
  label: string;
  items: PromoNavItem[];
};

/**
 * 8 grup navigasi terstruktur Studio Promosi pada shell `/see`.
 * Seluruh 23 menu aktif penuh untuk produksi & distribusi konten (P1 + P2 + P3).
 * Pemantauan keamanan OWASP dipisahkan ke Dashboard Security Monitoring tersendiri.
 */
export const PROMO_STUDIO_NAV_GROUPS: PromoNavGroup[] = [
  {
    label: "Ringkasan",
    items: [
      {
        to: "/see/studio",
        label: "Pusat Kendali",
        description: "Status harian, target konsistensi mingguan, streak kanal, dan 7 slot tayang.",
        icon: Radar,
        exact: true,
        keywords: ["ringkasan", "hari ini", "streak", "target"],
      },
    ],
  },
  {
    label: "Riset",
    items: [
      {
        to: "/see/studio/tren",
        label: "Radar Tren",
        description: "Tangkap tren video pendek, impor hashtag, voting tim, dan ubah jadi ide.",
        icon: Flame,
        keywords: ["tren", "viral", "hashtag", "tiktok", "reels"],
      },
      {
        to: "/see/studio/momen",
        label: "Kalender Momen",
        description: "Momen belanja Indonesia, Ramadan, Harbolnas, gajian, dan kalender akademik.",
        icon: CalendarClock,
        keywords: ["harbolnas", "ramadan", "uts", "uas", "skripsi", "gajian"],
      },
      {
        to: "/see/studio/ide",
        label: "Bank Ide",
        description: "Kanban ide, matriks dampak x usaha, generator katalog, dan variasi hook.",
        icon: Lightbulb,
        keywords: ["ide", "kanban", "hook", "katalog", "ulasan"],
      },
    ],
  },
  {
    label: "Produksi",
    items: [
      {
        to: "/see/studio/naskah",
        label: "Naskah & Caption",
        description: "Editor naskah per scene, durasi baca, caption multi-kanal, dan pemeriksa klaim.",
        icon: FilePenLine,
        keywords: ["naskah", "script", "caption", "storyboard", "hashtag"],
      },
      {
        to: "/see/studio/template",
        label: "Template Animasi",
        description: "12 template animasi tren dengan pratinjau 9:16 langsung & overlay safe area.",
        icon: Layers,
        keywords: ["animasi", "kinetic", "mockup", "carousel", "story", "meme"],
      },
      {
        to: "/see/studio/editor",
        label: "Editor Video",
        description: "Trim klip, rasio 9:16/4:5/1:1, subtitle karaoke, audio ducking, dan cek spesifikasi.",
        icon: Clapperboard,
        keywords: ["editor", "trim", "subtitle", "karaoke", "watermark"],
      },
      {
        to: "/see/studio/render",
        label: "Antrean Render",
        description: "Antrean job render video, prioritas, estimasi durasi/biaya, dan riwayat versi.",
        icon: Cpu,
        keywords: ["render", "antrean", "mp4", "batch"],
      },
    ],
  },
  {
    label: "Aset",
    items: [
      {
        to: "/see/studio/aset",
        label: "Pustaka Media",
        description: "Storage media privat, koleksi kampanye, lisensi wajib, dan deteksi duplikat.",
        icon: FolderOpen,
        badgeKey: "assetsNeedLicenseReview",
        keywords: ["aset", "media", "video", "gambar", "koleksi"],
      },
      {
        to: "/see/studio/stok",
        label: "Stok Video",
        description: "Pencarian footage Pexels & Pixabay bebas royalti dan impor lokal ber-atribusi.",
        icon: Film,
        keywords: ["stok", "pexels", "pixabay", "footage", "b-roll"],
      },
      {
        to: "/see/studio/audio",
        label: "Audio & Musik",
        description: "Pustaka audio berlisensi komersial, ID TikTok CML, rekam voice-over, dan -14 LUFS.",
        icon: Music,
        keywords: ["audio", "musik", "cml", "voice over", "sfx", "bpm"],
      },
      {
        to: "/see/studio/brand",
        label: "Brand Kit",
        description: "Logo, palet kontras WCAG, font, tone, glosarium, safe area, dan multi-brand.",
        icon: Palette,
        keywords: ["brand", "logo", "warna", "font", "disclaimer", "bio"],
      },
    ],
  },
  {
    label: "Distribusi",
    items: [
      {
        to: "/see/studio/kalender",
        label: "Kalender Konten",
        description: "Jadwal bulan/minggu/agenda WIB, pindah tanggal, grid IG, dan slot evergreen.",
        icon: Calendar,
        keywords: ["kalender", "jadwal", "wib", "slot", "evergreen", "ical"],
      },
      {
        to: "/see/studio/posting/baru",
        label: "Buat Posting",
        description: "Composer multi-kanal dengan publikasi langsung ke Teras & paket siap unggah.",
        icon: Send,
        keywords: ["posting", "publish", "composer", "teras", "shorts", "reels"],
      },
      {
        to: "/see/studio/publikasi",
        label: "Riwayat Publikasi",
        description: "Status terbit per kanal, permalink, retry, dan unduh paket posting manual.",
        icon: Activity,
        badgeKey: "failedTargets",
        keywords: ["riwayat", "publikasi", "gagal", "retry", "permalink"],
      },
      {
        to: "/see/studio/akun",
        label: "Akun Terhubung",
        description: "Status koneksi kanal resmi, prasyarat App Review, mode uji, dan kuota harian.",
        icon: Link2,
        badgeKey: "expiringAccounts",
        keywords: ["akun", "oauth", "instagram", "youtube", "tiktok", "facebook"],
      },
    ],
  },
  {
    label: "Hasil",
    items: [
      {
        to: "/see/studio/analitik",
        label: "Analitik Konten",
        description: "Performa konten, tayangan, klik UTM, order teratribusi, dan perbandingan format.",
        icon: BarChart3,
        keywords: ["analitik", "performa", "tayangan", "utm", "order"],
      },
      {
        to: "/see/kampanye",
        label: "Kampanye & Konversi",
        description: "Kampanye UTM, tautan pendek, kode voucher, dan atribusi pendapatan.",
        icon: Megaphone,
        keywords: ["kampanye", "utm", "konversi", "voucher", "roi"],
      },
      {
        to: "/see/studio/laporan",
        label: "Laporan",
        description: "Ringkasan mingguan/bulanan, ROI biaya konten, tautan pendek UTM, dan ekspor CSV/PDF.",
        icon: FileSpreadsheet,
        keywords: ["laporan", "csv", "pdf", "mingguan", "bulanan", "shortlink"],
      },
    ],
  },
  {
    label: "Interaksi",
    items: [
      {
        to: "/see/studio/inbox",
        label: "Inbox Komentar",
        description: "Komentar terpadu lintas kanal, tag minat beli, draf balasan, dan eskalasi keluhan.",
        icon: Inbox,
        badgeKey: "unreadComments",
        keywords: ["inbox", "komentar", "balas", "keluhan", "minat beli"],
      },
    ],
  },
  {
    label: "Kelola",
    items: [
      {
        to: "/see/studio/persetujuan",
        label: "Persetujuan",
        description: "Antrean review naskah & posting, checklist pra-publish, dan permintaan revisi.",
        icon: CheckSquare,
        badgeKey: "pendingApprovals",
        keywords: ["persetujuan", "approval", "review", "checklist"],
      },
      {
        to: "/see/studio/tim",
        label: "Tim & Peran",
        description: "Matriks peran tim konten, beban kerja mingguan, SOP, dan panduan ringkas.",
        icon: Users,
        keywords: ["tim", "peran", "sop", "kebijakan", "beban kerja"],
      },
      {
        to: "/see/studio/pengaturan",
        label: "Pengaturan",
        description: "Default WIB, batas anggaran AI, retensi media, kill-switch publikasi, dan ekspor data.",
        icon: Settings,
        keywords: ["pengaturan", "budget", "kill-switch", "retensi", "ekspor"],
      },
    ],
  },
];

export const ALL_PROMO_NAV_ITEMS: PromoNavItem[] = PROMO_STUDIO_NAV_GROUPS.flatMap((g) => g.items);
