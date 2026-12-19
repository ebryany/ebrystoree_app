import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BadgeCheck,
  CalendarClock,
  ChevronRight,
  Download,
  FileText,
  KeyRound,
  Send,
  ServerCog,
  ShieldCheck,
  ShoppingCart,
  Star,
  Ticket,
  UserCheck,
  Wallet,
} from "@/components/icons/lucide-compat";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { DetailSkeleton } from "@/components/ebry/detail-skeleton";
import { useSectionScrollspy } from "@/hooks/use-section-scrollspy";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ebry/cards";
import { OPEN_REVIEW_EVENT, ProductReviewPanel } from "@/components/product/review-panel";
import { ProductInquiryButton } from "@/components/product/inquiry-dialog";
import { ProductDescription } from "@/components/product/product-description";
import { LikeProductButton } from "@/components/store/social-buttons";
import { addToCart } from "@/lib/cart-store";
import { getProductDetail, type ProductVariant } from "@/lib/orders.functions";
import { getMyResellerDirectPrice } from "@/lib/lhie-reseller.functions";
import { parseIdr } from "@/lib/reseller-pricing";
import { useSession } from "@/hooks/use-session";
import { listProducts } from "@/lib/catalog.functions";
import { listProductReviews } from "@/lib/reviews.functions";
import { effectivePrice, formatRupiah } from "@/lib/format";
import { optimizedMediaSrcSet, optimizedMediaUrl } from "@/lib/utils";
import { cn, isRenderableImageUrl } from "@/lib/utils";
import { recordProductView } from "@/lib/recently-viewed";
import { RouteError, routeFailureHead } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import { ogImageUrl } from "@/lib/seo-url";
import { SellerCard, SELLER_ACTION, joinedLabel, ratingLabel } from "@/components/ebry/seller-card";
import type { StorePresence } from "@/lib/store-presence";

const detailQuery = (slug: string) =>
  queryOptions({
    queryKey: ["product-detail", slug],
    queryFn: () => getProductDetail({ data: { slug } }),
  });

type Delivery = "file" | "code" | "account";

