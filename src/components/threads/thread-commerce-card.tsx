import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Loader2,
  MessageCircle,
  Package,
  Search,
  ShoppingCart,
  Store,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { openMiniChat } from "@/components/chat/mini-chat-dock";
import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { addToCart } from "@/lib/cart-store";
import { formatRupiah } from "@/lib/format";
import {
  createProductInquiry,
  findMyStoreThread,
  searchShareableCatalog,
} from "@/lib/inquiries.functions";
import type { AttachedCommerceItem } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

/**
 * Interactive Ebrystore Product or Service card embedded directly inside a Threads post.
 * Connects Social Media Threads -> Marketplace Catalog -> WhatsApp-style Direct Chat in 1 tap.
 */
export function ThreadCommerceCard({
  item,
  compact = false,
  readOnly = false,
  onRemove,
}: {
  item: AttachedCommerceItem;
  compact?: boolean;
  readOnly?: boolean;
  onRemove?: () => void;
}) {
  const navigate = useNavigate();
  const findThreadFn = useServerFn(findMyStoreThread);
  const createThreadFn = useServerFn(createProductInquiry);
  const [openingChat, setOpeningChat] = useState(false);

  function handleInstantBuy(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!readOnly) {
      const opened = openQuickCheckout(
        item.kind === "product"
          ? {
              kind: "product",
              id: item.id,
              slug: item.slug,
              name: item.name,
              price: item.price,
              discountPrice: item.discountPrice,
              thumbnailUrl: item.thumbnailUrl,
              storeId: item.storeId,
              storeName: item.storeName,
            }
          : {
              kind: "service",
              id: item.id,
              name: item.name,
              price: item.price,
              durationDays: item.durationDays,
              revisionLimit: item.revisionLimit,
              storeId: item.storeId,
              storeName: item.storeName,
            },
      );
      if (opened) return;
    }

    if (item.kind === "product") {
      addToCart({
        productId: item.id,
        slug: item.slug,
        name: item.name,
        thumbnailUrl: item.thumbnailUrl,
        storeId: item.storeId,
        storeName: item.storeName,
        priceHint: item.discountPrice ?? item.price,
      });
      toast.success("Produk dimasukkan ke keranjang.");
      void navigate({ to: "/keranjang" });
      return;
    }
    void navigate({ to: "/jasa/$id", params: { id: item.id } });
  }

  async function handleStartChat(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (readOnly) {
      void navigate({ to: "/auth" });
      return;
    }
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const existing = await findThreadFn({
        data:
          item.kind === "product"
            ? { productId: item.id, storeId: item.storeId ?? undefined }
            : { serviceId: item.id, storeId: item.storeId ?? undefined },
      });
      if (existing.id) {
        if (!openMiniChat({ inquiryId: existing.id, title: item.storeName ?? item.name })) {
          void navigate({ to: "/dashboard/chat/$id", params: { id: existing.id } });
        }
        return;
      }
      const created = await createThreadFn({
        data:
          item.kind === "product"
            ? {
                productId: item.id,
                subject: `Tanya produk: ${item.name}`.slice(0, 150),
                body: `Halo, saya melihat produk "${item.name}" dari kiriman di Teras Ebrystore. Apakah masih tersedia?`,
              }
            : {
                serviceId: item.id,
                subject: `Tanya jasa: ${item.name}`.slice(0, 150),
                body: `Halo, saya tertarik dengan jasa "${item.name}" dari kiriman di Teras Ebrystore. Boleh diskusi detailnya?`,
              },
      });
      if (!created.ok) {
        toast.error(created.error);
        return;
      }
      if (!openMiniChat({ inquiryId: created.id, title: item.storeName ?? item.name })) {
        void navigate({ to: "/dashboard/chat/$id", params: { id: created.id } });
      }
    } catch {
      toast.error("Gagal membuka percakapan dengan toko.");
    } finally {
      setOpeningChat(false);
    }
  }

  const isProduct = item.kind === "product";
  const thumb = isProduct && isRenderableImageUrl(item.thumbnailUrl) ? item.thumbnailUrl : null;
  const displayPrice = isProduct ? (item.discountPrice ?? item.price) : item.price;

  return (
    <div
      className={cn(
        "group/commerce relative flex flex-col gap-2.5 overflow-hidden rounded-2xl border border-border/75 bg-surface/50 p-3 transition-colors hover:border-border hover:bg-surface/80 sm:flex-row sm:items-center sm:gap-3",
        compact && "p-2.5",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/70 bg-card text-primary sm:size-14">
          {thumb ? (
            <img
              src={optimizedMediaUrl(thumb, 128)}
              alt={item.name}
              width={56}
              height={56}
              loading="lazy"
              className="size-full object-cover"
            />
          ) : isProduct ? (
            <Package className="size-5" aria-hidden="true" />
          ) : (
            <BriefcaseBusiness className="size-5" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span className="shrink-0 font-semibold text-primary">
              {isProduct ? "Produk digital" : "Jasa seller"}
            </span>
            {item.storeName ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <Store className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.storeName}</span>
                </span>
              </>
            ) : null}
          </div>

          <p className="mt-0.5 line-clamp-1 font-display text-sm font-semibold text-foreground">
            {item.name}
          </p>

          <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
            <span className="font-display text-sm font-semibold tabular-nums text-foreground">
              {formatRupiah(displayPrice)}
            </span>
            {isProduct && item.discountPrice !== null && item.discountPrice < item.price ? (
              <span className="text-xs tabular-nums text-muted-foreground line-through">
                {formatRupiah(item.price)}
              </span>
            ) : null}
            {!isProduct && item.durationDays ? (
              <span className="text-xs text-muted-foreground">
                {item.durationDays} hari · {item.revisionLimit} revisi
              </span>
            ) : null}
          </div>
        </div>

        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Hapus lampiran produk atau jasa"
            className="ios-press grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {!onRemove ? (
        <div className="flex shrink-0 items-center gap-1.5 sm:self-center">
          <button
            type="button"
            disabled={openingChat}
            onClick={(e) => void handleStartChat(e)}
            aria-label={`Chat toko mengenai ${item.name}`}
            className="ios-press inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:min-h-9 sm:flex-none"
          >
            {openingChat ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <MessageCircle className="size-3.5 text-primary" aria-hidden="true" />
            )}
            <span>Tanya</span>
          </button>

          <button
            type="button"
            onClick={handleInstantBuy}
            aria-label={isProduct ? `Beli cepat ${item.name}` : `Pesan jasa ${item.name}`}
            className="ios-press inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:flex-none"
          >
            <ShoppingCart className="size-3.5" aria-hidden="true" />
            <span>{isProduct ? "Beli cepat" : "Pesan"}</span>
          </button>

          {!compact ? (
            isProduct ? (
              <Link
                to="/produk/$slug"
                params={{ slug: item.slug }}
                aria-label={`Lihat detail ${item.name}`}
                className="hidden min-h-9 items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/jasa/$id"
                params={{ id: item.id }}
                aria-label={`Lihat detail ${item.name}`}
                className="hidden min-h-9 items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Modal picker allowing any user to tag an active Ebrystore Product or Service inside a Threads post. */
export function ThreadCommercePickerDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (item: AttachedCommerceItem) => void;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"product" | "service">("product");
  const searchCatalog = useServerFn(searchShareableCatalog);

  const { data, isPending } = useQuery({
    queryKey: ["threads-shareable-catalog", q.trim()],
    queryFn: () => searchCatalog({ data: { q: q.trim() || undefined } }),
    enabled: open,
    staleTime: 30_000,
  });

  const products = data?.products ?? [];
  const services = data?.services ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bottom-0 left-0 right-0 top-auto flex max-h-[86dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-[24px] rounded-b-none border-x-0 border-b-0 border-t border-border/80 bg-card p-0 text-foreground shadow-[var(--elev-3)] [&>button]:hidden sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:max-h-[82dvh] sm:max-w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border/80">
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-border" />
        </div>

        <DialogHeader className="shrink-0 space-y-0 border-b border-border/75 px-4 py-3 text-left sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="font-display text-[15.5px] font-bold tracking-[-0.02em] text-foreground">
                Tautkan Produk atau Jasa
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                Harga dan ketersediaan tersinkronisasi langsung dengan katalog Ebrystore.
              </DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup pemilih produk"
              className="ios-press grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground transition-colors hover:bg-surface-selected hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </DialogHeader>

        <div className="shrink-0 space-y-2.5 border-b border-border/75 bg-surface/40 px-4 pt-3 sm:px-5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nama produk digital atau jasa..."
              aria-label="Cari katalog Ebrystore"
              className="h-10 w-full rounded-xl border border-border/80 bg-card pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>

          <div role="tablist" aria-label="Jenis katalog" className="flex items-stretch gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "product"}
              onClick={() => setTab("product")}
              className={cn(
                "ebry-saas-tab inline-flex min-h-10 items-center gap-1.5 px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                tab === "product" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Produk digital</span>
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums",
                  tab === "product" ? "bg-primary/12 text-primary" : "bg-surface text-muted-foreground",
                )}
              >
                {products.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "service"}
              onClick={() => setTab("service")}
              className={cn(
                "ebry-saas-tab inline-flex min-h-10 items-center gap-1.5 px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                tab === "service" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>Jasa seller</span>
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums",
                  tab === "service" ? "bg-primary/12 text-primary" : "bg-surface text-muted-foreground",
                )}
              >
                {services.length}
              </span>
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:p-4">
          {isPending ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
              Memuat katalog...
            </div>
          ) : tab === "product" ? (
            products.length === 0 ? (
              <div className="py-10 text-center">
                <span className="mx-auto grid size-10 place-items-center rounded-xl border border-border bg-surface text-primary">
                  <Package className="size-4" aria-hidden="true" />
                </span>
                <p className="mt-2.5 text-xs font-semibold text-foreground">
                  Tidak ada produk aktif yang cocok
                </p>
              </div>
            ) : (
              products.map((p: any) => (
                <button
                  key={p.productId}
                  type="button"
                  onClick={() => {
                    onPick({
                      kind: "product",
                      id: p.productId,
                      slug: p.slug,
                      name: p.name,
                      price: p.price,
                      discountPrice: p.discountPrice,
                      thumbnailUrl: p.thumbnailUrl,
                      storeId: null,
                      storeName: p.storeName,
                      storeSlug: null,
                    });
                    onOpenChange(false);
                  }}
                  className="group flex w-full items-center gap-3 rounded-xl border border-border/60 bg-card p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface text-primary">
                    {isRenderableImageUrl(p.thumbnailUrl) ? (
                      <img
                        src={optimizedMediaUrl(p.thumbnailUrl!, 96)}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <Package className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-foreground">
                      {p.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {p.storeName ?? "Ebrystore"} ·{" "}
                      <strong className="font-semibold tabular-nums text-foreground">
                        {formatRupiah(p.discountPrice ?? p.price)}
                      </strong>
                    </span>
                  </span>
                  <span className="shrink-0 rounded-lg border border-border/80 bg-surface/65 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">
                    Pilih
                  </span>
                </button>
              ))
            )
          ) : services.length === 0 ? (
            <div className="py-10 text-center">
              <span className="mx-auto grid size-10 place-items-center rounded-xl border border-border bg-surface text-primary">
                <BriefcaseBusiness className="size-4" aria-hidden="true" />
              </span>
              <p className="mt-2.5 text-xs font-semibold text-foreground">
                Tidak ada jasa aktif yang cocok
              </p>
            </div>
          ) : (
            services.map((s: any) => (
              <button
                key={s.serviceId}
                type="button"
                onClick={() => {
                  onPick({
                    kind: "service",
                    id: s.serviceId,
                    name: s.name,
                    price: s.price,
                    durationDays: s.durationDays,
                    revisionLimit: s.revisionLimit,
                    storeId: null,
                    storeName: s.storeName,
                    storeSlug: null,
                  });
                  onOpenChange(false);
                }}
                className="group flex w-full items-center gap-3 rounded-xl border border-border/60 bg-card p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-lg border border-border/70 bg-surface text-primary">
                  <BriefcaseBusiness className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-foreground">
                    {s.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {s.storeName ?? "Seller Ebrystore"} ·{" "}
                    <strong className="font-semibold tabular-nums text-foreground">
                      {formatRupiah(s.price)}
                    </strong>{" "}
                    · {s.durationDays} hari
                  </span>
                </span>
                <span className="shrink-0 rounded-lg border border-border/80 bg-surface/65 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">
                  Pilih
                </span>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
