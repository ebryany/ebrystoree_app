import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  BriefcaseBusiness,
  Loader2,
  MessagesSquare,
  Package,
  ReceiptText,
  Search,
  ShoppingCart,
  Store,
  X,
} from "@/components/icons/lucide-compat";

import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { TerasMark } from "@/components/threads/teras-brand";
import { formatRupiah } from "@/lib/format";
import { listMyInquiries, searchShareableCatalog } from "@/lib/inquiries.functions";
import { listThreadsFeed } from "@/lib/social-threads.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

type OmniTab = "all" | "catalog" | "teras" | "chat";

const OMNI_TABS: Array<{ id: OmniTab; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "catalog", label: "Produk & Jasa" },
  { id: "teras", label: "Teras" },
  { id: "chat", label: "Chat" },
];

const QUICK_DESTINATIONS = [
  { to: "/dashboard", label: "Teras", hint: "Linimasa & komunitas", icon: "teras" as const },
  { to: "/produk", label: "Katalog Produk", hint: "Semua produk digital", icon: "product" as const },
  { to: "/layanan", label: "Jasa Seller", hint: "Desain, website, konten", icon: "service" as const },
  { to: "/dashboard/chat", label: "Chat Toko", hint: "Percakapan langsung", icon: "chat" as const },
  { to: "/dashboard/pesanan", label: "Pesanan Saya", hint: "Status & tagihan", icon: "order" as const },
  { to: "/dashboard/notifikasi", label: "Notifikasi", hint: "Transaksi & komunitas", icon: "notif" as const },
] as const;

/**
 * Unified Omni-Search Command Dialog (`Ctrl+K` / `Cmd+K`) across Produk, Jasa, Teras, and Chat.
 * Uses native modal `<dialog>` with `closedby="any"` + progressive light-dismiss fallback.
 */
