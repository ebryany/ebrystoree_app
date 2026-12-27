import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Gift,
  History,
  Instagram,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  Search,
  Users,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import { getNataStorefrontHome } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatNataSkuAvailabilityLabel,
  formatNataSkuCardTitle,
  normalizeWhatsappNumber,
  readLocalNataOrders,
  resolveNataHref,
  type NataBannerItem,
  type NataGameItem,
  type NataLocalOrderBookmark,
  type NataPromoDealItem,
  type NataQuickTopupSku,
} from "@/lib/natagamestore/types";
import { safeExternalHref } from "@/lib/utils";
import {
  NataGameAppIcon,
  NataItemCurrencyIcon,
} from "./nata-game-artwork";
import { NataShell, useNataShell } from "./nata-shell";

type TopupTabKey = "voucher_game" | "trending" | "pulsa_data" | "pln_ewallet" | "all";

const VALID_TOPUP_TABS = new Set<TopupTabKey>([
  "voucher_game",
  "trending",
  "pulsa_data",
  "pln_ewallet",
  "all",
]);

const QUICK_LAUNCH_FALLBACK = [
  { slug: "mlbb", name: "Mobile Legends", shortName: "MLBB", category: "game" as const },
  { slug: "free-fire", name: "Free Fire", shortName: "Free Fire", category: "game" as const },
  { slug: "pubg-mobile", name: "PUBG Mobile", shortName: "PUBG", category: "game" as const },
  { slug: "valorant", name: "Valorant", shortName: "Valorant", category: "game" as const },
  { slug: "roblox", name: "Roblox", shortName: "Roblox", category: "game" as const },
  { slug: "token-pln", name: "Token PLN", shortName: "Token PLN", category: "pln" as const },
];

