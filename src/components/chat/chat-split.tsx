import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaCaretDownIcon as ChevronDown,
  MetaChatsCircleIcon as MessageSquare,
  MetaChevronLeftIcon as ChevronLeft,
  MetaCloseIcon as X,
  MetaDotsThreeVerticalIcon as MoreVertical,
  MetaMailIcon as Mail,
  MetaPinIcon as Pin,
  MetaPinSlashIcon as PinOff,
  MetaRefreshIcon as RefreshCw,
  MetaSearchIcon as Search,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import {
  listAllInquiries,
  listInquiryUnreadCounts,
  listMyInquiries,
  listSellerInquiries,
  markInquiryUnread,
} from "@/lib/inquiries.functions";
import { cn } from "@/lib/utils";
import { ChatListItemContent } from "./chat-list-item";
import { broadcastReadChange, subscribeChatSync, usePinnedChats } from "./chat-prefs";

type Mode = "customer" | "seller" | "staff";
type SidebarFilter = "all" | "unread" | "open" | "closed" | "pinned";

// Query key sama dengan halaman daftar masing-masing supaya cache dipakai bersama.
const LIST_KEY: Record<Mode, readonly unknown[]> = {
  customer: ["inquiry-list"],
  seller: ["seller-inquiries", "all"],
  staff: ["admin-inquiries", "all"],
};

const ROW_CLASS =
  "block min-w-0 flex-1 px-3.5 py-2.5 transition-colors hover:bg-[var(--wa-panel-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Link baris bertipe literal per mode (route TanStack harus literal). */
