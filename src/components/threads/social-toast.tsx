import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bookmark,
  Check,
  Flag,
  Link2,
  MessageCircle,
  Repeat2,
  Send,
  Trash2,
  UserCheck,
  UserMinus,
  X,
} from "lucide-react";

import { cn, isRenderableImageUrl } from "@/lib/utils";

export type SocialToastKind =
  | "follow"
  | "unfollow"
  | "repost"
  | "unrepost"
  | "bookmark"
  | "unbookmark"
  | "copy"
  | "reply"
  | "post"
  | "delete"
  | "report"
  | "info";

export type SocialToastAction =
  | {
      label: string;
      onClick: () => void | Promise<void>;
      to?: never;
      params?: never;
    }
  | {
      label: string;
      to: string;
      params?: Record<string, string>;
      onClick?: never;
    };

export type PushSocialToastInput = {
  id?: string;
  kind?: SocialToastKind;
  message: string;
  actorName?: string | null;
  actorHandle?: string | null;
  actorAvatarUrl?: string | null;
  action?: SocialToastAction;
  /** Durasi auto-dismiss ms (default 3400ms; otomatis jeda saat hover atau fokus keyboard). */
  duration?: number;
};

type InternalSocialToast = PushSocialToastInput & {
  id: string;
  kind: SocialToastKind;
  duration: number;
  triggerEl: HTMLElement | null;
};

let seq = 0;
let queue: InternalSocialToast[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return queue;
}

/** Umumkan pesan snackbar sosial melalui ariaNotify() + fallback live region global. */
function announceSocialToast(message: string, hasAction: boolean) {
  if (typeof document === "undefined") return;
  const text = hasAction ? `${message}. Tindakan tersedia.` : message;
  const docAny = document as unknown as {
    ariaNotify?: (msg: string, opts?: { priority?: "normal" | "high" }) => void;
  };
  if (typeof docAny.ariaNotify === "function") {
    try {
      docAny.ariaNotify(text, { priority: "normal" });
      return;
    } catch {
      /* lanjut ke fallback DOM live region */
    }
  }
  const liveNode =
    document.getElementById("ebry-notif-live-global") ?? document.getElementById("ebry-notif-live");
  if (liveNode) {
    liveNode.textContent = text;
  }
}

export function dismissSocialToast(id: string) {
  const prevLen = queue.length;
  queue = queue.filter((t) => t.id !== id);
  if (queue.length !== prevLen) emit();
}

/**
 * Tampilkan notifikasi interaksi sosial media native bergaya Meta Threads / Instagram
 * (pil gelap monokrom ringkas di bawah-tengah, avatar kreator nyata, & aksi Urungkan/Lihat).
 * Menggantikan popup toast putih SaaS dengan centang hijau pada interaksi Teras.
 */
export function pushSocialToast(input: PushSocialToastInput): string {
  const id = input.id ?? `social-toast-${++seq}`;
  const kind = input.kind ?? "info";
  const duration = input.duration ?? (input.action ? 4200 : 3000);
  const triggerEl =
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  // Jangan tampilkan toast di latar belakang saat modal dialog sedang terbuka (modern-web-guidance).
  if (
    typeof document !== "undefined" &&
    document.querySelector('[role="dialog"][data-state="open"], dialog[open]')
  ) {
    announceSocialToast(input.message, Boolean(input.action));
    return id;
  }

  announceSocialToast(input.message, Boolean(input.action));

  const nextItem: InternalSocialToast = {
    ...input,
    id,
    kind,
    duration,
    triggerEl,
  };
  // Ganti item dengan id sama dan batasi maks 2 tumpukan agar feed tidak pernah penuh.
  queue = [...queue.filter((item) => item.id !== id).slice(-1), nextItem];
  emit();
  return id;
}

