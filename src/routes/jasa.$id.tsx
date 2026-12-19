import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import {
  Ban,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  ListChecks,
  MessagesSquare,
  RotateCcw,
  ServerCog,
  ShieldCheck,
  Star,
  Store,
  Wallet,
} from "@/components/icons/lucide-compat";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { useSectionScrollspy } from "@/hooks/use-section-scrollspy";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ebry/cards";
import { ServiceBriefSheet } from "@/components/ebry/service-brief-sheet";
import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { ServiceChatButton } from "@/components/home/service-chat-button";
import { RouteError, routeFailureHead } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import {
  OPEN_REVIEW_EVENT,
  ServiceReviewPanel,
  useReviewSummary,
} from "@/components/product/review-panel";
import { useStorePresence } from "@/hooks/use-store-presence";
import { getPublicMarketplaceService } from "@/lib/catalog.functions";
import { formatRupiah } from "@/lib/format";
import { serviceMediaUrl, type PublicMarketplaceService } from "@/lib/marketplace-service";
import { ogImageUrl } from "@/lib/seo-url";
import { cn, isRenderableImageUrl } from "@/lib/utils";

const detailQuery = (id: string) =>
  queryOptions({
    queryKey: ["marketplace-service-detail", id],
    queryFn: () => getPublicMarketplaceService({ data: { id } }),
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tombol aksi kartu penjual: ikon di atas label di HP, sebaris mulai sm (sama dengan /produk). */
const SELLER_ACTION =
  "h-auto min-h-11 w-full min-w-0 flex-col gap-0.5 px-1.5 py-1.5 text-xs sm:flex-row sm:gap-2 sm:px-3 sm:text-sm";

function openReviewForm() {
  window.dispatchEvent(new Event(OPEN_REVIEW_EVENT));
  document.getElementById("ulasan-produk")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

const monthYearFmt = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" });
const fullDateFmt = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const numberFmt = new Intl.NumberFormat("id-ID");

export const Route = createFileRoute("/jasa/$id")({
  loader: async ({ context, params }) => {
    if (!UUID_RE.test(params.id)) throw notFound();
    const result = await context.queryClient.ensureQueryData(detailQuery(params.id));
    if (result.error) throw new Error(result.error);
    if (!result.service) throw notFound();
    return result;
  },
  head: ({ loaderData, match, matches }) => {
    const failureHead = routeFailureHead([...matches, match], "Jasa tidak ditemukan | Ebrystore");
    if (failureHead) return failureHead;
    const s = loaderData?.service;
    if (!s) return {};
    const desc = s.agreement.scope.replace(/\s+/g, " ").slice(0, 155);
    const cover = s.media.find((m) => m.kind === "image");
    const image = cover ? ogImageUrl(serviceMediaUrl(cover.path)) : null;
    return {
      meta: [
        { title: `${s.name} | Jasa Ebrystore`.slice(0, 60) },
        { name: "description", content: desc },
        { property: "og:title", content: `${s.name} | Ebrystore` },
        { property: "og:description", content: desc },
        { property: "og:type", content: "product" },
        { name: "twitter:card", content: "summary_large_image" },
        ...(image
          ? [
            { property: "og:image", content: image },
            { property: "og:image:alt", content: s.name },
            { name: "twitter:image", content: image },
          ]
          : []),
      ],
    };
  },
  errorComponent: () => (
    <RouteError
      message="Jasa belum dapat dimuat. Muat ulang halaman untuk mencoba lagi."
      href="/layanan"
      linkLabel="Kembali ke jasa"
    />
  ),
  notFoundComponent: JasaTidakDitemukan,
  component: DetailJasa,
});

function JasaTidakDitemukan() {
  return (
    <SecurityErrorView
      status={404}
      title="Jasa tidak ditemukan."
      description="Jasa yang Anda cari mungkin sudah diarsipkan atau tokonya sedang tidak aktif."
      backTo="/layanan"
      backLabel="Lihat jasa lain"
    />
  );
}

function DetailJasa() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { data } = useSuspenseQuery(detailQuery(id));
  const s = data.service!;
  const stats = data.stats;
  const [active, setActive] = useState(0);
  const [briefOpen, setBriefOpen] = useState(false);
  const presence = useStorePresence(s.store.id, s.store.presence);
  const { total: reviewTotal, average: reviewAverage } = useReviewSummary({
    kind: "service",
    id: s.id,
  });
  const activeSection = useSectionScrollspy([
    "spesifikasi-jasa",
    "kesepakatan-jasa",
    "ulasan-produk",
  ]);

  useEffect(() => {
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("product_view", `/jasa/${id}`),
    );
  }, [id]);

  const { agreement, media } = s;
  const current = media[Math.min(active, Math.max(media.length - 1, 0))];
  const logo = isRenderableImageUrl(s.store.logo_url) ? s.store.logo_url : null;
  const completed = stats?.serviceCompleted ?? null;

  const specs: Array<{ label: string; value: ReactNode }> = [
    { label: "Kategori", value: s.category.name },
    { label: "Jenis", value: "Jasa dikerjakan seller (bukan produk instan)" },
    {
      label: "Lama pengerjaan",
      value: `${agreement.durationDays} hari setelah kebutuhan disetujui`,
    },
    {
      label: "Revisi",
      value: agreement.revisionLimit > 0 ? `${agreement.revisionLimit}x` : "Tidak termasuk revisi",
    },
    { label: "Hasil", value: "Dikirim lewat halaman pesanan, diterima setelah Anda setujui" },
    { label: "Pembayaran", value: "Dana ditahan sampai hasil diterima" },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground"
        >
          <Link to="/layanan" className="inline-flex min-h-11 shrink-0 items-center hover:text-foreground">
            Jasa seller
          </Link>
          <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
          <span className="shrink-0">{s.category.name}</span>
          <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate text-foreground">{s.name}</span>
        </nav>

        {/* ===== Blok utama unboxed: galeri bersih + panel pesan arsitektural ===== */}
        <section className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
          <div className="min-w-0">
            <div className="lg:sticky lg:top-24">
              {current ? (
                <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface/60 p-3 sm:p-4">
                  {current.kind === "image" ? (
                    <img
                      src={serviceMediaUrl(current.path)}
                      alt={current.alt || `Gambaran hasil ${s.name}`}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      className="aspect-square w-full rounded-xl bg-background object-contain"
                    />
                  ) : (
                    <video
                      src={serviceMediaUrl(current.path)}
                      controls
                      preload="metadata"
                      className="aspect-square w-full rounded-xl bg-background object-contain"
                    />
                  )}
                </div>
              ) : (
                <div
                  className="grid aspect-square w-full place-items-center rounded-2xl border border-border/80 bg-surface"
                  aria-hidden="true"
                >
                  <BriefcaseBusiness className="size-12 text-primary" />
                </div>
              )}

              {media.length > 1 ? (
                <ul className="mt-3 flex gap-2 overflow-x-auto" aria-label="Gambaran hasil">
                  {media.map((entry, index) => (
                    <li key={entry.path} className="shrink-0">
                      <button
                        type="button"
                        onClick={() => setActive(index)}
                        aria-label={`Lihat gambaran ${index + 1}`}
                        aria-pressed={index === active}
                        className={cn(
                          "block size-14 overflow-hidden rounded-lg border-2 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                          index === active
                            ? "border-primary opacity-100"
                            : "border-border/70 opacity-70 hover:opacity-100",
                        )}
                      >
                        {entry.kind === "image" ? (
                          <img
                            src={serviceMediaUrl(entry.path)}
                            alt=""
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        ) : (
                          <span className="grid size-full place-items-center bg-muted text-[10px] font-semibold">
                            Video
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <ul className="mt-4 grid grid-cols-3 divide-x divide-border/70 border-y border-border/80 py-3 text-center text-[11px] font-medium leading-tight text-muted-foreground">
                <li className="px-2">
                  <ShieldCheck className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  Dana ditahan
                </li>
                <li className="px-2">
                  <MessagesSquare className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  Diskusi dulu
                </li>
                <li className="px-2">
                  <RotateCcw className="mx-auto mb-1 size-4 text-primary" aria-hidden="true" />
                  Bisa revisi
                </li>
              </ul>
            </div>
          </div>

          <div className="min-w-0">
            <ScrollRevealSection>
              <ScrollLineMask>
                <h1 className="break-words font-display text-2xl font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-3xl">
                  {s.name}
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
                {completed != null ? (
                  <>
                    <span className="h-4 w-px bg-border" aria-hidden="true" />
                    <span>
                      <span className="font-semibold tabular-nums">
                        {numberFmt.format(completed)}
                      </span>{" "}
                      <span className="text-muted-foreground">pesanan selesai</span>
                    </span>
                  </>
                ) : null}
              </div>

              <ScrollHairline className="mt-5" />
            </ScrollRevealSection>

            <div className="border-b border-border/80 py-5">
              <p className="font-display text-3xl font-bold tracking-tight tabular-nums text-foreground sm:text-4xl">
                {formatRupiah(s.price)}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Biaya admin ditampilkan di halaman pemesanan.
              </p>
            </div>

            <dl className="mt-6 grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 gap-y-5 text-sm sm:grid-cols-[110px_minmax(0,1fr)]">
              <dt className="text-xs font-medium text-muted-foreground">Pengerjaan</dt>
              <dd>
                <p className="font-medium text-foreground">{agreement.durationDays} hari</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Dihitung setelah bayar &amp; kebutuhan disetujui seller
                </p>
              </dd>

              <dt className="text-xs font-medium text-muted-foreground">Revisi</dt>
              <dd className="font-medium text-foreground">
                {agreement.revisionLimit > 0
                  ? `${agreement.revisionLimit}x revisi`
                  : "Tanpa revisi"}
              </dd>

              <dt className="text-xs font-medium text-muted-foreground">Jaminan</dt>
              <dd className="flex flex-wrap gap-x-5 gap-y-1.5 text-foreground/90">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Dana ditahan
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ServerCog className="size-4 text-primary" aria-hidden="true" /> Harga dihitung
                  server
                </span>
              </dd>
            </dl>

            <OrderPreview durationDays={agreement.durationDays} />

            {/* CTA inline hanya >=sm; mobile memakai sticky bar agar tidak ganda. */}
            <div className="mt-6 hidden gap-3 sm:grid sm:grid-cols-2">
              <ServiceChatButton
                serviceId={s.id}
                serviceName={s.name}
                storeName={s.store.name}
                className="min-h-12 border-border/90 bg-transparent font-semibold text-foreground hover:border-primary/60 hover:bg-surface hover:text-foreground"
              />
              <Button asChild className="min-h-12 font-semibold">
                <Link to="/checkout/jasa/$id" params={{ id: s.id }}>
                  Pesan sekarang
                </Link>
              </Button>
            </div>

            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBriefOpen(true)}
                className="min-h-11 w-full gap-2 border-dashed border-border/90 bg-surface/40 text-xs font-semibold text-foreground hover:bg-surface sm:text-sm"
              >
                <ClipboardList className="size-4 text-primary" aria-hidden="true" />
                <span>Ajukan Brief & Minta Penawaran (Deal Dulu · Bisa DP 50%)</span>
              </Button>
            </div>

            <ServiceBriefSheet
              open={briefOpen}
              onOpenChange={setBriefOpen}
              providerType="seller"
              storeId={s.store.id}
              storeName={s.store.name}
              marketplaceServiceId={s.id}
              defaultCategory={s.category.slug || "umum"}
              defaultTitle={s.name}
              onCreated={() => {
                void navigate({ to: "/dashboard/jasa-penawaran" });
              }}
            />
          </div>
        </section>

        {/* ===== Strip toko unboxed: hanya statistik nyata ===== */}
        <section
          aria-labelledby="penjual-judul"
          className="mt-10 border-y border-border/80 py-6 sm:py-7"
        >
          <h2 id="penjual-judul" className="sr-only">
            Penjual
          </h2>
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:gap-10">
            <div className="flex min-w-0 items-center gap-4 lg:w-[440px] lg:shrink-0 lg:border-r lg:border-border/80 lg:pr-8">
              <div className="relative shrink-0">
                {logo ? (
                  <img
                    src={logo}
                    alt=""
                    loading="lazy"
                    className="size-16 rounded-full border border-border/80 bg-surface object-cover sm:size-[4.5rem]"
                  />
                ) : (
                  <span
                    className="grid size-16 place-items-center rounded-full border border-border/80 bg-surface font-display text-2xl font-bold text-primary sm:size-[4.5rem]"
                    aria-hidden="true"
                  >
                    {(s.store.name.trim()[0] ?? "?").toUpperCase()}
                  </span>
                )}
                <OnlineDot presence={presence} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-muted-foreground">Dikerjakan oleh</p>
                <p className="mt-0.5 truncate font-display text-base font-semibold tracking-tight text-foreground">
                  {s.store.name}
                </p>
                <PresenceLabel presence={presence} className="mt-0.5" />
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <ServiceChatButton
                    serviceId={s.id}
                    serviceName={s.name}
                    storeName={s.store.name}
                    className={cn(
                      SELLER_ACTION,
                      "border-primary bg-primary/5 text-primary hover:bg-primary/10 hover:text-primary",
                    )}
                  />
                  <Button asChild variant="outline" className={SELLER_ACTION}>
                    <Link to="/toko/$slug" params={{ slug: s.store.slug }}>
                      <Store className="size-4" aria-hidden="true" /> Kunjungi
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className={SELLER_ACTION}
                    onClick={openReviewForm}
                  >
                    <Star className="size-4" aria-hidden="true" /> Ulasan
                  </Button>
                </div>
              </div>
            </div>

            <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-8 gap-y-4 text-sm sm:grid-cols-3">
              {[
                {
                  label: "Penilaian",
                  value:
                    stats?.storeRating != null
                      ? `${stats.storeRating.toFixed(1)} (${stats.storeReviews})`
                      : "Belum ada",
                },
                {
                  label: "Jasa",
                  value: stats?.storeServices != null ? String(stats.storeServices) : "-",
                },
                {
                  label: "Selesai",
                  value:
                    stats?.storeCompleted != null ? numberFmt.format(stats.storeCompleted) : "-",
                },
                {
                  label: "Bergabung",
                  value: s.store.created_at
                    ? monthYearFmt.format(new Date(s.store.created_at))
                    : "-",
                },
                { label: "Durasi", value: `${agreement.durationDays} hari` },
                { label: "Dana", value: "Ditahan" },
              ].map((row) => (
                <div key={row.label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{row.label}</dt>
                  <dd className="mt-0.5 truncate font-semibold tabular-nums text-foreground">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ===== Konten editorial unboxed + sidebar hairline ===== */}
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <div className="min-w-0">
            <nav
              aria-label="Bagian halaman"
              className="ebry-scrollspy-nav sticky top-16 z-20 flex gap-6 overflow-x-auto border-b border-border/80 bg-background/90 text-sm backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {[
                ["spesifikasi-jasa", "Spesifikasi"],
                ["kesepakatan-jasa", "Kesepakatan"],
                ["ulasan-produk", `Ulasan${reviewTotal ? ` (${reviewTotal})` : ""}`],
              ].map(([sectionId, label]) => {
                const isActive = activeSection === sectionId;
                return (
                  <a
                    key={sectionId}
                    href={`#${sectionId}`}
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
              id="spesifikasi-jasa"
              aria-labelledby="spesifikasi-jasa-judul"
              tabIndex={-1}
              className="scroll-mt-28 py-8"
            >
              <h2
                id="spesifikasi-jasa-judul"
                className="font-display text-lg font-semibold tracking-tight text-foreground"
              >
                Spesifikasi jasa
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
              id="kesepakatan-jasa"
              aria-labelledby="kesepakatan-jasa-judul"
              tabIndex={-1}
              className="scroll-mt-28 border-t border-border/80 py-8"
            >
              <h2
                id="kesepakatan-jasa-judul"
                className="font-display text-lg font-semibold tracking-tight text-foreground"
              >
                Kesepakatan pekerjaan
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ditetapkan seller dan berlaku saat Anda memesan.
              </p>
              <dl className="mt-5 grid gap-x-8 gap-y-6 border-t border-border/70 pt-5 sm:grid-cols-2">
                <Term icon={ListChecks} label="Lingkup pekerjaan">
                  {agreement.scope}
                </Term>
                <Term icon={FileCheck2} label="Hasil yang diterima">
                  {agreement.deliverable}
                </Term>
                <Term icon={Ban} label="Tidak termasuk">
                  {agreement.exclusions}
                </Term>
                <Term icon={ClipboardList} label="Yang perlu Anda siapkan">
                  {agreement.requirements}
                </Term>
              </dl>
            </section>

            <div className="border-t border-border/80 pt-8">
              <ServiceReviewPanel serviceId={s.id} />
            </div>
          </div>

          <StoreServicesAside items={data.related} storeSlug={s.store.slug} />
        </div>

        {/* Sticky bar mobile: pusat tunggal aksi pesan di <sm. */}
        <StickyActionBar className="sm:hidden">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 truncate text-base font-bold tabular-nums text-price">
              {formatRupiah(s.price)}
            </p>
            <ServiceChatButton
              serviceId={s.id}
              serviceName={s.name}
              storeName={s.store.name}
              iconOnly
              className="size-11 shrink-0 px-0"
            />
            <Button asChild className="min-h-11 shrink-0 px-5">
              <Link to="/checkout/jasa/$id" params={{ id: s.id }}>
                Pesan sekarang
              </Link>
            </Button>
          </div>
        </StickyActionBar>
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * "Jika pesan hari ini": perkiraan paling cepat hasil dikirim, dihitung dari
 * lama pengerjaan. Tanggal dihitung di klien untuk menghindari mismatch hidrasi.
 */
function OrderPreview({ durationDays }: { durationDays: number }) {
  const [eta, setEta] = useState<string | null>(null);
  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + durationDays);
    setEta(fullDateFmt.format(d));
  }, [durationDays]);

  const steps = [
    { icon: Wallet, label: "Bayar" },
    { icon: ClipboardList, label: "Kirim kebutuhan" },
    { icon: CalendarClock, label: "Dikerjakan" },
    { icon: BadgeCheck, label: "Terima hasil" },
  ];

  return (
    <section
      aria-label="Perkiraan jika pesan hari ini"
      className="mt-6 border-t border-border/80 pt-5"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
        Jika pesan hari ini
      </p>
      <div className="mt-3 grid gap-3 text-sm min-[400px]:grid-cols-2">
        <p className="flex items-start gap-2">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Hasil paling cepat sekitar{" "}
            <span className="font-semibold">{eta ?? `${durationDays} hari lagi`}</span>
          </span>
        </p>
        <p className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <span className="font-semibold">Dana aman</span>, seller dibayar setelah hasil Anda
            terima
          </span>
        </p>
      </div>
      <ol className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {steps.map((step, i) => (
          <li key={step.label} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span className="h-px w-3 shrink-0 bg-border" aria-hidden="true" /> : null}
            <step.icon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{step.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Sidebar "Jasa lain dari toko" (data dari loader, tanpa request tambahan). */
function StoreServicesAside({
  items,
  storeSlug,
}: {
  items: PublicMarketplaceService[];
  storeSlug: string;
}) {
  if (items.length === 0) return null;
  return (
    <aside
      aria-labelledby="jasa-lain-toko"
      className="border-t border-border/80 pt-6 lg:sticky lg:top-24 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="jasa-lain-toko" className="text-sm font-semibold">
          Jasa lain dari toko
        </h2>
        <Link
          to="/toko/$slug"
          params={{ slug: storeSlug }}
          className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline"
        >
          Lihat semua
        </Link>
      </div>
      <ul className="mt-1 grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
        {items.map((item) => {
          const cover = item.media.find((m) => m.kind === "image");
          return (
            <li key={item.id}>
              <Link
                to="/jasa/$id"
                params={{ id: item.id }}
                className="flex min-h-16 items-center gap-3 rounded-lg p-2 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {cover ? (
                  <img
                    src={serviceMediaUrl(cover.path)}
                    alt=""
                    loading="lazy"
                    className="size-14 shrink-0 rounded-md border border-border bg-surface object-cover"
                  />
                ) : (
                  <span className="grid size-14 shrink-0 place-items-center rounded-md border border-border bg-surface-selected text-primary">
                    <BriefcaseBusiness className="size-5" aria-hidden="true" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="line-clamp-2 text-xs font-medium leading-snug">{item.name}</span>
                  <span className="mt-1 block text-sm font-bold tabular-nums text-price">
                    {formatRupiah(item.price)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function Term({
  icon: Icon,
  label,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
        {label}
      </dt>
      <dd className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
        {children}
      </dd>
    </div>
  );
}