function openReviewForm() {
  window.dispatchEvent(new Event(OPEN_REVIEW_EVENT));
  document.getElementById("ulasan-produk")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

const fullDateFmt = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

type DetailStore = {
  name: string;
  slug: string;
  is_platform: boolean;
  logo_url: string | null;
  created_at: string;
  id?: string;
  presence?: StorePresence | null;
} | null;

export const Route = createFileRoute("/produk/$slug")({
  loader: async ({ context, params }) => {
    const result = await context.queryClient.ensureQueryData(detailQuery(params.slug));
    if (result.error) throw new Error("Produk tidak dapat dimuat.");
    if (!result.product) throw notFound();
    return result;
  },
  head: ({ loaderData, match, matches }) => {
    const failureHead = routeFailureHead([...matches, match], "Produk tidak ditemukan | Ebrystore");
    if (failureHead) return failureHead;
    if (!loaderData?.product) return {};
    const p = loaderData.product;
    const desc = (p.short_description ?? "Produk digital Ebrystore siap unduh.").slice(0, 155);
    const image = ogImageUrl(p.thumbnail_url);
    return {
      meta: [
        { title: `${p.name} | Produk Digital Ebrystore`.slice(0, 60) },
        { name: "description", content: desc },
        { property: "og:title", content: `${p.name} | Ebrystore` },
        { property: "og:description", content: desc },
        { property: "og:type", content: "product" },
        { name: "twitter:card", content: "summary_large_image" },
        ...(image
          ? [
              { property: "og:image", content: image },
              { property: "og:image:alt", content: p.name },
              { name: "twitter:image", content: image },
            ]
          : []),
      ],
    };
  },
  errorComponent: () => (
    <RouteError
      message="Produk belum dapat dimuat. Muat ulang halaman untuk mencoba lagi."
      href="/produk"
      linkLabel="Kembali ke katalog"
    />
  ),
  pendingMs: 150,
  pendingComponent: () => <DetailSkeleton label="Memuat produk" />,
  notFoundComponent: ProdukTidakDitemukan,
  component: DetailProduk,
});

function ProdukTidakDitemukan() {
  return (
    <SecurityErrorView
      status={404}
      title="Produk tidak ditemukan."
      description="Produk yang Anda cari mungkin sudah tidak diterbitkan atau tautannya keliru."
      backTo="/produk"
      backLabel="Kembali ke katalog"
    />
  );
}

function DetailProduk() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(detailQuery(slug));
  const p = data.product;

  // Semua hook dipanggil sebelum early-return agar urutan hook stabil.
  useEffect(() => {
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("product_view", `/produk/${slug}`),
    );
  }, [slug]);

  useEffect(() => {
    if (!p) return;
    const s = p.seller as DetailStore;
    recordProductView({
      id: p.id,
      name: p.name,
      slug: p.slug,
      thumbnail_url: p.thumbnail_url ?? null,
      price: Number(p.price),
      discount_price: p.discount_price == null ? null : Number(p.discount_price),
      store_name: s?.name ?? null,
    });
  }, [p]);

  const variants: ProductVariant[] = p?.variants ?? [];
  const [variantId, setVariantId] = useState<string | null>(variants[0]?.id ?? null);
  const selectedVariant = variants.find((v) => v.id === variantId) ?? variants[0] ?? null;
  const [cartAdded, setCartAdded] = useState(false);

  // Ringkasan rating di header berbagi cache dengan panel ulasan (query key sama).
  const reviews = useQuery({
    queryKey: ["product-reviews", p?.id ?? ""],
    queryFn: () => listProductReviews({ data: { productId: p!.id } }),
    enabled: Boolean(p),
  });
  const { user } = useSession();
  const fetchResellerDirectPrice = useServerFn(getMyResellerDirectPrice);
  const storePreview = p?.seller as DetailStore | undefined;
  const resellerDirectQ = useQuery({
    queryKey: ["reseller-direct-price", user?.id ?? "anon", p?.id ?? ""],
    queryFn: () => fetchResellerDirectPrice({ data: { productId: p!.id } }),
    enabled: Boolean(
      user &&
      p &&
      typeof p.supplierAvailable === "boolean" &&
      !selectedVariant &&
      !(storePreview && !storePreview.is_platform),
    ),
    staleTime: 30_000,
  });
  const activeSection = useSectionScrollspy([
    "spesifikasi-produk",
    "deskripsi-produk",
    "ulasan-produk",
  ]);

  if (!p) return null;

  const thumbnail = isRenderableImageUrl(p.thumbnail_url) ? p.thumbnail_url : null;
  // Harga tampilan mengikuti variasi terpilih; harga final tetap dihitung server.
  const basePrice = Number(selectedVariant ? selectedVariant.price : p.price);
  const baseDiscount = selectedVariant ? selectedVariant.discount_price : p.discount_price;
  const retailPrice = effectivePrice(
    basePrice,
    baseDiscount === null ? null : Number(baseDiscount),
  );
  const resellerDirectPrice = !selectedVariant
    ? parseIdr(resellerDirectQ.data?.pricing?.reseller_price)
    : null;
  const hasResellerDirectPrice =
    resellerDirectPrice !== null && resellerDirectPrice > 0 && resellerDirectPrice < retailPrice;
  const price = hasResellerDirectPrice ? resellerDirectPrice : retailPrice;
  const strikePrice = hasResellerDirectPrice ? retailPrice : basePrice;
  const discounted = price < strikePrice;
  const discountPct = discounted ? Math.round((1 - price / strikePrice) * 100) : 0;
  const checkoutSearch = selectedVariant ? { variant: selectedVariant.id } : {};
  const downloadLimit = p.download_limit ?? 5;
  const delivery: Delivery =
    p.delivery_mode === "code"
      ? (p as { code_kind?: string }).code_kind === "account"
        ? "account"
        : "code"
      : "file";
  const uniqueStock = p.delivery_mode === "unique" || delivery !== "file";
  const stock = Number(p.available_stock ?? 0);
  const supplier = typeof p.supplierAvailable === "boolean";
  const supplierStock = typeof p.supplierStock === "number" ? p.supplierStock : null;
  const soldOut = supplier ? !p.supplierAvailable : uniqueStock && stock < 1;
  const unavailableText = supplier ? "Belum bisa dipesan" : "Stok habis";
  const stockLabel = soldOut
    ? unavailableText
    : supplier
      ? supplierStock !== null && supplierStock > 0
        ? `${supplierStock} tersedia`
        : "Tersedia untuk dipesan"
      : `${stock} tersedia`;
  const validityDays = p.validity_days ?? 365;
  const store = p.seller as DetailStore;
  const stats = p.sellerStats;
  const category = (p as { categories?: { name: string; slug: string } | null }).categories ?? null;
  const isSellerProduct = Boolean(store && !store.is_platform);
  const reviewTotal = reviews.data?.total ?? 0;
  const reviewAverage = reviews.data?.average ?? 0;

  const handleAddToCart = () => {
    const result = addToCart({
      productId: p.id,
      variantId: selectedVariant?.id ?? null,
      variantName: selectedVariant?.name ?? null,
      slug: p.slug,
      name: p.name,
      thumbnailUrl: thumbnail,
      storeId: store?.slug ?? null,
      storeName: store?.name ?? null,
      priceHint: price,
    });
    if (result === "duplicate") {
      toast.info(
        selectedVariant
          ? `Variasi ${selectedVariant.name} sudah ada di keranjang.`
          : "Produk ini sudah ada di keranjang.",
      );
      return;
    }
    if (result === "full") {
      toast.error("Keranjang penuh. Hapus beberapa item dulu.");
      return;
    }
    setCartAdded(true);
    window.setTimeout(() => setCartAdded(false), 1600);
    toast.success("Ditambahkan ke keranjang.", {
      action: {
        label: "Lihat",
        onClick: () => {
          window.location.href = "/keranjang";
        },
      },
    });
  };

  const specs: Array<{ label: string; value: ReactNode }> = [
    {
      label: "Kategori",
      value: category ? (
        <Link
          to="/produk"
          search={{ kategori: category.slug }}
          className="font-medium text-primary hover:underline"
        >
          {category.name}
        </Link>
      ) : (
        "Produk digital"
      ),
    },
    {
      label: "Jenis produk",
      value:
        delivery === "account"
          ? "Akun (satu akun per pembeli)"
          : delivery === "code"
            ? "Kode/link (satu per pembeli)"
            : uniqueStock
              ? "Stok unik per pembeli"
              : "Berkas digital (kuota sama per pembeli)",
    },
    ...(delivery === "file"
      ? [{ label: "Kuota unduhan", value: `${downloadLimit}x per pembelian` }]
      : []),
    { label: "Masa akses", value: `${validityDays} hari sejak pembayaran terverifikasi` },
    ...(p.version ? [{ label: "Versi", value: p.version }] : []),
    ...(variants.length ? [{ label: "Pilihan variasi", value: `${variants.length} variasi` }] : []),
    {
      label: "Pengiriman",
      value: "Langsung terkirim ke menu Produk saya setelah transaksi selesai",
    },
    ...(uniqueStock ? [{ label: "Stok", value: stockLabel }] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground"
        >
          <Link
            to="/produk"
            className="inline-flex min-h-11 shrink-0 items-center hover:text-foreground"
          >
            Produk digital
          </Link>
          {category ? (
            <>
              <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
              <Link
                to="/produk"
                search={{ kategori: category.slug }}
                className="inline-flex min-h-11 shrink-0 items-center hover:text-foreground"
              >
                {category.name}
              </Link>
            </>
          ) : null}
          <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate text-foreground">{p.name}</span>
        </nav>

        {/* ===== Blok utama unboxed: galeri bersih + panel beli arsitektural ===== */}
        <section className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
          <div className="min-w-0">
            <div className="lg:sticky lg:top-24">
              {thumbnail ? (
                <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface/60 p-3 sm:p-4">
                  <picture>
                    {optimizedMediaSrcSet(thumbnail, [480, 800, 1200], "avif") ? (
                      <source
                        type="image/avif"
                        srcSet={optimizedMediaSrcSet(thumbnail, [480, 800, 1200], "avif")}
                        sizes="(max-width: 1024px) 100vw, 46vw"
                      />
                    ) : null}
                    {optimizedMediaSrcSet(thumbnail, [480, 800, 1200], "webp") ? (
                      <source
                        type="image/webp"
                        srcSet={optimizedMediaSrcSet(thumbnail, [480, 800, 1200], "webp")}
                        sizes="(max-width: 1024px) 100vw, 46vw"
                      />
                    ) : null}
                    <img
                      src={optimizedMediaUrl(thumbnail, 800)}
                      alt={`Pratinjau produk ${p.name}`}
                      width={800}
                      height={800}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      className="aspect-square w-full rounded-xl bg-background object-contain"
                    />
                  </picture>
                </div>
              ) : (
                <div
                  className="grid aspect-square w-full place-items-center rounded-2xl border border-border/80 bg-surface"
                  aria-hidden="true"
                >
                  <FileText className="size-12 text-muted-foreground" />
                </div>
              )}
              <ul className="mt-4 grid grid-cols-3 divide-x divide-border/70 border-y border-border/80 py-3 text-center text-[11px] font-medium leading-tight text-muted-foreground">
                <li className="px-2">
                  <Wallet className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  QRIS &amp; Saldo
                </li>
                <li className="px-2">
                  <BadgeCheck className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  Rilis otomatis
                </li>
                <li className="px-2">
                  <UserCheck className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  Tercatat di akun
                </li>
              </ul>
            </div>
          </div>

          <div className="min-w-0">
            <ScrollRevealSection>
              <ScrollLineMask>
                <h1 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-3xl">
                  {p.name}
                </h1>
              </ScrollLineMask>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {reviewTotal > 0 ? (
                  <a
                    href="#ulasan-produk"
                    className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                  >
                    <Star className="size-4 fill-aurora text-aurora" aria-hidden="true" />
                    {reviewAverage.toFixed(1)}
                    <span className="font-normal text-muted-foreground">
                      ({reviewTotal} ulasan)
                    </span>
                  </a>
                ) : (
                  <span className="text-muted-foreground">Belum ada ulasan</span>
                )}
                <span className="h-4 w-px bg-border" aria-hidden="true" />
                <span>
                  <span className="font-semibold tabular-nums">{p.sold_count ?? 0}</span>{" "}
                  <span className="text-muted-foreground">terjual</span>
                </span>
                <LikeProductButton productId={p.id} className="-my-2 ml-auto" />
              </div>

              <ScrollHairline className="mt-5" />
            </ScrollRevealSection>

            {/* Harga unboxed dengan batas hairline */}
            <div className="border-b border-border/80 py-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="font-display text-3xl font-bold tracking-tight tabular-nums text-foreground sm:text-4xl">
                  {formatRupiah(price)}
                </p>
                {discounted ? (
                  <>
                    <s className="text-sm tabular-nums text-muted-foreground">
                      <span className="sr-only">
                        {hasResellerDirectPrice ? "Harga retail " : "Harga sebelumnya "}
                      </span>
                      {formatRupiah(strikePrice)}
                    </s>
                    <span className="rounded-md bg-primary/12 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                      {hasResellerDirectPrice ? "Harga reseller" : `-${discountPct}%`}
                    </span>
                  </>
                ) : null}
              </div>
              {hasResellerDirectPrice ? (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Hemat{" "}
                  <strong className="font-medium tabular-nums text-foreground">
                    {formatRupiah(retailPrice - price)}
                  </strong>{" "}
                  khusus akun reseller. Berlaku otomatis saat checkout dan bisa dibayar memakai
                  Saldo Ebrystore.
                </p>
              ) : null}
              {selectedVariant ? (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Harga untuk variasi{" "}
                  <span className="font-medium text-foreground">{selectedVariant.name}</span>
                </p>
              ) : null}
            </div>

            <dl className="mt-6 grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 gap-y-5 text-sm sm:grid-cols-[110px_minmax(0,1fr)]">
              {variants.length > 0 ? (
                <>
                  <dt
                    id="label-variasi"
                    className="pt-2.5 text-xs font-medium text-muted-foreground"
                  >
                    Variasi
                  </dt>
                  <dd>
                    <div
                      role="radiogroup"
                      aria-labelledby="label-variasi"
                      className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2"
                    >
                      {variants.map((v) => {
                        const active = v.id === selectedVariant?.id;
                        const vPrice = effectivePrice(
                          Number(v.price),
                          v.discount_price === null ? null : Number(v.discount_price),
                        );
                        return (
                          <button
                            key={v.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setVariantId(v.id)}
                            className={cn(
                              "relative min-h-11 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                              active
                                ? "border-primary bg-surface-selected/70"
                                : "border-border/90 bg-transparent hover:border-foreground/30",
                            )}
                          >
                            <span
                              className={cn(
                                "line-clamp-2 break-words text-sm font-semibold",
                                active ? "text-primary" : "text-foreground",
                              )}
                            >
                              {v.name}
                            </span>
                            <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                              {formatRupiah(vPrice)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </dd>
                </>
              ) : null}

              <dt className="text-xs font-medium text-muted-foreground">Pengiriman</dt>
              <dd>
                <p className="font-medium text-foreground">
                  {supplier
                    ? "Diproses setelah pembayaran terverifikasi"
                    : "Instan setelah pembayaran terverifikasi"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Ke menu Produk saya · {downloadLimit}x unduh · akses {validityDays} hari
                </p>
              </dd>

              <dt className="text-xs font-medium text-muted-foreground">Jaminan</dt>
              <dd className="flex flex-wrap gap-x-5 gap-y-1.5 text-foreground/90">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-primary" aria-hidden="true" /> QRIS resmi
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ServerCog className="size-4 text-primary" aria-hidden="true" /> Harga dihitung
                  server
                </span>
              </dd>

              {uniqueStock ? (
                <>
                  <dt className="text-xs font-medium text-muted-foreground">Stok</dt>
                  <dd className={soldOut ? "font-semibold text-destructive" : "font-medium"}>
                    {stockLabel}
                  </dd>
                </>
              ) : null}
            </dl>

            <AccessPreview
              variantName={selectedVariant?.name ?? null}
              validityDays={validityDays}
              downloadLimit={downloadLimit}
              delivery={delivery}
            />

            {/* CTA inline hanya >=sm; mobile memakai sticky bar agar tidak ganda. */}
            <div className="mt-6 hidden gap-3 sm:grid sm:grid-cols-2">
              {soldOut ? (
                <Button disabled className="min-h-12 sm:col-span-2">
                  {unavailableText}
                </Button>
              ) : (
                <>
                  <Button
                    variant="outline"
                    className="min-h-12 border-border/90 bg-transparent font-semibold text-foreground hover:border-primary/60 hover:bg-surface"
                    onClick={handleAddToCart}
                    aria-label={`Tambah ${p.name} ke keranjang`}
                  >
                    <ShoppingCart className="size-4" aria-hidden="true" />
                    {cartAdded ? "Ditambahkan" : "Masukkan keranjang"}
                  </Button>
                  <Button asChild className="min-h-12 font-semibold">
                    <Link to="/checkout/produk/$slug" params={{ slug }} search={checkoutSearch}>
                      Beli sekarang
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* ===== Strip penjual unboxed: hanya statistik nyata ===== */}
        {store ? (
          <SellerCard
            store={store}
            stats={[
              { label: "Penilaian", value: ratingLabel(stats) },
              { label: "Produk", value: stats ? String(stats.products) : "-" },
              {
                label: "Terjual",
                value: stats ? new Intl.NumberFormat("id-ID").format(stats.sold) : "-",
              },
              { label: "Bergabung", value: joinedLabel(store.created_at) },
              { label: "Pengiriman", value: "Otomatis" },
              { label: "Pembayaran", value: "QRIS" },
            ]}
            chat={
              <ProductInquiryButton
                productId={p.id}
                productName={p.name}
                isSellerProduct={isSellerProduct}
                label="Chat"
                className={cn(
                  SELLER_ACTION,
                  "border-primary bg-primary/5 text-primary hover:bg-primary/10 hover:text-primary",
                )}
              />
            }
            thirdAction={
              <Button
                type="button"
                variant="outline"
                className={SELLER_ACTION}
                onClick={openReviewForm}
              >
                <Star className="size-4" aria-hidden="true" /> Ulasan
              </Button>
            }
          />
        ) : null}

        {/* ===== Konten editorial unboxed + sidebar hairline ===== */}
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <div className="min-w-0">
            <nav
              aria-label="Bagian halaman"
              className="ebry-scrollspy-nav sticky top-16 z-20 flex gap-6 overflow-x-auto border-b border-border/80 bg-background/90 text-sm backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {[
                ["spesifikasi-produk", "Spesifikasi"],
                ["deskripsi-produk", "Deskripsi"],
                ["ulasan-produk", `Ulasan${reviewTotal ? ` (${reviewTotal})` : ""}`],
              ].map(([id, label]) => {
                const isActive = activeSection === id;
                return (
                  <a
                    key={id}
                    href={`#${id}`}
                    aria-current={isActive ? "true" : undefined}
                    className={cn(
                      "flex min-h-11 shrink-0 items-center border-b-2 border-transparent py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive && "target-current",
                    )}
                  >
                    {label}
                  </a>
                );
              })}
            </nav>

            <section
              className="scroll-mt-28 py-8"
              aria-labelledby="spesifikasi-produk-judul"
              id="spesifikasi-produk"
              tabIndex={-1}
            >
              <h2
                id="spesifikasi-produk-judul"
                className="font-display text-lg font-semibold tracking-tight text-foreground"
              >
                Spesifikasi produk
              </h2>
              <dl className="mt-4 divide-y divide-border/70 border-y border-border/70 text-sm">
                {specs.map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 py-3 sm:grid-cols-[176px_minmax(0,1fr)]"
                  >
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="break-words font-medium text-foreground">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section
              className="scroll-mt-28 border-t border-border/80 py-8"
              aria-labelledby="deskripsi-produk-judul"
              id="deskripsi-produk"
              tabIndex={-1}
            >
              <h2
                id="deskripsi-produk-judul"
                className="font-display text-lg font-semibold tracking-tight text-foreground"
              >
                Deskripsi produk
              </h2>
              <div className="mt-4">
                <ProductDescription
                  text={
                    p.description ??
                    p.short_description ??
                    "Produk digital siap digunakan setelah pembayaran terverifikasi."
                  }
                />
              </div>
              {p.usage_notes ? (
                <div className="mt-7 border-l-2 border-primary/50 pl-4">
                  <h3 className="text-sm font-semibold text-foreground">Cara pakai</h3>
                  <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-7 text-muted-foreground">
                    {p.usage_notes}
                  </p>
                </div>
              ) : null}
            </section>

            <div className="border-t border-border/80 pt-8">
              <ProductReviewPanel productId={p.id} />
            </div>
          </div>

          {store ? <StoreProductsAside storeSlug={store.slug} currentId={p.id} /> : null}
        </div>

        {/* Sticky bar mobile: pusat tunggal aksi beli di <sm. */}
        <StickyActionBar className="sm:hidden">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              {discounted ? (
                <s className="block text-xs tabular-nums text-muted-foreground">
                  <span className="sr-only">
                    {hasResellerDirectPrice ? "Harga retail " : "Harga sebelumnya "}
                  </span>
                  {formatRupiah(strikePrice)}
                </s>
              ) : null}
              <p className="truncate text-base font-bold tabular-nums text-price">
                {formatRupiah(price)}
              </p>
            </div>
            {!soldOut ? (
              <Button
                variant="outline"
                size="icon"
                className="size-11 shrink-0"
                onClick={handleAddToCart}
                aria-label={`Tambah ${p.name} ke keranjang`}
              >
                <ShoppingCart className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            {soldOut ? (
              <Button disabled className="min-h-11 shrink-0">
                {unavailableText}
              </Button>
            ) : (
              <Button asChild className="min-h-11 shrink-0 px-5">
                <Link to="/checkout/produk/$slug" params={{ slug }} search={checkoutSearch}>
                  Beli sekarang
                </Link>
              </Button>
            )}
          </div>
        </StickyActionBar>
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * "Yang kamu dapat": pratinjau hak akses konkret bila membeli hari ini.
 * Tanggal akses berakhir dihitung dari masa akses produk, bukan teks generik.
 * Tanggal dihitung di klien (useEffect) untuk menghindari mismatch hidrasi.
 */
function AccessPreview({
  variantName,
  validityDays,
  downloadLimit,
  delivery,
}: {
  variantName: string | null;
  validityDays: number;
  downloadLimit: number;
  delivery: Delivery;
}) {
  const [expiry, setExpiry] = useState<string | null>(null);
  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + validityDays);
    setExpiry(fullDateFmt.format(d));
  }, [validityDays]);

  const steps = [
    { icon: Wallet, label: "Bayar" },
    { icon: BadgeCheck, label: "Transaksi selesai" },
    { icon: Send, label: "Produk langsung terkirim" },
  ];
  const DeliveryIcon = delivery === "account" ? KeyRound : delivery === "code" ? Ticket : Download;

  return (
    <section
      aria-label="Yang kamu dapat jika beli hari ini"
      className="mt-6 border-t border-border/80 pt-5"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
        Jika beli hari ini
      </p>
      <div className="mt-3 grid gap-3 text-sm min-[400px]:grid-cols-2">
        <p className="flex items-start gap-2">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Akses{variantName ? ` ${variantName}` : ""} aktif sampai{" "}
            <span className="font-semibold">{expiry ?? `${validityDays} hari`}</span>
          </span>
        </p>
        <p className="flex items-start gap-2">
          <DeliveryIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          {delivery === "account" ? (
            <span>
              <span className="font-semibold">Akun siap pakai</span>, tinggal salin email &amp;
              password
            </span>
          ) : delivery === "code" ? (
            <span>
              <span className="font-semibold">Kode/link</span>, tinggal salin dari Produk saya
            </span>
          ) : (
            <span>
              <span className="font-semibold">{downloadLimit}x</span> unduhan, tersimpan di akunmu
            </span>
          )}
        </p>
      </div>
      <ol className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {steps.map((s, i) => (
          <li key={s.label} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span className="h-px w-3 shrink-0 bg-border" aria-hidden="true" /> : null}
            <s.icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{s.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Sidebar "Produk lain dari toko": data nyata dari pencarian katalog per toko. */
function StoreProductsAside({ storeSlug, currentId }: { storeSlug: string; currentId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["store-products-aside", storeSlug],
    queryFn: () => listProducts({ data: { store: storeSlug, pageSize: 7 } }),
    staleTime: 60_000,
  });
  const items = (data?.items ?? []).filter((i) => i.id !== currentId).slice(0, 6);

  if (!isLoading && items.length === 0) return null;

  return (
    <aside
      aria-labelledby="produk-lain-toko"
      className="border-t border-border/80 pt-6 lg:sticky lg:top-24 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="produk-lain-toko" className="text-sm font-semibold">
          Produk lain dari toko
        </h2>
        <Link
          to="/toko/$slug"
          params={{ slug: storeSlug }}
          className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline"
        >
          Lihat semua
        </Link>
      </div>
      {isLoading ? (
        <div className="mt-2 space-y-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
            />
          ))}
        </div>
      ) : (
        <ul className="mt-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
          {items.map((item) => {
            const thumb = isRenderableImageUrl(item.thumbnail_url) ? item.thumbnail_url : null;
            const base = Number(item.price);
            const final = effectivePrice(
              base,
              item.discount_price == null ? null : Number(item.discount_price),
            );
            return (
              <li key={item.id}>
                <Link
                  to="/produk/$slug"
                  params={{ slug: item.slug }}
                  className="flex min-h-16 items-center gap-3 rounded-lg p-2 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      className="size-14 shrink-0 rounded-md border border-border bg-surface object-cover"
                    />
                  ) : (
                    <span className="grid size-14 shrink-0 place-items-center rounded-md border border-border bg-surface-selected text-sm font-bold text-muted-foreground/50">
                      {(item.name.trim()[0] ?? "?").toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-xs font-medium leading-snug">
                      {item.name}
                    </span>
                    <span className="mt-1 block text-sm font-bold tabular-nums text-price">
                      {formatRupiah(final)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
