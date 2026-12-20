import {
  Activity,
  BadgeCheck,
  Banknote,
  BarChart3,
  BellRing,
  BookOpen,
  Boxes,
  Briefcase,
  ClipboardList,
  CreditCard,
  Crosshair,
  FileClock,
  Globe,
  Hammer,
  KeyRound,
  LayoutDashboard,
  LineChart,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  Package,
  PackagePlus,
  PackageSearch,
  Radio,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Store,
  Timer,
  Undo2,
  Users,
  Wallet,
  Wrench,
  Zap,
} from "@/components/icons/lucide-compat";

import type { AdminBadges } from "@/lib/admin.functions";
import type { InternalPortalKind } from "@/lib/portal-domains";

export type AdminBadgeKey = keyof AdminBadges;

export type AdminNavItem = {
  to?: string;
  label: string;
  icon: typeof Package;
  permission: string;
  /** Jika diisi, semua permission ini wajib dimiliki (AND). */
  requiredPermissions?: string[];
  /** Jika diisi, cukup salah satu permission ini dimiliki (OR). */
  anyPermissions?: string[];
  exact?: boolean;
  /** false = modul belum tersedia, ditampilkan sebagai roadmap item nonaktif */
  available: boolean;
  /** true = hanya tampil dan hanya boleh dibuka oleh role super_admin */
  superAdminOnly?: boolean;
  /** Bila diarahkan ke subdomain portal terisolasi, gunakan handoff lintas subdomain */
  targetPortal?: InternalPortalKind;
  /** Kunci badge notifikasi/antrean real-time pada sidebar admin */
  badgeKey?: AdminBadgeKey;
  /** Kata kunci tambahan untuk pencarian Command Palette */
  keywords?: string[];
};

export function canAccessAdminNavItem(
  item: AdminNavItem,
  access: { isSuperAdmin: boolean; permissions: string[] },
): boolean {
  if (!item.available || !item.to) return false;
  if (item.superAdminOnly && !access.isSuperAdmin) return false;
  if (access.isSuperAdmin) return true;
  if (item.requiredPermissions && item.requiredPermissions.length > 0) {
    return item.requiredPermissions.every((p) => access.permissions.includes(p));
  }
  if (item.anyPermissions && item.anyPermissions.length > 0) {
    return item.anyPermissions.some((p) => access.permissions.includes(p));
  }
  return access.permissions.includes(item.permission);
}

export type AdminNavGroup = { label: string; items: AdminNavItem[] };

