import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Trash2, TriangleAlert } from "@/components/icons/lucide-compat";
import { MetaCartIcon, MetaStoreIcon } from "@/components/icons/meta-icons";
import { toast } from "sonner";

import { RecentlyViewedShelf } from "@/components/ebry/recently-viewed-shelf";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/use-session";
import {
  cartLineKey,
  hydrateCart,
  removeFromCart,
  setCartOwner,
  useCart,
} from "@/lib/cart-store";
import { validateCartItems } from "@/lib/cart.functions";
import { formatRupiah } from "@/lib/format";
import { cn, optimizedMediaUrl } from "@/lib/utils";

const REASON_LABEL: Record<string, string> = {
  PRODUCT_GONE: "Produk sudah tidak tersedia.",
  NOT_PUBLISHED: "Produk sedang tidak dijual.",
  STORE_INACTIVE: "Toko sedang tidak aktif.",
  VARIANT_GONE: "Variasi ini sudah tidak tersedia. Pilih variasi lain di halaman produk.",
  VARIANT_REQUIRED: "Produk ini sekarang punya variasi. Pilih variasi di halaman produk.",
};

type ValidatedCartItem = {
  productId: string;
  variantId?: string | null;
  variantName?: string | null;
  name?: string;
  slug?: string;
  thumbnailUrl?: string | null;
  storeId?: string | null;
  storeName?: string | null;
  storeSlug?: string | null;
  price?: number;
  basePrice?: number;
  hasDiscount?: boolean;
  available: boolean;
  reason?: string | null;
};

/**
 * Ruang kerja Keranjang belanja bersama untuk rute publik `/keranjang` (`standalone`)
 * dan rute terintegrasi di dalam shell Teras `/dashboard/keranjang` (`dashboard`).
 * Harga dan status ketersediaan selalu divalidasi ulang dari server (`validateCartItems`).
 */
