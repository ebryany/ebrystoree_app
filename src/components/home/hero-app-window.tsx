import { Home, MessagesSquare, Search, Store, Wallet } from "lucide-react";

import type { ShelfProduct } from "@/lib/catalog.functions";
import { formatRupiah, priceDetails } from "@/lib/format";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

function monogram(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (words[0]?.slice(0, 2) || "EB").toUpperCase();
}

/**
 * Jendela aplikasi Ebrystore sebagai visual utama hero.
 * Dibangun dari HTML (bukan gambar) memakai produk asli dari katalog, sehingga selalu
 * mencerminkan isi toko saat ini. Seluruh isinya dekoratif (`aria-hidden`) dan tidak
 * memuat tautan, jadi tidak menduplikasi tautan produk di etalase.
 */
export function HeroAppWindow({ products }: { products: ShelfProduct[] }) {
  const items = products.slice(0, 6);
  const featured = items[0] ?? null;
  const featuredPrice = featured
    ? priceDetails(featured.price, featured.discount_price).price
    : null;

  return (
    <figure
      role="img"
      aria-label="Pratinjau aplikasi Ebrystore: etalase produk, chat toko, dan konfirmasi pembayaran QRIS"
      className="m-0"
    >
      <div aria-hidden="true" className="hp-window select-none text-left">
        {/* Bilah jendela */}
        <div className="flex items-center gap-3 border-b border-[var(--home-border)] bg-[var(--home-window-chrome)] px-4 py-2.5">
          <span className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
            <span className="size-2.5 rounded-full bg-[var(--home-border-strong)]" />
          </span>
          <span className="mx-auto hidden w-64 truncate rounded-md bg-[var(--home-bg)] px-3 py-1 text-center font-mono text-[11px] text-[var(--home-ink-muted)] sm:block">
            app.ebrystore.my.id
          </span>
        </div>

        <div className="flex min-h-[19rem] sm:min-h-[23rem]">
          {/* Sidebar ikon */}
          <div className="hidden w-12 shrink-0 flex-col items-center gap-4 border-r border-[var(--home-border)] py-4 text-[var(--home-ink-muted)] sm:flex">
            <span className="grid size-7 place-items-center rounded-lg bg-[var(--home-ink)] font-display text-xs font-bold text-[var(--home-bg)]">
              e
            </span>
            <Home className="size-4 text-[var(--home-ink)]" />
            <Store className="size-4" />
            <MessagesSquare className="size-4" />
            <Wallet className="size-4" />
          </div>

          {/* Etalase */}
          <div className="min-w-0 flex-1 p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] font-semibold text-[var(--home-ink)]">Etalase</span>
              <span className="flex items-center gap-1.5 rounded-md border border-[var(--home-border)] px-2 py-1 text-[11px] text-[var(--home-ink-muted)]">
                <Search className="size-3" />
                Cari produk
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {items.length > 0
                ? items.map((item, i) => {
                    const thumb = isRenderableImageUrl(item.thumbnail_url)
                      ? item.thumbnail_url
                      : null;
                    const { price } = priceDetails(item.price, item.discount_price);
                    return (
                      <div
                        key={item.id}
                        className={i >= 4 ? "hidden sm:block" : undefined}
                      >
                        <div className="aspect-[4/3] overflow-hidden rounded-md border border-[var(--home-border)] bg-[var(--home-surface-muted)]">
                          {thumb ? (
                            <img
                              src={optimizedMediaUrl(thumb, 480)}
                              alt=""
                              width={240}
                              height={180}
                              fetchPriority={i < 2 ? "high" : undefined}
                              loading={i < 2 ? undefined : "lazy"}
                              decoding="async"
                              className="size-full object-cover"
                            />
                          ) : (
                            <span className="grid size-full place-items-center font-display text-sm font-bold text-[var(--home-ink-muted)]">
                              {monogram(item.name)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 truncate text-[11px] text-[var(--home-ink-muted)]">
                          {item.name}
                        </p>
                        <p className="text-[12px] font-semibold tabular-nums text-[var(--home-ink)]">
                          {formatRupiah(price)}
                        </p>
                      </div>
                    );
                  })
                : Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className={i >= 4 ? "hidden sm:block" : undefined}>
                      <div className="aspect-[4/3] rounded-md border border-[var(--home-border)] bg-[var(--home-surface-muted)]" />
                      <div className="mt-1.5 h-2 w-3/4 rounded bg-[var(--home-surface-muted)]" />
                      <div className="mt-1 h-2 w-1/3 rounded bg-[var(--home-surface-muted)]" />
                    </div>
                  ))}
            </div>
          </div>

          {/* Chat toko */}
          <div className="relative hidden w-[17rem] shrink-0 flex-col border-l border-[var(--home-border)] md:flex">
            <div className="border-b border-[var(--home-border)] px-4 py-3 text-[13px] font-semibold text-[var(--home-ink)]">
              Chat toko
            </div>
            <div className="flex flex-1 flex-col gap-2.5 p-4 text-[11.5px] leading-snug">
              <span className="mx-auto text-[10px] text-[var(--home-ink-muted)]">Hari ini</span>
              <span className="max-w-[85%] self-start rounded-xl rounded-tl-sm bg-[var(--home-surface-muted)] px-3 py-2 text-[var(--home-ink)]">
                Halo kak, produknya masih ada?
              </span>
              <span className="max-w-[85%] self-end rounded-xl rounded-tr-sm bg-[var(--home-ink)] px-3 py-2 text-[var(--home-bg)]">
                Ada. File langsung terkirim setelah bayar.
              </span>
              {featured ? (
                <span className="flex items-center gap-2 self-start rounded-xl border border-[var(--home-border)] p-2">
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-[var(--home-surface-muted)] font-display text-[10px] font-bold text-[var(--home-ink-muted)]">
                    {isRenderableImageUrl(featured.thumbnail_url) ? (
                      <img
                        src={optimizedMediaUrl(featured.thumbnail_url!, 96)}
                        alt=""
                        width={32}
                        height={32}
                        loading="lazy"
                        decoding="async"
                        className="size-full object-cover"
                      />
                    ) : (
                      monogram(featured.name)
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block max-w-[9rem] truncate font-medium text-[var(--home-ink)]">
                      {featured.name}
                    </span>
                    {featuredPrice !== null ? (
                      <span className="block tabular-nums text-[var(--home-ink-muted)]">
                        {formatRupiah(featuredPrice)}
                      </span>
                    ) : null}
                  </span>
                </span>
              ) : null}

              <div className="mt-1 flex items-center gap-2 rounded-lg border border-[var(--home-border-strong)] bg-[var(--home-surface)] px-3 py-2 text-[11.5px] font-medium text-[var(--home-ink)]">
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
    </figure>
  );
}
