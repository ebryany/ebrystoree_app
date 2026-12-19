import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Bell, Clock, Info, Megaphone, Tag, Wrench, type LucideIcon } from "@/components/icons/lucide-compat";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useSession } from "@/hooks/use-session";
import { listMyNotifications, markNotificationRead } from "@/lib/orders.functions";
import { cn } from "@/lib/utils";

export const ANNOUNCEMENT_POPUP_TYPES = new Set(["announcement", "promo", "maintenance", "info"]);

export function isAdminBroadcastType(type?: string | null): boolean {
  return Boolean(type && ANNOUNCEMENT_POPUP_TYPES.has(type));
}

type BroadcastTypeMeta = {
  label: string;
  icon: LucideIcon;
  dotClass: string;
  pillClass: string;
};

const BROADCAST_META: Record<string, BroadcastTypeMeta> = {
  announcement: {
    label: "Pengumuman",
    icon: Megaphone,
    dotClass: "bg-primary",
    pillClass: "border-primary/20 bg-primary/[0.08] text-primary",
  },
  promo: {
    label: "Promo",
    icon: Tag,
    dotClass: "bg-amber-500",
    pillClass:
      "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  maintenance: {
    label: "Pemeliharaan",
    icon: Wrench,
    dotClass: "bg-amber-600",
    pillClass:
      "border-border bg-surface text-foreground",
  },
  info: {
    label: "Informasi",
    icon: Info,
    dotClass: "bg-emerald-600",
    pillClass:
      "border-emerald-600/20 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  },
};

export function getBroadcastMeta(type?: string | null): BroadcastTypeMeta {
  return (type && BROADCAST_META[type]) || BROADCAST_META.announcement;
}

function formatPopupTimestamp(iso?: string | null): string {
  if (!iso) return "Baru saja";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Baru saja";
  const datePart = parsed.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const timePart = parsed.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${datePart} · ${timePart}`;
}

/** Sorot nominal Rupiah pada isi pengumuman dengan tabular-nums agar mudah dipindai. */
function renderBroadcastMessage(message: string) {
  const parts = message.split(/(Rp\s?[\d.,]+)/g);
  return parts.map((part, idx) =>
    /^Rp\s?[\d.,]+$/.test(part) ? (
      <span key={idx} className="font-semibold tabular-nums text-foreground">
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

/**
 * Kartu presentasional pop-up pengumuman bergaya SaaS 2026 (Linear / Vercel / Stripe):
 * - Permukaan monokrom solid yang tajam, tanpa gradien dekoratif, tanpa orb blur, tanpa ikon sparkle
 * - Tata letak editorial rata kiri dengan identitas logo E resmi Ebrystore & pil kategori semantik
 * - Dipakai bersama oleh modal pengguna (`AnnouncementPopup`) dan pratinjau WYSIWYG di Admin
 */
export function AnnouncementPopupCard({
  type,
  title,
  message,
  createdAt,
  queueCount = 1,
  preview = false,
  onPrimaryAction,
  onInboxClick,
}: {
  type?: string | null;
  title: string;
  message: string;
  createdAt?: string | null;
  queueCount?: number;
  preview?: boolean;
  onPrimaryAction?: () => void;
  onInboxClick?: () => void;
}) {
  const meta = getBroadcastMeta(type);
  const TypeIcon = meta.icon;
  const hasMore = queueCount > 1;
  const timeLabel = formatPopupTimestamp(createdAt);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-border/90 bg-card text-card-foreground",
        preview && "shadow-xs",
      )}
    >
      {/* Header metadata SaaS: logo resmi Ebrystore + pemisah + lencana kategori */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-b border-border/75 px-5 py-3.5",
          !preview && "pr-12",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <img
            src="/brand/ebrystore-logo-mark.png"
            alt=""
            width={22}
            height={22}
            className="size-[22px] shrink-0 rounded-[6px] border border-border/70 bg-white object-contain p-[2px]"
          />
          <span className="text-xs font-semibold tracking-tight text-foreground">Ebrystore</span>
          <span aria-hidden="true" className="text-border">
            /
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-5",
              meta.pillClass,
            )}
          >
            <span className={cn("size-1.5 shrink-0 rounded-full", meta.dotClass)} aria-hidden="true" />
            <TypeIcon className="size-3 shrink-0" aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
        </div>

        {hasMore ? (
          <span className="shrink-0 rounded-md border border-border/80 bg-surface px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
            1 dari {queueCount}
          </span>
        ) : null}
      </div>

      {/* Konten editorial rata kiri */}
      <div className="px-5 py-5">
        {preview ? (
          <h3 className="font-display text-[17px] font-semibold leading-snug tracking-[-0.02em] text-foreground [text-wrap:balance]">
            {title || "Judul pengumuman"}
          </h3>
        ) : (
          <DialogTitle className="font-display text-[17px] font-semibold leading-snug tracking-[-0.02em] text-foreground sm:text-[18px] [text-wrap:balance]">
            {title}
          </DialogTitle>
        )}

        <p className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium tabular-nums text-muted-foreground">
          <Clock className="size-3 shrink-0" aria-hidden="true" />
          <span>{timeLabel}</span>
        </p>

        {preview ? (
          <p className="mt-3.5 max-h-48 overflow-y-auto whitespace-pre-wrap text-[13.5px] leading-[1.65] text-foreground/85 [text-wrap:pretty]">
            {message ? renderBroadcastMessage(message) : "Isi pengumuman akan tampil di sini."}
          </p>
        ) : (
          <DialogDescription asChild>
            <div className="mt-3.5 max-h-[46dvh] overflow-y-auto whitespace-pre-wrap text-[14px] leading-[1.65] text-foreground/85 [text-wrap:pretty]">
              {renderBroadcastMessage(message)}
            </div>
          </DialogDescription>
        )}
      </div>

      {/* Bilah aksi bawah SaaS */}
      <div className="flex flex-col-reverse gap-2 border-t border-border/75 bg-surface/55 px-5 py-3.5 dark:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between">
        {preview ? (
          <span className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Bell className="size-3.5" aria-hidden="true" />
            Semua notifikasi
          </span>
        ) : (
          <Link
            to="/dashboard/notifikasi"
            onClick={onInboxClick}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:justify-start"
          >
            <Bell className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Semua notifikasi</span>
          </Link>
        )}

        <button
          type="button"
          disabled={preview}
          onClick={onPrimaryAction}
          className={cn(
            "ios-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "bg-foreground text-background hover:opacity-90 dark:bg-primary dark:text-primary-foreground",
            preview && "pointer-events-none",
          )}
        >
          <span>{hasMore ? "Lanjut berikutnya" : "Mengerti"}</span>
          {hasMore ? <ArrowRight className="size-3.5" aria-hidden="true" /> : null}
        </button>
      </div>
    </div>
  );
}

/**
 * Pop-up modern bergaya SaaS untuk pengumuman dari admin.
 * Muncul otomatis saat ada pengumuman belum dibaca; ditutup = ditandai dibaca.
 */
export function AnnouncementPopup() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyNotifications);
  const markRead = useServerFn(markNotificationRead);
  const [dismissed, setDismissed] = useState<string[]>([]);

  const { data } = useQuery({
    queryKey: ["my-notifications"],
    queryFn: () => fetchItems({}),
    enabled: Boolean(user),
  });

  const queue = useMemo(() => {
    const items: any[] = (data as any)?.items ?? [];
    return items.filter(
      (n) => !n.read_at && ANNOUNCEMENT_POPUP_TYPES.has(n.type) && !dismissed.includes(n.id),
    );
  }, [data, dismissed]);

  const current = queue[0] ?? null;

  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(Boolean(current));
  }, [current]);

  if (!user || !current) return null;

  async function markCurrentRead() {
    const id = current!.id;
    setDismissed((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (queue.length <= 1) setOpen(false);
    try {
      await markRead({ data: { id } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["my-notifications-enriched"] }),
      ]);
    } catch {
      // Tetap lanjut agar dialog tidak terkunci bila koneksi sempat terputus.
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : void markCurrentRead())}>
      <DialogContent
        surface="solid"
        className="w-[min(29rem,calc(100vw-1.5rem))] gap-0 overflow-hidden rounded-2xl border-0 bg-transparent p-0 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.28)]"
      >
        <AnnouncementPopupCard
          type={current.type}
          title={current.title}
          message={current.message ?? ""}
          createdAt={current.created_at}
          queueCount={queue.length}
          onPrimaryAction={() => void markCurrentRead()}
          onInboxClick={() => void markCurrentRead()}
        />
      </DialogContent>
    </Dialog>
  );
}
