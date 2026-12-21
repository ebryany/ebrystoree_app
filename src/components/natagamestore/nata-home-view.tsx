import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Award,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Flame,
  Gift,
  Instagram,
  MessageCircle,
  Pause,
  Play,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Users,
  X,
} from "@/components/icons/lucide-compat";
import { getNataStorefrontHome } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataBannerItem,
  type NataGameItem,
  type NataPromoDealItem,
} from "@/lib/natagamestore/types";
import { safeExternalHref } from "@/lib/utils";
import {
  NATA_DIGITAL_STRIP_ITEMS,
  NataBrandEmblem,
  NataGameAppIcon,
  NataItemCurrencyIcon,
} from "./nata-game-artwork";
import { NataShell, useNataShell } from "./nata-shell";

type TopupTabKey = "voucher_game" | "trending" | "pulsa_data" | "pln_ewallet" | "all";

interface MemberTeaserSlide {
  id: string;
  textId: string;
  textEn: string;
  ctaId: string;
  ctaEn: string;
  action: "member" | "promo";
  badge: string;
}

const MEMBER_TEASER_SLIDES: MemberTeaserSlide[] = [
  {
    id: "poin",
    textId: "Jadi member untuk kumpulkan cashback Nata Poin dan simpan struk SN otomatis.",
    textEn: "Join as a member for Nata Points cashback and saved SN receipts.",
    ctaId: "Masuk",
    ctaEn: "Sign In",
    action: "member",
    badge: "NATA POIN",
  },
  {
    id: "fest",
    textId: "Cek promo pilihan Nata Gaming Fest dengan QRIS 0% biaya admin hari ini.",
    textEn: "Explore Nata Gaming Fest deals with zero-fee QRIS today.",
    ctaId: "Cek Promo",
    ctaEn: "View Deals",
    action: "promo",
    badge: "0% ADMIN",
  },
];

