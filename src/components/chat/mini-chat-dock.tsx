import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  MetaChatsCircleIcon as MessagesSquare,
  MetaCloseIcon as X,
  MetaMaximizeIcon as Maximize2,
  MetaMinusIcon as Minus,
  MetaSpinnerIcon as Loader2,
} from "@/components/icons/meta-icons";

const LazyInquiryThread = lazy(() =>
  import("@/components/inquiry/inquiry-thread").then((mod) => ({ default: mod.InquiryThread })),
);

type MiniChatPayload = {
  inquiryId: string;
  title?: string;
};

const MINI_CHAT_EVENT = "ebry:open-mini-chat";
let mountedMiniDock = false;

/**
 * Open a conversation inside the floating desktop Mini Chat Dock (`lg+`)
 * so users browsing Teras or Etalase can message a store without losing scroll position.
 * Returns `false` on mobile or when already on `/dashboard/chat*` so callers navigate normally.
 */
export function openMiniChat(payload: MiniChatPayload): boolean {
  if (typeof window === "undefined" || !mountedMiniDock) return false;
  if (!window.matchMedia("(min-width: 64rem)").matches) return false;
  if (window.location.pathname.startsWith("/dashboard/chat")) return false;
  window.dispatchEvent(new CustomEvent<MiniChatPayload>(MINI_CHAT_EVENT, { detail: payload }));
  return true;
}

/**
 * Floating Desktop Mini Chat Dock (bottom-right, `lg+`).
 * Lazily mounts `InquiryThread` only when opened so initial dashboard load pays zero cost.
 */
export function MiniChatDock() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [active, setActive] = useState<MiniChatPayload | null>(null);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    mountedMiniDock = true;
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<MiniChatPayload>).detail;
      if (!detail?.inquiryId) return;
      setActive(detail);
      setMinimized(false);
    };
    window.addEventListener(MINI_CHAT_EVENT, onOpen);
    return () => {
      mountedMiniDock = false;
      window.removeEventListener(MINI_CHAT_EVENT, onOpen);
    };
  }, []);

  // Auto-close dock when user navigates to full Chat page
  useEffect(() => {
    if (pathname.startsWith("/dashboard/chat")) {
      setActive(null);
    }
  }, [pathname]);

  if (!active || pathname.startsWith("/dashboard/chat")) return null;

  return (
    <aside
      aria-label="Jendela chat ringkas"
      className="fixed bottom-4 right-4 z-40 hidden w-[380px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_20px_54px_-18px_rgba(10,10,11,0.28)] dark:shadow-[0_24px_60px_-16px_rgba(0,0,0,0.78)] lg:flex"
    >
      <div className="flex min-h-11 items-center justify-between gap-2 border-b border-border bg-[#0A0A0B] px-3 text-[#FBFBFA] dark:bg-[#141518] dark:text-[#EDEDEF]">
        <button
          type="button"
          onClick={() => setMinimized((m) => !m)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded text-left text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432]"
        >
          <MessagesSquare active className="size-4 shrink-0 text-[#C6F432]" aria-hidden="true" />
          <span className="truncate">{active.title || "Chat Toko"}</span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <Link
            to="/dashboard/chat/$id"
            params={{ id: active.inquiryId }}
            onClick={() => setActive(null)}
            aria-label="Buka percakapan layar penuh"
            title="Buka di halaman Chat"
            className="grid size-8 place-items-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432]"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={minimized ? "Tampilkan jendela chat" : "Minimalkan jendela chat"}
            title={minimized ? "Tampilkan" : "Minimalkan"}
            className="grid size-8 place-items-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432]"
          >
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setActive(null)}
            aria-label="Tutup jendela chat ringkas"
            title="Tutup"
            className="grid size-8 place-items-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!minimized ? (
        <div className="buyer-chat h-[460px] w-full overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Memuat percakapan...</span>
              </div>
            }
          >
            <LazyInquiryThread
              key={active.inquiryId}
              id={active.inquiryId}
              mode="customer"
              embedded
              hideContextPanel
            />
          </Suspense>
        </div>
      ) : null}
    </aside>
  );
}
