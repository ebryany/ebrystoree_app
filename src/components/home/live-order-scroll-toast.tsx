import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Briefcase, CheckCircle2, Package, X, Zap } from "lucide-react";

import {
  formatRelativeTimeId,
  type PublicRecentOrder,
  type PublicRecentOrderKind,
} from "@/lib/community-proof";
import { listPublicRecentOrders } from "@/lib/community-proof.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

export const homeRecentOrdersQuery = queryOptions({
  queryKey: ["home-recent-orders"],
  queryFn: () => listPublicRecentOrders(),
  staleTime: 120_000,
});

const MUTE_STORAGE_KEY = "ebry:home-order-toast:muted";
const FIRST_SCROLL_THRESHOLD_PX = 340;
const NEXT_SCROLL_DELTA_PX = 420;
const COOLDOWN_MS = 24_000;
const VISIBLE_DURATION_MS = 5_600;
const MAX_TOASTS_PER_SESSION = 5;

const KIND_META: Record<
  PublicRecentOrderKind,
  { label: string; icon: typeof Package }
> = {
  product: { label: "Produk Digital", icon: Package },
  service: { label: "Jasa Seller", icon: Briefcase },
  ppob: { label: "TerasPPOB", icon: Zap },
};

function hasOpenModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector("dialog[open]"));
}

function readMutedFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMutedFlag(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(MUTE_STORAGE_KEY, "1");
  } catch {
    /* abaikan jika storage diblokir */
  }
}

function announceToast(message: string, fallbackSetter: (msg: string) => void) {
  const doc = typeof document !== "undefined" ? (document as Document & { ariaNotify?: (text: string) => void }) : null;
  if (doc && typeof doc.ariaNotify === "function") {
    try {
      doc.ariaNotify(message);
      return;
    } catch {
      /* lanjut ke fallback live region */
    }
  }
  fallbackSetter(message);
}

/**
 * Notifikasi aktivitas pesanan nyata Ebrystore yang muncul sesekali saat pengunjung menggulir.
 *
 * Prinsip UX & Modern Web Guidance (`persistent-toast-notifications`):
 * - Hanya menampilkan transaksi nyata (bila kosong, tidak merender apa pun).
 * - Muncul pertama kali setelah pengguna menggulir melewati hero (>= 340px), lalu hanya
 *   muncul lagi setelah pengguna menggulir cukup jauh (>= 420px) DAN jeda >= 24 detik
 *   (maksimal 5 kali per sesi).
 * - Memakai `popover="manual"` di dalam kontainer `role="region"`, jeda otomatis saat kursor
 *   hover atau fokus keyboard di dalam toast, disembunyikan otomatis saat `<dialog open>` aktif,
 *   dan tombol tutup menyembunyikan untuk seluruh sesi di `sessionStorage`.
 */
