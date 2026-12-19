import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "@/components/icons/lucide-compat";

import { cn } from "@/lib/utils";

export const SELLER_TAB_KEYS = [
  "ringkasan",
  "katalog",
  "pesanan",
  "keuangan",
  "ulasan",
  "kelola",
] as const;

export type SellerTabKey = (typeof SELLER_TAB_KEYS)[number];

export function normalizeSellerTab(raw: unknown): SellerTabKey {
  if (typeof raw === "string" && (SELLER_TAB_KEYS as readonly string[]).includes(raw)) {
    return raw as SellerTabKey;
  }
  return "ringkasan";
}

export const SOURCE_LABEL: Record<string, string> = {
  sale: "Penjualan",
  refund: "Refund",
  adjustment: "Penyesuaian",
  reversal: "Koreksi",
  payout: "Penarikan",
};

export const DELIVERY_MODE_LABEL: Record<string, string> = {
  file: "File digital",
  code: "Kode / voucher",
  unique: "File unik",
};

export const SERVICE_STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  in_review: "Menunggu moderasi",
  approved: "Tayang",
  rejected: "Ditolak",
  suspended: "Ditangguhkan",
  archived: "Diarsipkan",
};

export const WORK_STATE_LABEL: Record<string, string> = {
  awaiting_seller: "Menunggu seller",
  in_progress: "Sedang dikerjakan",
  delivered: "Hasil dikirim",
  revision_requested: "Revisi diminta",
  accepted: "Selesai diterima",
  disputed: "Komplain aktif",
  refunded: "Dikembalikan",
  cancelled: "Dibatalkan",
};

export const RECEIPT_STATUS_LABEL: Record<string, string> = {
  pending: "Escrow tertahan",
  accepted: "Diterima pembeli",
  auto_accepted: "Diterima otomatis",
  disputed: "Disengketakan",
  refunded: "Dikembalikan",
};

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  "seller.approved": "Pengajuan toko disetujui",
  "seller.rejected": "Pengajuan toko ditolak",
  "seller.suspended": "Toko ditangguhkan",
  "seller.reactivated": "Toko diaktifkan kembali",
  "seller.reseller_enabled": "Izin reseller diaktifkan",
  "seller.reseller_disabled": "Izin reseller dicabut",
  "seller.admin_notice_sent": "Notifikasi admin dikirim ke seller",
  "store.approved": "Pengajuan toko disetujui",
  "store.rejected": "Pengajuan toko ditolak",
  "store.suspended": "Toko ditangguhkan",
  "store.unsuspended": "Toko diaktifkan kembali",
};

export function formatAuditAction(action: string): string {
  if (AUDIT_ACTION_LABEL[action]) return AUDIT_ACTION_LABEL[action];
  return action.replace(/[._]/g, " ");
}

let lastCopyAnnouncement = "";

/**
 * Tombol salin aksesibel mengikuti panduan modern-web-guidance `copy-button`:
 * - Tidak men-disable tombol saat menampilkan status (menjaga fokus keyboard & retry)
 * - Live region `role="status"` berada di luar `<button>`
 * - Deduplikasi VoiceOver memakai `\u00A0` saat pesan berulang
 */
export function CopyInlineControl({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const report = (ok: boolean) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    let msg = ok ? "Disalin" : "Gagal menyalin";
    if (msg === lastCopyAnnouncement) msg += "\u00A0";
    lastCopyAnnouncement = msg;
    setState(ok ? "copied" : "failed");
    setAnnouncement(msg);
    timerRef.current = setTimeout(() => {
      setState("idle");
      setAnnouncement("");
    }, 2000);
  };

  const handleCopy = async () => {
    const text = value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      report(true);
    } catch {
      report(false);
    }
  };

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        data-copied={state === "copied" ? "" : undefined}
        data-failed={state === "failed" ? "" : undefined}
        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md border border-border bg-card px-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {state === "copied" ? (
          <Check className="size-3.5 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </button>
      <span
        role="status"
        className={cn(
          "text-[11px] font-medium transition-opacity duration-150",
          state === "idle"
            ? "pointer-events-none opacity-0"
            : state === "copied"
              ? "text-success opacity-100"
              : "text-destructive opacity-100",
        )}
      >
        {announcement}
      </span>
    </span>
  );
}

/**
 * Pembungkus tabel responsif ber-region aksesibel (`tabIndex={0}` + `role="region"`),
 * menjaga zero horizontal overflow pada layar 390px dan navigasi keyboard penuh.
 */
export function ResponsiveTableWrap({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={label}
      className="max-w-full overflow-x-auto rounded-lg border border-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </div>
  );
}

export function formatRelativePresence(online: boolean, lastSeenAt: string | null): string {
  if (online) return "Online sekarang";
  if (!lastSeenAt) return "Belum ada aktivitas";
  const diffMs = Date.now() - new Date(lastSeenAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return "Aktif baru saja";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Aktif ${Math.max(1, mins)} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Aktif ${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `Aktif ${days} hari lalu`;
}
