import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gamepad2,
  QrCode,
  Receipt,
  Search,
  ShieldCheck,
  Zap,
} from "@/components/icons/lucide-compat";
import { getNataStorefrontHome } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  NATA_CATEGORY_LABEL,
  NATA_CATEGORY_TABS,
  readLocalNataOrders,
  resolveNataHref,
  type NataGameCategory,
  type NataGameItem,
  type NataLocalOrderBookmark,
} from "@/lib/natagamestore/types";
import { NataShell } from "./nata-shell";

function formatCountdown(endsAtIso: string, nowMs: number): string {
  const diff = Math.max(0, Date.parse(endsAtIso) - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function GameCard({ game }: { game: NataGameItem }) {
  const href = resolveNataHref(`/topup/${game.slug}`);
  const initials = game.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <a
      href={href}
      className="nata-card-interactive group flex flex-col overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nata-accent)]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0e1420]">
        {game.cover_url ? (
          <img
            src={game.cover_url}
            alt={game.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div
            className="flex h-full w-full flex-col justify-between p-4"
            style={{
              background: `linear-gradient(145deg, ${game.accent_hex}26 0%, #101726 70%)`,
            }}
          >
            <div className="flex items-center justify-between">
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-sm font-extrabold"
                style={{ backgroundColor: `${game.accent_hex}24`, color: game.accent_hex, border: `1px solid ${game.accent_hex}44` }}
              >
                {initials}
              </span>
              <span className="rounded-md bg-[#0b0e14]/80 px-2 py-0.5 text-[10px] font-semibold text-[var(--nata-muted)]">
                {NATA_CATEGORY_LABEL[game.category]}
              </span>
            </div>
            <div className="text-[11px] font-medium text-[var(--nata-muted)] line-clamp-1">
              {game.publisher || "Otomatis 24 Jam"}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between p-3.5">
        <div>
          <h3 className="text-sm font-bold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-accent)] line-clamp-1">
            {game.name}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--nata-muted)] line-clamp-1">
            {game.publisher || NATA_CATEGORY_LABEL[game.category]}
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--nata-border)] pt-2.5 text-xs">
          {game.min_price_idr ? (
            <span className="nata-num font-bold text-[var(--nata-text)]">
              Mulai {formatIdr(game.min_price_idr)}
            </span>
          ) : (
            <span className="text-[var(--nata-subtle)]">Lihat paket</span>
          )}
          <span className="text-[11px] font-semibold text-[var(--nata-accent)]">Instan</span>
        </div>
      </div>
    </a>
  );
}

