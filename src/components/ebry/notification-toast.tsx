import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { ChevronRight, X } from "lucide-react";

import { notificationTone } from "@/components/ebry/notification-meta";
import { cn } from "@/lib/utils";

export type PushNotificationInput = {
  /** Id notifikasi; dipakai sebagai id toast supaya tidak tampil dobel. */
  id?: string;
  title: string;
  message?: string | null;
  type?: string | null;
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
  href,
  actionLabel,
}: Omit<PushNotificationInput, "id"> & { id: string | number }) {
  const tone = notificationTone(type);
  const Icon = tone.icon;

  const content = (
    <div className="flex items-start gap-3 px-3.5 py-3">
      <span
        className={cn("mt-0.5 grid size-10 shrink-0 place-items-center rounded-[12px]", tone.wrap)}
      >
        <Icon className="size-[19px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 pr-6">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <span className="truncate font-semibold text-foreground/75">{tone.label}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 tabular-nums">{nowLabel()}</span>
        </div>
        <p className="mt-0.5 line-clamp-1 text-[13.5px] font-semibold leading-snug text-foreground">
          {title}
        </p>
        {message ? (
          <p className="mt-0.5 line-clamp-2 text-pretty text-xs leading-relaxed text-muted-foreground">
            {renderMessage(message)}
          </p>
        ) : null}
        {href && actionLabel ? (
          <span className="mt-1.5 inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-primary">
            {actionLabel}
            <ChevronRight className="size-3" aria-hidden="true" />
          </span>
        ) : null}
      </div>
      {href && !actionLabel ? (
        <ChevronRight
          className="mt-4 size-4 shrink-0 text-muted-foreground/65"
          aria-hidden="true"
        />
      ) : null}
    </div>
  );

  return (
    <div
      role="status"
      className={cn(
        "apple-notif-surface pointer-events-auto relative w-[min(23.5rem,calc(100vw-1.5rem))] overflow-hidden rounded-[22px]",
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
        className="ios-press absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-3.5" aria-hidden="true" />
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

/** Tampilkan notifikasi gaya push mobile banking (kartu melayang di atas layar). */
export function pushNotificationToast({ id: notificationId, ...input }: PushNotificationInput) {
  // Hindari menampilkan toast di latar belakang saat dialog modal terbuka agar tidak terlewat.
  if (
    typeof document !== "undefined" &&
    document.querySelector('[role="dialog"][data-state="open"], dialog[open]')
  ) {
    announceNotification(input.title, input.message, Boolean(input.href));
    return;
  }

  announceNotification(input.title, input.message, Boolean(input.href));
  toast.custom((id) => <NotificationToastCard id={id} {...input} />, {
    ...(notificationId ? { id: `notif:${notificationId}` } : {}),
    duration: 6500,
    className: "!bg-transparent !border-0 !p-0 !shadow-none",
  });
}