function actorInitials(name?: string | null, handle?: string | null): string {
  const raw = (name || handle || "T").replace(/^@/, "").trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "T";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function SocialPillLeading({ item }: { item: InternalSocialToast }) {
  const hasActor =
    (item.kind === "follow" || item.kind === "unfollow") &&
    Boolean(item.actorAvatarUrl || item.actorName || item.actorHandle);

  if (hasActor) {
    const validAvatar = isRenderableImageUrl(item.actorAvatarUrl) ? item.actorAvatarUrl : null;
    return (
      <span className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-white/15 text-[10px] font-bold text-white ring-1 ring-white/15 dark:bg-black/10 dark:text-[#0F1115] dark:ring-black/10">
        {validAvatar ? (
          <img src={validAvatar} alt="" className="size-full object-cover" />
        ) : (
          <span>{actorInitials(item.actorName, item.actorHandle)}</span>
        )}
      </span>
    );
  }

  const iconClass = "size-4 shrink-0 opacity-90";
  switch (item.kind) {
    case "follow":
      return <UserCheck className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "unfollow":
      return <UserMinus className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "repost":
    case "unrepost":
      return <Repeat2 className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "bookmark":
    case "unbookmark":
      return (
        <Bookmark
          className={cn(iconClass, item.kind === "bookmark" && "fill-current")}
          strokeWidth={2}
          aria-hidden="true"
        />
      );
    case "copy":
      return <Link2 className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "reply":
      return <MessageCircle className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "post":
      return <Send className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "delete":
      return <Trash2 className={iconClass} strokeWidth={2} aria-hidden="true" />;
    case "report":
      return <Flag className={iconClass} strokeWidth={2} aria-hidden="true" />;
    default:
      return <Check className={iconClass} strokeWidth={2.2} aria-hidden="true" />;
  }
}

function SocialSnackbarItem({
  item,
  onManualClose,
}: {
  item: InternalSocialToast;
  onManualClose: (item: InternalSocialToast) => void;
}) {
  const [paused, setPaused] = useState(false);

  // Jeda auto-dismiss saat kursor atau fokus keyboard berada di dalam snackbar
  // (modern-web-guidance: persistent-toast-notifications).
  useEffect(() => {
    if (paused || item.duration === Infinity) return;
    const timer = window.setTimeout(() => dismissSocialToast(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [paused, item.id, item.duration]);

  return (
    <div
      data-social-toast-id={item.id}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
      className={cn(
        "social-snackbar-pill pointer-events-auto flex w-fit max-w-[min(calc(100vw-1.5rem),26rem)] flex-wrap items-center gap-2.5 rounded-full border px-3.5 py-2 text-[13px] font-medium leading-snug tracking-[-0.01em]",
        "border-white/12 bg-[#141414]/96 text-white shadow-[0_10px_28px_rgba(0,0,0,0.28)] backdrop-blur-md",
        "dark:border-black/10 dark:bg-[#F4F4F5]/96 dark:text-[#0F1115] dark:shadow-[0_10px_28px_rgba(0,0,0,0.45)]",
        "animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none",
      )}
    >
      <SocialPillLeading item={item} />

      <span className="min-w-0 break-words">{item.message}</span>

      {item.action ? (
        item.action.to ? (
          <Link
            to={item.action.to as never}
            params={item.action.params as never}
            onClick={() => dismissSocialToast(item.id)}
            className="ml-0.5 inline-flex min-h-7 shrink-0 items-center rounded-full px-2 text-xs font-semibold text-white/90 underline-offset-2 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 dark:text-[#0F1115] dark:hover:bg-black/10 dark:focus-visible:ring-black/50"
          >
            {item.action.label}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => {
              const fn = item.action?.onClick;
              dismissSocialToast(item.id);
              void fn?.();
            }}
            className="ml-0.5 inline-flex min-h-7 shrink-0 items-center rounded-full px-2 text-xs font-semibold text-white/90 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 dark:text-[#0F1115] dark:hover:bg-black/10 dark:focus-visible:ring-black/50"
          >
            {item.action.label}
          </button>
        )
      ) : null}

      <button
        type="button"
        aria-label="Tutup notifikasi"
        onClick={() => onManualClose(item)}
        className="-mr-1 grid size-7 shrink-0 place-items-center rounded-full text-white/55 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 dark:text-[#0F1115]/55 dark:hover:bg-black/10 dark:hover:text-[#0F1115] dark:focus-visible:ring-black/50"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Host tunggal untuk seluruh snackbar sosial Teras.
 * Menggunakan popover="manual" pada Top Layer bila didukung browser (dengan fallback fixed),
 * sehingga selalu tampil bersih di bawah-tengah tanpa terpotong z-index maupun light-dismiss.
 */
export function SocialSnackbarHost() {
  const items = useSyncExternalStore(subscribe, getSnapshot, () => []);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [popoverReady, setPopoverReady] = useState(false);

  // Pasang atribut popover="manual" hanya di sisi client setelah hydration (zero SSR mismatch)
  // dan gunakan setAttribute() sesuai pedoman modern-web-guidance: persistent-toast-notifications.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover")) {
      el.setAttribute("popover", "manual");
      setPopoverReady(true);
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !popoverReady) return;
    if (items.length > 0) {
      if (!el.matches(":popover-open")) {
        try {
          el.showPopover();
        } catch {
          /* abaikan bila sudah terbuka */
        }
      }
    } else if (el.matches(":popover-open")) {
      try {
        el.hidePopover();
      } catch {
        /* abaikan bila sudah tertutup */
      }
    }
  }, [items.length, popoverReady]);

  function handleManualClose(closed: InternalSocialToast) {
    const activeInside =
      typeof document !== "undefined" &&
      containerRef.current?.contains(document.activeElement);
    const remaining = queue.filter((t) => t.id !== closed.id);
    dismissSocialToast(closed.id);

    if (activeInside) {
      window.requestAnimationFrame(() => {
        if (remaining.length > 0 && containerRef.current) {
          const nextBtn = containerRef.current.querySelector<HTMLElement>("button, a");
          nextBtn?.focus();
        } else if (closed.triggerEl && closed.triggerEl.isConnected) {
          closed.triggerEl.focus();
        }
      });
    }
  }

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Status aktivitas Teras"
      className={cn(
        "social-snackbar-region pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] top-auto z-50 mx-auto flex w-fit max-w-full flex-col items-center gap-2 border-0 bg-transparent p-0 shadow-none md:bottom-7",
        !popoverReady && items.length === 0 && "hidden",
      )}
    >
      {items.map((item) => (
        <SocialSnackbarItem key={item.id} item={item} onManualClose={handleManualClose} />
      ))}
    </div>
  );
}