function formatRelativeDateId(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Baru saja";
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return new Date(ts).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function buildCommunityWaUrl(rawPhone: string, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone);
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(
    `Halo Komunitas ${brandName}, saya ingin bergabung.`,
  )}`;
}

/** Pilih hingga 5 nominal siap kirim yang paling representatif (bukan hanya 5 nominal mikro termurah). */
function pickRepresentativeQuickSkus(skus: NataQuickTopupSku[]): NataQuickTopupSku[] {
  const ready = skus.filter((s) => s.availability === "ready");
  const source = ready.length > 0 ? ready : skus;
  if (source.length <= 5) return source;
  // Ambil sebaran 5 titik agar pembeli langsung melihat pilihan hemat, harian, hingga menengah
  const picks: NataQuickTopupSku[] = [];
  const used = new Set<string>();
  const targetIndices = [
    0,
    Math.floor(source.length * 0.22),
    Math.floor(source.length * 0.45),
    Math.floor(source.length * 0.7),
    Math.min(source.length - 1, Math.floor(source.length * 0.88)),
  ];
  for (const idx of targetIndices) {
    const item = source[idx];
    if (item && !used.has(item.buyer_sku_code)) {
      used.add(item.buyer_sku_code);
      picks.push(item);
    }
  }
  for (const item of source) {
    if (picks.length >= 5) break;
    if (!used.has(item.buyer_sku_code)) {
      used.add(item.buyer_sku_code);
      picks.push(item);
    }
  }
  return picks;
}

function NataHomeInner({
  data,
  isLoading,
  isError,
  onRetry,
  search,
  onClearSearch,
  initialTab,
}: {
  data: Awaited<ReturnType<typeof getNataStorefrontHome>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  search: string;
  onClearSearch: () => void;
  initialTab: TopupTabKey;
}) {
  const { lang, member, recentOrders, openMemberModal } = useNataShell();

  const brand = data?.brand;
  const showPpob = brand?.show_ppob_categories !== false;
  const banners = data?.banners ?? [];
  const games = data?.games ?? [];
  const quickTopupGames = data?.quickTopupGames ?? [];
  const promoDeals = data?.promoDeals ?? [];
  const articles = data?.articles ?? [];
  const tournaments = data?.tournaments ?? [];
  const livescores = data?.livescores ?? [];

  const [localOrders, setLocalOrders] = useState<NataLocalOrderBookmark[]>([]);
  useEffect(() => {
    setLocalOrders(readLocalNataOrders().slice(0, 4));
  }, []);

  const repeatOrderChips = useMemo(() => {
    const items: Array<{ key: string; title: string; subtitle: string; href: string; amount: number }> = [];
    const seen = new Set<string>();
    for (const ord of recentOrders.slice(0, 4)) {
      const k = `${ord.game_slug}:${ord.buyer_sku_code}:${ord.target_user_id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push({
        key: ord.invoice_number,
        title: ord.game_name,
        subtitle: formatNataSkuCardTitle(ord.product_name, ord.game_name, ord.game_slug),
        href: resolveNataHref(
          `/topup/${ord.game_slug}?sku=${encodeURIComponent(ord.buyer_sku_code)}&uid=${encodeURIComponent(ord.target_user_id)}${
            ord.target_zone_id ? `&zone=${encodeURIComponent(ord.target_zone_id)}` : ""
          }`,
        ),
        amount: ord.payable_amount_idr,
      });
    }
    for (const loc of localOrders) {
      if (items.length >= 4) break;
      if (seen.has(loc.invoiceNumber)) continue;
      seen.add(loc.invoiceNumber);
      items.push({
        key: loc.invoiceNumber,
        title: loc.gameName,
        subtitle: loc.productName,
        href: `${resolveNataHref(`/invoice/${loc.invoiceNumber}`)}?t=${encodeURIComponent(loc.guestToken)}`,
        amount: loc.payableAmount,
      });
    }
    return items.slice(0, 4);
  }, [recentOrders, localOrders]);

  // Pintasan cepat di bawah masthead (memakai data game nyata jika tersedia)
  const quickLaunchItems = useMemo(() => {
    const allowed = showPpob
      ? QUICK_LAUNCH_FALLBACK
      : QUICK_LAUNCH_FALLBACK.filter((i) => i.category === "game");
    return allowed.map((fallback) => {
      const live = games.find((g) => g.slug === fallback.slug);
      return {
        slug: fallback.slug,
        name: live?.name ?? fallback.name,
        shortName: fallback.shortName,
        category: live?.category ?? fallback.category,
        coverUrl: live?.cover_url ?? "",
        accentHex: live?.accent_hex ?? "#E11D48",
      };
    });
  }, [games, showPpob]);

  // 1. Banner Carousel state (hanya tampil sebagai slider jika ada >1 banner aktif dari admin)
  const heroTrackRef = useRef<HTMLDivElement | null>(null);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // 2. TOP UP KILAT widget state
  const [selectedKilatSlug, setSelectedKilatSlug] = useState<string>("");
  const [kilatSubGroup, setKilatSubGroup] = useState<string>("all");

  // 3. Promo Fest state
  const promoTrackRef = useRef<HTMLDivElement | null>(null);
  const [promoTab, setPromoTab] = useState<"ongoing" | "upcoming">("ongoing");
  const [promoGameFilter, setPromoGameFilter] = useState<string>("all");

  // 4. Katalog utama state (sinkron dengan query ?tab= dari breadcrumb halaman top-up)
  const [topupTab, setTopupTab] = useState<TopupTabKey>(initialTab);
  const [expandedCatalog, setExpandedCatalog] = useState(false);

  useEffect(() => {
    setTopupTab(initialTab);
  }, [initialTab]);

  const activeKilatGame = useMemo(() => {
    if (quickTopupGames.length === 0) return null;
    if (selectedKilatSlug) {
      return quickTopupGames.find((g) => g.slug === selectedKilatSlug) ?? quickTopupGames[0];
    }
    return quickTopupGames.find((g) => g.skus.length > 0) ?? quickTopupGames[0];
  }, [quickTopupGames, selectedKilatSlug]);

  const kilatSubGroups = useMemo(() => {
    if (!activeKilatGame) return [];
    const set = new Set<string>();
    for (const s of activeKilatGame.skus) {
      if (s.sub_group) set.add(s.sub_group);
    }
    return Array.from(set).slice(0, 3);
  }, [activeKilatGame]);

  const kilatVisibleSkus = useMemo(() => {
    if (!activeKilatGame) return [];
    const list =
      kilatSubGroup === "all"
        ? activeKilatGame.skus
        : activeKilatGame.skus.filter((s) => s.sub_group === kilatSubGroup);
    return pickRepresentativeQuickSkus(list);
  }, [activeKilatGame, kilatSubGroup]);

  // Gunakan banner nyata dari admin jika ada; jika kosong, tampilkan masthead editorial langsung di kanvas
  const customBanners: NataBannerItem[] = useMemo(() => banners, [banners]);
  const hasBannerSlider = customBanners.length > 0;

  useEffect(() => {
    if (!hasBannerSlider || heroPaused || customBanners.length <= 1) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => {
        const next = (prev + 1) % customBanners.length;
        const track = heroTrackRef.current;
        const slide = track?.children[next] as HTMLElement | undefined;
        if (track && slide) {
          track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
        }
        return next;
      });
    }, 5500);
    return () => window.clearInterval(timer);
  }, [hasBannerSlider, heroPaused, customBanners.length]);

  const scrollHeroTo = (index: number) => {
    setHeroIdx(index);
    const track = heroTrackRef.current;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (track && slide) {
      track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
    }
  };

  const handleHeroTrackScroll = () => {
    const track = heroTrackRef.current;
    if (!track || track.children.length <= 1) return;
    const firstSlide = track.children[0] as HTMLElement | undefined;
    const slideWidth = firstSlide?.offsetWidth || track.clientWidth;
    if (slideWidth <= 0) return;
    const nextIdx = Math.min(
      customBanners.length - 1,
      Math.max(0, Math.round(track.scrollLeft / slideWidth)),
    );
    if (nextIdx !== heroIdx) setHeroIdx(nextIdx);
  };

  const promoDealsByTab = useMemo(() => {
    return promoDeals.filter((d) => (promoTab === "upcoming" ? d.is_upcoming : !d.is_upcoming));
  }, [promoDeals, promoTab]);

  const promoGameFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of promoDealsByTab) {
      if (!map.has(d.game_slug)) map.set(d.game_slug, d.game_name);
    }
    return Array.from(map.entries()).slice(0, 6);
  }, [promoDealsByTab]);

  const filteredPromoDeals: NataPromoDealItem[] = useMemo(() => {
    if (promoGameFilter === "all") return promoDealsByTab;
    return promoDealsByTab.filter((d) => d.game_slug === promoGameFilter);
  }, [promoDealsByTab, promoGameFilter]);

  // Hanya game yang benar-benar memiliki promo aktif yang mendapat pita Promo
  const gameSlugsWithPromo = useMemo(() => {
    const set = new Set<string>();
    for (const d of promoDeals) {
      if (!d.is_upcoming) set.add(d.game_slug);
    }
    return set;
  }, [promoDeals]);

  const tabCounts = useMemo(() => {
    return {
      voucher_game: games.filter((g) => g.category === "game" || g.category === "voucher").length,
      trending: games.filter((g) => g.is_popular).length,
      pulsa_data: games.filter((g) => g.category === "pulsa" || g.category === "data").length,
      pln_ewallet: games.filter((g) => g.category === "pln" || g.category === "ewallet").length,
      all: games.length,
    } satisfies Record<TopupTabKey, number>;
  }, [games]);

  const instantSearchMatches: NataGameItem[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.publisher.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q),
    );
  }, [games, search]);

  const filteredCatalogGames: NataGameItem[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) return instantSearchMatches;
    return games.filter((g) => {
      if (topupTab === "all") return true;
      if (topupTab === "trending") return g.is_popular;
      if (topupTab === "voucher_game") return g.category === "game" || g.category === "voucher";
      if (topupTab === "pulsa_data") return g.category === "pulsa" || g.category === "data";
      if (topupTab === "pln_ewallet") return g.category === "pln" || g.category === "ewallet";
      return true;
    });
  }, [games, search, instantSearchMatches, topupTab]);

  const visibleCatalogGames =
    expandedCatalog || search.trim()
      ? filteredCatalogGames
      : filteredCatalogGames.slice(0, 12);

  const scrollTrackBy = (ref: React.RefObject<HTMLDivElement | null>, delta: number) => {
    ref.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  // Kumpulkan tautan komunitas yang BENAR-BENAR dikonfigurasi oleh pemilik (zero kartu fallback palsu)
  const realCommunityLinks = useMemo(() => {
    const items: Array<{ key: string; label: string; sub: string; href: string; kind: "wa" | "ig" | "dc" | "tt" }> = [];
    const wa = buildCommunityWaUrl(
      brand?.whatsapp_cs ?? "",
      brand?.brand_name ?? "NataGamestore",
    );
    const ig = safeExternalHref(brand?.instagram_url);
    const dc = safeExternalHref(brand?.discord_url);
    const tt = safeExternalHref(brand?.tiktok_url);
    if (wa) items.push({ key: "wa", label: "WhatsApp Resmi", sub: "Bantuan transaksi & mabar", href: wa, kind: "wa" });
    if (ig) items.push({ key: "ig", label: "Instagram", sub: "Jadwal Flash Sale", href: ig, kind: "ig" });
    if (dc) items.push({ key: "dc", label: "Discord", sub: "Party & bracket turnamen", href: dc, kind: "dc" });
    if (tt) items.push({ key: "tt", label: "TikTok", sub: "Klip & tips push rank", href: tt, kind: "tt" });
    return items;
  }, [brand]);

  const topupTabs: Array<{ key: TopupTabKey; labelId: string; labelEn: string }> = showPpob
    ? [
        { key: "voucher_game", labelId: "Game & Voucher", labelEn: "Games & Vouchers" },
        { key: "trending", labelId: "Populer", labelEn: "Popular" },
        { key: "pulsa_data", labelId: "Pulsa & Data", labelEn: "Credit & Data" },
        { key: "pln_ewallet", labelId: "PLN & E-Wallet", labelEn: "PLN & E-Wallet" },
        { key: "all", labelId: "Semua", labelEn: "All" },
      ]
    : [
        { key: "voucher_game", labelId: "Game & Voucher", labelEn: "Games & Vouchers" },
        { key: "trending", labelId: "Populer", labelEn: "Popular" },
        { key: "all", labelId: "Semua", labelEn: "All" },
      ];

  const leadArticle = articles[0] ?? null;
  const secondaryArticles = articles.slice(1, 5);
  const hasExploreContent =
    articles.length > 0 || tournaments.length > 0 || livescores.length > 0 || realCommunityLinks.length > 0;

  return (
    <div className="mx-auto max-w-[1240px] px-4 pt-5 pb-12 sm:px-6 sm:pt-7 sm:pb-16">
      {isError ? (
        <div className="nata-card mb-6 flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-[var(--nata-bad-ink)]" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-[var(--nata-text)]">
                Gagal memuat katalog produk terbaru
              </p>
              <p className="text-xs text-[var(--nata-muted)]">
                Periksa koneksi internet Anda lalu muat ulang halaman ini.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="nata-btn-primary !min-h-[40px] !px-4 !text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Muat Ulang
          </button>
        </div>
      ) : null}

      {/* Panel Hasil Pencarian Instan lintas semua kategori */}
      {search.trim() ? (
        <section aria-label="Hasil pencarian cepat" className="nata-card mb-7 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nata-border)] pb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--nata-text)]">
              <Search className="h-4 w-4 text-[var(--nata-rose)]" aria-hidden="true" />
              <span>
                {instantSearchMatches.length} hasil untuk &ldquo;{search.trim()}&rdquo;
              </span>
            </div>
            <button
              type="button"
              onClick={onClearSearch}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nata-border)] px-3 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>
          {instantSearchMatches.length === 0 ? (
            <p className="pt-4 text-xs text-[var(--nata-muted)]">
              Tidak ditemukan game atau produk PPOB dengan kata kunci tersebut. Coba Mobile Legends, Free Fire, Telkomsel, atau Token PLN.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {instantSearchMatches.slice(0, 12).map((g) => (
                <a
                  key={g.id}
                  href={resolveNataHref(`/topup/${g.slug}`)}
                  className="nata-card-interactive flex items-center gap-2.5 p-2.5"
                >
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]">
                    <NataGameAppIcon
                      slug={g.slug}
                      name={g.name}
                      category={g.category}
                      coverUrl={g.cover_url}
                      accentHex={g.accent_hex}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[var(--nata-text)]">{g.name}</p>
                    <p className="nata-num truncate text-[11px] text-[var(--nata-muted)]">
                      {g.min_price_idr ? `Mulai ${formatIdr(g.min_price_idr)}` : g.publisher}
                    </p>
                  </div>
                </a>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {data && (!data.serviceActive || data.depositBlocked) ? (
        <div
          role="alert"
          className="mb-6 flex items-center gap-3 rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-4 py-3 text-xs font-medium text-[var(--nata-warn-ink)]"
        >
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {!data.serviceActive
              ? "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."
              : "Saldo server sedang diisi ulang rutin. Transaksi baru akan segera dibuka kembali."}
          </span>
        </div>
      ) : null}

      {/* ====================================================================
          BAND 1: ASYMMETRIC STOREFRONT STAGE
          Kiri (7 col): Masthead editorial terbuka (atau banner fotografi admin) + dock 1-tap
          Kanan (5 col): Satu permukaan elevasi utama: Top Up Kilat (langsung pilih nominal)
          ==================================================================== */}
      <section aria-label="Panggung utama" className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12 lg:gap-8">
        <div className="min-w-0 lg:col-span-7">
          {isLoading ? (
            <div className="space-y-4 py-2">
              <div className="h-10 w-4/5 animate-pulse rounded-xl bg-[var(--nata-surface-2)]" />
              <div className="h-5 w-2/3 animate-pulse rounded-lg bg-[var(--nata-surface-2)]" />
              <div className="flex gap-3 pt-2">
                <div className="h-11 w-40 animate-pulse rounded-xl bg-[var(--nata-surface-2)]" />
                <div className="h-11 w-32 animate-pulse rounded-xl bg-[var(--nata-surface-2)]" />
              </div>
              <div className="grid grid-cols-6 gap-2.5 pt-4">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="aspect-square animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
                ))}
              </div>
            </div>
          ) : hasBannerSlider ? (
            <div>
              <div
                ref={heroTrackRef}
                onScroll={handleHeroTrackScroll}
                className="nata-carousel-track"
                role="region"
                aria-roledescription="carousel"
                aria-label="Banner promosi utama"
              >
                {customBanners.map((b, idx) => {
                  const href = resolveNataHref(b.target_url || "/topup/mlbb");
                  const hasCover = Boolean(b.image_url);
                  const isTargetPricelist = (b.target_url || "").includes("/daftar-harga");
                  const secondaryHref = resolveNataHref(isTargetPricelist ? "/lacak" : "/daftar-harga");
                  const secondaryLabel = isTargetPricelist
                    ? lang === "en"
                      ? "Track Order"
                      : "Lacak Pesanan"
                    : lang === "en"
                      ? "Price List"
                      : "Daftar Harga";

                  return (
                    <article
                      key={b.id}
                      className="nata-carousel-slide relative flex min-h-[240px] w-full flex-col justify-end overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-5 sm:min-h-[296px] sm:p-7"
                    >
                      {hasCover ? (
                        <>
                          <img
                            src={b.image_url}
                            alt=""
                            aria-hidden="true"
                            loading={idx === 0 ? "eager" : "lazy"}
                            decoding="async"
                            fetchPriority={idx === 0 ? "high" : "auto"}
                            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-[#08090a]/72"
                          />
                        </>
                      ) : null}

                      <div className="relative max-w-xl">
                        {idx === 0 ? (
                          <h1
                            className={`nata-topup-title text-[clamp(1.5rem,1.1rem+1.6vw,2.15rem)] font-extrabold leading-[1.1] ${
                              hasCover ? "text-white" : "text-[var(--nata-text)]"
                            }`}
                          >
                            {b.title}
                          </h1>
                        ) : (
                          <p
                            className={`nata-topup-title text-[clamp(1.5rem,1.1rem+1.6vw,2.15rem)] font-extrabold leading-[1.1] ${
                              hasCover ? "text-white" : "text-[var(--nata-text)]"
                            }`}
                          >
                            {b.title}
                          </p>
                        )}
                        {b.subtitle ? (
                          <p
                            className={`nata-topup-copy mt-2.5 line-clamp-2 text-xs leading-relaxed sm:text-sm ${
                              hasCover ? "text-white/85" : "text-[var(--nata-muted)]"
                            }`}
                          >
                            {b.subtitle}
                          </p>
                        ) : null}
                        <div className="mt-5 flex flex-wrap items-center gap-3">
                          <a href={href} className="nata-btn-primary !min-h-[44px] !px-5">
                            <span>{b.cta_label || "Top Up Sekarang"}</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </a>
                          <a
                            href={secondaryHref}
                            className={
                              hasCover
                                ? "inline-flex min-h-[44px] items-center rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/20"
                                : "nata-btn-secondary !min-h-[44px]"
                            }
                          >
                            {secondaryLabel}
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {customBanners.length > 1 ? (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1">
                    {customBanners.map((b, idx) => (
                      <button
                        key={b.id}
                        type="button"
                        aria-label={`Tampilkan banner ${idx + 1}: ${b.title}`}
                        aria-current={idx === heroIdx ? "true" : undefined}
                        onClick={() => scrollHeroTo(idx)}
                        className="nata-slide-marker"
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => setHeroPaused((v) => !v)}
                      aria-label={heroPaused ? "Putar slide banner" : "Jeda slide banner"}
                      className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      {heroPaused ? (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {promoDeals.length > 0 ? (
                    <a
                      href="#promo"
                      className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      <span>{lang === "en" ? "All Promos" : "Lihat Promo"}</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}
              <p className="sr-only" role="status" aria-live="polite">
                {`Banner ${heroIdx + 1} dari ${customBanners.length}`}
              </p>
            </div>
          ) : (
            /* Masthead Editorial Langsung di Kanvas (tanpa kotak berat & tanpa eyebrow badge AI slop) */
            <div className="pt-1 sm:pt-3">
              <h1 className="nata-topup-title text-[clamp(1.65rem,1.2rem+1.85vw,2.45rem)] font-extrabold leading-[1.08] text-[var(--nata-text)]">
                {lang === "en"
                  ? "Instant Game Top-Up & Bills, Straight to Your ID."
                  : "Top-Up Game & Tagihan Langsung Masuk ke Akun Anda."}
              </h1>
              <p className="nata-topup-copy mt-3 max-w-xl text-sm leading-relaxed text-[var(--nata-muted)] sm:text-[15px]">
                {lang === "en"
                  ? "Enter your User ID or phone number, scan QRIS with zero admin fee, and get an official SN receipt automatically."
                  : "Tanpa wajib daftar akun. Cukup masukkan ID atau nomor tujuan, pindai QRIS 0% biaya admin, struk SN resmi terbit otomatis."}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <a href="#topup" className="nata-btn-primary !min-h-[44px] !px-5">
                  <span>{lang === "en" ? "Browse Catalog" : "Pilih Game & Produk"}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <a
                  href={resolveNataHref("/daftar-harga")}
                  className="nata-btn-secondary !min-h-[44px] !px-4"
                >
                  {lang === "en" ? "Live Price List" : "Daftar Harga"}
                </a>
                <a
                  href={resolveNataHref("/lacak")}
                  className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                >
                  {lang === "en" ? "Track Order" : "Lacak Pesanan"}
                </a>
              </div>

              {/* Fakta layanan nyata dalam 1 baris tipis (pengganti 3-col trust card boilerplate) */}
              <p className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--nata-muted)]">
                {games.length > 0 ? (
                  <>
                    <span className="nata-num font-semibold text-[var(--nata-text)]">
                      {games.length} layanan aktif
                    </span>
                    <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                      ·
                    </span>
                  </>
                ) : null}
                <span>QRIS 0% admin (DANA, GoPay, OVO, Bank)</span>
                <span aria-hidden="true" className="text-[var(--nata-border-strong)]">
                  ·
                </span>
                <span>Saldo Member instan</span>
              </p>
            </div>
          )}

          {/* Dock Pintasan 1-Tap (6 Layanan Paling Dicari langsung di bawah masthead/banner) */}
          <div className="mt-6 border-t border-[var(--nata-border)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--nata-muted)]">
                {lang === "en" ? "Quick jump" : "Pintasan populer"}
              </p>
              <a
                href="#topup"
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--nata-rose)] hover:underline"
              >
                <span>{lang === "en" ? "Full catalog" : "Semua layanan"}</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <div className="nata-no-scrollbar mt-3 flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-6 sm:overflow-visible">
              {quickLaunchItems.map((item) => (
                <a
                  key={item.slug}
                  href={resolveNataHref(`/topup/${item.slug}`)}
                  className="nata-store-tile group w-[72px] shrink-0 text-center sm:w-auto"
                >
                  <div className="nata-store-tile-art">
                    <NataGameAppIcon
                      slug={item.slug}
                      name={item.name}
                      category={item.category}
                      coverUrl={item.coverUrl}
                      accentHex={item.accentHex}
                    />
                  </div>
                  <span className="mt-1.5 block truncate text-[11.5px] font-semibold text-[var(--nata-muted)] group-hover:text-[var(--nata-text)]">
                    {item.shortName}
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* KOLOM KANAN: TOP UP KILAT (Satu-satunya panel elevasi utama di atas lipatan) */}
        <aside className="min-w-0 lg:col-span-5">
          <div className="nata-elevated-panel overflow-hidden">
            <div className="border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)]/70 px-4 pt-4 pb-3.5 sm:px-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--nata-text)]">
                    Top Up Kilat
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                    {lang === "en"
                      ? "Pick a game and jump straight to checkout."
                      : "Pilih produk dan langsung menuju pembayaran."}
                  </p>
                </div>
                {activeKilatGame ? (
                  <span className="truncate text-xs font-semibold text-[var(--nata-text)]">
                    {activeKilatGame.name}
                  </span>
                ) : null}
              </div>

              {quickTopupGames.length > 0 ? (
                <div
                  className="nata-no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto py-0.5"
                  role="tablist"
                  aria-label="Pilih game top up kilat"
                >
                  {quickTopupGames.map((g) => {
                    const active = activeKilatGame?.slug === g.slug;
                    return (
                      <button
                        key={g.slug}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-label={`Pilih ${g.name}`}
                        onClick={() => {
                          setSelectedKilatSlug(g.slug);
                          setKilatSubGroup("all");
                        }}
                        className="nata-kilat-game-btn"
                      >
                        <NataGameAppIcon
                          slug={g.slug}
                          name={g.name}
                          category={g.category}
                          coverUrl={g.cover_url}
                          accentHex={g.accent_hex}
                        />
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="p-4 sm:px-5">
              {kilatSubGroups.length > 1 ? (
                <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    aria-pressed={kilatSubGroup === "all"}
                    onClick={() => setKilatSubGroup("all")}
                    className="nata-filter-pill !min-h-[30px] !px-2.5 !py-0.5 !text-[11px]"
                  >
                    Semua
                  </button>
                  {kilatSubGroups.slice(0, 2).map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      aria-pressed={kilatSubGroup === grp}
                      onClick={() => setKilatSubGroup(grp)}
                      className="nata-filter-pill !min-h-[30px] max-w-[116px] truncate !px-2.5 !py-0.5 !text-[11px]"
                    >
                      {grp}
                    </button>
                  ))}
                </div>
              ) : null}

              {isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 animate-pulse rounded-xl bg-[var(--nata-surface-2)]"
                    />
                  ))}
                </div>
              ) : !activeKilatGame || kilatVisibleSkus.length === 0 ? (
                <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-4 text-center text-xs text-[var(--nata-muted)]">
                  {activeKilatGame ? (
                    <>
                      <p>Nominal {activeKilatGame.name} sedang diperbarui.</p>
                      <a
                        href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                        className="mt-2 inline-flex font-bold text-[var(--nata-rose)] hover:underline"
                      >
                        Buka halaman {activeKilatGame.name}
                      </a>
                    </>
                  ) : (
                    "Katalog produk sedang dimuat."
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--nata-border)] overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
                  {kilatVisibleSkus.map((sku) => {
                    const isReady = sku.availability === "ready";
                    const unavailLabel = formatNataSkuAvailabilityLabel({
                      availability: sku.availability,
                      start_cut_off: "",
                      end_cut_off: "",
                    });
                    const href = resolveNataHref(
                      `/topup/${activeKilatGame.slug}?sku=${encodeURIComponent(sku.buyer_sku_code)}`,
                    );
                    const cleanLabel = formatNataSkuCardTitle(
                      sku.display_name,
                      activeKilatGame.name,
                      activeKilatGame.slug,
                      undefined,
                      sku.sub_group,
                    );
                    return (
                      <li key={sku.buyer_sku_code}>
                        {isReady ? (
                          <a
                            href={href}
                            className="group flex min-h-12 items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-[var(--nata-surface-2)]"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <NataItemCurrencyIcon
                                gameSlug={activeKilatGame.slug}
                                skuName={sku.display_name}
                                alt=""
                                size={24}
                              />
                              <span className="truncate text-[13px] font-semibold text-[var(--nata-text)]">
                                {cleanLabel}
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="nata-num text-[13px] font-extrabold text-[var(--nata-text)] group-hover:text-[var(--nata-rose)]">
                                {formatIdr(sku.selling_price_idr)}
                              </span>
                              <ChevronRight
                                className="h-3.5 w-3.5 text-[var(--nata-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nata-text)]"
                                aria-hidden="true"
                              />
                            </div>
                          </a>
                        ) : (
                          <div
                            aria-disabled="true"
                            className="flex min-h-12 cursor-not-allowed items-center justify-between gap-2.5 px-3.5 py-2.5 opacity-65"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <NataItemCurrencyIcon
                                gameSlug={activeKilatGame.slug}
                                skuName={sku.display_name}
                                alt=""
                                size={24}
                              />
                              <span className="truncate text-[13px] font-semibold text-[var(--nata-muted)]">
                                {cleanLabel}
                              </span>
                            </div>
                            <span className="shrink-0 rounded-md border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--nata-bad-ink)]">
                              {unavailLabel ?? "Gangguan"}
                            </span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Footer Panel: Ringkasan Member jika login, atau tautan langsung ke semua nominal */}
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                {member ? (
                  <button
                    type="button"
                    onClick={() => openMemberModal("wallet")}
                    className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-[var(--nata-text)] hover:text-[var(--nata-rose)]"
                  >
                    <Wallet className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
                    <span className="nata-num">{formatIdr(member.balanceIdr)}</span>
                    <span className="text-[var(--nata-muted)]">
                      · {member.points.toLocaleString("id-ID")} Poin
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openMemberModal("wallet")}
                    className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{lang === "en" ? "Member balance" : "Masuk saldo member"}</span>
                  </button>
                )}

                {activeKilatGame ? (
                  <a
                    href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                    className="inline-flex min-h-9 items-center gap-0.5 font-bold text-[var(--nata-rose)] hover:underline"
                  >
                    <span>{lang === "en" ? "All nominals" : "Semua nominal"}</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </aside>
      </section>

      {/* STRIP BELI LAGI 1-KLIK (hanya tampil jika pembeli pernah bertransaksi) */}
      {repeatOrderChips.length > 0 ? (
        <section aria-label="Beli lagi cepat" className="mt-8 border-t border-[var(--nata-border)] pt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--nata-text)]">
              <History className="h-4 w-4 text-[var(--nata-muted)]" aria-hidden="true" />
              <span>{lang === "en" ? "Buy Again" : "Beli Lagi"}</span>
            </h2>
            <a
              href={resolveNataHref("/lacak")}
              className="text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
            >
              Riwayat Transaksi
            </a>
          </div>
          <div className="nata-carousel-track mt-3 pb-1">
            {repeatOrderChips.map((chip) => (
              <a
                key={chip.key}
                href={chip.href}
                className="nata-carousel-slide nata-card-interactive flex min-w-[232px] items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--nata-text)]">{chip.title}</p>
                  <p className="truncate text-[11px] text-[var(--nata-muted)]">{chip.subtitle}</p>
                </div>
                <span className="nata-num shrink-0 text-xs font-extrabold text-[var(--nata-rose)]">
                  {formatIdr(chip.amount)}
                </span>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {/* ====================================================================
          BAND 2: KATALOG UTAMA COVER-FIRST (Tanpa kotak-dalam-kotak)
          ==================================================================== */}
      <section id="topup" className="nata-band nata-catalog-container mt-10 sm:mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="nata-topup-title text-xl font-extrabold text-[var(--nata-text)] sm:text-2xl">
              {lang === "en" ? "Catalog" : "Katalog Game & PPOB"}
            </h2>
            <p className="nata-topup-copy mt-1 text-xs text-[var(--nata-muted)] sm:text-sm">
              Pilih game, voucher, pulsa, kuota data, token PLN, atau saldo e-wallet.
            </p>
          </div>
          {search.trim() ? (
            <button
              type="button"
              onClick={onClearSearch}
              className="text-xs font-bold text-[var(--nata-rose)] hover:underline"
            >
              Hapus filter &ldquo;{search.trim()}&rdquo;
            </button>
          ) : null}
        </div>

        {/* Single-row underline tabs */}
        <div className="nata-tablist mt-4" role="tablist" aria-label="Kategori katalog">
          {topupTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={!search.trim() && topupTab === t.key}
              onClick={() => {
                if (search.trim()) onClearSearch();
                setTopupTab(t.key);
                setExpandedCatalog(false);
              }}
              className="nata-tab-btn"
            >
              <span>{lang === "en" ? t.labelEn : t.labelId}</span>
              <span className="nata-num text-[11px] text-[var(--nata-subtle)]">
                ({tabCounts[t.key]})
              </span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="mt-6 grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-square animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--nata-surface-2)]" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--nata-surface-2)]" />
              </div>
            ))}
          </div>
        ) : visibleCatalogGames.length === 0 ? (
          <div className="nata-card mt-6 p-8 text-center">
            <p className="text-sm font-bold text-[var(--nata-text)]">Produk tidak ditemukan</p>
            <p className="mt-1 text-xs text-[var(--nata-muted)]">
              Coba kata kunci lain atau buka tab &ldquo;Semua&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                onClearSearch();
                setTopupTab("all");
              }}
              className="nata-btn-secondary mt-4"
            >
              Tampilkan Semua
            </button>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-4 sm:gap-x-4 md:grid-cols-5 lg:grid-cols-6">
              {visibleCatalogGames.map((game) => {
                const hasRealPromo = gameSlugsWithPromo.has(game.slug);
                const isAllDisrupted = Boolean(
                  game.sku_count && game.sku_count > 0 && game.ready_sku_count === 0,
                );
                return (
                  <a
                    key={game.id}
                    href={resolveNataHref(`/topup/${game.slug}`)}
                    className="nata-store-tile group"
                  >
                    <article>
                      <div className="nata-store-tile-art">
                        {isAllDisrupted ? (
                          <span className="absolute top-2 right-2 z-10 rounded-md border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--nata-bad-ink)]">
                            Gangguan
                          </span>
                        ) : hasRealPromo ? (
                          <span className="absolute top-2 right-2 z-10 rounded-md bg-[var(--nata-accent)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--nata-accent-ink)]">
                            Promo
                          </span>
                        ) : null}
                        <NataGameAppIcon
                          slug={game.slug}
                          name={game.name}
                          category={game.category}
                          coverUrl={game.cover_url}
                          accentHex={game.accent_hex}
                        />
                      </div>
                      <h3 className="mt-2.5 line-clamp-1 text-[13px] font-bold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-rose)]">
                        {game.name}
                      </h3>
                      <p
                        className={`nata-num mt-0.5 truncate text-[11.5px] ${
                          isAllDisrupted ? "font-semibold text-[var(--nata-bad-ink)]" : "text-[var(--nata-muted)]"
                        }`}
                      >
                        {isAllDisrupted
                          ? "Sedang gangguan"
                          : game.min_price_idr
                            ? `Mulai ${formatIdr(game.min_price_idr)}`
                            : game.publisher}
                      </p>
                    </article>
                  </a>
                );
              })}
            </div>

            {!search.trim() && (filteredCatalogGames.length > 12 || topupTab !== "all") ? (
              <div className="mt-7 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (!expandedCatalog && topupTab !== "all" && filteredCatalogGames.length <= 12) {
                      setTopupTab("all");
                      setExpandedCatalog(true);
                    } else {
                      setExpandedCatalog((v) => !v);
                    }
                  }}
                  className="nata-btn-secondary !px-7"
                >
                  {expandedCatalog
                    ? lang === "en"
                      ? "Show Less"
                      : "Ringkas Katalog"
                    : lang === "en"
                      ? `View All ${games.length} Products`
                      : `Lihat Semua (${games.length} Layanan)`}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* ====================================================================
          BAND 3: PROMO & FLASH SALE (Nata Gaming Fest)
          Hanya tampil jika ada promo nyata atau sedang memuat
          ==================================================================== */}
      {promoDeals.length > 0 ? (
        <section id="promo" className="nata-band mt-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="nata-topup-title text-xl font-extrabold text-[var(--nata-text)]">
                Nata Gaming Fest
              </h2>
              <p className="nata-topup-copy mt-1 text-xs text-[var(--nata-muted)]">
                Harga khusus untuk paket pilihan dengan kuota terbatas.
              </p>
            </div>

            <div
              className="flex items-center gap-4 text-xs font-semibold"
              role="tablist"
              aria-label="Status promo"
            >
              <button
                type="button"
                role="tab"
                aria-selected={promoTab === "ongoing"}
                onClick={() => {
                  setPromoTab("ongoing");
                  setPromoGameFilter("all");
                }}
                className={`min-h-9 border-b-2 px-1 pb-1 transition-colors ${
                  promoTab === "ongoing"
                    ? "border-[var(--nata-accent)] text-[var(--nata-text)]"
                    : "border-transparent text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                }`}
              >
                {lang === "en" ? "Active" : "Berlangsung"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={promoTab === "upcoming"}
                onClick={() => {
                  setPromoTab("upcoming");
                  setPromoGameFilter("all");
                }}
                className={`min-h-9 border-b-2 px-1 pb-1 transition-colors ${
                  promoTab === "upcoming"
                    ? "border-[var(--nata-accent)] text-[var(--nata-text)]"
                    : "border-transparent text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                }`}
              >
                {lang === "en" ? "Upcoming" : "Akan Datang"}
              </button>
            </div>
          </div>

          {promoGameFilterOptions.length > 1 ? (
            <div
              className="nata-no-scrollbar mt-4 flex flex-nowrap gap-1.5 overflow-x-auto pb-1"
              role="group"
              aria-label="Filter game promo"
            >
              <button
                type="button"
                aria-pressed={promoGameFilter === "all"}
                onClick={() => setPromoGameFilter("all")}
                className="nata-filter-pill"
              >
                {lang === "en" ? "All" : "Semua"}
              </button>
              {promoGameFilterOptions.map(([slug, name]) => (
                <button
                  key={slug}
                  type="button"
                  aria-pressed={promoGameFilter === slug}
                  onClick={() => setPromoGameFilter(slug)}
                  className="nata-filter-pill"
                >
                  {name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="relative mt-4">
            {filteredPromoDeals.length === 0 ? (
              <div className="nata-card p-6 text-center text-xs text-[var(--nata-muted)]">
                {promoTab === "upcoming"
                  ? "Belum ada jadwal Flash Sale berikutnya."
                  : "Belum ada promo aktif untuk filter ini."}
              </div>
            ) : (
              <>
                <div ref={promoTrackRef} className="nata-carousel-track pb-1">
                  {filteredPromoDeals.map((deal) => {
                    const remaining =
                      deal.quota_total > 0
                        ? Math.max(0, deal.quota_total - deal.quota_used)
                        : null;
                    const cleanTitle = formatNataSkuCardTitle(
                      deal.title,
                      deal.game_name,
                      deal.game_slug,
                    );
                    const href = resolveNataHref(
                      `/topup/${deal.game_slug}?sku=${encodeURIComponent(deal.buyer_sku_code)}`,
                    );
                    return (
                      <a
                        key={deal.id}
                        href={href}
                        className="nata-carousel-slide nata-card-interactive flex w-[238px] flex-col justify-between p-4"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-[var(--nata-muted)]">
                              {deal.game_name}
                            </p>
                            <p className="mt-1 line-clamp-2 text-[13.5px] font-bold leading-snug text-[var(--nata-text)]">
                              {cleanTitle}
                            </p>
                          </div>
                          <NataItemCurrencyIcon
                            gameSlug={deal.game_slug}
                            skuName={deal.title}
                            alt=""
                            size={28}
                          />
                        </div>

                        <div className="mt-4 border-t border-[var(--nata-border)] pt-3">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="nata-num text-base font-extrabold text-[var(--nata-rose)]">
                              {formatIdr(deal.promo_price_idr)}
                            </span>
                            {deal.discount_pct > 0 ? (
                              <span className="rounded-md bg-[var(--nata-gold-soft)] px-1.5 py-0.5 text-[10.5px] font-extrabold text-[var(--nata-gold-soft-ink)]">
                                -{deal.discount_pct}%
                              </span>
                            ) : null}
                          </div>

                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--nata-muted)]">
                            {deal.original_price_idr > deal.promo_price_idr ? (
                              <span className="nata-num text-[var(--nata-subtle)] line-through">
                                {formatIdr(deal.original_price_idr)}
                              </span>
                            ) : (
                              <span>{deal.points_bonus > 0 ? `+${deal.points_bonus} Poin` : "Harga spesial"}</span>
                            )}
                            {remaining !== null ? (
                              <span className="nata-num font-semibold text-[var(--nata-warn-ink)]">
                                Sisa {remaining}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </a>
                    );
                  })}
                </div>

                {filteredPromoDeals.length > 4 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => scrollTrackBy(promoTrackRef, -260)}
                      aria-label="Geser kartu promo ke kiri"
                      className="absolute top-1/2 left-1 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-md hover:bg-[var(--nata-surface-2)] sm:inline-flex"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollTrackBy(promoTrackRef, 260)}
                      aria-label="Geser kartu promo ke kanan"
                      className="absolute top-1/2 right-1 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-md hover:bg-[var(--nata-surface-2)] sm:inline-flex"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </>
            )}
          </div>
        </section>
      ) : null}

      {/* ====================================================================
          BAND 4: EDITORIAL & KOMUNITAS (Komposisi Majalah Asimetris, RHYTHM 3)
          Hanya merender bagian yang benar-benar memiliki konten nyata
          ==================================================================== */}
      {hasExploreContent ? (
        <section id="explore" className="nata-band mt-12 space-y-10">
          {/* 4A. PANDUAN & ARTIKEL: 1 artikel utama + daftar tipografi bersih */}
          {leadArticle ? (
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="nata-topup-title text-lg font-extrabold text-[var(--nata-text)] sm:text-xl">
                  {lang === "en" ? "Guides & Patch Notes" : "Panduan & Artikel"}
                </h2>
                <a
                  href={resolveNataHref("/artikel")}
                  className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-[var(--nata-rose)] hover:underline"
                >
                  <span>{lang === "en" ? "All articles" : "Semua artikel"}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Lead Article Card */}
                <a
                  href={resolveNataHref(`/artikel/${leadArticle.slug}`)}
                  className="nata-article-lead group block p-5 sm:p-6 lg:col-span-6"
                >
                  <article className="flex h-full flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[var(--nata-rose)]">
                          {leadArticle.category}
                        </span>
                        <span aria-hidden="true" className="text-[var(--nata-subtle)]">
                          ·
                        </span>
                        <span className="text-[var(--nata-muted)]">{leadArticle.game_name}</span>
                        <span aria-hidden="true" className="text-[var(--nata-subtle)]">
                          ·
                        </span>
                        <span className="text-[var(--nata-subtle)]">
                          {formatRelativeDateId(leadArticle.published_at)}
                        </span>
                      </div>
                      <h3 className="nata-topup-title mt-3 text-lg font-extrabold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-rose)] sm:text-xl">
                        {leadArticle.title}
                      </h3>
                      {leadArticle.excerpt ? (
                        <p className="nata-topup-copy mt-2.5 line-clamp-3 text-xs leading-relaxed text-[var(--nata-muted)] sm:text-sm">
                          {leadArticle.excerpt}
                        </p>
                      ) : null}
                    </div>
                    <p className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-rose)]">
                      <span>{lang === "en" ? "Read full guide" : "Baca selengkapnya"}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </p>
                  </article>
                </a>

                {/* Secondary Articles: Daftar bersih bersekat hairline (tanpa kartu terpisah-pisah) */}
                {secondaryArticles.length > 0 ? (
                  <ul className="divide-y divide-[var(--nata-border)] border-y border-[var(--nata-border)] lg:col-span-6">
                    {secondaryArticles.map((art) => (
                      <li key={art.id}>
                        <a
                          href={resolveNataHref(`/artikel/${art.slug}`)}
                          className="group flex items-center justify-between gap-4 py-3.5 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-[11px] text-[var(--nata-muted)]">
                              <span className="font-semibold text-[var(--nata-rose)]">
                                {art.game_name}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatRelativeDateId(art.published_at)}</span>
                            </div>
                            <h3 className="mt-1 line-clamp-1 text-sm font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-rose)]">
                              {art.title}
                            </h3>
                          </div>
                          <ChevronRight
                            className="h-4 w-4 shrink-0 text-[var(--nata-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nata-text)]"
                            aria-hidden="true"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* 4B. TURNAMEN & LIVESCORE (hanya tampil jika ada jadwal nyata) */}
          {tournaments.length > 0 || livescores.length > 0 ? (
            <div className="grid grid-cols-1 gap-8 border-t border-[var(--nata-border)] pt-8 lg:grid-cols-12">
              {tournaments.length > 0 ? (
                <div className={`min-w-0 ${livescores.length > 0 ? "lg:col-span-7" : "lg:col-span-12"}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[var(--nata-text)]">
                      Turnamen Komunitas
                    </h2>
                    <span className="nata-num text-xs text-[var(--nata-muted)]">
                      {tournaments.length} jadwal
                    </span>
                  </div>

                  <div className="mt-3.5 divide-y divide-[var(--nata-border)] overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)]">
                    {tournaments.map((trn) => {
                      const isFull = trn.registered_teams >= trn.max_teams || trn.status !== "open";
                      return (
                        <div
                          key={trn.id}
                          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)]">
                              <NataGameAppIcon
                                slug={trn.game_slug}
                                name={trn.game_name}
                                category="game"
                              />
                            </div>
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-[var(--nata-text)]">
                                {trn.title}
                              </h3>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--nata-muted)]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--nata-gold-text)]">
                                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                                  {trn.prize_pool || "Hadiah Diamond"}
                                </span>
                                <span className="nata-num inline-flex items-center gap-1">
                                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                  {trn.registered_teams}/{trn.max_teams} Tim
                                </span>
                                {trn.schedule_label ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                    {trn.schedule_label}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <a
                            href={resolveNataHref(`/turnamen/${trn.slug}`)}
                            className={`shrink-0 ${isFull ? "nata-btn-secondary" : "nata-btn-primary"} !min-h-[40px] !px-4 !text-xs`}
                          >
                            {isFull
                              ? "Lihat Detail"
                              : lang === "en"
                                ? "Register Team"
                                : "Daftar Tim"}
                          </a>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {livescores.length > 0 ? (
                <div className={`min-w-0 ${tournaments.length > 0 ? "lg:col-span-5" : "lg:col-span-12"}`}>
                  <h2 className="text-base font-extrabold text-[var(--nata-text)]">
                    Skor Pertandingan
                  </h2>

                  <div className="mt-3.5 divide-y divide-[var(--nata-border)] overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)]">
                    {livescores.map((m) => (
                      <div key={m.id} className="p-4">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium text-[var(--nata-muted)]">
                            {m.league_name} · {m.game_name}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                              m.status === "live"
                                ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                                : m.status === "finished"
                                  ? "bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                                  : "bg-[var(--nata-surface-2)] text-[var(--nata-muted)]"
                            }`}
                          >
                            {m.status === "live"
                              ? "LIVE"
                              : m.status === "finished"
                                ? "Selesai"
                                : "Jadwal"}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-[var(--nata-text)]">
                            {m.team_a}
                          </span>
                          <span className="nata-mono shrink-0 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--nata-text)]">
                            {m.score_a} - {m.score_b}
                          </span>
                          <span className="truncate text-right text-sm font-bold text-[var(--nata-text)]">
                            {m.team_b}
                          </span>
                        </div>

                        {m.match_time_label ? (
                          <p className="mt-1.5 text-[11px] text-[var(--nata-subtle)]">
                            {m.match_time_label}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 4C. KANAL KOMUNITAS NYATA (hanya muncul jika admin mengisi URL komunitas resmi) */}
          {realCommunityLinks.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--nata-border)] pt-6">
              <div>
                <h2 className="text-sm font-bold text-[var(--nata-text)]">
                  {lang === "en" ? "Official Channels" : "Kanal Resmi Komunitas"}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                  Info promo mendadak, bantuan transaksi, dan jadwal mabar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {realCommunityLinks.map((ch) => (
                  <a
                    key={ch.key}
                    href={ch.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nata-btn-secondary !min-h-[40px] !px-3.5 !text-xs"
                  >
                    {ch.kind === "wa" ? (
                      <MessageCircle className="h-3.5 w-3.5 text-[var(--nata-good-ink)]" aria-hidden="true" />
                    ) : ch.kind === "ig" ? (
                      <Instagram className="h-3.5 w-3.5 text-[var(--nata-rose)]" aria-hidden="true" />
                    ) : ch.kind === "dc" ? (
                      <Users className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{ch.label}</span>
                    <ExternalLink className="h-3 w-3 text-[var(--nata-subtle)]" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function NataHomeView({ embeddedInEbrystore = false }: { embeddedInEbrystore?: boolean }) {
  const [search, setSearch] = useState("");
  const [initialTab, setInitialTab] = useState<TopupTabKey>("voucher_game");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q) setSearch(q);
    const tab = params.get("tab") as TopupTabKey | null;
    if (tab && VALID_TOPUP_TABS.has(tab)) {
      setInitialTab(tab);
    }
  }, []);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-home"],
    queryFn: () => getNataStorefrontHome(),
    staleTime: 25_000,
  });

  return (
    <NataShell
      brand={data?.brand}
      embeddedInEbrystore={embeddedInEbrystore}
      onQuickSearch={setSearch}
      searchValue={search}
      activeNav="topup"
    >
      <NataHomeInner
        data={data}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        search={search}
        onClearSearch={() => setSearch("")}
        initialTab={initialTab}
      />
    </NataShell>
  );
}
