import {
  MetaBellIcon,
  MetaBookmarkIcon,
  MetaChatIcon,
  MetaComposeIcon,
  MetaGridIcon,
  MetaHeartIcon,
  MetaHomeIcon,
  MetaMobileIcon,
  MetaPlusIcon,
  MetaRepostIcon,
  MetaSealCheckIcon,
  MetaSearchIcon,
  MetaShareIcon,
  MetaShopIcon,
  MetaStoreIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";
import { TerasMark } from "@/components/threads/teras-brand";
import type { ShelfProduct } from "@/lib/catalog.functions";
import { formatRupiah, priceDetails } from "@/lib/format";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

function monogram(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (words[0]?.slice(0, 2) || "EB").toUpperCase();
}

function handleFromStore(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 14);
  return slug ? `@${slug}` : "@ebrystore";
}

/**
 * Jendela pratinjau aplikasi Teras Ebrystore di hero beranda.
 * Mencerminkan langsung arsitektur 3-kolom Teras Dark Precision SaaS x Meta Social
 * (rail kiri ikon Meta dual-state, linimasa + etalase produk asli DB, kokpit kanan saldo & chat)
 * tanpa tautan keluar agar tidak menduplikasi tautan produk di katalog.
 */
export function HeroAppWindow({ products }: { products: ShelfProduct[] }) {
  const items = products.slice(0, 4);
  const featured = items[0] ?? null;
  const shelfItems = items.slice(0, 3);
  const featuredPrice = featured
    ? priceDetails(featured.price, featured.discount_price).price
    : null;
  const authorName = featured?.store_name || "Ebrystore Studio";
  const authorHandle = featured?.store_slug
    ? `@${featured.store_slug}`
    : handleFromStore(authorName);

  return (
    <figure
      role="img"
      aria-label="Pratinjau dashboard Teras Ebrystore: navigasi ikon Meta, linimasa komunitas dengan etalase produk, saldo TerasPPOB, dan chat toko QRIS"
      className="m-0"
    >
      <div aria-hidden="true" className="hp-window select-none text-left">
        {/* Bilah jendela browser */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--home-border)] bg-[var(--home-window-chrome)] px-4 py-2.5">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
          </span>
          <span className="mx-auto hidden w-64 truncate rounded-full border border-[var(--home-border)] bg-[var(--home-bg)] px-3 py-0.5 text-center font-mono text-[11px] text-[var(--home-ink-muted)] sm:block">
            app.ebrystore.my.id/dashboard
          </span>
          <span className="hidden items-center gap-1 rounded-full border border-[var(--home-border)] bg-[var(--home-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--home-ink-muted)] sm:inline-flex">
            <MetaSearchIcon className="size-2.5" />
            <span>Ctrl+K</span>
          </span>
        </div>

        {/* 3-Kolom Teras Dark Precision SaaS x Meta Social */}
        <div className="flex min-h-[21rem] sm:min-h-[25rem]">
          {/* Kolom 1: Rail Kiri Teras dengan Ikon Dual-State Meta */}
          <div className="hidden w-14 shrink-0 flex-col justify-between border-r border-[var(--home-border)] bg-[var(--home-bg)] px-2 py-3.5 sm:flex lg:w-[10.5rem] lg:px-3">
            <div className="space-y-3">
              <div className="flex items-center justify-center gap-1.5 px-1 text-[var(--home-ink)] lg:justify-start">
                <TerasMark className="size-[18px] shrink-0" />
                <span className="hidden font-display text-[14px] font-bold tracking-[-0.03em] lg:inline">
                  Teras
                </span>
              </div>

              <div className="space-y-1 text-[11.5px]">
                <span className="relative flex items-center justify-center gap-2.5 rounded-lg border border-[var(--home-border-strong)] bg-[var(--home-surface)] px-2 py-1.5 font-semibold text-[var(--home-ink)] lg:justify-start">
                  <span className="absolute left-0 top-1/2 hidden h-3.5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[var(--home-accent)] lg:block" />
                  <MetaHomeIcon active className="size-4 shrink-0 text-[var(--home-ink)]" />
                  <span className="hidden truncate lg:inline">Beranda</span>
                </span>
                <span className="flex items-center justify-center gap-2.5 rounded-lg px-2 py-1.5 font-medium text-[var(--home-ink-muted)] lg:justify-start">
                  <MetaBellIcon className="size-4 shrink-0" />
                  <span className="hidden truncate lg:inline">Notifikasi</span>
                </span>
                <span className="flex items-center justify-center gap-2.5 rounded-lg px-2 py-1.5 font-medium text-[var(--home-ink-muted)] lg:justify-start">
                  <MetaChatIcon className="size-4 shrink-0" />
                  <span className="hidden truncate lg:inline">Chat Toko</span>
                </span>
                <span className="flex items-center justify-center gap-2.5 rounded-lg px-2 py-1.5 font-medium text-[var(--home-ink-muted)] lg:justify-start">
                  <MetaShopIcon className="size-4 shrink-0" />
                  <span className="hidden truncate lg:inline">Pesanan</span>
                </span>
                <span className="flex items-center justify-center gap-2.5 rounded-lg px-2 py-1.5 font-medium text-[var(--home-ink-muted)] lg:justify-start">
                  <MetaGridIcon className="size-4 shrink-0" />
                  <span className="hidden truncate lg:inline">Produk Saya</span>
                </span>
                <span className="flex items-center justify-center gap-2.5 rounded-lg px-2 py-1.5 font-medium text-[var(--home-ink-muted)] lg:justify-start">
                  <MetaStoreIcon className="size-4 shrink-0" />
                  <span className="hidden truncate lg:inline">Kelola Toko</span>
                </span>
              </div>

              <span className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--home-accent)] px-2 text-[11px] font-semibold text-[var(--home-accent-ink)]">
                <MetaComposeIcon weight="bold" className="size-3.5 shrink-0" />
                <span className="hidden lg:inline">Tulis Kiriman</span>
              </span>
            </div>

            <div className="hidden rounded-xl border border-[var(--home-border)] bg-[var(--home-surface)] p-2 lg:block">
              <div className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--home-ink)] text-[10px] font-bold text-[var(--home-bg)]">
                  {monogram(authorName)[0]}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold text-[var(--home-ink)]">
                    {authorName}
                  </span>
                  <span className="block truncate text-[10px] text-[var(--home-ink-muted)]">
                    {authorHandle}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Kolom 2: Linimasa Teras + Etalase Produk Asli */}
          <div className="min-w-0 flex-1 bg-[var(--home-surface)]">
            {/* Tab bar hairline persis Teras */}
            <div className="flex items-center gap-4 border-b border-[var(--home-border)] px-4 text-[11.5px]">
              <span className="relative py-2.5 font-semibold text-[var(--home-ink)]">
                Untuk kamu
                <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--home-accent)]" />
              </span>
              <span className="py-2.5 font-medium text-[var(--home-ink-muted)]">Mengikuti</span>
              <span className="py-2.5 font-medium text-[var(--home-ink-muted)]">Reels</span>
              <span className="py-2.5 font-medium text-[var(--home-ink-muted)]">Etalase</span>
              <span className="hidden py-2.5 font-medium text-[var(--home-ink-muted)] sm:inline">
                Dicari
              </span>
            </div>

            {/* Kiriman Teras dengan lampiran produk asli + aksi Meta dual-state */}
            <div className="border-b border-[var(--home-border)] p-3.5 sm:p-4">
              <div className="flex items-start gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--home-border)] bg-[var(--home-surface-muted)] font-display text-[11px] font-bold text-[var(--home-ink)]">
                  {featured && isRenderableImageUrl(featured.store_logo_url) ? (
                    <img
                      src={optimizedMediaUrl(featured.store_logo_url!, 96)}
                      alt=""
                      width={32}
                      height={32}
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    monogram(authorName)
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11.5px]">
                    <span className="truncate font-semibold text-[var(--home-ink)]">
                      {authorName}
                    </span>
                    <MetaSealCheckIcon className="size-3.5 shrink-0 text-[var(--home-accent-text)]" />
                    <span className="truncate text-[10.5px] text-[var(--home-ink-muted)]">
                      {authorHandle} · baru saja
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--home-ink)]">
                    {featured
                      ? `Rilis baru di etalase: ${featured.name}. Pengiriman file otomatis setelah QRIS terkonfirmasi.`
                      : "Rilis produk digital terbaru di etalase. Pengiriman file otomatis setelah pembayaran QRIS."}
                  </p>

                  {/* Lampiran produk asli di dalam kiriman Teras */}
                  {featured ? (
                    <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-[var(--home-border)] bg-[var(--home-bg)] p-2">
                      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-[var(--home-border)] bg-[var(--home-surface-muted)] font-display text-[11px] font-bold text-[var(--home-ink-muted)]">
                        {isRenderableImageUrl(featured.thumbnail_url) ? (
                          <img
                            src={optimizedMediaUrl(featured.thumbnail_url!, 480)}
                            alt=""
                            width={44}
                            height={44}
                            fetchPriority="high"
                            decoding="async"
                            className="size-full object-cover"
                          />
                        ) : (
                          monogram(featured.name)
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-semibold text-[var(--home-ink)]">
                          {featured.name}
                        </span>
                        {featuredPrice !== null ? (
                          <span className="block text-[11px] font-semibold tabular-nums text-[var(--home-accent-text)]">
                            {formatRupiah(featuredPrice)}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 rounded-full bg-[var(--home-accent)] px-2.5 py-1 text-[10px] font-semibold text-[var(--home-accent-ink)]">
                        Beli cepat
                      </span>
                    </div>
                  ) : null}

                  {/* Bar aksi sosial ikon Meta dual-state */}
                  <div className="mt-2.5 flex items-center gap-3.5 text-[var(--home-ink-muted)]">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-rose-500">
                      <MetaHeartIcon active className="size-3.5" />
                      <span className="tabular-nums">24</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10.5px]">
                      <MetaChatIcon className="size-3.5" />
                      <span className="tabular-nums">6</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10.5px]">
                      <MetaRepostIcon className="size-3.5" />
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10.5px]">
                      <MetaShareIcon className="size-3.5" />
                    </span>
                    <span className="ml-auto inline-flex items-center text-[var(--home-ink)]">
                      <MetaBookmarkIcon active className="size-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Rak Etalase Mini langsung dari katalog DB */}
            <div className="p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--home-ink-muted)]">
                  Etalase terbaru di Teras
                </span>
                <span className="text-[10.5px] font-medium text-[var(--home-accent-text)]">
                  Escrow aktif
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {shelfItems.length > 0
                  ? shelfItems.map((item, i) => {
                      const thumb = isRenderableImageUrl(item.thumbnail_url)
                        ? item.thumbnail_url
                        : null;
                      const { price } = priceDetails(item.price, item.discount_price);
                      return (
                        <div key={item.id} className={i === 2 ? "hidden sm:block" : undefined}>
                          <div className="aspect-[16/10] overflow-hidden rounded-lg border border-[var(--home-border)] bg-[var(--home-surface-muted)]">
                            {thumb ? (
                              <img
                                src={optimizedMediaUrl(thumb, 480)}
                                alt=""
                                width={200}
                                height={125}
                                fetchPriority={i === 0 ? "high" : undefined}
                                loading={i === 0 ? undefined : "lazy"}
                                decoding="async"
                                className="size-full object-cover"
                              />
                            ) : (
                              <span className="grid size-full place-items-center font-display text-xs font-bold text-[var(--home-ink-muted)]">
                                {monogram(item.name)}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 truncate text-[11px] font-medium text-[var(--home-ink)]">
                            {item.name}
                          </p>
                          <p className="text-[11px] font-semibold tabular-nums text-[var(--home-ink-muted)]">
                            {formatRupiah(price)}
                          </p>
                        </div>
                      );
                    })
                  : Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className={i === 2 ? "hidden sm:block" : undefined}>
                        <div className="aspect-[16/10] rounded-lg border border-[var(--home-border)] bg-[var(--home-surface-muted)]" />
                        <div className="mt-1.5 h-2 w-3/4 rounded bg-[var(--home-surface-muted)]" />
                        <div className="mt-1 h-2 w-1/3 rounded bg-[var(--home-surface-muted)]" />
                      </div>
                    ))}
              </div>
            </div>
          </div>

          {/* Kolom 3: Kokpit Kanan Saldo TerasPPOB + Chat Toko */}
          <div className="hidden w-[16.5rem] shrink-0 flex-col border-l border-[var(--home-border)] bg-[var(--home-bg)] p-3.5 md:flex">
            {/* Modul Saldo & TerasPPOB */}
            <div className="rounded-xl border border-[var(--home-border)] bg-[var(--home-surface)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[var(--home-ink-muted)]">
                  <MetaWalletIcon active className="size-3 text-[var(--home-ink)]" />
                  <span>Saldo Ebrystore</span>
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--home-accent)] px-2 py-0.5 text-[10px] font-semibold text-[var(--home-accent-ink)]">
                  <MetaPlusIcon className="size-2.5" />
                  <span>Top up</span>
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--home-border)] pt-2 text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--home-ink)]">
                  <MetaMobileIcon active className="size-3 text-[var(--home-accent-text)]" />
                  <span>TerasPPOB 24 Jam</span>
                </span>
                <span className="text-[var(--home-ink-muted)]">Admin Rp0</span>
              </div>
            </div>

            {/* Modul Pesan Toko + Status QRIS */}
            <div className="mt-3 flex flex-1 flex-col rounded-xl border border-[var(--home-border)] bg-[var(--home-surface)] p-3">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--home-border)] pb-2">
                <span className="text-[11.5px] font-semibold text-[var(--home-ink)]">
                  Pesan Toko
                </span>
                <span className="text-[10px] text-[var(--home-ink-muted)]">Hari ini</span>
              </div>

              <div className="mt-2.5 flex flex-1 flex-col gap-2 text-[11px] leading-snug">
                <span className="max-w-[90%] self-start rounded-xl rounded-tl-sm bg-[var(--home-surface-muted)] px-2.5 py-1.5 text-[var(--home-ink)]">
                  Halo kak, produknya masih ada?
                </span>
                <span className="max-w-[90%] self-end rounded-xl rounded-tr-sm bg-[var(--home-ink)] px-2.5 py-1.5 text-[var(--home-bg)]">
                  Ada. File langsung terkirim setelah bayar.
                </span>

                <div className="mt-auto flex items-center gap-2 rounded-lg border border-[var(--home-border-strong)] bg-[var(--home-bg)] px-2.5 py-2 text-[11px] font-medium text-[var(--home-ink)]">
                  <span className="size-2 shrink-0 rounded-full bg-[var(--home-accent)]" />
                  <span className="truncate">
                    QRIS berhasil
                    {featuredPrice !== null ? (
                      <span className="tabular-nums text-[var(--home-ink-muted)]">
                        {" "}
                        · {formatRupiah(featuredPrice)}
                      </span>
                    ) : null}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