export function OmniSearchDialog() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();

  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [tab, setTab] = useState<OmniTab>("all");

  const searchCatalogFn = useServerFn(searchShareableCatalog);
  const searchFeedFn = useServerFn(listThreadsFeed);
  const listChatFn = useServerFn(listMyInquiries);

  // Debounce user input for calm network usage
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(term.trim()), 200);
    return () => window.clearTimeout(t);
  }, [term]);

  // Listen to custom event + global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      // Preserve local chat search shortcut when already inside /dashboard/chat
      if (pathname.startsWith("/dashboard/chat")) return;
      e.preventDefault();
      setOpen((prev) => !prev);
    };
    window.addEventListener("ebry:open-omni-search", onOpen);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("ebry:open-omni-search", onOpen);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pathname]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Progressive light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const hasQuery = debounced.length >= 2;

  const catalogQ = useQuery({
    queryKey: ["omni-catalog", debounced],
    queryFn: () => searchCatalogFn({ data: { q: debounced } }),
    enabled: open && hasQuery && (tab === "all" || tab === "catalog"),
    staleTime: 20_000,
  });

  const terasQ = useQuery({
    queryKey: ["omni-teras", debounced],
    queryFn: () => searchFeedFn({ data: { tab: "for_you", q: debounced } }),
    enabled: open && hasQuery && (tab === "all" || tab === "teras"),
    staleTime: 20_000,
  });

  const chatsQ = useQuery({
    queryKey: ["inquiry-list"],
    queryFn: () => listChatFn({}),
    enabled: open && hasQuery && (tab === "all" || tab === "chat"),
    staleTime: 30_000,
  });

  const products = catalogQ.data?.products ?? [];
  const services = catalogQ.data?.services ?? [];
  const posts = useMemo(() => (terasQ.data?.items ?? []).slice(0, 5), [terasQ.data?.items]);
  const chats = useMemo(() => {
    if (!hasQuery) return [];
    const q = debounced.toLowerCase();
    return ((chatsQ.data?.items ?? []) as any[])
      .filter((c) =>
        `${c.store_name ?? ""} ${c.subject ?? ""} ${c.last_message_body ?? ""}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 5);
  }, [chatsQ.data?.items, debounced, hasQuery]);

  const loading =
    hasQuery &&
    ((tab === "all" || tab === "catalog") && catalogQ.isPending ||
      (tab === "all" || tab === "teras") && terasQ.isPending ||
      (tab === "all" || tab === "chat") && chatsQ.isPending);

  const totalMatches =
    (tab === "all" || tab === "catalog" ? products.length + services.length : 0) +
    (tab === "all" || tab === "teras" ? posts.length : 0) +
    (tab === "all" || tab === "chat" ? chats.length : 0);

  function closeDialog() {
    dialogRef.current?.close();
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = OMNI_TABS.findIndex((t) => t.id === tab);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % OMNI_TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + OMNI_TABS.length) % OMNI_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = OMNI_TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setTab(OMNI_TABS[next].id);
    const tabsEl = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabsEl[next]?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        setOpen(false);
      }}
      className="teras-sheet-dialog m-auto mt-10 w-[min(100dvw-1.5rem,38rem)] max-h-[82dvh] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground shadow-[var(--elev-3)] sm:mt-16"
    >
      {open ? (
        <div className="flex max-h-[82dvh] flex-col">
          <h1 id={titleId} className="sr-only">
            Pencarian cepat Ebrystore
          </h1>

          {/* Search Input Row */}
          <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Cari produk digital, jasa, kiriman Teras, atau chat..."
              aria-label="Kata kunci pencarian cepat"
              className="min-h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {term ? (
              <button
                type="button"
                onClick={() => {
                  setTerm("");
                  inputRef.current?.focus();
                }}
                aria-label="Hapus kata kunci"
                className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={closeDialog}
              aria-label="Tutup pencarian cepat"
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter ruang pencarian"
            onKeyDown={handleTabKeyDown}
            className="flex items-center gap-1 overflow-x-auto border-b border-border bg-surface/50 px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {OMNI_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "threads-tab min-h-10 shrink-0 px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Results Area */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-4">
            {!hasQuery ? (
              <div className="space-y-3">
                <p className="text-xs font-semibold text-muted-foreground">Pintasan cepat</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {QUICK_DESTINATIONS.map((dest) => (
                    <Link
                      key={dest.to}
                      to={dest.to as never}
                      search={dest.to === "/dashboard/pesanan" ? ({ filter: "all" } as never) : undefined}
                      onClick={closeDialog}
                      className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border bg-surface/50 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
                        {dest.icon === "teras" ? (
                          <TerasMark className="size-4" />
                        ) : dest.icon === "product" ? (
                          <Package className="size-4" aria-hidden="true" />
                        ) : dest.icon === "service" ? (
                          <BriefcaseBusiness className="size-4" aria-hidden="true" />
                        ) : dest.icon === "chat" ? (
                          <MessagesSquare className="size-4" aria-hidden="true" />
                        ) : dest.icon === "order" ? (
                          <ReceiptText className="size-4" aria-hidden="true" />
                        ) : (
                          <Bell className="size-4" aria-hidden="true" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {dest.label}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {dest.hint}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Ketik minimal 2 karakter untuk mencari lintas produk, jasa, kiriman Teras, dan
                  percakapan Anda.
                </p>
              </div>
            ) : loading && totalMatches === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Mencari "{debounced}"...</span>
              </div>
            ) : totalMatches === 0 ? (
              <div className="space-y-2 py-10 text-center">
                <p className="text-sm font-semibold text-foreground">
                  Tidak ada hasil untuk "{debounced}"
                </p>
                <p className="text-xs text-muted-foreground">
                  Coba kata kunci lain atau buka katalog lengkap produk digital.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeDialog();
                    void navigate({ to: "/produk", search: { q: debounced } });
                  }}
                  className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95"
                >
                  Cari "{debounced}" di katalog produk
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {(tab === "all" || tab === "catalog") && products.length > 0 ? (
                  <section aria-label="Hasil produk digital" className="space-y-1.5">
                    <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Produk Digital ({products.length})
                    </h2>
                    <ul className="space-y-1">
                      {products.slice(0, tab === "all" ? 4 : 10).map((p: any) => (
                        <li
                          key={p.productId}
                          className="flex items-center gap-2.5 rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-surface"
                        >
                          <Link
                            to="/produk/$slug"
                            params={{ slug: p.slug }}
                            onClick={closeDialog}
                            className="flex min-w-0 flex-1 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                          >
                            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-card text-primary">
                              {isRenderableImageUrl(p.thumbnailUrl) ? (
                                <img
                                  src={optimizedMediaUrl(p.thumbnailUrl, 96)}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : (
                                <Package className="size-4" aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-foreground">
                                {p.name}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {p.storeName ?? "Ebrystore"} ·{" "}
                                <strong className="tabular-nums text-price">
                                  {formatRupiah(p.discountPrice ?? p.price)}
                                </strong>
                              </span>
                            </span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              closeDialog();
                              openQuickCheckout({
                                kind: "product",
                                id: p.productId,
                                slug: p.slug,
                                name: p.name,
                                price: p.price,
                                discountPrice: p.discountPrice,
                                thumbnailUrl: p.thumbnailUrl,
                                storeName: p.storeName,
                              });
                            }}
                            aria-label={`Beli cepat ${p.name}`}
                            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-95"
                          >
                            <ShoppingCart className="size-3.5" aria-hidden="true" />
                            <span>Beli</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {(tab === "all" || tab === "catalog") && services.length > 0 ? (
                  <section aria-label="Hasil jasa seller" className="space-y-1.5">
                    <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Jasa Seller ({services.length})
                    </h2>
                    <ul className="space-y-1">
                      {services.slice(0, tab === "all" ? 3 : 8).map((s: any) => (
                        <li key={s.serviceId}>
                          <Link
                            to="/jasa/$id"
                            params={{ id: s.serviceId }}
                            onClick={closeDialog}
                            className="flex items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 transition-colors hover:border-border hover:bg-surface"
                          >
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary">
                              <BriefcaseBusiness className="size-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-foreground">
                                {s.name}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {s.storeName ?? "Seller Ebrystore"} ·{" "}
                                <strong className="tabular-nums text-price">
                                  {formatRupiah(s.price)}
                                </strong>
                              </span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {(tab === "all" || tab === "teras") && posts.length > 0 ? (
                  <section aria-label="Hasil kiriman Teras" className="space-y-1.5">
                    <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Kiriman Teras ({posts.length})
                    </h2>
                    <ul className="space-y-1">
                      {posts.map((post) => (
                        <li key={post.id}>
                          <Link
                            to="/dashboard/thread/$id"
                            params={{ id: post.targetPostId }}
                            onClick={closeDialog}
                            className="block rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-border hover:bg-surface"
                          >
                            <p className="text-xs font-semibold text-foreground">
                              @{post.author.handle}
                              {post.author.verifiedStore ? (
                                <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                                  · {post.author.verifiedStore.name}
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                              {post.body || "Kiriman media atau produk di Teras"}
                            </p>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {(tab === "all" || tab === "chat") && chats.length > 0 ? (
                  <section aria-label="Hasil percakapan chat" className="space-y-1.5">
                    <h2 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Percakapan Chat ({chats.length})
                    </h2>
                    <ul className="space-y-1">
                      {chats.map((c: any) => (
                        <li key={c.id}>
                          <Link
                            to="/dashboard/chat/$id"
                            params={{ id: c.id }}
                            onClick={closeDialog}
                            className="flex items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 transition-colors hover:border-border hover:bg-surface"
                          >
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
                              <Store className="size-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-foreground">
                                {c.store_name || c.subject}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {c.last_message_body || c.subject}
                              </span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