export const adminNav: AdminNavGroup[] = [
  {
    label: "Utama",
    items: [
      {
        to: "/admin",
        label: "Dashboard",
        icon: LayoutDashboard,
        permission: "admin.dashboard.view",
        exact: true,
        available: true,
        keywords: ["ringkasan", "overview", "home", "kpi"],
      },
      {
        to: "/admin/reports",
        label: "Laporan",
        icon: BarChart3,
        permission: "reports.view",
        available: true,
        keywords: ["statistik", "pendapatan", "omzet", "csv"],
      },
      {
        to: "/staff",
        label: "EbryOS Staff ERP",
        icon: Users,
        permission: "staff.portal.view",
        available: true,
        targetPortal: "staff",
        keywords: ["karyawan", "staff", "hris", "mekari", "payroll", "absensi", "ebryflow", "cs"],
      },
      {
        to: "/see/as/socialadmin",
        label: "Social Admin (Teras)",
        icon: Radio,
        permission: "super_admin.required",
        available: true,
        superAdminOnly: true,
        badgeKey: "socialReports",
        keywords: ["teras", "social", "moderasi", "klip", "kreator"],
      },
      {
        to: "/as/finance-os",
        label: "Owner Finance OS",
        icon: LineChart,
        permission: "super_admin.required",
        available: true,
        superAdminOnly: true,
        targetPortal: "finance",
        keywords: [
          "keuangan",
          "wealth",
          "net worth",
          "tabungan",
          "investasi",
          "profit first",
          "cfo",
          "brankas",
        ],
      },
      {
        to: "/as/trences",
        label: "Trenches Sniper Terminal",
        icon: Crosshair,
        permission: "super_admin.required",
        available: true,
        superAdminOnly: true,
        targetPortal: "trences",
        keywords: [
          "trences",
          "trenches",
          "memecoin",
          "pumpfun",
          "solana",
          "axiom",
          "sniper",
          "anti-rug",
          "pulse",
        ],
      },
    ],
  },
  {
    label: "Transaksi & Keuangan",
    items: [
      {
        to: "/admin/orders",
        label: "Order",
        icon: Receipt,
        permission: "orders.view",
        available: true,
        badgeKey: "orders",
        keywords: ["pesanan", "ebs", "invoice"],
      },
      {
        to: "/admin/payments",
        label: "Pembayaran",
        icon: CreditCard,
        permission: "payments.view",
        available: true,
        badgeKey: "payments",
        keywords: ["pay", "qris", "transfer", "bukti"],
      },
      {
        to: "/admin/topups",
        label: "Top Up Saldo",
        icon: Wallet,
        permission: "payments.view",
        available: true,
        badgeKey: "topups",
        keywords: ["kredit", "deposit", "saldo"],
      },
      {
        to: "/admin/refunds",
        label: "Refund",
        icon: Undo2,
        permission: "refunds.view",
        available: true,
        badgeKey: "refunds",
        keywords: ["pengembalian", "dana", "komplain"],
      },
      {
        to: "/admin/payouts",
        label: "Payout Seller",
        icon: Banknote,
        permission: "payouts.view",
        available: true,
        badgeKey: "payouts",
        keywords: ["pencairan", "withdraw", "wdr", "rekonsiliasi"],
      },
      {
        to: "/admin/tasks",
        label: "Task Operasional",
        icon: ClipboardList,
        permission: "tasks.view",
        available: true,
        badgeKey: "tasks",
        keywords: ["antrean", "tugas", "operator"],
      },
      {
        to: "/admin/chat",
        label: "Chat Produk",
        icon: MessagesSquare,
        permission: "orders.view",
        available: true,
        badgeKey: "chats",
        keywords: ["pesan", "inbox", "cs"],
      },
      {
        // Layanan yang dijalankan operator platform (M-11: tidak di-seller-kan).
        to: "/admin/pengerjaan",
        label: "Pengerjaan Jasa",
        icon: Hammer,
        permission: "orders.fulfill",
        available: true,
        badgeKey: "fulfillment",
        keywords: ["fulfillment", "progres", "jasa"],
      },
      {
        to: "/admin/po",
        label: "PO Custom",
        icon: MessageSquarePlus,
        permission: "orders.view",
        available: true,
        badgeKey: "po",
        keywords: ["preorder", "penawaran", "custom"],
      },
    ],
  },
  {
    label: "Marketplace & Katalog",
    items: [
      {
        to: "/admin/produk",
        label: "Produk Platform Store",
        icon: Package,
        permission: "products.view",
        available: true,
        keywords: ["katalog", "digital", "stok"],
      },
      {
        to: "/admin/layanan",
        label: "Layanan Akademik",
        icon: Wrench,
        permission: "services.view",
        available: true,
        keywords: ["jasa", "paket", "akademik"],
      },
      {
        to: "/admin/artikel",
        label: "Artikel",
        icon: BookOpen,
        permission: "articles.view",
        available: true,
        keywords: ["blog", "panduan", "konten"],
      },
      {
        to: "/admin/testimoni",
        label: "Bukti Testimoni",
        icon: BadgeCheck,
        permission: "settings.website.view",
        available: true,
        keywords: ["testimoni", "bukti", "screenshot", "ulasan", "home", "social proof"],
      },
      {
        to: "/admin/seller",
        label: "Seller",
        icon: Store,
        permission: "sellers.view",
        available: true,
        badgeKey: "sellers",
        keywords: ["toko", "mitra", "pengajuan"],
      },
      {
        to: "/admin/reseller",
        label: "Program Reseller",
        icon: PackagePlus,
        permission: "settings.manage",
        requiredPermissions: ["settings.manage", "payments.verify"],
        available: true,
        keywords: ["reseller", "grosir", "mitra", "white-label", "auto-tambah", "katalog reseller"],
      },
      {
        to: "/admin/seller/produk",
        label: "Moderasi Produk",
        icon: PackageSearch,
        permission: "products.view",
        available: true,
        badgeKey: "productModeration",
        keywords: ["review", "approve", "seller"],
      },
      {
        to: "/admin/seller/jasa",
        label: "Moderasi Jasa",
        icon: Briefcase,
        permission: "services.view",
        available: true,
        badgeKey: "serviceModeration",
        keywords: ["komplain", "escrow", "jasa seller"],
      },
      {
        to: "/admin/seller/laporan",
        label: "Laporan Marketplace",
        icon: LineChart,
        permission: "sellers.view",
        available: true,
        keywords: ["performa", "seller", "komisi"],
      },
    ],
  },
  {
    label: "Pengguna & Keamanan",
    items: [
      {
        to: "/admin/pengguna",
        label: "Pengguna & Peran",
        icon: Users,
        permission: "users.view",
        available: true,
        keywords: ["user", "akun", "role", "email"],
      },
      {
        to: "/admin/izin",
        label: "Matriks Izin",
        icon: KeyRound,
        permission: "permissions.view",
        available: true,
        keywords: ["rbac", "permission", "akses"],
      },
      {
        to: "/admin/audit",
        label: "Audit Log",
        icon: FileClock,
        permission: "audit_logs.view",
        available: true,
        keywords: ["riwayat", "diff", "log"],
      },
      {
        to: "/admin/settings/security",
        label: "Pusat Keamanan",
        icon: ShieldCheck,
        permission: "settings.view",
        anyPermissions: ["security.events.read", "settings.view"],
        available: true,
        badgeKey: "security",
        keywords: ["security", "alert", "rls", "incident"],
      },
      {
        to: "/admin/notifikasi",
        label: "Kirim Notifikasi",
        icon: BellRing,
        permission: "notifications.broadcast",
        available: true,
        keywords: ["broadcast", "pengumuman", "push"],
      },
      {
        to: "/admin/jobs",
        label: "Job Terjadwal",
        icon: Timer,
        permission: "audit_logs.view",
        available: true,
        keywords: ["cron", "scheduler", "worker"],
      },
      {
        to: "/admin/runtime",
        label: "Monitor Runtime & QRIS",
        icon: Activity,
        permission: "audit_logs.view",
        available: true,
        keywords: ["valkey", "redis", "bullmq", "queue", "dlq", "cache", "sentry", "qris", "failover"],
      },
    ],
  },
  {
    label: "Pengaturan",
    items: [
      {
        to: "/admin/terasppob",
        label: "Bisnis TerasPPOB",
        icon: Zap,
        permission: "settings.manage",
        requiredPermissions: ["settings.manage", "payments.verify"],
        available: true,
        keywords: ["terasppob", "profit", "margin", "ppob", "pulsa", "pln", "etalase", "deposit"],
      },
      {
        to: "/admin/mobile-app",
        label: "Aplikasi Mobile",
        icon: Smartphone,
        permission: "settings.view",
        available: true,
        keywords: ["apk", "android", "mobile", "versi", "rilis", "update", "teras sosial"],
      },
      {
        to: "/admin/settings/website",
        label: "Pengaturan Website",
        icon: Globe,
        permission: "settings.website.view",
        available: true,
        keywords: ["branding", "seo", "banner", "sennpayy", "smtp"],
      },
      {
        to: "/admin/settings/transactions",
        label: "Pengaturan Transaksi",
        icon: SlidersHorizontal,
        permission: "settings.view",
        available: true,
        keywords: ["fee", "qris", "gateway", "pembayaran"],
      },
      {
        to: "/admin/settings/supplier",
        label: "Supplier Lhie Store",
        icon: Boxes,
        permission: "settings.manage",
        requiredPermissions: ["settings.manage", "payments.verify"],
        available: true,
        keywords: ["lhie", "supplier", "platform store", "owner", "margin", "auto-buy"],
      },
      {
        to: "/admin/settings/digiflazz",
        label: "Supplier Pulsa Digiflazz",
        icon: Smartphone,
        permission: "settings.manage",
        requiredPermissions: ["settings.manage", "payments.verify"],
        available: true,
        keywords: [
          "digiflazz",
          "pulsa",
          "ppob",
          "token pln",
          "paket data",
          "terasppob",
          "supplier",
        ],
      },
      {
        to: "/admin/settings/whatsapp",
        label: "WhatsApp Gateway",
        icon: MessageSquare,
        permission: "settings.view",
        available: true,
        keywords: ["whatsapp", "openwa", "qr", "pairing", "kirim produk", "wa"],
      },
    ],
  },
];

export function findActiveAdminNav(
  pathname: string,
): { group: string; item: AdminNavItem } | null {
  const clean = pathname.replace(/\/$/, "") || "/admin";
  const matches: Array<{ group: string; item: AdminNavItem }> = [];
  for (const group of adminNav) {
    for (const item of group.items) {
      if (!item.to || !item.available) continue;
      const isMatch =
        clean === item.to ||
        (!item.exact && item.to !== "/admin" && clean.startsWith(`${item.to}/`));
      if (isMatch) matches.push({ group: group.label, item });
    }
  }
  matches.sort((a, b) => (b.item.to?.length ?? 0) - (a.item.to?.length ?? 0));
  return matches[0] ?? null;
}

export const ROLE_LABELS: Record<string, string> = {
  customer: "Pelanggan",
  seller: "Seller",
  operator: "Operator",
  support: "Support",
  finance: "Finance",
  admin: "Admin",
  super_admin: "Super Admin",
};
