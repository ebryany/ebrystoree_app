import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { MetaChevronRightIcon, MetaCloseIcon } from "@/components/icons/meta-icons";

import { notificationDomain, notificationTone } from "@/components/ebry/notification-meta";
import { isAdminBroadcastType } from "@/components/ebry/announcement-popup";
import { resolveNotificationToastSlotId } from "@/lib/order-notification-dedup";
import { cn } from "@/lib/utils";

export type PushNotificationInput = {
  /** Id notifikasi; dipakai sebagai id toast supaya tidak tampil dobel. */
  id?: string;
  title: string;
  message?: string | null;
  type?: string | null;
  relatedType?: string | null;
  /** Id entitas terkait (mis. order_id) untuk menggabungkan update beruntun pada 1 kartu. */
  relatedId?: string | null;
  /** Tautan opsional saat kartu ditekan. */
  href?: string;
  /** Label aksi opsional di bagian bawah kartu toast. */
  actionLabel?: string;
};

function nowLabel() {
  return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

/** Umumkan konten toast yang terlihat kepada screen reader (ariaNotify + fallback live region). */
function announceNotification(title: string, message?: string | null, hasAction?: boolean) {
  if (typeof document === "undefined") return;
  const textParts = [title, message].filter(
    (part): part is string => typeof part === "string" && part.trim().length > 0,
  );
  if (hasAction) textParts.push("Tindakan tersedia.");
  const text = textParts.join(". ");
  if (!text) return;

  const docAny = document as unknown as {
    ariaNotify?: (msg: string, opts?: { priority?: "normal" | "high" }) => void;
  };
  if (typeof docAny.ariaNotify === "function") {
    try {
      docAny.ariaNotify(text, { priority: "normal" });
      return;
    } catch {
      /* lanjut ke fallback live region DOM */
    }
  }

  const liveNode =
    document.getElementById("ebry-notif-live") ?? document.getElementById("ebry-notif-live-global");
  if (liveNode) {
    liveNode.textContent = text;
  }
}

/** Sorot nominal rupiah di dalam pesan dengan tabular-nums. */
function renderMessage(message: string) {
  const parts = message.split(/(Rp\s?[\d.,]+)/g);
  return parts.map((part, index) =>
    /^Rp\s?[\d.,]+$/.test(part) ? (
      <span key={index} className="font-semibold tabular-nums text-foreground">
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function NotificationToastCard({
  id,
  title,
  message,
  type,
  relatedType,
  href,
  actionLabel,
}: Omit<PushNotificationInput, "id"> & { id: string | number }) {
  const tone = notificationTone(type);
  const domain = notificationDomain(type, relatedType);
  const isSocial = domain === "sosial";
  const isBroadcast = isAdminBroadcastType(type);
  const Icon = tone.icon;

  const dotAccentClass = isBroadcast
    ? type === "promo" || type === "maintenance"
      ? "bg-amber-500"
      : "bg-[#0A0A0B] dark:bg-[#C6F432]"
    : isSocial
      ? "bg-rose-500"
      : /reject|failed|gagal|cancel|refund/i.test(type ?? "")
        ? "bg-destructive"
        : /pending|waiting/i.test(type ?? "")
          ? "bg-amber-500"
          : "bg-[#3B6300] dark:bg-[#C6F432]";

  const sourceLabel = isBroadcast
    ? `Ebrystore · ${tone.label}`
    : isSocial
      ? `Teras · ${tone.label}`
      : `Pesanan · ${tone.label}`;

  const content = (
    <div className="flex items-start gap-3 px-4 py-3.5">
      <span
        className={cn(
          "mt-0.5 grid size-9 shrink-0 place-items-center",
          isSocial ? "rounded-full" : "rounded-xl",
          isBroadcast
            ? "border border-border/80 bg-surface text-foreground"
            : tone.wrap,
        )}
      >
        <Icon className="size-[17px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 pr-7">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#5B5E66] dark:text-[#8A8F98]">
          <span className={cn("size-1.5 shrink-0 rounded-full", dotAccentClass)} aria-hidden="true" />
          <span className="truncate font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">{sourceLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 tabular-nums">{nowLabel()}</span>
        </div>
        <p className="mt-0.5 line-clamp-1 text-[13.5px] font-semibold leading-snug tracking-[-0.015em] text-[#0A0A0B] dark:text-[#EDEDEF]">
          {title}
        </p>
        {message ? (
          <p className="mt-0.5 line-clamp-2 text-pretty text-xs leading-relaxed text-[#5B5E66] dark:text-[#8A8F98]">
            {renderMessage(message)}
          </p>
        ) : null}
        {href && actionLabel ? (
          <span className="mt-1.5 inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#3B6300] dark:text-[#C6F432]">
            {actionLabel}
            <MetaChevronRightIcon className="size-3" weight="bold" aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </div>
  );

  return (
    <div
      role="status"
      className={cn(
        "apple-notif-surface pointer-events-auto relative w-[min(23.5rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border/85",
        "animate-in slide-in-from-top-3 fade-in duration-300 motion-reduce:animate-none",
      )}
    >
      <button
        type="button"
        aria-label="Tutup notifikasi"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toast.dismiss(id);
        }}
        className="ios-press absolute right-2.5 top-2.5 z-10 grid size-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MetaCloseIcon className="size-3.5" weight="bold" aria-hidden="true" />
      </button>

      {href ? (
        <Link
          to={href as never}
          onClick={() => toast.dismiss(id)}
          className="block transition-colors hover:bg-surface/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {content}
        </Link>
      ) : (
        content
      )}
    </div>
  );
}

/** Tampilkan notifikasi realtime melayang terpisah antara transaksi marketplace dan aktivitas sosial Teras. */
export function pushNotificationToast({ id: notificationId, ...input }: PushNotificationInput) {
  // Hindari menampilkan toast di latar belakang saat dialog modal terbuka agar tidak terlewat.
  if (
    typeof document !== "undefined" &&
    document.querySelector('[role="dialog"][data-state="open"], dialog[open]')
  ) {
    announceNotification(input.title, input.message, Boolean(input.href));
    return;
  }

  const toastSlotId = resolveNotificationToastSlotId({
    id: notificationId,
    relatedType: input.relatedType,
    relatedId: input.relatedId,
  });

  announceNotification(input.title, input.message, Boolean(input.href));
  toast.custom((id) => <NotificationToastCard id={id} {...input} />, {
    ...(toastSlotId ? { id: toastSlotId } : {}),
    duration: 6500,
    className: "!bg-transparent !border-0 !p-0 !shadow-none",
  });
}