function RowLink({
  mode,
  id,
  active,
  children,
}: {
  mode: Mode;
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  const modern = mode === "customer" || mode === "seller";
  const className = cn(
    modern
      ? "block min-w-0 flex-1 px-4 py-3.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      : ROW_CLASS,
    active &&
      (modern
        ? "bg-primary/8"
        : "bg-[var(--wa-panel-active)] hover:bg-[var(--wa-panel-active)]"),
  );
  const current = active ? ("page" as const) : undefined;
  if (mode === "customer")
    return (
      <Link
        to="/dashboard/chat/$id"
        params={{ id }}
        className={className}
        aria-current={current}
        data-chat-id={id}
      >
        {children}
      </Link>
    );
  if (mode === "seller")
    return (
      <Link
        to="/seller/chat/$id"
        params={{ id }}
        className={className}
        aria-current={current}
        data-chat-id={id}
      >
        {children}
      </Link>
    );
  return (
    <Link to="/admin/chat/$id" params={{ id }} className={className} aria-current={current}>
      {children}
    </Link>
  );
}

function ChatSidebar({ mode, activeId }: { mode: Mode; activeId?: string | null }) {
  const buyer = mode === "customer";
  const modern = mode === "customer" || mode === "seller";
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<SidebarFilter>("all");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listOffset = useRef(0);
  const { pinnedIds, isPinned, togglePin } = usePinnedChats(user?.id);

  // The buyer & seller inbox stays mounted while the mobile thread is open.
  useLayoutEffect(() => {
    if (modern && !activeId && listRef.current) listRef.current.scrollTop = listOffset.current;
  }, [modern, activeId]);

  useEffect(() => {
    // Di portal admin (`mode === "staff"`), Ctrl+K dicadangkan untuk Admin Command Palette.
    if (mode === "staff") return;
    const onKey = (e: KeyboardEvent) => {
      const input = searchInputRef.current;
      if (
        input?.getClientRects().length &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        input.focus();
        input.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const fetchMine = useServerFn(listMyInquiries);
  const fetchSeller = useServerFn(listSellerInquiries);
  const fetchAll = useServerFn(listAllInquiries);
  const fetchUnread = useServerFn(listInquiryUnreadCounts);
  const setUnread = useServerFn(markInquiryUnread);

  const listQ = useQuery({
    queryKey: LIST_KEY[mode],
    queryFn: (): Promise<{ items: any[]; error: string | null }> =>
      mode === "customer"
        ? fetchMine({})
        : mode === "seller"
          ? fetchSeller({ data: { status: "all" } })
          : fetchAll({ data: { status: "all" } }),
  });
  const unreadQ = useQuery({ queryKey: ["inquiry-unread"], queryFn: () => fetchUnread({}) });

  useRealtimeRefresh({
    channel: `chat-split-${mode}`,
    tables: ["product_inquiries", "product_inquiry_messages"],
    keys: [LIST_KEY[mode] as unknown[], ["inquiry-unread"]],
  });

  useEffect(() => {
    return subscribeChatSync((ev) => {
      if (ev.type === "read-changed") {
        void queryClient.invalidateQueries({ queryKey: ["inquiry-unread"] });
        void queryClient.invalidateQueries({ queryKey: LIST_KEY[mode] });
      }
    });
  }, [mode, queryClient]);

  const unreadById = useMemo(
    () => new Map((unreadQ.data?.items ?? []).map((row) => [row.inquiry_id, Number(row.unread)])),
    [unreadQ.data?.items],
  );

  const allItems = useMemo(() => (listQ.data?.items ?? []) as any[], [listQ.data?.items]);
  const unreadTotal = useMemo(
    () => allItems.filter((i) => (unreadById.get(i.id) ?? 0) > 0).length,
    [allItems, unreadById],
  );
  const openTotal = useMemo(
    () => allItems.filter((i) => i.status === "open" || (buyer && i.status === "answered")).length,
    [allItems, buyer],
  );
  const pinnedTotal = useMemo(
    () => allItems.filter((i) => pinnedIds.includes(i.id)).length,
    [allItems, pinnedIds],
  );

  const items = useMemo(() => {
    const q = term.trim().toLowerCase();
    const filtered = allItems.filter((i) => {
      if (filter === "unread" && !(unreadById.get(i.id) ?? 0)) return false;
      if (filter === "open" && (buyer ? i.status === "closed" : i.status !== "open")) return false;
      if (filter === "closed" && i.status !== "closed") return false;
      if (filter === "pinned" && !pinnedIds.includes(i.id)) return false;
      if (!q) return true;
      return `${i.store_name ?? ""} ${i.customer_name ?? ""} ${i.subject ?? ""} ${i.last_message_body ?? ""}`
        .toLowerCase()
        .includes(q);
    });
    const pinIndex = new Map(pinnedIds.map((pid, idx) => [pid, idx]));
    return [...filtered].sort((a, b) => {
      const pa = pinIndex.has(a.id) ? pinIndex.get(a.id)! : 9999;
      const pb = pinIndex.has(b.id) ? pinIndex.get(b.id)! : 9999;
      if (pa !== pb) return pa - pb;
      return new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime();
    });
  }, [allItems, buyer, filter, term, unreadById, pinnedIds]);

  async function handleMarkUnread(inquiryId: string) {
    const res = await setUnread({ data: { inquiryId } });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    broadcastReadChange(inquiryId);
    await queryClient.invalidateQueries({ queryKey: ["inquiry-unread"] });
    await queryClient.invalidateQueries({ queryKey: LIST_KEY[mode] });
    toast.success("Ditandai belum dibaca.");
  }

  const filterTabs: Array<{ id: SidebarFilter; label: string; count?: number }> =
    mode === "seller"
      ? [
          { id: "all", label: "Semua" },
          { id: "unread", label: "Belum dibaca", count: unreadTotal },
          { id: "open", label: "Terbuka", count: openTotal },
          { id: "closed", label: "Ditutup" },
          ...(pinnedTotal > 0
            ? [{ id: "pinned" as const, label: "Disematkan", count: pinnedTotal }]
            : []),
        ]
      : mode === "customer"
        ? [
            { id: "all", label: "Semua" },
            { id: "unread", label: "Belum dibaca", count: unreadTotal },
            { id: "open", label: "Aktif", count: openTotal },
            ...(pinnedTotal > 0
              ? [{ id: "pinned" as const, label: "Disematkan", count: pinnedTotal }]
              : []),
          ]
        : [
            { id: "all", label: "Semua" },
            { id: "unread", label: "Belum dibaca", count: unreadTotal },
          ];
  const waiting = listQ.isPending || (modern && filter === "unread" && unreadQ.isPending);
  const failed =
    modern && (listQ.isError || listQ.data?.error || (filter === "unread" && unreadQ.isError));

  function resetListPosition() {
    listOffset.current = 0;
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  return (
    <aside
      className={cn(
        "shrink-0 flex-col",
        modern
          ? "min-h-0 w-full bg-card lg:flex lg:w-80 lg:border-r lg:border-border xl:w-[22rem]"
          : "hidden w-[340px] border-r border-[var(--wa-border)] bg-[var(--wa-panel)] lg:flex xl:w-[390px]",
        modern && (activeId ? "hidden" : "flex"),
      )}
    >
      {modern ? (
        <header className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-4 lg:min-h-[3.75rem] lg:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {buyer ? (
              <Link
                to="/dashboard"
                aria-label="Kembali ke Teras"
                className="-ml-2 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/seller"
                aria-label="Kembali ke Ringkasan Toko"
                className="-ml-2 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </Link>
            )}
            <span className="hidden size-8 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary lg:grid">
              <MessageSquare className="size-4" aria-hidden="true" />
            </span>
            {activeId ? (
              <h2 className="font-display text-lg font-bold tracking-tight text-foreground">
                {buyer ? "Pesan" : "Chat Pelanggan"}
              </h2>
            ) : (
              <h1 className="font-display text-lg font-bold tracking-tight text-foreground">
                {buyer ? "Pesan" : "Chat Pelanggan"}
              </h1>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {unreadTotal > 0 ? (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold tabular-nums text-primary-foreground">
                {unreadTotal > 99 ? "99+" : unreadTotal}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void listQ.refetch();
                void unreadQ.refetch();
              }}
              aria-label="Muat ulang daftar percakapan"
              className="grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw
                className={cn("size-4", listQ.isFetching && "animate-spin")}
                aria-hidden="true"
              />
            </button>
          </div>
        </header>
      ) : (
        <div className="flex h-[60px] shrink-0 items-center justify-between border-b border-[var(--wa-border)] bg-[var(--wa-chrome)] px-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-[var(--wa-action)] text-[var(--wa-action-fg)]">
              <MessageSquare className="size-[18px]" aria-hidden="true" />
            </span>
            <h2 className="font-display text-[17px] font-bold tracking-tight text-[var(--wa-in-fg)]">
              Chat
            </h2>
          </div>

          <div className="flex items-center gap-1">
            {unreadTotal > 0 ? (
              <span className="rounded-full bg-[var(--wa-unread)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--wa-unread-fg)]">
                {unreadTotal > 99 ? "99+" : unreadTotal}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void listQ.refetch();
                void unreadQ.refetch();
              }}
              aria-label="Muat ulang daftar percakapan"
              className="grid size-10 place-items-center rounded-full text-[var(--wa-in-meta)] transition-colors hover:bg-black/5 hover:text-[var(--wa-in-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
            >
              <RefreshCw
                className={cn("size-4", listQ.isFetching && "animate-spin")}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      )}

      <div
        className={
          modern
            ? "shrink-0 border-b border-border px-4 pt-2 lg:px-5"
            : "border-b border-[var(--wa-border)] bg-[var(--wa-panel)] px-3 py-2"
        }
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--wa-in-meta)]"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={term}
            onChange={(e) => {
              if (modern) resetListPosition();
              setTerm(e.target.value);
            }}
            placeholder={
              buyer
                ? "Cari toko, produk, atau pesan"
                : mode === "seller"
                  ? "Cari pembeli, produk, atau pesan"
                  : "Cari atau mulai chat..."
            }
            aria-label="Cari percakapan"
            data-chat-search={modern ? "" : undefined}
            className={cn(
              "w-full rounded-lg pl-9 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden",
              modern
                ? "h-11 border border-border bg-muted/45 text-base text-foreground placeholder:text-muted-foreground lg:text-sm"
                : "h-9 bg-[var(--wa-search)] pr-14 text-sm text-[var(--wa-in-fg)] placeholder:text-[var(--wa-in-meta)]",
              modern && (term ? "pr-11" : "pr-3"),
            )}
          />
          {!modern && !term ? (
            <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-[var(--wa-border)] bg-[var(--wa-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--wa-in-meta)] xl:inline-block">
              Ctrl K
            </kbd>
          ) : null}
          {term ? (
            <button
              type="button"
              onClick={() => {
                if (modern) {
                  resetListPosition();
                  searchInputRef.current?.focus();
                }
                setTerm("");
              }}
              aria-label="Hapus pencarian"
              className={cn(
                "absolute right-0 top-1/2 grid -translate-y-1/2 place-items-center rounded-lg text-[var(--wa-in-meta)] hover:text-[var(--wa-in-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                modern ? "size-11" : "size-8",
              )}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div
          role={modern ? "group" : "tablist"}
          aria-label="Filter percakapan"
          className={
            modern
              ? "mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              : "mt-2 flex flex-wrap gap-1.5"
          }
        >
          {filterTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role={modern ? undefined : "tab"}
              aria-pressed={modern ? filter === t.id : undefined}
              aria-selected={modern ? undefined : filter === t.id}
              onClick={() => {
                if (filter === t.id) return;
                if (modern) resetListPosition();
                setFilter(t.id);
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                modern
                  ? "min-h-9 rounded-full border px-3 text-xs [@media(pointer:coarse)]:min-h-11"
                  : "min-h-8 rounded-full px-3 text-xs",
                modern
                  ? filter === t.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground"
                  : filter === t.id
                    ? "bg-[var(--wa-pill-active)] text-[var(--wa-pill-active-fg)]"
                    : "bg-[var(--wa-search)] text-[var(--wa-in-meta)] hover:text-[var(--wa-in-fg)]",
              )}
            >
              <span>{t.label}</span>
              {t.count ? (
                <span
                  className={cn(
                    "tabular-nums",
                    modern &&
                      (filter === t.id
                        ? "text-[11px] opacity-90"
                        : "text-[11px] text-muted-foreground"),
                  )}
                >
                  {modern && t.count > 99 ? "99+" : t.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <ul
        ref={listRef}
        onScroll={
          modern
            ? (event) => {
                const list = event.currentTarget;
                if (list.clientHeight) listOffset.current = list.scrollTop;
              }
            : undefined
        }
        className={cn(
          "chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pb-4",
          modern ? "bg-card" : "bg-[var(--wa-panel)]",
        )}
        aria-label="Daftar percakapan"
        aria-busy={modern && waiting ? true : undefined}
      >
        {failed ? (
          <li className="px-5 py-8 text-center text-sm">
            <p role="status" className="text-muted-foreground">
              {listQ.isError || listQ.data?.error
                ? "Percakapan tidak dapat dimuat."
                : "Pesan belum dibaca tidak dapat dimuat."}
            </p>
            <button
              type="button"
              onClick={() => {
                void listQ.refetch();
                void unreadQ.refetch();
              }}
              className="mt-2 min-h-11 rounded-lg px-3 font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Coba lagi
            </button>
          </li>
        ) : waiting ? (
          <li className="p-4 text-sm text-[var(--wa-in-meta)]">Memuat percakapan...</li>
        ) : modern && allItems.length === 0 ? (
          <li className="px-6 py-9 text-center text-sm">
            <p className="font-semibold">
              {buyer ? "Belum ada percakapan" : "Belum ada chat pelanggan"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {buyer
                ? "Untuk menghubungi toko, buka produk atau jasa lalu pilih Chat."
                : "Pertanyaan pembeli tentang produk atau jasa Anda akan tampil di sini."}
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-x-1">
              {buyer ? (
                <>
                  <Link
                    to="/produk"
                    className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Lihat katalog produk
                  </Link>
                  <Link
                    to="/layanan"
                    className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Lihat jasa
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to="/seller/produk"
                    className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Kelola produk
                  </Link>
                  <Link
                    to="/seller/jasa"
                    className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Kelola jasa
                  </Link>
                </>
              )}
            </div>
          </li>
        ) : items.length === 0 ? (
          <li className="px-5 py-8 text-center text-sm text-[var(--wa-in-meta)]">
            {modern
              ? term.trim()
                ? "Tidak ada percakapan yang cocok."
                : filter === "pinned"
                  ? "Belum ada percakapan yang disematkan."
                  : filter === "closed"
                    ? "Belum ada percakapan yang ditutup."
                    : filter === "open"
                      ? buyer
                        ? "Belum ada percakapan aktif."
                        : "Tidak ada pertanyaan terbuka."
                      : "Semua pesan sudah dibaca."
              : term
                ? "Percakapan tidak ditemukan."
                : "Belum ada percakapan."}
          </li>
        ) : (
          items.map((item) => {
            const pinned = isPinned(item.id);
            const lastMine =
              mode === "customer"
                ? item.last_message_role === "customer"
                : item.last_message_role === "seller" || item.last_message_role === "staff";
            const partnerReadAt =
              mode === "customer" ? item.merchant_read_at : item.customer_read_at;
            const lastRead =
              lastMine &&
              Boolean(partnerReadAt) &&
              new Date(item.last_message_at).getTime() <= new Date(partnerReadAt).getTime();

            return (
              <li
                key={item.id}
                className={cn(
                  "group relative flex items-center",
                  modern
                    ? "border-b border-border/70 last:border-0"
                    : "after:pointer-events-none after:absolute after:bottom-0 after:left-[74px] after:right-0 after:h-px after:bg-[var(--wa-border)] last:after:hidden",
                )}
              >
                <RowLink mode={mode} id={item.id} active={item.id === activeId}>
                  <ChatListItemContent
                    buyer={modern}
                    title={
                      mode === "customer"
                        ? item.store_name || item.subject
                        : item.customer_name || item.subject
                    }
                    subtitle={
                      mode === "customer" && item.store_name
                        ? item.subject
                        : mode === "seller"
                          ? item.subject
                          : undefined
                    }
                    avatarUrl={mode === "customer" ? item.store_logo_url : null}
                    preview={item.last_message_body}
                    previewPrefix={lastMine ? "Anda:" : undefined}
                    lastMessageMine={lastMine}
                    lastMessageRead={lastRead}
                    lastMessageAt={item.last_message_at}
                    pinned={pinned}
                    unread={item.id === activeId ? 0 : (unreadById.get(item.id) ?? 0)}
                  />
                </RowLink>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Opsi percakapan ${item.subject}`}
                      className={
                        modern
                          ? "mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          : "absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-[var(--wa-panel)]/90 text-[var(--wa-in-meta)] opacity-0 shadow-xs transition-opacity hover:text-[var(--wa-in-fg)] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
                      }
                    >
                      {modern ? (
                        <MoreVertical className="size-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 rounded-xl p-1">
                    <DropdownMenuItem
                      className="min-h-10 gap-2 rounded-lg"
                      onSelect={() => togglePin(item.id)}
                    >
                      {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                      {pinned ? "Lepas sematan" : "Sematkan chat"}
                    </DropdownMenuItem>
                    {item.id !== activeId ? (
                      <DropdownMenuItem
                        className="min-h-10 gap-2 rounded-lg"
                        onSelect={() => void handleMarkUnread(item.id)}
                      >
                        <Mail className="size-4" /> Tandai belum dibaca
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
}

export function ChatSplit({
  mode,
  activeId,
  children,
}: {
  mode: Mode;
  activeId?: string | null;
  children: ReactNode;
}) {
  const modern = mode === "customer" || mode === "seller";
  const splitRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const lastActiveId = useRef(activeId);

  useLayoutEffect(() => {
    const previous = lastActiveId.current;
    lastActiveId.current = activeId;
    if (!modern || previous === activeId || window.matchMedia("(min-width: 64rem)").matches) return;

    if (activeId) {
      detailRef.current?.focus({ preventScroll: true });
    } else if (previous) {
      const split = splitRef.current;
      const row = split?.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(previous)}"]`);
      const search = split?.querySelector<HTMLElement>("[data-chat-search]");
      (row ?? search)?.focus({ preventScroll: true });
    }
  }, [activeId, modern]);

  return (
    <div
      ref={splitRef}
      className={
        modern
          ? cn(
              "buyer-chat mx-auto max-w-2xl border-border/80 bg-card sm:rounded-2xl sm:border md:overflow-hidden lg:flex lg:h-[calc(100dvh-7rem)] lg:min-h-[26rem] lg:max-w-none lg:overflow-hidden",
              activeId
                ? "max-md:border-0"
                : mode === "seller"
                  ? "flex h-[calc(100dvh-7.75rem-env(safe-area-inset-bottom,0px))] min-h-[18rem] overflow-hidden md:h-[calc(100dvh-13rem)]"
                  : "flex h-[calc(100dvh-9.5rem)] min-h-[18rem] overflow-hidden md:h-[calc(100dvh-13rem)]",
            )
          : "lg:flex lg:h-[calc(100dvh-7.5rem)] lg:min-h-[36rem] lg:overflow-hidden lg:rounded-xl lg:border lg:border-[var(--wa-border)] lg:bg-[var(--wa-panel)] lg:shadow-[var(--elev-2)]"
      }
    >
      <ChatSidebar mode={mode} activeId={activeId} />
      <div
        ref={detailRef}
        role={modern && activeId ? "region" : undefined}
        aria-label={modern && activeId ? "Percakapan" : undefined}
        tabIndex={modern && activeId ? -1 : undefined}
        className={cn("min-w-0 flex-1", modern && (activeId ? "outline-none" : "hidden lg:block"))}
      >
        {children}
      </div>
    </div>
  );
}
