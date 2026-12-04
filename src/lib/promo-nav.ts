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
  ShieldCheck,
  Users,
} from "lucide-react";

export type PromoNavItem = {
  to: string;
  label: string;
  description: string;
  icon: typeof Radar;
  exact?: boolean;
  available: boolean;
  phase?: "P1-1" | "P1-2" | "P1-3" | "P2";
  badgeKey?: "failedTargets" | "expiringAccounts" | "assetsNeedLicenseReview";
};

export type PromoNavGroup = {
  label: string;
  items: PromoNavItem[];
};

/**
 * 8 grup navigasi Studio Promosi pada shell `/see` (sesuai Bagian 5.1 laporan).
 * Modul P1-1 aktif penuh; modul P1-2, P1-3, dan P2 ditandai jelas tanpa link 404.
 */
export const PROMO_STUDIO_NAV_GROUPS: PromoNavGroup[] = [
  {
    label: "Ringkasan",
    items: [
      {
        to: "/see/studio",
        label: "Pusat Kendali",
        description: "Status harian, antrean tindakan, kesiapan OWASP, dan katalog siap promosi.",
        icon: Radar,
        exact: true,
        available: true,
        phase: "P1-1",
      },
    ],
  },
  {
    label: "Riset",
    items: [
      {
        to: "/see/studio/tren",
        label: "Radar Tren",
        description: "Tangkap tren video pendek tervalidasi HTTPS dan ubah menjadi ide konten.",
        icon: Flame,
        available: true,
        phase: "P1-1",
      },
      {
        to: "/see/studio/momen",
        label: "Kalender Momen",
        description: "Momen promosi Indonesia, Harbolnas, Ramadan, dan kalender akademik.",
        icon: CalendarClock,
        available: false,
        phase: "P2",
      },
      {
        to: "/see/studio/ide",
        label: "Bank Ide",
        description: "Ide berbasis produk katalog & ulasan anonim dengan filter klaim akademik.",
        icon: Lightbulb,
        available: true,
        phase: "P1-1",
      },
    ],
  },
  {
    label: "Produksi",
    items: [
      {
        to: "/see/studio/naskah",
        label: "Naskah & Caption",
        description: "Naskah per scene terkunci pasca-approval dan caption per platform.",
        icon: FilePenLine,
        available: false,
        phase: "P1-2",
      },
      {
        to: "/see/studio/template",
        label: "Template Animasi",
        description: "Template animasi React (kinetic typography, 2.5D mockup, promo, testimoni).",
        icon: Layers,
        available: false,
        phase: "P1-2",
      },
      {
        to: "/see/studio/editor",
        label: "Editor Video",
        description: "Trim klip, rasio 9:16, dan subtitle karaoke dengan validasi spesifikasi.",
        icon: Clapperboard,
        available: false,
        phase: "P1-2",
      },
      {
        to: "/see/studio/render",
        label: "Antrean Render",
        description: "Status job worker render terisolasi beserta durasi dan biaya.",
        icon: Cpu,
        available: false,
        phase: "P1-2",
      },
    ],
  },
  {
    label: "Aset",
    items: [
      {
        to: "/see/studio/aset",
        label: "Pustaka Media",
        description: "Storage privat ber-magic-bytes dengan pencatatan lisensi wajib.",
        icon: FolderOpen,
        available: true,
        phase: "P1-1",
        badgeKey: "assetsNeedLicenseReview",
      },
      {
        to: "/see/studio/stok",
        label: "Stok Video",
        description: "Pencarian Pexels & Pixabay server-side dengan SSRF guard dan cache 24 jam.",
        icon: Film,
        available: true,
        phase: "P1-1",
      },
      {
        to: "/see/studio/audio",
        label: "Audio & Musik",
        description: "Pustaka audio berlisensi komersial dan pelacak ID TikTok CML.",
        icon: Music,
        available: false,
        phase: "P1-2",
      },
      {
        to: "/see/studio/brand",
        label: "Brand Kit",
        description: "Logo, palet kontras WCAG, tipografi, tone, dan aturan klaim Ebrystore.",
        icon: Palette,
        available: true,
        phase: "P1-1",
      },
    ],
  },
  {
    label: "Distribusi",
    items: [
      {
        to: "/see/studio/kalender",
        label: "Kalender Konten",
        description: "Jadwal lintas kanal dalam WIB dengan slot posting berulang.",
        icon: Calendar,
        available: false,
        phase: "P1-3",
      },
      {
        to: "/see/studio/posting/baru",
        label: "Buat Posting",
        description: "Composer multi-kanal (Teras, YouTube Shorts, Facebook Page, IG Reels).",
        icon: Send,
        available: false,
        phase: "P1-3",
      },
      {
        to: "/see/studio/publikasi",
        label: "Riwayat Publikasi",
        description: "Status publikasi per kanal, permalink, kunci idempotensi, dan retry.",
        icon: Activity,
        available: false,
        phase: "P1-3",
        badgeKey: "failedTargets",
      },
      {
        to: "/see/studio/akun",
        label: "Akun Terhubung",
        description: "Koneksi OAuth resmi dengan token AES-256-GCM fail-closed.",
        icon: Link2,
        available: false,
        phase: "P1-3",
        badgeKey: "expiringAccounts",
      },
    ],
  },
  {
    label: "Hasil",
    items: [
      {
        to: "/see/studio/analitik",
        label: "Analitik Konten",
        description: "Tayangan, klik UTM, dan order teratribusi per konten promosi.",
        icon: BarChart3,
        available: false,
        phase: "P1-3",
      },
      {
        to: "/see/kampanye",
        label: "Kampanye & Konversi",
        description: "Tautan UTM siap pakai dan atribusi order per kampanye.",
        icon: Megaphone,
        available: true,
        phase: "P1-1",
      },
      {
        to: "/see/studio/laporan",
        label: "Laporan",
        description: "Ringkasan mingguan dan bulanan ekspor CSV aman anti-formula-injection.",
        icon: FileSpreadsheet,
        available: false,
        phase: "P2",
      },
    ],
  },
  {
    label: "Interaksi",
    items: [
      {
        to: "/see/studio/inbox",
        label: "Inbox Komentar",
        description: "Komentar terpadu dengan draf balasan tinjauan manusia dan tag minat beli.",
        icon: Inbox,
        available: false,
        phase: "P2",
      },
    ],
  },
  {
    label: "Kelola",
    items: [
      {
        to: "/see/studio/persetujuan",
        label: "Persetujuan",
        description: "Antrean review Separation of Duties sebelum konten dijadwalkan.",
        icon: CheckSquare,
        available: false,
        phase: "P1-2",
      },
      {
        to: "/see/studio/tim",
        label: "Tim & Peran",
        description: "Matriks izin promo.* dan kebijakan 2FA wajib penerbit.",
        icon: Users,
        available: false,
        phase: "P2",
      },
      {
        to: "/see/studio/pengaturan",
        label: "Pengaturan",
        description: "Batas biaya AI bulanan, zona waktu, retensi, dan kill-switch publikasi.",
        icon: Settings,
        available: false,
        phase: "P2",
      },
      {
        to: "/see/studio/status",
        label: "Audit & Status OWASP",
        description: "Kesiapan 6 lapisan keamanan OWASP, status migrasi, dan log audit promosi.",
        icon: ShieldCheck,
        available: true,
        phase: "P1-1",
      },
    ],
  },
];

export const ALL_PROMO_NAV_ITEMS: PromoNavItem[] = PROMO_STUDIO_NAV_GROUPS.flatMap((g) => g.items);