export function CartWorkspaceView({
  variant = "standalone",
}: {
  variant?: "standalone" | "dashboard";
}) {
  const isDashboard = variant === "dashboard";
  const { user } = useSession();
  const [ready, setReady] = useState(false);
  const cart = useCart();

  // Keranjang dibaca dari localStorage setelah hidrasi dan di-key per akun
  // supaya isi keranjang pengguna lain tidak terbaca di perangkat yang sama.
  useEffect(() => {
    setCartOwner(user?.id ?? null);
    hydrateCart();
    setReady(true);
  }, [user?.id]);

  const lines = useMemo(
    () => cart.items.map((it) => ({ productId: it.productId, variantId: it.variantId ?? null })),
    [cart.items],
  );
  const fetchValidation = useServerFn(validateCartItems);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["cart-validation", lines],
    queryFn: () => fetchValidation({ data: { items: lines } }),
    enabled: ready && lines.length > 0,
  });

  const validated = useMemo(() => (data?.items ?? []) as ValidatedCartItem[], [data?.items]);
  const byId = useMemo(
    () => new Map(validated.map((v) => [cartLineKey(v.productId, v.variantId), v])),
    [validated],
  );

  // Kelompokkan per toko: checkout tetap per item sesuai kontrak order backend saat ini.
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; slug: string | null; items: ValidatedCartItem[] }
    >();
    for (const v of validated) {
      const key = v.storeId ?? "unknown";
      if (!map.has(key)) {
        map.set(key, {
          name: v.storeName ?? "Toko",
          slug: v.storeSlug ?? null,
          items: [],
        });
      }
      map.get(key)!.items.push(v);
    }
    return Array.from(map.entries());
  }, [validated]);

  const availableItems = validated.filter((v) => v.available);
  const unavailableItems = validated.filter((v) => !v.available);
  const subtotal = availableItems.reduce((sum, v) => sum + Number(v.price ?? 0), 0);
  const totalSavings = availableItems.reduce((sum, v) => {
    if (!v.hasDiscount) return sum;
    const diff = Number(v.basePrice ?? 0) - Number(v.price ?? 0);
    return sum + (diff > 0 ? diff : 0);
  }, 0);

  function removeUnavailable() {
    if (unavailableItems.length === 0) return;
    for (const item of unavailableItems) {
      removeFromCart(item.productId, item.variantId);
    }
    toast.success(`${unavailableItems.length} item tidak tersedia dihapus dari keranjang.`);
  }

  if (!ready) {
    return (
      <div
        className={cn(
          isDashboard
            ? "rounded-2xl border border-border/80 bg-card px-6 py-16 text-center text-sm text-muted-foreground"
            : "min-h-[60vh] bg-background",
        )}
      >
        {isDashboard ? (
          "Memuat keranjang..."
        ) : (
          <div className="mx-auto w-full max-w-7xl px-3 py-16 text-center text-sm text-muted-foreground sm:px-6 lg:px-8 2xl:max-w-[88rem]">
            Memuat keranjang...
          </div>
        )}
      </div>
    );
  }

  const content = (
    <>
      {isDashboard ? (
        <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-border/85 bg-card px-5 py-5 sm:px-6">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <MetaCartIcon
                active
                className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                aria-hidden="true"
              />
              <span>Teras Belanja</span>
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-[28px]">
              Keranjang Belanja
            </h1>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Produk digital yang Anda simpan saat menjelajah Teras dan katalog. Harga dan
              ketersediaan selalu diperiksa ulang dari server.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/85 bg-surface px-3 py-1.5 text-xs font-semibold tabular-nums text-foreground">
              <span>{cart.count}</span>
              <span className="font-normal text-muted-foreground">item tersimpan</span>
            </span>
          </div>
        </header>
      ) : (
        <ScrollRevealSection>
          <nav
            aria-label="Breadcrumb"
            className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
          >
            <Link
              to="/"
              className="inline-flex min-h-11 items-center rounded-md transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Beranda
            </Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-foreground">
              Keranjang
            </span>
          </nav>

          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <ScrollLineMask>
                <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
                  Keranjang belanja
                </h1>
              </ScrollLineMask>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Produk digital yang Anda simpan. Harga dan ketersediaan diperiksa ulang dari server
                saat halaman ini dibuka.
              </p>
            </div>

            {cart.items.length > 0 ? (
              <p className="text-sm font-medium tabular-nums text-muted-foreground">
                {cart.items.length} item tersimpan
              </p>
            ) : null}
          </header>

          <ScrollHairline className="mt-7" />
        </ScrollRevealSection>
      )}

      {cart.items.length === 0 ? (
        <div
          className={cn(
            "text-center",
            isDashboard
              ? "mt-4 rounded-2xl border border-border/85 bg-card px-6 py-14"
              : "border-b border-border/80 py-14 sm:py-16",
          )}
        >
          <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-border/80 bg-surface text-foreground">
            <MetaCartIcon
              active
              className="size-7 text-[#3B6300] dark:text-[#C6F432]"
              aria-hidden="true"
            />
          </span>
          <h2 className="mt-4 font-display text-xl font-semibold tracking-tight text-foreground">
            Keranjang masih kosong
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            Simpan produk digital yang ingin Anda bandingkan di sini, atau langsung cari jasa
            seller sesuai kebutuhan Anda.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/produk"
              className="ios-press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Jelajahi produk</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Button asChild variant="outline" className="min-h-11 rounded-full px-5">
              <Link to="/layanan">Lihat jasa seller</Link>
            </Button>
          </div>
        </div>
      ) : isPending ? (
        <div
          className={cn(
            "text-center text-sm text-muted-foreground",
            isDashboard
              ? "mt-4 rounded-2xl border border-border/85 bg-card py-14"
              : "border-b border-border/80 py-14",
          )}
        >
          Memeriksa ketersediaan produk...
        </div>
      ) : error || data?.error ? (
        <div
          className={cn(
            "text-center",
            isDashboard
              ? "mt-4 rounded-2xl border border-border/85 bg-card px-6 py-14"
              : "border-b border-border/80 py-14",
          )}
        >
          <p className="text-sm text-muted-foreground">
            {data?.error ?? "Keranjang tidak dapat diperiksa."}
          </p>
          <Button variant="outline" className="mt-4 min-h-11 rounded-full" onClick={() => void refetch()}>
            Coba lagi
          </Button>
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]",
            isDashboard ? "mt-5" : "mt-8 lg:gap-10 lg:grid-cols-[minmax(0,1fr)_340px]",
          )}
        >
          <div className="min-w-0 space-y-5">
            {unavailableItems.length > 0 ? (
              <div
                role="status"
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 border border-warning/40 bg-warning/5 px-4 py-3 text-sm",
                  isDashboard ? "rounded-2xl" : "border-x-0",
                )}
              >
                <p className="flex min-w-0 items-center gap-2 text-warning-foreground">
                  <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {unavailableItems.length} item di keranjang sedang tidak tersedia untuk
                    checkout.
                  </span>
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-10 max-w-full shrink-0 whitespace-normal rounded-full text-center"
                  onClick={removeUnavailable}
                >
                  Hapus item tidak tersedia
                </Button>
              </div>
            ) : null}

            {groups.map(([storeId, group]) => (
              <section
                key={storeId}
                aria-labelledby={`store-${storeId}`}
                className={cn(
                  isDashboard
                    ? "rounded-2xl border border-border/85 bg-card px-5 py-4"
                    : "border-b border-border/80 pb-6 last:border-b-0",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <MetaStoreIcon
                      active
                      className="size-4 shrink-0 text-[#3B6300] dark:text-[#C6F432]"
                      aria-hidden="true"
                    />
                    <h2
                      id={`store-${storeId}`}
                      className="min-w-0 truncate font-display text-sm font-semibold"
                    >
                      {group.slug ? (
                        <Link
                          to="/toko/$slug"
                          params={{ slug: group.slug }}
                          className="inline-flex min-h-10 items-center text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {group.name}
                        </Link>
                      ) : (
                        <span className="inline-flex min-h-10 items-center text-foreground">
                          {group.name}
                        </span>
                      )}
                    </h2>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {group.items.length} produk
                  </span>
                </div>

                <ul className="divide-y divide-border/70">
                  {group.items.map((item) => {
                    const key = cartLineKey(item.productId, item.variantId);
                    const hint = cart.items.find(
                      (c) => cartLineKey(c.productId, c.variantId) === key,
                    );
                    const itemName = item.name ?? hint?.name ?? "Produk tidak tersedia";
                    const itemSlug = item.slug ?? hint?.slug ?? null;
                    const variantLabel = item.variantName ?? hint?.variantName ?? null;
                    return (
                      <li
                        key={key}
                        className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:py-5"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3.5">
                          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border/80 bg-surface sm:size-16">
                            {item.thumbnailUrl ? (
                              <img
                                src={optimizedMediaUrl(item.thumbnailUrl, 128)}
                                alt=""
                                width={64}
                                height={64}
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover"
                              />
                            ) : (
                              <MetaCartIcon
                                className="size-5 text-muted-foreground"
                                aria-hidden="true"
                              />
                            )}
                          </span>

                          <div className="min-w-0 flex-1">
                            {itemSlug && item.available ? (
                              <Link
                                to="/produk/$slug"
                                params={{ slug: itemSlug }}
                                className="inline-flex min-h-10 items-center break-words text-sm font-semibold leading-snug text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span className="line-clamp-2">{itemName}</span>
                              </Link>
                            ) : (
                              <p className="break-words text-sm font-semibold leading-snug text-foreground">
                                {itemName}
                              </p>
                            )}

                            {variantLabel ? (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                Variasi: {variantLabel}
                              </p>
                            ) : null}

                            {item.available ? (
                              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-bold tabular-nums text-foreground">
                                <span>{formatRupiah(Number(item.price))}</span>
                                {item.hasDiscount && item.basePrice != null ? (
                                  <s className="text-xs font-normal text-muted-foreground">
                                    {formatRupiah(Number(item.basePrice))}
                                  </s>
                                ) : null}
                              </p>
                            ) : (
                              <p className="mt-1 flex items-start gap-1.5 text-xs text-warning-foreground">
                                <TriangleAlert
                                  className="mt-0.5 size-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  {(item.reason && REASON_LABEL[item.reason]) ??
                                    "Produk tidak tersedia."}
                                </span>
                              </p>
                            )}

                            {hint &&
                            item.available &&
                            Number(hint.priceHint) !== Number(item.price) ? (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Harga diperbarui dari {formatRupiah(Number(hint.priceHint))}.
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:flex-col sm:items-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="min-h-10 min-w-10 text-muted-foreground hover:text-destructive"
                            aria-label={`Hapus ${itemName} dari keranjang`}
                            onClick={() => {
                              removeFromCart(item.productId, item.variantId);
                              toast.success("Item dihapus dari keranjang.");
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </Button>
                          {item.available && itemSlug ? (
                            <Link
                              to="/checkout/produk/$slug"
                              params={{ slug: itemSlug }}
                              search={item.variantId ? { variant: item.variantId } : {}}
                              className="ios-press inline-flex min-h-10 max-w-full items-center justify-center rounded-full bg-[#0A0A0B] px-4 text-center text-xs font-semibold text-[#FBFBFA] transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#C6F432] dark:text-[#08090A] dark:hover:bg-[#B8E622]"
                            >
                              Beli sekarang
                            </Link>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {byId.size < cart.items.length ? (
              <p className="text-xs text-muted-foreground">
                Sebagian item tidak dapat diperiksa. Muat ulang halaman untuk mencoba lagi.
              </p>
            ) : null}
          </div>

          <aside
            className={cn(
              "h-fit min-w-0 lg:sticky lg:top-24",
              isDashboard
                ? "rounded-2xl border border-border/85 bg-card p-5"
                : "border-t border-border/80 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0",
            )}
          >
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
              Ringkasan belanja
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-muted-foreground">Item tersedia</dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {availableItems.length} dari {cart.items.length}
                </dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-muted-foreground">Jumlah toko</dt>
                <dd className="font-semibold tabular-nums text-foreground">{groups.length}</dd>
              </div>
              {totalSavings > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Total hemat</dt>
                  <dd className="font-semibold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                    -{formatRupiah(totalSavings)}
                  </dd>
                </div>
              ) : null}
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border/80 pt-4">
                <dt className="font-medium text-foreground">Estimasi total</dt>
                <dd className="font-display text-2xl font-bold tabular-nums text-foreground">
                  {formatRupiah(subtotal)}
                </dd>
              </div>
            </dl>

            <p className="mt-4 border-l-2 border-border pl-3 text-xs leading-relaxed text-muted-foreground">
              Pembelian diproses per produk lewat checkout. Total akhir dan biaya admin dihitung
              server saat checkout.
            </p>

            {availableItems.length > 0 && availableItems[0].slug ? (
              <Link
                to="/checkout/produk/$slug"
                params={{ slug: availableItems[0].slug }}
                search={
                  availableItems[0].variantId ? { variant: availableItems[0].variantId } : {}
                }
                className="ios-press mt-5 inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-center text-sm font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Lanjut ke checkout</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            ) : null}

            <Button
              asChild
              variant="outline"
              className="mt-2.5 min-h-11 w-full whitespace-normal rounded-full text-center"
            >
              <Link to="/produk">Tambah produk lain</Link>
            </Button>
          </aside>
        </div>
      )}

      <div className={cn(isDashboard ? "mt-8" : "mt-14 border-t border-border/80 pt-10")}>
        <RecentlyViewedShelf title="Terakhir Anda lihat" />
      </div>
    </>
  );

  if (isDashboard) {
    return <div className="mx-auto w-full max-w-5xl pb-6">{content}</div>;
  }

  return (
    <div className="min-h-[60vh] bg-background">
      <div className="mx-auto w-full max-w-7xl px-3 pb-16 pt-6 sm:px-6 sm:pt-9 lg:px-8 2xl:max-w-[88rem]">
        {content}
      </div>
    </div>
  );
}
