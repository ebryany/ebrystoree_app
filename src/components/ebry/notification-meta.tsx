import {
  AtSign,
  Bell,
  BadgeCheck,
  CreditCard,
  Heart,
  Megaphone,
  MessageCircle,
  MessageSquare,
  PackageCheck,
  Repeat2,
  RotateCcw,
  Store,
  TriangleAlert,
  UserPlus,
  Wallet,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NotificationTone = {
  icon: LucideIcon;
  label: string;
  /** kelas warna untuk wadah ikon */
  wrap: string;
};

const MAP: Array<{ match: RegExp; tone: NotificationTone }> = [
  {
    match: /payment|pembayaran|invoice|bayar/i,
    tone: {
      icon: CreditCard,
      label: "Pembayaran",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  },
  {
    match: /refund/i,
    tone: {
      icon: RotateCcw,
      label: "Refund",
      wrap: "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/15",
    },
  },
  {
    match: /order|pesanan|delivery|pengiriman/i,
    tone: {
      icon: PackageCheck,
      label: "Pesanan",
      wrap: "bg-accent/12 text-accent ring-1 ring-inset ring-accent/15",
    },
  },
  {
    match: /po|chat|message|pesan/i,
    tone: {
      icon: MessageSquare,
      label: "Diskusi",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  },
  {
    match: /maintenance/i,
    tone: {
      icon: Wrench,
      label: "Pemeliharaan",
      wrap: "bg-surface text-muted-foreground ring-1 ring-inset ring-border/80",
    },
  },
  {
    match: /announcement|promo|info/i,
    tone: {
      icon: Megaphone,
      label: "Pengumuman",
      wrap: "bg-accent/12 text-accent ring-1 ring-inset ring-accent/15",
    },
  },
  {
    match: /verified|approved|selesai|complete/i,
    tone: {
      icon: BadgeCheck,
      label: "Selesai",
      wrap: "bg-success/12 text-success ring-1 ring-inset ring-success/18",
    },
  },
  {
    match: /reject|failed|gagal|ditolak|expired/i,
    tone: {
      icon: TriangleAlert,
      label: "Perhatian",
      wrap: "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/15",
    },
  },
];

/** Tipe dengan prefiks pasti dicocokkan lebih dulu; MAP regex jadi cadangan. */
const PREFIX_TONE: Array<[RegExp, NotificationTone]> = [
  [
    /^(credit|payout)/,
    {
      icon: Wallet,
      label: "Saldo",
      wrap: "bg-success/12 text-success ring-1 ring-inset ring-success/18",
    },
  ],
  [
    /^social\.like/,
    {
      icon: Heart,
      label: "Suka",
      wrap: "bg-rose-500/12 text-rose-600 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20",
    },
  ],
  [
    /^social\.follow/,
    {
      icon: UserPlus,
      label: "Pengikut baru",
      wrap: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 ring-1 ring-inset ring-indigo-500/20",
    },
  ],
  [
    /^social\.repost/,
    {
      icon: Repeat2,
      label: "Repost",
      wrap: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20",
    },
  ],
  [
    /^social\.mention/,
    {
      icon: AtSign,
      label: "Sebutan",
      wrap: "bg-amber-500/12 text-amber-700 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20",
    },
  ],
  [
    /^(social\.reply|social\.quote|social_thread)/,
    {
      icon: MessageCircle,
      label: "Balasan Teras",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  ],
  [
    /^social/,
    {
      icon: MessageCircle,
      label: "Teras",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  ],
  [
    /^product_inquiry/,
    {
      icon: MessageSquare,
      label: "Chat",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  ],
  [
    /^admin_seller\.(status_rejected|status_suspended|compliance_flagged)/,
    {
      icon: TriangleAlert,
      label: "Seller",
      wrap: "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/15",
    },
  ],
  [
    /^admin_seller\.(status_approved|status_reactivated|auto_approved)/,
    {
      icon: BadgeCheck,
      label: "Seller",
      wrap: "bg-success/12 text-success ring-1 ring-inset ring-success/18",
    },
  ],
  [
    /^admin_seller\./,
    {
      icon: Store,
      label: "Seller",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  ],
  [
    /^seller\./,
    {
      icon: Store,
      label: "Toko",
      wrap: "bg-accent/12 text-accent ring-1 ring-inset ring-accent/15",
    },
  ],
  [
    /^store\.new_product/,
    {
      icon: Store,
      label: "Toko diikuti",
      wrap: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/15",
    },
  ],
  [
    /^service\./,
    {
      icon: PackageCheck,
      label: "Pesanan jasa",
      wrap: "bg-accent/12 text-accent ring-1 ring-inset ring-accent/15",
    },
  ],
];

export function notificationTone(type?: string | null): NotificationTone {
  const value = type ?? "";
  for (const [re, tone] of PREFIX_TONE) if (re.test(value)) return tone;
  for (const entry of MAP) if (entry.match.test(value)) return entry.tone;
  return {
    icon: Bell,
    label: "Notifikasi",
    wrap: "bg-surface text-muted-foreground ring-1 ring-inset ring-border/80",
  };
}

export type NotificationDomain = "pesanan" | "sosial";

export type SocialNotificationFilter = "all" | "reply" | "like" | "follow" | "repost_mention";

export type OrderNotificationFilter = "all" | "pesanan" | "pembayaran" | "saldo" | "toko";

export type NotificationSegment = "all" | "transaksi" | "komunitas";

/**
 * Pisahkan secara tegas antara domain notifikasi marketplace/pesanan (`pesanan`)
 * dan domain notifikasi sosial media Teras (`sosial`).
 */
export function notificationDomain(
  type?: string | null,
  relatedType?: string | null,
): NotificationDomain {
  const t = (type ?? "").toLowerCase();
  const r = (relatedType ?? "").toLowerCase();
  if (
    t.startsWith("social") ||
    r === "social_post" ||
    r === "social_profile" ||
    r === "social_governance"
  ) {
    return "sosial";
  }
  return "pesanan";
}

export function socialNotificationKind(
  type?: string | null,
): Exclude<SocialNotificationFilter, "all"> | "other" {
  const t = (type ?? "").toLowerCase();
  if (t.startsWith("social.like")) return "like";
  if (t.startsWith("social.follow")) return "follow";
  if (t.startsWith("social.repost") || t.startsWith("social.mention")) return "repost_mention";
  if (t.startsWith("social.reply") || t.startsWith("social.quote") || t === "social_thread") {
    return "reply";
  }
  return "other";
}

export type NotificationCategory =
  "pesanan" | "pembayaran" | "saldo" | "komunitas" | "chat" | "toko" | "lainnya";

export const NOTIFICATION_CATEGORIES: Array<{
  key: NotificationCategory;
  label: string;
  icon: LucideIcon;
}> = [
  { key: "pesanan", label: "Pesanan", icon: PackageCheck },
  { key: "pembayaran", label: "Pembayaran", icon: CreditCard },
  { key: "saldo", label: "Saldo & penarikan", icon: Wallet },
  { key: "komunitas", label: "Teras", icon: MessageSquare },
  { key: "chat", label: "Chat", icon: MessageSquare },
  { key: "toko", label: "Toko", icon: Store },
  { key: "lainnya", label: "Lainnya", icon: Megaphone },
];

export function notificationCategory(type?: string | null): NotificationCategory {
  const t = type ?? "";
  if (/^(order|service)\./.test(t)) return "pesanan";
  if (/^payment/.test(t)) return "pembayaran";
  if (/^(payout|credit|refund)/.test(t)) return "saldo";
  if (/^social/.test(t)) return "komunitas";
  if (/^product_inquiry/.test(t)) return "chat";
  if (/^(admin_seller|seller|store)\./.test(t)) return "toko";
  return "lainnya";
}

export function notificationSegment(type?: string | null): Exclude<NotificationSegment, "all"> {
  const t = type ?? "";
  if (/^(social|product_inquiry|store\.new_product)/.test(t)) return "komunitas";
  const cat = notificationCategory(t);
  if (cat === "pesanan" || cat === "pembayaran" || cat === "saldo" || cat === "toko") {
    return "transaksi";
  }
  return "komunitas";
}

type NotificationLike = {
  type?: string | null;
  title?: string | null;
  related_type?: string | null;
  related_id?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type NotificationHref = { to: string; params?: Record<string, string> };

/** Tipe pesanan jasa yang penerimanya seller (bukan pembeli). */
const SELLER_SERVICE_TYPES = new Set([
  "service.accepted",
  "service.revision_requested",
  "service.complaint_opened",
  "service.complaint_resumed",
]);

/**
 * Tujuan klik notifikasi. Tabel notifications tidak menyimpan peran penerima,
 * jadi peran disimpulkan dari tipe (dan judul untuk tipe yang dipakai bersama).
 * Hanya navigasi: halaman tujuan tetap menegakkan permission & RLS.
 */
export function notificationHref(n: NotificationLike, staff: boolean): NotificationHref | null {
  const id = n.related_id ?? "";
  const type = n.type ?? "";
  const title = n.title ?? "";
  switch (n.related_type) {
    case "payout":
      return staff && id
        ? { to: "/admin/payouts/$id", params: { id } }
        : { to: "/seller/keuangan" };
    case "payment":
      return staff && id ? { to: "/admin/payments/$id", params: { id } } : null;
    case "refund":
      return staff && id ? { to: "/admin/refunds/$id", params: { id } } : null;
    case "custom_order":
    case "po_payment":
      return staff && id ? { to: "/admin/po/$id", params: { id } } : null;
    case "credit_ledger":
      return { to: "/dashboard/saldo" };
    case "store":
      if (type.startsWith("admin_seller.") || (staff && id)) {
        return id ? { to: "/admin/seller/$id", params: { id } } : { to: "/admin/seller" };
      }
      return { to: "/seller" };
    case "product":
      return id ? { to: "/p/$id", params: { id } } : null;
    case "product_inquiry":
      if (!id) return null;
      // "Balasan dari penjual" dikirim ke pembeli; sisanya ke seller.
      return /penjual|otomatis/i.test(title)
        ? { to: "/dashboard/chat/$id", params: { id } }
        : { to: "/seller/chat/$id", params: { id } };
    case "social_post":
      return id ? { to: "/dashboard/thread/$id", params: { id } } : { to: "/dashboard" };
    case "social_profile": {
      const handle =
        typeof n.metadata?.actor_handle === "string" ? n.metadata.actor_handle.trim() : "";
      return handle ? { to: "/u/$handle", params: { handle } } : { to: "/dashboard/profil" };
    }
    case "order":
      if (SELLER_SERVICE_TYPES.has(type) || (type === "order.paid" && /jasa diterima/i.test(title)))
        return { to: "/seller/jasa-pesanan" };
      return id ? { to: "/dashboard/pesanan/$id", params: { id } } : null;
    default:
      return null;
  }
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} hari lalu`;
  return new Date(iso).toLocaleDateString("id-ID", { dateStyle: "medium" });
}

const PAYOUT_STAFF_ROLES = new Set(["finance", "admin", "super_admin"]);

/** Apakah penerima notifikasi termasuk pengelola payout (finance/admin)?
 *  Dipakai untuk menentukan tujuan tautan notifikasi payout: staff ke antrean
 *  finance, seller ke halaman keuangan miliknya. Tautan tidak memberi akses
 *  baru; permission & RLS tetap berlaku di halaman tujuan. */
export function isPayoutStaff(roles?: string[] | null): boolean {
  return (roles ?? []).some((role) => PAYOUT_STAFF_ROLES.has(role));
}

export function dayGroupLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const isSame = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (isSame(date, today)) return "Hari ini";
  const yest = new Date(today);
  yest.setDate(today.getDate() - 1);
  if (isSame(date, yest)) return "Kemarin";
  return date.toLocaleDateString("id-ID", { dateStyle: "medium" });
}