export function NataHomeView({ embeddedInEbrystore = false }: { embeddedInEbrystore?: boolean }) {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<"all" | NataGameCategory>("all");
  const [bannerIdx, setBannerIdx] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [recentOrders, setRecentOrders] = useState<NataLocalOrderBookmark[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["nata-storefront-home"],
    queryFn: () => getNataStorefrontHome(),
    staleTime: 30_000,
  });

  useEffect(() => {
    setRecentOrders(readLocalNataOrders().slice(0, 3));
  }, []);

  const flashSales = data?.flashSales ?? [];
  useEffect(() => {
    if (flashSales.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [flashSales.length]);

  const banners = data?.banners ?? [];
  const activeBanner = banners[bannerIdx % Math.max(1, banners.length)];

  const availableTabs = useMemo(() => {
    if (data?.brand?.show_ppob_categories === false) {
      return NATA_CATEGORY_TABS.filter((t) => t.key === "all" || t.key === "game" || t.key === "voucher");
    }
    return NATA_CATEGORY_TABS;
  }, [data?.brand?.show_ppob_categories]);

  const filteredGames = useMemo(() => {
    const list = data?.games ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((g) => {
      if (activeCategory !== "all" && g.category !== activeCategory) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.publisher.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.digiflazz_brands.some((b) => b.toLowerCase().includes(q))
      );
    });
  }, [data?.games, activeCategory, search]);

  const popularGames = useMemo(
    () => (data?.games ?? []).filter((g) => g.is_popular).slice(0, 6),
    [data?.games],
  );

  return (
    <NataShell
      brand={data?.brand}
      embeddedInEbrystore={embeddedInEbrystore}
      onQuickSearch={setSearch}
      searchValue={search}
    >
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:py-8">
        {/* Hero Banner Slider (berasal dari data real Admin NataGamestore) */}
        <section aria-label="Sorotan Promo">
          <div className="nata-card relative overflow-hidden">
            <div
              className="grid items-center gap-6 p-6 sm:p-8 lg:grid-cols-12"
              style={{
                background: activeBanner?.image_url
                  ? undefined
                  : `linear-gradient(125deg, ${activeBanner?.accent_hex ?? "#38BDF8"}1c 0%, #121722 52%, #0e131e 100%)`,
              }}
            >
              <div className="lg:col-span-7 space-y-3.5">
                <h1 className="text-2xl font-extrabold leading-tight text-[var(--nata-text)] sm:text-3xl lg:text-4xl">
                  {activeBanner?.title || "Top-Up Game Instan Tanpa Buat Akun"}
                </h1>
                <p className="max-w-xl text-sm leading-relaxed text-[var(--nata-muted)] sm:text-base">
                  {activeBanner?.subtitle ||
                    "Masukkan User ID, pilih nominal, scan QRIS 0% biaya admin, item langsung terkirim otomatis dengan struk SN resmi."}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href={resolveNataHref(activeBanner?.target_url || "/topup/mlbb")}
                    className="nata-btn-primary"
                  >
                    <Gamepad2 className="h-4 w-4" />
                    {activeBanner?.cta_label || "Top-Up Sekarang"}
                  </a>
                  <a href={resolveNataHref("/lacak")} className="nata-btn-secondary">
                    <Receipt className="h-4 w-4" />
                    Lacak Pesanan
                  </a>
                </div>
              </div>

              <div className="lg:col-span-5">
                {activeBanner?.image_url ? (
                  <img
                    src={activeBanner.image_url}
                    alt={activeBanner.title}
                    className="aspect-[16/9] w-full rounded-xl border border-[var(--nata-border)] object-cover"
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[#0d121c] p-4">
                      <Zap className="h-5 w-5 text-[var(--nata-accent)]" />
                      <div className="mt-2.5 text-sm font-bold text-[var(--nata-text)]">Proses Hitungan Detik</div>
                      <p className="mt-1 text-xs text-[var(--nata-muted)]">
                        Fulfillment otomatis 24 jam tanpa antre admin manual.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[#0d121c] p-4">
                      <QrCode className="h-5 w-5 text-[var(--nata-emerald)]" />
                      <div className="mt-2.5 text-sm font-bold text-[var(--nata-text)]">QRIS 0% Admin</div>
                      <p className="mt-1 text-xs text-[var(--nata-muted)]">
                        Scan dari semua m-banking & e-wallet Indonesia.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[#0d121c] p-4">
                      <ShieldCheck className="h-5 w-5 text-[var(--nata-gold)]" />
                      <div className="mt-2.5 text-sm font-bold text-[var(--nata-text)]">Tanpa Login</div>
                      <p className="mt-1 text-xs text-[var(--nata-muted)]">
                        Cukup isi User ID & WhatsApp untuk bukti transaksi.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--nata-border)] bg-[#0d121c] p-4">
                      <Receipt className="h-5 w-5 text-[var(--nata-accent)]" />
                      <div className="mt-2.5 text-sm font-bold text-[var(--nata-text)]">Struk SN Resmi</div>
                      <p className="mt-1 text-xs text-[var(--nata-muted)]">
                        Nomor referensi & token langsung muncul dan bisa dicetak.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {banners.length > 1 ? (
              <div className="flex items-center justify-between border-t border-[var(--nata-border)] bg-[#0e131e] px-5 py-2.5">
                <div className="flex items-center gap-1.5">
                  {banners.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBannerIdx(i)}
                      aria-label={`Tampilkan banner ${i + 1}`}
                      className={`h-1.5 rounded-full transition-all ${
                        i === bannerIdx % banners.length
                          ? "w-6 bg-[var(--nata-accent)]"
                          : "w-2 bg-[var(--nata-border-strong)]"
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Banner sebelumnya"
                    onClick={() => setBannerIdx((i) => (i - 1 + banners.length) % banners.length)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--nata-border)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Banner berikutnya"
                    onClick={() => setBannerIdx((i) => (i + 1) % banners.length)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--nata-border)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* Peringatan Layanan Transparan (hanya muncul bila deposit/layanan memang jeda) */}
        {data && (!data.serviceActive || data.depositBlocked || !data.qrisReady) ? (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            {!data.qrisReady
              ? "Metode pembayaran QRIS sedang dalam tahap aktivasi oleh admin NataGamestore."
              : data.depositBlocked
                ? "Stok saldo server sedang dalam penyesuaian. Beberapa produk mungkin belum dapat dipesan sementara waktu."
                : "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."}
          </div>
        ) : null}

        {/* Pencarian Mobile */}
        <div className="md:hidden">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari game, voucher, pulsa, PLN..."
              aria-label="Cari game atau layanan"
              className="nata-input !pl-9"
            />
          </div>
        </div>

        {/* Strip Flash Sale Ber-Countdown (hanya muncul bila ada Flash Sale aktif di DB) */}
        {flashSales.length > 0 ? (
          <section aria-labelledby="nata-flash-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-5 w-5 text-[var(--nata-gold)]" />
                <h2 id="nata-flash-heading" className="text-lg font-bold text-[var(--nata-text)]">
                  Flash Sale Terbatas
                </h2>
              </div>
              <span className="nata-mono inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                Berakhir dalam {formatCountdown(flashSales[0].ends_at, nowMs)}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {flashSales.map((fs) => {
                const remain = Math.max(0, fs.quota_total - fs.quota_used);
                const discPct =
                  fs.original_price_idr > fs.promo_price_idr
                    ? Math.round(((fs.original_price_idr - fs.promo_price_idr) / fs.original_price_idr) * 100)
                    : 0;
                return (
                  <a
                    key={fs.id}
                    href={resolveNataHref(`/topup/${fs.game_slug}`)}
                    className="nata-card-interactive flex flex-col justify-between p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--nata-muted)]">
                          {fs.game_name}
                        </span>
                        {discPct > 0 ? (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">
                            -{discPct}%
                          </span>
                        ) : null}
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-[var(--nata-text)] line-clamp-2">
                        {fs.title}
                      </h3>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-[var(--nata-border)]">
                      <div className="flex items-baseline gap-2">
                        <span className="nata-num text-base font-extrabold text-[var(--nata-gold)]">
                          {formatIdr(fs.promo_price_idr)}
                        </span>
                        <span className="nata-num text-xs text-[var(--nata-subtle)] line-through">
                          {formatIdr(fs.original_price_idr)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--nata-muted)]">
                        Sisa kuota: {remain} / {fs.quota_total}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Riwayat Transaksi Terakhir di Perangkat Ini (Guest Convenience) */}
        {recentOrders.length > 0 ? (
          <section aria-labelledby="nata-recent-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 id="nata-recent-heading" className="text-sm font-bold text-[var(--nata-muted)]">
                Transaksi Terakhir di Perangkat Ini
              </h2>
              <a
                href={resolveNataHref("/lacak")}
                className="text-xs font-semibold text-[var(--nata-accent)] hover:underline"
              >
                Lihat Semua
              </a>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {recentOrders.map((item) => (
                <a
                  key={item.invoiceNumber}
                  href={`${resolveNataHref(`/invoice/${item.invoiceNumber}`)}?t=${encodeURIComponent(item.guestToken)}`}
                  className="nata-card-interactive flex items-center justify-between gap-3 px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                      {item.invoiceNumber}
                    </div>
                    <div className="truncate text-xs font-semibold text-[var(--nata-text)]">
                      {item.gameName} · {item.productName}
                    </div>
                  </div>
                  <span className="nata-num shrink-0 text-xs font-bold text-[var(--nata-text)]">
                    {formatIdr(item.payableAmount)}
                  </span>
                </a>
              ))}
            </div>
          </section>
        ) : null}

        {/* Game Populer (tampil saat belum memfilter) */}
        {!search.trim() && activeCategory === "all" && popularGames.length > 0 ? (
          <section aria-labelledby="nata-popular-heading" className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="nata-popular-heading" className="text-lg font-bold text-[var(--nata-text)]">
                Populer Sekarang
              </h2>
              <span className="text-xs text-[var(--nata-muted)]">Paling sering dipesan</span>
            </div>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
              {popularGames.map((game) => (
                <GameCard key={game.id} game={game} />
              ))}
            </div>
          </section>
        ) : null}

        {/* Semua Katalog Game & PPOB + Tab Kategori */}
        <section aria-labelledby="nata-catalog-heading" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="nata-catalog-heading" className="text-lg font-bold text-[var(--nata-text)]">
              {activeCategory === "all"
                ? "Semua Game & Layanan"
                : NATA_CATEGORY_LABEL[activeCategory]}
            </h2>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {availableTabs.map((tab) => {
                const active = activeCategory === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveCategory(tab.key)}
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                        : "border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className="nata-card h-52 animate-pulse bg-[var(--nata-surface)]"
                  aria-hidden="true"
                />
              ))}
            </div>
          ) : filteredGames.length === 0 ? (
            <div className="nata-card p-8 text-center">
              <p className="text-sm font-semibold text-[var(--nata-text)]">
                Tidak ada game atau layanan yang cocok dengan pencarian &quot;{search}&quot;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setActiveCategory("all");
                }}
                className="nata-btn-secondary mt-4"
              >
                Reset Filter
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {filteredGames.map((game) => (
                <GameCard key={game.id} game={game} />
              ))}
            </div>
          )}
        </section>
      </div>
    </NataShell>
  );
}