const HERO_FEATURED_ICONS = [
  { slug: "mlbb", name: "Mobile Legends", category: "game" as const },
  { slug: "free-fire", name: "Free Fire", category: "game" as const },
  { slug: "pubg-mobile", name: "PUBG Mobile", category: "game" as const },
  { slug: "valorant", name: "Valorant", category: "game" as const },
  { slug: "roblox", name: "Roblox", category: "game" as const },
  { slug: "token-pln", name: "Token PLN", category: "pln" as const },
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

function NataHomeInner({
  data,
  isLoading,
  search,
  onClearSearch,
}: {
  data: Awaited<ReturnType<typeof getNataStorefrontHome>> | undefined;
  isLoading: boolean;
  search: string;
  onClearSearch: () => void;
}) {
  const { lang, member, openMemberModal } = useNataShell();

  const brand = data?.brand;
  const banners = data?.banners ?? [];
  const games = data?.games ?? [];
  const quickTopupGames = data?.quickTopupGames ?? [];
  const promoDeals = data?.promoDeals ?? [];
  const articles = data?.articles ?? [];
  const tournaments = data?.tournaments ?? [];
  const livescores = data?.livescores ?? [];

  // 1. Hero Banner Carousel state
  const heroTrackRef = useRef<HTMLDivElement | null>(null);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // 2. Right-column dismissible member teaser slider state
  const [teaserVisible, setTeaserVisible] = useState(true);
  const [teaserIdx, setTeaserIdx] = useState(0);

  // 3. TOP UP KILAT widget state
  const [selectedKilatSlug, setSelectedKilatSlug] = useState<string>("");
  const [kilatSubGroup, setKilatSubGroup] = useState<string>("all");

  // 4. Promo Fest state
  const promoTrackRef = useRef<HTMLDivElement | null>(null);
  const [promoTab, setPromoTab] = useState<"ongoing" | "upcoming">("ongoing");
  const [promoGameFilter, setPromoGameFilter] = useState<string>("all");

  // 5. TOP UP GAME & PPOB grid state
  const [topupTab, setTopupTab] = useState<TopupTabKey>("voucher_game");
  const [expandedCatalog, setExpandedCatalog] = useState(false);

  // 6. Explore Artikel slider & Produk Digital marquee state (ZERO pop-up untuk artikel/turnamen)
  const articleTrackRef = useRef<HTMLDivElement | null>(null);
  const [marqueePaused, setMarqueePaused] = useState(false);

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
    return list.slice(0, 5);
  }, [activeKilatGame, kilatSubGroup]);

  const effectiveBanners: NataBannerItem[] = useMemo(() => {
    if (banners.length > 0) return banners;
    return [
      {
        id: "default-1",
        title: "Top-Up Game & PPOB Instan Tanpa Daftar Akun",
        subtitle:
          "Masukkan User ID atau nomor HP, pindai QRIS 0% biaya admin, item langsung masuk dalam hitungan detik lengkap dengan struk SN resmi.",
        badge: "INSTAN 24 JAM",
        cta_label: "Top Up Sekarang",
        target_url: "/topup/mlbb",
        image_url: "",
        accent_hex: "#E11D48",
        is_active: true,
        sort_order: 1,
        starts_at: null,
        ends_at: null,
      },
      {
        id: "default-2",
        title: "Bayar QRIS Otomatis 0% Biaya Admin",
        subtitle:
          "Mendukung DANA, OVO, GoPay, ShopeePay, dan m-Banking. Harga transparan untuk player harian hingga reseller.",
        badge: "QRIS 0% ADMIN",
        cta_label: "Cek Daftar Harga",
        target_url: "/daftar-harga",
        image_url: "",
        accent_hex: "#F59E0B",
        is_active: true,
        sort_order: 2,
        starts_at: null,
        ends_at: null,
      },
    ];
  }, [banners]);

  useEffect(() => {
    if (heroPaused || effectiveBanners.length <= 1) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => {
        const next = (prev + 1) % effectiveBanners.length;
        const track = heroTrackRef.current;
        const slide = track?.children[next] as HTMLElement | undefined;
        if (track && slide) {
          track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
        }
        return next;
      });
    }, 5500);
    return () => window.clearInterval(timer);
  }, [heroPaused, effectiveBanners.length]);

  useEffect(() => {
    if (!teaserVisible) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setTeaserIdx((prev) => (prev + 1) % MEMBER_TEASER_SLIDES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [teaserVisible]);

  const scrollHeroTo = (index: number) => {
    setHeroIdx(index);
    const track = heroTrackRef.current;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (track && slide) {
      track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
    }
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

  const filteredCatalogGames: NataGameItem[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (q) {
        const hit =
          g.name.toLowerCase().includes(q) ||
          g.publisher.toLowerCase().includes(q) ||
          g.slug.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (topupTab === "all") return true;
      if (topupTab === "trending") return g.is_popular;
      if (topupTab === "voucher_game") return g.category === "game" || g.category === "voucher";
      if (topupTab === "pulsa_data") return g.category === "pulsa" || g.category === "data";
      if (topupTab === "pln_ewallet") return g.category === "pln" || g.category === "ewallet";
      return true;
    });
  }, [games, search, topupTab]);

  const visibleCatalogGames = expandedCatalog
    ? filteredCatalogGames
    : filteredCatalogGames.slice(0, 16);

  const scrollTrackBy = (ref: React.RefObject<HTMLDivElement | null>, delta: number) => {
    ref.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const activeTeaser = MEMBER_TEASER_SLIDES[teaserIdx] ?? MEMBER_TEASER_SLIDES[0];

  const communityWa = buildCommunityWaUrl(
    brand?.whatsapp_cs ?? "",
    brand?.brand_name ?? "NataGamestore",
  );
  const communityIg = safeExternalHref(brand?.instagram_url);
  const communityTt = safeExternalHref(brand?.tiktok_url);
  const communityDc = safeExternalHref(brand?.discord_url);

  const topupTabs: Array<{ key: TopupTabKey; labelId: string; labelEn: string }> = [
    { key: "voucher_game", labelId: "Voucher & Game", labelEn: "Games & Vouchers" },
    { key: "trending", labelId: "Trending", labelEn: "Trending" },
    { key: "pulsa_data", labelId: "Pulsa & Paket Data", labelEn: "Mobile Credit & Data" },
    { key: "pln_ewallet", labelId: "Token PLN & E-Wallet", labelEn: "PLN & E-Wallet" },
    { key: "all", labelId: "Semua Produk", labelEn: "All Products" },
  ];

  // Widget Top Up Kilat (dipakai di kanan Hero pada desktop, & langsung tepat di bawah Hero pada mobile!)
  const kilatWidget = (
    <div className="nata-card overflow-hidden">
      <div className="nata-kilat-header">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[var(--nata-accent)]" aria-hidden="true" />
            <span className="nata-display text-sm font-extrabold tracking-tight text-[var(--nata-text)]">
              Top Up Kilat
            </span>
          </div>
          <a
            href="#topup"
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
          >
            <span>{lang === "en" ? "All Games" : "Semua"}</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
        <p className="mt-1 text-xs text-[var(--nata-muted)]">
          {lang === "en"
            ? "No login needed. Pick a game and nominal right here."
            : "Tanpa login. Pilih game dan nominal langsung di sini."}
        </p>

        {quickTopupGames.length > 0 ? (
          <div
            className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 pt-1"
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

      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--nata-text)]">
            {lang === "en" ? "Select Nominal" : "Pilih Nominal"}
          </span>
          {kilatSubGroups.length > 1 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={kilatSubGroup === "all"}
                onClick={() => setKilatSubGroup("all")}
                className="nata-filter-pill !min-h-[28px] !px-2.5 !py-0.5 !text-[11px]"
              >
                Semua
              </button>
              {kilatSubGroups.slice(0, 2).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  aria-pressed={kilatSubGroup === grp}
                  onClick={() => setKilatSubGroup(grp)}
                  className="nata-filter-pill !min-h-[28px] max-w-[96px] truncate !px-2.5 !py-0.5 !text-[11px]"
                >
                  {grp}
                </button>
              ))}
            </div>
          ) : activeKilatGame ? (
            <span className="text-[11px] font-semibold text-[var(--nata-muted)]">
              {activeKilatGame.name}
            </span>
          ) : null}
        </div>

        {isLoading ? (
          <div className="mt-3 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-xl bg-[var(--nata-surface-2)]"
              />
            ))}
          </div>
        ) : !activeKilatGame || kilatVisibleSkus.length === 0 ? (
          <div className="mt-3 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-4 text-center text-xs text-[var(--nata-muted)]">
            {activeKilatGame ? (
              <>
                <p>Nominal {activeKilatGame.name} sedang disinkronkan.</p>
                <a
                  href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                  className="mt-2 inline-flex font-bold text-[var(--nata-accent)] hover:underline"
                >
                  Buka halaman {activeKilatGame.name}
                </a>
              </>
            ) : (
              "Katalog produk sedang dimuat."
            )}
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--nata-border)] overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)]">
            {kilatVisibleSkus.map((sku) => {
              const href = resolveNataHref(
                `/topup/${activeKilatGame.slug}?sku=${encodeURIComponent(sku.buyer_sku_code)}`,
              );
              return (
                <li key={sku.buyer_sku_code}>
                  <a
                    href={href}
                    className="group flex min-h-12 items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-[var(--nata-surface-2)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] p-1">
                        <NataItemCurrencyIcon
                          gameSlug={activeKilatGame.slug}
                          skuName={sku.display_name}
                          alt={sku.display_name}
                          size={22}
                        />
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--nata-text)]">
                        {sku.display_name}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="nata-num text-xs font-extrabold text-[var(--nata-gold-text)]">
                        {formatIdr(sku.selling_price_idr)}
                      </span>
                      <ChevronRight
                        className="h-3.5 w-3.5 text-[var(--nata-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nata-text)]"
                        aria-hidden="true"
                      />
                    </div>
                  </a>
                </li>
              );
            })}
          </ul>
        )}

        {activeKilatGame ? (
          <div className="mt-3.5 flex items-center justify-between border-t border-[var(--nata-border)] pt-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--nata-muted)]">
              <ShieldCheck
                className="h-3.5 w-3.5 text-[var(--nata-emerald)]"
                aria-hidden="true"
              />
              QRIS 0% Admin
            </span>
            <a
              href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
              className="inline-flex items-center gap-0.5 text-xs font-bold text-[var(--nata-accent)] hover:underline"
            >
              <span>{lang === "en" ? "All Nominals" : "Semua Nominal"}</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-6 sm:px-6">
      {data && (!data.serviceActive || data.depositBlocked) ? (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-500/35 bg-[var(--nata-gold-soft)] px-4 py-3 text-xs font-medium text-[var(--nata-gold-soft-ink)]">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {!data.serviceActive
              ? "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."
              : "Saldo server sedang dalam pengisian ulang rutin. Transaksi baru akan segera dibuka kembali."}
          </span>
        </div>
      ) : null}

      {/* ====================================================================
          BAND 1: FLAGSHIP TOP DECK (Hero Editorial 8 Col + Top Up Kilat 4 Col)
          Pada mobile, Top Up Kilat tampil LANGSUNG di bawah Hero (konversi 2 detik!)
          ==================================================================== */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* HERO BANNER CAROUSEL (Split Editorial + Mosaic Ikon Resmi, nol void gelap) */}
        <section aria-label="Promo unggulan" className="min-w-0 lg:col-span-8">
          {isLoading ? (
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--nata-surface-2)] sm:h-72" />
          ) : (
            <>
              <div
                ref={heroTrackRef}
                className="nata-carousel-track"
                role="region"
                aria-roledescription="carousel"
                aria-label="Banner promosi utama"
              >
                {effectiveBanners.map((b, idx) => {
                  const href = resolveNataHref(b.target_url || "/topup/mlbb");
                  const hasCover = Boolean(b.image_url);
                  return (
                    <article
                      key={b.id}
                      className="nata-carousel-slide nata-card relative flex min-h-[240px] w-[92%] flex-col justify-between overflow-hidden p-5 sm:min-h-[268px] sm:w-full sm:p-7"
                      style={
                        hasCover
                          ? {
                              backgroundImage: `url(${b.image_url})`,
                              backgroundSize: "cover",
                              backgroundPosition: "center",
                            }
                          : undefined
                      }
                    >
                      {hasCover ? (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-[#08090a]/72"
                        />
                      ) : null}

                      <div className="relative grid h-full grid-cols-1 items-center gap-6 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
                        <div className="flex min-w-0 flex-col justify-between">
                          <div className="flex flex-wrap items-center gap-2">
                            <NataBrandEmblem size={22} />
                            {b.badge ? (
                              <span
                                className={`rounded-lg px-2.5 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wider ${
                                  hasCover
                                    ? "bg-white/15 text-white"
                                    : "bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]"
                                }`}
                              >
                                {b.badge}
                              </span>
                            ) : null}
                            <span
                              className={`nata-mono text-[11px] font-semibold ${
                                hasCover ? "text-white/80" : "text-[var(--nata-muted)]"
                              }`}
                            >
                              QRIS 0% Admin
                            </span>
                          </div>

                          <div className="mt-4">
                            {idx === 0 ? (
                              <h1
                                className={`nata-display text-[clamp(1.35rem,1rem+1.5vw,2rem)] font-extrabold leading-[1.12] ${
                                  hasCover ? "text-white" : "text-[var(--nata-text)]"
                                }`}
                              >
                                {b.title}
                              </h1>
                            ) : (
                              <p
                                className={`nata-display text-[clamp(1.35rem,1rem+1.5vw,2rem)] font-extrabold leading-[1.12] ${
                                  hasCover ? "text-white" : "text-[var(--nata-text)]"
                                }`}
                              >
                                {b.title}
                              </p>
                            )}
                            {b.subtitle ? (
                              <p
                                className={`mt-2.5 line-clamp-2 text-xs leading-relaxed sm:text-sm ${
                                  hasCover ? "text-white/85" : "text-[var(--nata-muted)]"
                                }`}
                              >
                                {b.subtitle}
                              </p>
                            ) : null}
                          </div>

                          <div className="mt-5 flex flex-wrap items-center gap-3">
                            <a href={href} className="nata-btn-primary !min-h-[42px] !px-5">
                              <span>{b.cta_label || "Top Up Sekarang"}</span>
                              <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </a>
                            <a
                              href={resolveNataHref("/daftar-harga")}
                              className={
                                hasCover
                                  ? "inline-flex min-h-[42px] items-center rounded-xl border border-white/30 bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/20"
                                  : "nata-btn-secondary !min-h-[42px]"
                              }
                            >
                              {lang === "en" ? "Price List" : "Daftar Harga"}
                            </a>
                          </div>

                          {/* Strip pintasan 6 ikon resmi khusus mobile agar visual langsung hidup */}
                          {!hasCover ? (
                            <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-0.5 sm:hidden">
                              {HERO_FEATURED_ICONS.map((item) => (
                                <a
                                  key={item.slug}
                                  href={resolveNataHref(`/topup/${item.slug}`)}
                                  aria-label={`Top up ${item.name}`}
                                  className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]"
                                >
                                  <NataGameAppIcon
                                    slug={item.slug}
                                    name={item.name}
                                    category={item.category}
                                  />
                                </a>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        {/* Mosaic Ikon Game & PPOB Resmi (mengisi ruang kanan Hero secara fungsional) */}
                        {!hasCover ? (
                          <div className="hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-3 sm:block">
                            <p className="mb-2.5 flex items-center justify-between text-[11px] font-bold text-[var(--nata-muted)]">
                              <span>Paling sering dibeli</span>
                              <span className="nata-mono text-[10px] text-[var(--nata-emerald)]">
                                24/7 Instan
                              </span>
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                              {HERO_FEATURED_ICONS.map((item) => (
                                <a
                                  key={item.slug}
                                  href={resolveNataHref(`/topup/${item.slug}`)}
                                  aria-label={`Top up ${item.name}`}
                                  title={item.name}
                                  className="group overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface)] transition-transform duration-150 hover:-translate-y-0.5 hover:border-[var(--nata-accent)]"
                                >
                                  <div className="aspect-square w-full overflow-hidden">
                                    <NataGameAppIcon
                                      slug={item.slug}
                                      name={item.name}
                                      category={item.category}
                                    />
                                  </div>
                                </a>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Indikator Slide + Tombol Jeda + Semua Promo */}
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1">
                  {effectiveBanners.map((b, idx) => (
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
                    className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                  >
                    {heroPaused ? (
                      <Play className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Pause className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <a
                  href="#promo"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                >
                  <span>{lang === "en" ? "All Promos" : "Semua Promo"}</span>
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
              <p className="sr-only" role="status" aria-live="polite">
                {`Banner ${heroIdx + 1} dari ${effectiveBanners.length}`}
              </p>

              {/* Strip Jaminan Layanan Presisi (sejajarkan ritme vertikal Hero dengan Top Up Kilat di desktop) */}
              <div className="mt-4 hidden grid-cols-3 gap-3 sm:grid">
                <div className="nata-card flex items-start gap-3 p-3.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--nata-emerald-soft)] text-[var(--nata-emerald)]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--nata-text)]">QRIS 0% Admin</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--nata-muted)]">
                      DANA, OVO, GoPay, ShopeePay & m-Banking.
                    </p>
                  </div>
                </div>

                <div className="nata-card flex items-start gap-3 p-3.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--nata-text)]">Proses 24 Jam</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--nata-muted)]">
                      Masuk otomatis dalam hitungan detik setelah bayar.
                    </p>
                  </div>
                </div>

                <a
                  href={resolveNataHref("/lacak")}
                  className="nata-card group flex items-start gap-3 p-3.5 transition-colors hover:border-[var(--nata-border-strong)]"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--nata-gold-soft)] text-[var(--nata-gold-soft-ink)]">
                    <Receipt className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                      Struk SN Resmi
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--nata-muted)]">
                      Tanpa daftar akun, lacak transaksi kapan saja.
                    </p>
                  </div>
                </a>
              </div>
            </>
          )}
        </section>

        {/* KOLOM KANAN ATAS: TOP UP KILAT + TEASER MEMBER (Mobile langsung tampil di posisi ke-2!) */}
        <aside className="min-w-0 space-y-4 lg:col-span-4">
          {kilatWidget}

          {teaserVisible ? (
            <div className="nata-card relative p-4">
              <button
                type="button"
                onClick={() => setTeaserVisible(false)}
                aria-label="Tutup kartu informasi member"
                className="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <p className="pr-7 text-xs font-medium leading-relaxed text-[var(--nata-text)]">
                {member
                  ? `Halo ${member.displayName}! Anda memiliki ${member.points.toLocaleString("id-ID")} Nata Poin siap dipantau.`
                  : lang === "en"
                    ? activeTeaser.textEn
                    : activeTeaser.textId}
              </p>

              <div className="mt-3.5 flex items-center justify-between gap-2">
                {activeTeaser.action === "member" || member ? (
                  <button
                    type="button"
                    onClick={openMemberModal}
                    className="nata-btn-white !min-h-[34px] !px-4 !text-xs"
                  >
                    {member
                      ? "Lihat Profil"
                      : lang === "en"
                        ? activeTeaser.ctaEn
                        : activeTeaser.ctaId}
                  </button>
                ) : (
                  <a href="#promo" className="nata-btn-white !min-h-[34px] !px-4 !text-xs">
                    {lang === "en" ? activeTeaser.ctaEn : activeTeaser.ctaId}
                  </a>
                )}

                <span className="nata-mono rounded-lg bg-[var(--nata-gold-soft)] px-2.5 py-1 text-[10px] font-bold tracking-wider text-[var(--nata-gold-soft-ink)]">
                  {activeTeaser.badge}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-center gap-1.5 px-14">
                {MEMBER_TEASER_SLIDES.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Slide info ${idx + 1}`}
                    aria-current={idx === teaserIdx ? "true" : undefined}
                    onClick={() => setTeaserIdx(idx)}
                    className="nata-white-bar"
                  />
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      {/* ====================================================================
          BAND 2: KATALOG UTAMA TOP UP GAME & PPOB (Grid Penuh Lega 12 Col)
          ==================================================================== */}
      <section id="topup" className="nata-band nata-catalog-container mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="nata-display text-xl font-extrabold text-[var(--nata-text)] sm:text-2xl">
              {lang === "en" ? "Top Up Games & PPOB" : "Top Up Game & PPOB"}
            </h2>
            <p className="mt-1 text-xs text-[var(--nata-muted)] sm:text-sm">
              Pilih game, voucher digital, pulsa, kuota data, token PLN, atau saldo e-wallet.
            </p>
          </div>
          {search.trim() ? (
            <button
              type="button"
              onClick={onClearSearch}
              className="text-xs font-bold text-[var(--nata-accent)] hover:underline"
            >
              Hapus filter &ldquo;{search.trim()}&rdquo;
            </button>
          ) : null}
        </div>

        {/* Modern Web Guidance `tabs`: 1 baris scrollable dengan shape underline indicator */}
        <div className="nata-tablist mt-4" role="tablist" aria-label="Kategori top up">
          {topupTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={topupTab === t.key}
              onClick={() => {
                setTopupTab(t.key);
                setExpandedCatalog(false);
              }}
              className="nata-tab-btn"
            >
              <span>{lang === "en" ? t.labelEn : t.labelId}</span>
              <span className="nata-mono rounded-md bg-[var(--nata-surface-2)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--nata-muted)]">
                {tabCounts[t.key]}
              </span>
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8">
            {Array.from({ length: 16 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-square animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
                <div className="mx-auto h-3 w-14 animate-pulse rounded bg-[var(--nata-surface-2)]" />
              </div>
            ))}
          </div>
        ) : visibleCatalogGames.length === 0 ? (
          <div className="nata-card mt-6 p-8 text-center">
            <p className="text-sm font-bold text-[var(--nata-text)]">Produk tidak ditemukan</p>
            <p className="mt-1 text-xs text-[var(--nata-muted)]">
              Coba kata kunci lain atau pilih tab &ldquo;Semua Produk&rdquo;.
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
            <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8">
              {visibleCatalogGames.map((game) => {
                const hasRealPromo = gameSlugsWithPromo.has(game.slug);
                return (
                  <a
                    key={game.id}
                    href={resolveNataHref(`/topup/${game.slug}`)}
                    className="nata-card-interactive group flex flex-col p-2 text-center"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)]">
                      {hasRealPromo ? (
                        <span className="absolute right-1.5 top-1.5 z-10 rounded-md bg-[var(--nata-accent)] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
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
                    <span className="mt-2 line-clamp-2 text-[11.5px] font-bold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                      {game.name}
                    </span>
                    <span className="mt-0.5 truncate text-[10px] text-[var(--nata-muted)]">
                      {expandedCatalog && game.min_price_idr
                        ? `Mulai ${formatIdr(game.min_price_idr)}`
                        : game.publisher}
                    </span>
                  </a>
                );
              })}
            </div>

            <div className="mt-7 text-center">
              <button
                type="button"
                onClick={() => {
                  if (!expandedCatalog && topupTab !== "all" && filteredCatalogGames.length <= 16) {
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
                    : "Tampilkan Lebih Sedikit"
                  : lang === "en"
                    ? "Show All Games & PPOB"
                    : "Lihat Semua Game & PPOB"}
              </button>
            </div>
          </>
        )}
      </section>

      {/* ====================================================================
          BAND 3: PROMO SHOWCASE - NATA GAMING FEST (Hierarki Bersih, Nol Noise)
          ==================================================================== */}
      <section id="promo" className="nata-band mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[var(--nata-accent)]" aria-hidden="true" />
              <h2 className="nata-display text-xl font-extrabold text-[var(--nata-text)]">
                Nata Gaming Fest
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--nata-muted)]">
              Paket pilihan harga terbaik dengan verifikasi QRIS otomatis 0% biaya admin.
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
              className={`pb-1.5 transition-colors ${
                promoTab === "ongoing"
                  ? "border-b-2 border-[var(--nata-accent)] text-[var(--nata-text)]"
                  : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              }`}
            >
              {lang === "en" ? "Ongoing" : "Berlangsung"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={promoTab === "upcoming"}
              onClick={() => {
                setPromoTab("upcoming");
                setPromoGameFilter("all");
              }}
              className={`pb-1.5 transition-colors ${
                promoTab === "upcoming"
                  ? "border-b-2 border-[var(--nata-accent)] text-[var(--nata-text)]"
                  : "text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              }`}
            >
              {lang === "en" ? "Upcoming" : "Akan Datang"}
            </button>
          </div>
        </div>

        <div
          className="mt-4 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]"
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

        <div className="relative mt-4">
          {filteredPromoDeals.length === 0 ? (
            <div className="nata-card p-6 text-center text-xs text-[var(--nata-muted)]">
              {promoTab === "upcoming"
                ? "Belum ada jadwal Flash Sale berikutnya. Cek paket promo yang sedang berlangsung."
                : "Belum ada promo aktif saat ini. Lihat katalog lengkap di atas."}
            </div>
          ) : (
            <>
              <div ref={promoTrackRef} className="nata-carousel-track pb-1">
                {filteredPromoDeals.map((deal) => {
                  const remaining =
                    deal.quota_total > 0 ? Math.max(0, deal.quota_total - deal.quota_used) : null;
                  const href = resolveNataHref(
                    `/topup/${deal.game_slug}?sku=${encodeURIComponent(deal.buyer_sku_code)}`,
                  );
                  return (
                    <a
                      key={deal.id}
                      href={href}
                      className="nata-carousel-slide nata-card-interactive flex w-[236px] flex-col justify-between overflow-hidden"
                    >
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-semibold text-[var(--nata-muted)]">
                              {deal.game_name}
                            </p>
                            <p className="mt-1 line-clamp-2 min-h-[36px] text-[13px] font-bold leading-snug text-[var(--nata-text)]">
                              {deal.title}
                            </p>
                          </div>
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] p-1.5">
                            <NataItemCurrencyIcon
                              gameSlug={deal.game_slug}
                              skuName={deal.title}
                              alt={deal.title}
                              size={26}
                            />
                          </span>
                        </div>

                        <div className="mt-3.5 flex items-baseline gap-2">
                          <span className="nata-num font-display text-lg font-extrabold text-[var(--nata-accent)]">
                            {formatIdr(deal.promo_price_idr)}
                          </span>
                          {deal.discount_pct > 0 ? (
                            <span className="rounded-md bg-[var(--nata-gold-soft)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--nata-gold-soft-ink)]">
                              -{deal.discount_pct}%
                            </span>
                          ) : null}
                        </div>
                        {deal.original_price_idr > deal.promo_price_idr ? (
                          <p className="nata-num text-[11px] text-[var(--nata-subtle)] line-through">
                            {formatIdr(deal.original_price_idr)}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[var(--nata-muted)]">
                            Bonus {deal.points_bonus} Poin · QRIS 0%
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between border-t border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-2.5 text-[11px] font-semibold text-[var(--nata-text)]">
                        <span>
                          {remaining !== null
                            ? `Tersisa ${remaining}`
                            : deal.quota_used > 0
                              ? `Terjual ${deal.quota_used}+`
                              : "Tersedia 24 Jam"}
                        </span>
                        <ChevronRight
                          className="h-3.5 w-3.5 text-[var(--nata-muted)]"
                          aria-hidden="true"
                        />
                      </div>
                    </a>
                  );
                })}
              </div>

              {filteredPromoDeals.length > 3 ? (
                <button
                  type="button"
                  onClick={() => scrollTrackBy(promoTrackRef, 260)}
                  aria-label="Geser kartu promo ke kanan"
                  className="absolute right-1 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] text-[var(--nata-text)] shadow-md hover:bg-[var(--nata-surface-2)] sm:inline-flex"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* ====================================================================
          BAND 4: EXPLORE (Artikel, Turnamen, Livescore, Komunitas)
          ==================================================================== */}
      <section id="explore" className="nata-band mt-12 space-y-10">
        <div>
          <h2 className="nata-display text-xl font-extrabold text-[var(--nata-text)]">Explore</h2>
          <p className="mt-1 text-xs text-[var(--nata-muted)]">
            {lang === "en"
              ? "Read full guides, join community tournaments, follow livescores, and connect."
              : "Baca panduan lengkap, ikuti turnamen komunitas, pantau livescore, dan gabung komunitas."}
          </p>
        </div>

        {/* 4A. ARTIKEL: navigasi penuh ke /artikel & /artikel/$slug (TANPA POP-UP) */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
              <Flame className="h-3.5 w-3.5 text-[var(--nata-accent)]" aria-hidden="true" />
              <span>{lang === "en" ? "Articles" : "Artikel"}</span>
            </h3>
            <div className="flex items-center gap-2">
              <a
                href={resolveNataHref("/artikel")}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <span>{lang === "en" ? "View All" : "Lihat Semua"}</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => scrollTrackBy(articleTrackRef, -310)}
                aria-label="Artikel sebelumnya"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => scrollTrackBy(articleTrackRef, 310)}
                aria-label="Artikel berikutnya"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {articles.length === 0 ? (
            <div className="nata-card mt-3.5 p-5 text-xs text-[var(--nata-muted)]">
              Belum ada artikel panduan diterbitkan.
            </div>
          ) : (
            <div ref={articleTrackRef} className="nata-carousel-track mt-3.5 pb-1">
              {articles.map((art) => (
                <a
                  key={art.id}
                  href={resolveNataHref(`/artikel/${art.slug}`)}
                  className="nata-carousel-slide nata-card-interactive group flex min-h-[168px] w-[290px] flex-col justify-between overflow-hidden p-5 sm:w-[320px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--nata-accent)]">
                      <span>{art.category}</span>
                      <span className="text-[var(--nata-subtle)]">/</span>
                      <span className="text-[var(--nata-muted)]">{art.game_name}</span>
                    </span>
                    <NataBrandEmblem size={18} />
                  </div>
                  <div className="mt-4">
                    <p className="nata-display line-clamp-2 text-[15px] font-bold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                      {art.title}
                    </p>
                    <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--nata-subtle)]">
                      <span>{formatRelativeDateId(art.published_at)}</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--nata-muted)] group-hover:text-[var(--nata-text)]">
                        Baca
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* 4B. TOURNAMENT & LIVESCORE BERDAMPINGAN DI DESKTOP */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
                <Award className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
                <span>Tournament</span>
              </h3>
              <span className="nata-mono text-xs text-[var(--nata-muted)]">
                {tournaments.length} Aktif
              </span>
            </div>

            {tournaments.length === 0 ? (
              <div className="nata-card mt-3.5 p-5 text-xs text-[var(--nata-muted)]">
                Jadwal turnamen komunitas berikutnya akan segera diumumkan.
              </div>
            ) : (
              <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {tournaments.map((trn) => {
                  const isFull = trn.registered_teams >= trn.max_teams || trn.status !== "open";
                  return (
                    <div
                      key={trn.id}
                      className="nata-card flex flex-col justify-between overflow-hidden"
                    >
                      <div>
                        <div className="flex items-center gap-3 border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-3">
                          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border-strong)]">
                            <NataGameAppIcon
                              slug={trn.game_slug}
                              name={trn.game_name}
                              category="game"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-[var(--nata-muted)]">
                              {trn.game_name}
                            </p>
                            <p className="truncate text-xs font-bold text-[var(--nata-text)]">
                              {trn.title}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5 p-4 text-xs text-[var(--nata-muted)]">
                          <p className="flex items-center gap-2">
                            <Gift
                              className="h-3.5 w-3.5 shrink-0 text-[var(--nata-gold-text)]"
                              aria-hidden="true"
                            />
                            <span className="truncate font-bold text-[var(--nata-text)]">
                              {trn.prize_pool || "Hadiah Diamond"}
                            </span>
                          </p>
                          <p className="flex items-center gap-2">
                            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="nata-num">
                              {trn.registered_teams} / {trn.max_teams} Tim
                            </span>
                          </p>
                          <p className="flex items-center gap-2">
                            <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {trn.schedule_label || "Segera hadir"}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="px-4 pb-4">
                        <a
                          href={resolveNataHref(`/turnamen/${trn.slug}`)}
                          className={`flex min-h-9 w-full items-center justify-center rounded-xl border text-xs font-bold transition-colors ${
                            isFull
                              ? "border-[var(--nata-border)] text-[var(--nata-muted)] hover:border-[var(--nata-border-strong)] hover:text-[var(--nata-text)]"
                              : "border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] text-[var(--nata-text)] hover:border-[var(--nata-accent)] hover:bg-[var(--nata-accent)] hover:text-white"
                          }`}
                        >
                          {isFull
                            ? "Lihat Detail"
                            : lang === "en"
                              ? "Register Team"
                              : "Daftar Turnamen"}
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="min-w-0 lg:col-span-5">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
              <TrendingUp className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" aria-hidden="true" />
              <span>Livescore</span>
            </h3>

            {livescores.length === 0 ? (
              <div className="nata-card mt-3.5 p-5 text-xs text-[var(--nata-muted)]">
                Belum ada jadwal pertandingan aktif hari ini.
              </div>
            ) : (
              <div className="mt-3.5 space-y-3">
                {livescores.map((m) => (
                  <div key={m.id} className="nata-card p-4">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-[var(--nata-muted)]">
                        {m.league_name} · {m.game_name}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          m.status === "live"
                            ? "bg-[var(--nata-accent)] text-white"
                            : m.status === "finished"
                              ? "bg-[var(--nata-emerald-soft)] text-[var(--nata-emerald)]"
                              : "border border-[var(--nata-border)] text-[var(--nata-muted)]"
                        }`}
                      >
                        {m.status === "live"
                          ? "LIVE"
                          : m.status === "finished"
                            ? "Selesai"
                            : "Mendatang"}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-[var(--nata-text)]">
                        {m.team_a}
                      </span>
                      <span className="nata-mono shrink-0 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-3 py-1 text-xs font-extrabold text-[var(--nata-text)]">
                        {m.score_a} - {m.score_b}
                      </span>
                      <span className="truncate text-right text-sm font-bold text-[var(--nata-text)]">
                        {m.team_b}
                      </span>
                    </div>

                    <p className="mt-2 text-[11px] text-[var(--nata-subtle)]">
                      {m.match_time_label}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4D. KOMUNITAS */}
        <div>
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
            <Users className="h-3.5 w-3.5 text-[var(--nata-muted)]" aria-hidden="true" />
            <span>{lang === "en" ? "Community" : "Komunitas"}</span>
          </h3>

          <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="nata-card flex items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nata-emerald-soft)] text-[var(--nata-emerald)]">
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--nata-text)]">
                    Komunitas WhatsApp
                  </p>
                  <p className="truncate text-[11px] text-[var(--nata-muted)]">
                    Info mabar &amp; CS resmi
                  </p>
                </div>
              </div>
              {communityWa ? (
                <a
                  href={communityWa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs"
                >
                  Gabung
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={openMemberModal}
                  className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs"
                >
                  Daftar
                </button>
              )}
            </div>

            <div className="nata-card flex items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nata-accent-soft)] text-[var(--nata-accent-soft-ink)]">
                  <Instagram className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--nata-text)]">
                    Instagram &amp; Giveaway
                  </p>
                  <p className="truncate text-[11px] text-[var(--nata-muted)]">
                    Update Flash Sale
                  </p>
                </div>
              </div>
              {communityIg ? (
                <a
                  href={communityIg}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs"
                >
                  Ikuti
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              ) : (
                <a href="#promo" className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs">
                  Promo
                </a>
              )}
            </div>

            {communityDc ? (
              <div className="nata-card flex items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nata-gold-soft)] text-[var(--nata-gold-soft-ink)]">
                    <Users className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[var(--nata-text)]">
                      Discord Mabar
                    </p>
                    <p className="truncate text-[11px] text-[var(--nata-muted)]">
                      Party &amp; bracket turnamen
                    </p>
                  </div>
                </div>
                <a
                  href={communityDc}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs"
                >
                  Masuk
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            ) : null}

            {communityTt ? (
              <div className="nata-card flex items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nata-surface-2)] text-[var(--nata-text)]">
                    <Play className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[var(--nata-text)]">
                      TikTok Highlight
                    </p>
                    <p className="truncate text-[11px] text-[var(--nata-muted)]">
                      Tips rank &amp; klip
                    </p>
                  </div>
                </div>
                <a
                  href={communityTt}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3 !text-xs"
                >
                  Tonton
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ====================================================================
          BAND 5: PRODUK DIGITAL SLIDE-OUT MARQUEE + TOMBOL JEDA (WCAG 2.2.2)
          ==================================================================== */}
      <section className="nata-band mt-12">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="nata-display text-base font-extrabold text-[var(--nata-text)]">
              {lang === "en" ? "Digital Products" : "Produk Digital & Tagihan"}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
              Klik layanan mana saja untuk top-up langsung via QRIS otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMarqueePaused((v) => !v)}
            className="nata-btn-secondary !min-h-[34px] shrink-0 !px-3.5 !text-xs"
          >
            {marqueePaused ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{marqueePaused ? "Putar" : "Jeda"}</span>
          </button>
        </div>

        <div className="nata-marquee-viewport mt-4">
          <div className="nata-marquee-track" data-paused={marqueePaused ? "true" : undefined}>
            {NATA_DIGITAL_STRIP_ITEMS.map((item) => (
              <a
                key={item.id}
                href={resolveNataHref(`/topup/${item.slug}`)}
                className="nata-card-interactive flex w-[216px] shrink-0 items-center gap-3 p-3"
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)]">
                  <NataGameAppIcon
                    slug={item.slug}
                    name={item.label}
                    category={item.category}
                    accentHex={item.accentHex}
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--nata-text)]">{item.label}</p>
                  <p className="truncate text-[11px] text-[var(--nata-muted)]">{item.sub}</p>
                </div>
              </a>
            ))}

            {NATA_DIGITAL_STRIP_ITEMS.map((item) => (
              <a
                key={`${item.id}-dup`}
                href={resolveNataHref(`/topup/${item.slug}`)}
                aria-hidden="true"
                tabIndex={-1}
                className="nata-card-interactive flex w-[216px] shrink-0 items-center gap-3 p-3"
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)]">
                  <NataGameAppIcon
                    slug={item.slug}
                    name={item.label}
                    category={item.category}
                    accentHex={item.accentHex}
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[var(--nata-text)]">{item.label}</p>
                  <p className="truncate text-[11px] text-[var(--nata-muted)]">{item.sub}</p>
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export function NataHomeView({ embeddedInEbrystore = false }: { embeddedInEbrystore?: boolean }) {
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q) setSearch(q);
  }, []);

  const { data, isLoading } = useQuery({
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
        search={search}
        onClearSearch={() => setSearch("")}
      />
    </NataShell>
  );
}