export function LiveOrderScrollToast() {
  const toastId = useId();
  const { data } = useQuery(homeRecentOrdersQuery);
  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const popoverRef = useRef<HTMLDivElement>(null);
  const autoHideTimerRef = useRef<number | null>(null);
  const shownCountRef = useRef(0);
  const nextIndexRef = useRef(0);
  const lastDismissedAtRef = useRef(0);
  const lastDismissedScrollYRef = useRef(0);
  const isPausedRef = useRef(false);
  const isVisibleRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [muted, setMuted] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PublicRecentOrder | null>(null);
  const [visible, setVisible] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [supportsPopover, setSupportsPopover] = useState(true);

  useEffect(() => {
    setMuted(readMutedFlag());
    if (typeof HTMLElement !== "undefined") {
      setSupportsPopover(Object.hasOwn(HTMLElement.prototype, "popover"));
    }
  }, []);

  const clearAutoHide = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
  }, []);

  const hideToast = useCallback(
    (restoreFocus: boolean) => {
      clearAutoHide();
      const el = popoverRef.current;
      const hadFocusInside = Boolean(
        el && typeof document !== "undefined" && el.contains(document.activeElement),
      );
      if (el && supportsPopover && typeof el.hidePopover === "function") {
        try {
          if (el.matches(":popover-open")) {
            el.hidePopover();
          }
        } catch {
          /* abaikan bila sudah tertutup */
        }
      }
      isVisibleRef.current = false;
      setVisible(false);
      lastDismissedAtRef.current = Date.now();
      lastDismissedScrollYRef.current = typeof window !== "undefined" ? window.scrollY : 0;

      if (restoreFocus && hadFocusInside && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }
    },
    [clearAutoHide, supportsPopover],
  );

  const scheduleAutoHide = useCallback(
    (delayMs = VISIBLE_DURATION_MS) => {
      clearAutoHide();
      if (isPausedRef.current) return;
      autoHideTimerRef.current = window.setTimeout(() => {
        const el = popoverRef.current;
        const focusInside = Boolean(
          el && typeof document !== "undefined" && el.contains(document.activeElement),
        );
        if (isPausedRef.current || focusInside) {
          return;
        }
        hideToast(false);
      }, delayMs);
    },
    [clearAutoHide, hideToast],
  );

  const showNextOrder = useCallback(() => {
    if (muted || items.length === 0) return;
    if (isVisibleRef.current) return;
    if (shownCountRef.current >= MAX_TOASTS_PER_SESSION) return;
    if (hasOpenModalDialog()) return;

    const order = items[nextIndexRef.current % items.length];
    if (!order) return;

    nextIndexRef.current += 1;
    shownCountRef.current += 1;
    isVisibleRef.current = true;
    setActiveOrder(order);
    setVisible(true);

    const timeLabel = formatRelativeTimeId(order.occurredAt);
    const spoken = `${order.buyerName} memesan ${order.itemTitle}, ${timeLabel}.${
      order.href ? " Tautan tersedia." : ""
    }`;
    announceToast(spoken, setLiveAnnouncement);
  }, [items, muted]);

  // Sinkronkan state `visible` ke native Popover API (`popover="manual"`)
  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    if (visible && activeOrder) {
      if (supportsPopover && typeof el.showPopover === "function") {
        try {
          if (!el.matches(":popover-open")) {
            el.showPopover();
          }
        } catch {
          /* fallback CSS tetap berjalan */
        }
      }
      scheduleAutoHide();
    }
    return () => clearAutoHide();
  }, [activeOrder, clearAutoHide, scheduleAutoHide, supportsPopover, visible]);

  // Sembunyikan segera jika ada modal `<dialog open>` dibuka di halaman
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      if (isVisibleRef.current && hasOpenModalDialog()) {
        hideToast(false);
      }
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => observer.disconnect();
  }, [hideToast]);

  // Pemicu gulir pasif: muncul sekali-sekali hanya ketika pengunjung benar-benar scroll
  useEffect(() => {
    if (muted || items.length === 0 || typeof window === "undefined") return;

    let rafId = 0;

    const evaluateScroll = () => {
      rafId = 0;
      if (isVisibleRef.current) return;
      if (shownCountRef.current >= MAX_TOASTS_PER_SESSION) return;
      if (hasOpenModalDialog()) return;

      const y = window.scrollY;
      if (shownCountRef.current === 0) {
        if (y >= FIRST_SCROLL_THRESHOLD_PX) {
          showNextOrder();
        }
        return;
      }

      const elapsed = Date.now() - lastDismissedAtRef.current;
      const scrollDelta = Math.abs(y - lastDismissedScrollYRef.current);
      if (elapsed >= COOLDOWN_MS && scrollDelta >= NEXT_SCROLL_DELTA_PX) {
        showNextOrder();
      }
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(evaluateScroll);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [items.length, muted, showNextOrder]);

  const handleManualDismiss = useCallback(() => {
    writeMutedFlag();
    setMuted(true);
    hideToast(true);
  }, [hideToast]);

  if (items.length === 0) return null;

  const order = activeOrder ?? items[0];
  const meta = KIND_META[order.itemKind];
  const KindIcon = meta.icon;
  const relativeTime = formatRelativeTimeId(order.occurredAt);
  const showThumb = isRenderableImageUrl(order.thumbnailUrl);

  return (
    <div
      role="region"
      aria-label="Aktivitas pesanan terbaru Ebrystore"
      className="pointer-events-none"
    >
      {/* Fallback live region untuk browser tanpa ariaNotify() */}
      <p className="sr-only">Pengumuman aktivitas pesanan</p>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div
        ref={popoverRef}
        id={toastId}
        popover="manual"
        data-fallback-open={!supportsPopover && visible ? "true" : undefined}
        onPointerEnter={() => {
          isPausedRef.current = true;
          clearAutoHide();
        }}
        onPointerLeave={() => {
          isPausedRef.current = false;
          if (isVisibleRef.current) scheduleAutoHide(2_800);
        }}
        onFocusCapture={(e) => {
          if (!popoverRef.current?.contains(e.relatedTarget as Node | null)) {
            previousFocusRef.current = e.relatedTarget as HTMLElement | null;
          }
          isPausedRef.current = true;
          clearAutoHide();
        }}
        onBlurCapture={(e) => {
          if (!popoverRef.current?.contains(e.relatedTarget as Node | null)) {
            isPausedRef.current = false;
            if (isVisibleRef.current) scheduleAutoHide(2_400);
          }
        }}
        className="ebry-order-toast pointer-events-auto"
      >
        <div className="group relative flex items-center gap-3 rounded-2xl border border-border/90 bg-card/95 p-3 pr-2.5 text-card-foreground shadow-[0_18px_42px_-16px_rgba(15,23,42,0.24),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-xl dark:border-border dark:bg-card/95 dark:shadow-[0_22px_46px_-14px_rgba(0,0,0,0.65)]">
          {/* Thumbnail produk nyata atau lencana kategori monokrom */}
          <div className="relative shrink-0">
            {showThumb ? (
              <img
                src={optimizedMediaUrl(order.thumbnailUrl!, 96)}
                alt=""
                width={44}
                height={44}
                loading="lazy"
                decoding="async"
                className="size-11 rounded-xl border border-border/75 object-cover bg-surface"
              />
            ) : (
              <span
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-xl border border-border/75 bg-[#111418] text-white dark:bg-foreground dark:text-background"
              >
                <KindIcon className="size-4.5" strokeWidth={2} />
              </span>
            )}
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 grid size-4.5 place-items-center rounded-full border-2 border-card bg-[#111418] text-white dark:bg-foreground dark:text-background"
            >
              <CheckCircle2 className="size-2.5" strokeWidth={2.6} />
            </span>
          </div>

          {/* Informasi pesanan */}
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] leading-snug text-muted-foreground">
              <span className="font-semibold text-foreground">{order.buyerName}</span>{" "}
              <span>baru saja pesan</span>
            </p>
            {order.href === "/terasppob" ? (
              <Link
                to="/terasppob"
                onClick={() => hideToast(false)}
                className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded text-[13px] font-semibold leading-snug text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{order.itemTitle}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ) : order.href?.startsWith("/produk/") ? (
              <Link
                to="/produk/$slug"
                params={{ slug: order.href.slice("/produk/".length) }}
                onClick={() => hideToast(false)}
                className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded text-[13px] font-semibold leading-snug text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{order.itemTitle}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ) : order.href?.startsWith("/jasa/") ? (
              <Link
                to="/jasa/$id"
                params={{ id: order.href.slice("/jasa/".length) }}
                onClick={() => hideToast(false)}
                className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded text-[13px] font-semibold leading-snug text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{order.itemTitle}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ) : (
              <p className="mt-0.5 truncate text-[13px] font-semibold leading-snug text-foreground">
                {order.itemTitle}
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center rounded-md border border-border/80 bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                {meta.label}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{relativeTime}</span>
            </div>
          </div>

          {/* Tombol tutup eksplisit dengan popoverTargetAction="hide" */}
          <button
            type="button"
            popoverTarget={toastId}
            popoverTargetAction="hide"
            onClick={handleManualDismiss}
            aria-label="Sembunyikan notifikasi pesanan terbaru"
            className={cn(
              "grid size-9 shrink-0 place-items-center self-start rounded-xl text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
            )}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
