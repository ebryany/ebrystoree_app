import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Award,
  Calendar,
  Check,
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
  ShieldCheck,
  TrendingUp,
  Users,
  X,
  Zap,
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
    textId: "Jadi member untuk dapat cashback Nata Poin dan simpan struk SN otomatis.",
    textEn: "Join as a member for Nata Points cashback and saved SN receipts.",
    ctaId: "Masuk",
    ctaEn: "Sign In",
    action: "member",
    badge: "NATA POIN",
  },
  {
    id: "fest",
    textId: "Cek promo spesial Nata Gaming Fest dengan QRIS 0% biaya admin hari ini.",
    textEn: "Explore Nata Gaming Fest deals with zero-fee QRIS today.",
    ctaId: "Cek Disini",
    ctaEn: "View Deals",
    action: "promo",
    badge: "0% ADMIN",
  },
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
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function buildCommunityWaUrl(rawPhone: string, brandName: string): string | null {
  const norm = normalizeWhatsappNumber(rawPhone);
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(`Halo Komunitas ${brandName}, saya ingin bergabung.`)}`;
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

  // Pastikan TOP UP KILAT memilih game pertama yang sudah memiliki SKU aktif saat halaman dibuka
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
        title: "Top-Up Game & PPOB Instan QRIS 0% Admin",
        subtitle: "Proses otomatis 24 jam tanpa login, struk SN langsung muncul di layar.",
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
        title: "Bonus Diamond Free Fire & Weekly Pass MLBB",
        subtitle: "Harga transparan bersaing untuk player harian hingga reseller.",
        badge: "PROMO GAME",
        cta_label: "Cek Paket",
        target_url: "/topup/free-fire",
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
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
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
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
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

  const gameSlugsWithPromo = useMemo(() => {
    const set = new Set<string>();
    for (const d of promoDeals) {
      if (!d.is_upcoming) set.add(d.game_slug);
    }
    return set;
  }, [promoDeals]);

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

  const communityWa = buildCommunityWaUrl(brand?.whatsapp_cs ?? "", brand?.brand_name ?? "NataGamestore");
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

  return (
    <div className="mx-auto max-w-[1260px] px-4 py-6 sm:px-6">
      {data && (!data.serviceActive || data.depositBlocked) ? (
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <Clock className="h-4 w-4 shrink-0 text-[var(--nata-gold-text)]" />
          <span>
            {!data.serviceActive
              ? "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."
              : "Saldo server sedang dalam pengisian ulang rutin. Transaksi baru akan segera dibuka kembali."}
          </span>
        </div>
      ) : null}

      {/* Layout Asimetris 2 Kolom Precision SaaS (8 col Stream + 4 col Sticky Rail) */}
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
        {/* ================= KOLOM UTAMA KIRI (8 COL) ================= */}
        <div className="min-w-0 space-y-10 lg:col-span-8">
          {/* 1. HERO BANNER CAROUSEL (Obsidian matte hairline, bebas gradien AI slop) */}
          <section aria-label="Promo unggulan">
            {isLoading ? (
              <div className="h-52 animate-pulse rounded-2xl bg-[var(--nata-surface)] sm:h-60" />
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
                    return (
                      <a
                        key={b.id}
                        href={href}
                        className="nata-carousel-slide group relative flex min-h-[200px] w-[88%] flex-col justify-between overflow-hidden rounded-2xl border border-[var(--nata-border-strong)] bg-[var(--nata-surface)] p-5 transition-colors hover:border-white/25 sm:min-h-[224px] sm:w-[78%] sm:p-7"
                        style={
                          b.image_url
                            ? {
                                background: `linear-gradient(95deg, rgba(8,9,10,0.92) 0%, rgba(8,9,10,0.68) 55%, rgba(8,9,10,0.35) 100%), url(${b.image_url}) center/cover`,
                              }
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <NataBrandEmblem size={22} />
                            {b.badge ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                <span className="h-1.5 w-1.5 rounded-full bg-[var(--nata-accent)]" />
                                {b.badge}
                              </span>
                            ) : null}
                          </div>
                          <span className="nata-mono text-[11px] font-semibold text-[var(--nata-muted)]">
                            QRIS 0% Admin
                          </span>
                        </div>

                        <div className="mt-4 max-w-lg">
                          {idx === 0 ? (
                            <h1 className="nata-display text-xl font-extrabold leading-[1.15] text-white sm:text-[28px]">
                              {b.title}
                            </h1>
                          ) : (
                            <p className="nata-display text-xl font-extrabold leading-[1.15] text-white sm:text-[28px]">
                              {b.title}
                            </p>
                          )}
                          {b.subtitle ? (
                            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--nata-muted)] sm:text-sm">
                              {b.subtitle}
                            </p>
                          ) : null}
                        </div>

                        <div className="mt-5 flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ededef] px-4 py-2 text-xs font-bold text-[#08090a] transition-colors group-hover:bg-white">
                            {b.cta_label || "Top Up Sekarang"}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-[11px] text-[var(--nata-subtle)]">
                            Proses otomatis 24 jam
                          </span>
                        </div>
                      </a>
                    );
                  })}
                </div>

                {/* Indikator Slide + Tombol Jeda + Semua Promo > */}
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
                      className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                    >
                      {heroPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                    </button>
                  </div>

                  <a
                    href="#promo"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
                  >
                    <span>{lang === "en" ? "All Promos" : "Semua Promo"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="sr-only" role="status" aria-live="polite">
                  {`Banner ${heroIdx + 1} dari ${effectiveBanners.length}`}
                </p>
              </>
            )}
          </section>

          {/* 2. PROMO SHOWCASE: NATA GAMING FEST (Precision SaaS Hairline Shelf) */}
          <section id="promo" className="nata-band">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-[var(--nata-accent)]" />
                  <h2 className="nata-display text-xl font-bold text-white">
                    Nata Gaming Fest
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[var(--nata-muted)]">
                  Paket pilihan harga terbaik dengan verifikasi QRIS otomatis tanpa biaya admin.
                </p>
              </div>

              <div className="flex items-center gap-4 text-xs font-semibold" role="tablist" aria-label="Status promo">
                <button
                  type="button"
                  role="tab"
                  aria-selected={promoTab === "ongoing"}
                  onClick={() => {
                    setPromoTab("ongoing");
                    setPromoGameFilter("all");
                  }}
                  className={`pb-1 transition-colors ${
                    promoTab === "ongoing"
                      ? "border-b-2 border-[var(--nata-accent)] text-white"
                      : "text-[var(--nata-muted)] hover:text-white"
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
                  className={`pb-1 transition-colors ${
                    promoTab === "upcoming"
                      ? "border-b-2 border-[var(--nata-accent)] text-white"
                      : "text-[var(--nata-muted)] hover:text-white"
                  }`}
                >
                  {lang === "en" ? "Upcoming" : "Akan Datang"}
                </button>
              </div>
            </div>

            <div className="nata-tablist mt-4" role="group" aria-label="Filter game promo">
              <button
                type="button"
                aria-selected={promoGameFilter === "all"}
                onClick={() => setPromoGameFilter("all")}
                className="nata-tab-btn !min-h-[32px] !py-1 !text-xs"
              >
                {lang === "en" ? "All" : "Semua"}
              </button>
              {promoGameFilterOptions.map(([slug, name]) => (
                <button
                  key={slug}
                  type="button"
                  aria-selected={promoGameFilter === slug}
                  onClick={() => setPromoGameFilter(slug)}
                  className="nata-tab-btn !min-h-[32px] !py-1 !text-xs"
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
                    : "Belum ada promo aktif saat ini. Lihat katalog lengkap di bawah."}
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
                          className="nata-carousel-slide nata-card-interactive flex w-[212px] flex-col justify-between overflow-hidden"
                        >
                          <div className="p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-[11px] font-medium text-[var(--nata-muted)]">
                                  {deal.game_name}
                                </p>
                                <p className="mt-1 line-clamp-2 min-h-[36px] text-xs font-bold leading-snug text-white">
                                  {deal.title}
                                </p>
                              </div>
                              <NataItemCurrencyIcon
                                gameSlug={deal.game_slug}
                                skuName={deal.title}
                                alt={deal.title}
                                size={32}
                              />
                            </div>

                            <div className="mt-3 flex items-center gap-1.5">
                              <span className="nata-num text-base font-extrabold text-[var(--nata-gold-text)]">
                                {formatIdr(deal.promo_price_idr)}
                              </span>
                              {deal.discount_pct > 0 ? (
                                <span className="rounded-full bg-[var(--nata-gold)] px-1.5 py-0.5 text-[10px] font-extrabold text-[#08090a]">
                                  -{deal.discount_pct}%
                                </span>
                              ) : null}
                            </div>
                            {deal.original_price_idr > deal.promo_price_idr ? (
                              <p className="nata-num text-[11px] text-[var(--nata-subtle)] line-through">
                                {formatIdr(deal.original_price_idr)}
                              </p>
                            ) : (
                              <p className="text-[11px] text-[var(--nata-subtle)]">Harga Terbaik</p>
                            )}

                            <div className="mt-3 space-y-1 border-t border-[var(--nata-border)] pt-2.5 text-[11px] text-[var(--nata-muted)]">
                              <p className="flex items-center gap-1.5">
                                <Check className="h-3 w-3 text-[var(--nata-emerald)]" />
                                <span>Bonus {deal.points_bonus} Nata Poin</span>
                              </p>
                              <p className="flex items-center gap-1.5">
                                <Check className="h-3 w-3 text-[var(--nata-emerald)]" />
                                <span>QRIS 0% Admin</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between border-t border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-2 text-[11px] font-semibold text-white">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--nata-accent)]" />
                              {remaining !== null
                                ? `Tersisa ${remaining}`
                                : deal.quota_used > 0
                                  ? `Terjual > ${deal.quota_used}`
                                  : "Tersedia 24 Jam"}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-[var(--nata-subtle)]" />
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
                      className="absolute right-1 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--nata-border-strong)] bg-[#08090a]/90 text-white shadow-lg hover:bg-[var(--nata-surface-3)] sm:inline-flex"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </section>

          {/* 3. TOP UP GAME & PPOB (Grid App-Icon 8 Kolom Desktop / 4 Kolom Mobile) */}
          <section id="topup" className="nata-band">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="nata-display text-xl font-bold text-white">
                  {lang === "en" ? "Top Up Games & PPOB" : "Top Up Game & PPOB"}
                </h2>
                <p className="mt-1 text-xs text-[var(--nata-muted)]">
                  Pilih game, voucher digital, pulsa, kuota data, token PLN, atau saldo e-wallet.
                </p>
              </div>
              {search.trim() ? (
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="text-xs font-semibold text-[var(--nata-gold-text)] hover:underline"
                >
                  Hapus filter "{search.trim()}"
                </button>
              ) : null}
            </div>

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
                  {lang === "en" ? t.labelEn : t.labelId}
                </button>
              ))}
            </div>

            {isLoading ? (
              <div className="mt-6 grid grid-cols-4 gap-3 sm:grid-cols-6 xl:grid-cols-8">
                {Array.from({ length: 16 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <div className="aspect-square animate-pulse rounded-2xl bg-[var(--nata-surface)]" />
                    <div className="mx-auto h-3 w-12 animate-pulse rounded bg-[var(--nata-surface)]" />
                  </div>
                ))}
              </div>
            ) : visibleCatalogGames.length === 0 ? (
              <div className="nata-card mt-6 p-8 text-center">
                <p className="text-sm font-bold text-white">Produk tidak ditemukan</p>
                <p className="mt-1 text-xs text-[var(--nata-muted)]">
                  Coba kata kunci lain atau pilih tab "Semua Produk".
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
                <div className="mt-6 grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-8">
                  {visibleCatalogGames.map((game) => {
                    const hasPromo = gameSlugsWithPromo.has(game.slug) || game.is_popular;
                    return (
                      <a
                        key={game.id}
                        href={resolveNataHref(`/topup/${game.slug}`)}
                        className="group flex flex-col items-center text-center"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] transition-all duration-150 group-hover:-translate-y-1 group-hover:border-white/30">
                          {hasPromo ? (
                            <span className="absolute inset-x-0 top-0 z-10 bg-[var(--nata-gold)] py-0.5 text-center text-[9px] font-extrabold uppercase tracking-wide text-[#08090a]">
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
                        <span className="mt-2 line-clamp-2 text-[11px] font-semibold leading-tight text-[var(--nata-text)] group-hover:text-white">
                          {game.name}
                        </span>
                        {expandedCatalog && game.min_price_idr ? (
                          <span className="nata-num mt-0.5 text-[10px] font-bold text-[var(--nata-gold-text)]">
                            {formatIdr(game.min_price_idr)}
                          </span>
                        ) : null}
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
                        ? "Show More Games & PPOB"
                        : "Tampilkan Lebih Banyak"}
                  </button>
                </div>
              </>
            )}
          </section>

          {/* 4. EXPLORE: ARTIKEL (FULL PAGE), TOURNAMENT (FULL PAGE), LIVESCORE & KOMUNITAS */}
          <section id="explore" className="nata-band space-y-10">
            <div>
              <h2 className="nata-display text-xl font-bold text-white">Explore</h2>
              <p className="mt-1 text-xs text-[var(--nata-muted)]">
                {lang === "en"
                  ? "Read full guides, join community tournaments, follow livescores, and connect."
                  : "Baca panduan lengkap, ikuti turnamen komunitas, pantau livescore, dan gabung komunitas."}
              </p>
            </div>

            {/* 4A. ARTIKEL: navigasi penuh ke /artikel & /artikel/$slug (TANPA POP-UP) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                  <Flame className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
                  <span>{lang === "en" ? "Articles" : "Artikel"}</span>
                </h3>
                <div className="flex items-center gap-2">
                  <a
                    href={resolveNataHref("/artikel")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
                  >
                    <span>{lang === "en" ? "View All" : "Lihat Semua"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(articleTrackRef, -310)}
                    aria-label="Artikel sebelumnya"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(articleTrackRef, 310)}
                    aria-label="Artikel berikutnya"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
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
                      className="nata-carousel-slide nata-card-interactive group flex min-h-[178px] w-[280px] flex-col justify-between overflow-hidden p-5 sm:w-[310px]"
                      style={
                        art.cover_url
                          ? {
                              background: `linear-gradient(180deg, rgba(8,9,10,0.35) 0%, rgba(8,9,10,0.95) 85%), url(${art.cover_url}) center/cover`,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--nata-accent)]">
                          <span>{art.category}</span>
                          <span className="text-[var(--nata-subtle)]">/</span>
                          <span className="text-[var(--nata-muted)]">{art.game_name}</span>
                        </span>
                        <NataBrandEmblem size={18} />
                      </div>
                      <div className="mt-5">
                        <p className="nata-display line-clamp-2 text-[15px] font-bold leading-snug text-white group-hover:text-[var(--nata-gold-text)]">
                          {art.title}
                        </p>
                        <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--nata-subtle)]">
                          <span>{formatRelativeDateId(art.published_at)}</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--nata-muted)] group-hover:text-white">
                            Baca
                            <ArrowRight className="h-3 w-3" />
                          </span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* 4B. TOURNAMENT: navigasi penuh ke /turnamen/$slug (TANPA POP-UP) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                  <Award className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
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
                <div className="mt-3.5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {tournaments.map((trn) => {
                    const isFull = trn.registered_teams >= trn.max_teams || trn.status !== "open";
                    return (
                      <div
                        key={trn.id}
                        className="nata-card flex flex-col justify-between overflow-hidden"
                      >
                        <div>
                          <div className="flex items-center gap-3 border-b border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-4 py-3.5">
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
                              <p className="truncate text-xs font-bold text-white">
                                {trn.title}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-2 p-4 text-xs text-[var(--nata-muted)]">
                            <p className="flex items-center gap-2">
                              <Gift className="h-3.5 w-3.5 shrink-0 text-[var(--nata-gold-text)]" />
                              <span className="truncate font-semibold text-white">
                                {trn.prize_pool || "Hadiah Diamond"}
                              </span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Users className="h-3.5 w-3.5 shrink-0" />
                              <span className="nata-num">
                                {trn.registered_teams} / {trn.max_teams} Tim
                              </span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Calendar className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{trn.schedule_label || "Segera hadir"}</span>
                            </p>
                          </div>
                        </div>

                        <div className="px-4 pb-4">
                          <a
                            href={resolveNataHref(`/turnamen/${trn.slug}`)}
                            className={`flex w-full items-center justify-center rounded-full border py-2 text-xs font-bold transition-colors ${
                              isFull
                                ? "border-[var(--nata-border)] text-[var(--nata-muted)] hover:border-white/25 hover:text-white"
                                : "border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] text-white hover:border-white hover:bg-[#ededef] hover:text-[#08090a]"
                            }`}
                          >
                            {isFull
                              ? "Lihat Detail"
                              : lang === "en"
                                ? "Register Team"
                                : "Daftar"}
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4C. LIVESCORE */}
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                <TrendingUp className="h-3.5 w-3.5 text-[var(--nata-gold-text)]" />
                <span>Livescore</span>
              </h3>

              {livescores.length === 0 ? (
                <div className="nata-card mt-3.5 p-5 text-xs text-[var(--nata-muted)]">
                  Belum ada jadwal pertandingan aktif hari ini.
                </div>
              ) : (
                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {livescores.map((m) => (
                    <div key={m.id} className="nata-card p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium text-[var(--nata-muted)]">
                          {m.league_name} · {m.game_name}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            m.status === "live"
                              ? "bg-[var(--nata-accent)] text-white"
                              : m.status === "finished"
                                ? "border border-[var(--nata-border)] text-emerald-300"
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

                      <div className="mt-3.5 flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-white">{m.team_a}</span>
                        <span className="nata-mono shrink-0 rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-bg)] px-3 py-1 text-xs font-extrabold text-[var(--nata-gold-text)]">
                          {m.score_a} - {m.score_b}
                        </span>
                        <span className="truncate text-right text-sm font-bold text-white">
                          {m.team_b}
                        </span>
                      </div>

                      <p className="mt-2.5 text-[11px] text-[var(--nata-subtle)]">
                        {m.match_time_label}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4D. KOMUNITAS */}
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                <Users className="h-3.5 w-3.5 text-[var(--nata-muted)]" />
                <span>{lang === "en" ? "Community" : "Komunitas"}</span>
              </h3>

              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="nata-card flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-emerald-400">
                      <MessageCircle className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">Komunitas WhatsApp</p>
                      <p className="truncate text-xs text-[var(--nata-muted)]">
                        Info mabar, voucher & CS resmi
                      </p>
                    </div>
                  </div>
                  {communityWa ? (
                    <a
                      href={communityWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Gabung
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={openMemberModal}
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Daftar
                    </button>
                  )}
                </div>

                <div className="nata-card flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-accent)]">
                      <Instagram className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">Instagram & Giveaway</p>
                      <p className="truncate text-xs text-[var(--nata-muted)]">
                        Update Flash Sale & kode promo
                      </p>
                    </div>
                  </div>
                  {communityIg ? (
                    <a
                      href={communityIg}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Ikuti
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <a
                      href="#promo"
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Lihat Promo
                    </a>
                  )}
                </div>

                {communityDc ? (
                  <div className="nata-card flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-[var(--nata-gold-text)]">
                        <Users className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white">Discord Mabar & Scrim</p>
                        <p className="truncate text-xs text-[var(--nata-muted)]">
                          Cari party rank & info bracket turnamen
                        </p>
                      </div>
                    </div>
                    <a
                      href={communityDc}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Masuk
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : null}

                {communityTt ? (
                  <div className="nata-card flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] text-white">
                        <Play className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white">TikTok Highlight</p>
                        <p className="truncate text-xs text-[var(--nata-muted)]">
                          Tips rank & klip turnamen komunitas
                        </p>
                      </div>
                    </div>
                    <a
                      href={communityTt}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
                    >
                      Tonton
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          {/* 5. PRODUK DIGITAL: ICON SLIDE-OUT MARQUEE + TOMBOL JEDA (WCAG 2.2.2) */}
          <section className="nata-band">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="nata-display text-base font-bold text-white">
                  {lang === "en" ? "Digital Products" : "Produk Digital"}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                  Klik layanan mana saja untuk top-up langsung via QRIS otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarqueePaused((v) => !v)}
                className="nata-btn-secondary !min-h-[34px] !px-3.5 !text-xs shrink-0"
              >
                {marqueePaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span>{marqueePaused ? "Putar" : "Jeda"}</span>
              </button>
            </div>

            <div className="nata-marquee-viewport mt-4">
              <div
                className="nata-marquee-track"
                data-paused={marqueePaused ? "true" : undefined}
              >
                {NATA_DIGITAL_STRIP_ITEMS.map((item) => (
                  <a
                    key={item.id}
                    href={resolveNataHref(`/topup/${item.slug}`)}
                    className="nata-card-interactive flex w-[212px] shrink-0 items-center gap-3 p-3"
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
                      <p className="truncate text-xs font-bold text-white">{item.label}</p>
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
                    className="nata-card-interactive flex w-[212px] shrink-0 items-center gap-3 p-3"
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
                      <p className="truncate text-xs font-bold text-white">{item.label}</p>
                      <p className="truncate text-[11px] text-[var(--nata-muted)]">{item.sub}</p>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* ================= KOLOM STICKY KANAN (4 COL) ================= */}
        <aside className="space-y-5 lg:sticky lg:top-[80px] lg:col-span-4">
          {/* 1. KARTU TEASER MEMBER KANAN ATAS (Obsidian Precision hairline, tanpa gradien AI slop) */}
          {teaserVisible ? (
            <div className="nata-card relative p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setTeaserVisible(false)}
                aria-label="Tutup kartu informasi member"
                className="absolute right-3 top-3 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--nata-muted)] hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>

              <p className="pr-7 text-xs font-medium leading-relaxed text-[var(--nata-text)]">
                {member
                  ? `Halo ${member.displayName}! Anda memiliki ${member.points.toLocaleString("id-ID")} Nata Poin siap dipantau.`
                  : lang === "en"
                    ? activeTeaser.textEn
                    : activeTeaser.textId}
              </p>

              <div className="mt-4 flex items-center justify-between gap-2">
                {activeTeaser.action === "member" || member ? (
                  <button
                    type="button"
                    onClick={openMemberModal}
                    className="nata-btn-white !min-h-[34px] !px-5 !text-xs"
                  >
                    {member ? "Lihat Profil" : lang === "en" ? activeTeaser.ctaEn : activeTeaser.ctaId}
                  </button>
                ) : (
                  <a
                    href="#promo"
                    className="nata-btn-white !min-h-[34px] !px-5 !text-xs"
                  >
                    {lang === "en" ? activeTeaser.ctaEn : activeTeaser.ctaId}
                  </a>
                )}

                <span className="nata-mono rounded-full border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-2.5 py-1 text-[10px] font-bold tracking-wider text-[var(--nata-gold-text)]">
                  {activeTeaser.badge}
                </span>
              </div>

              {/* Indikator garis putih-putih berpindah otomatis */}
              <div className="mt-3 flex items-center justify-center gap-1.5 px-14">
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

          {/* 2. WIDGET TOP UP KILAT STICKY (Obsidian Precision + Crimson Top Accent Rule) */}
          <div className="nata-card overflow-hidden">
            <div className="nata-kilat-header">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-[var(--nata-accent)]" />
                  <span className="nata-display text-sm font-extrabold tracking-wide text-white">
                    TOP UP KILAT
                  </span>
                </div>
                <a
                  href="#topup"
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
                >
                  <span>{lang === "en" ? "All Games" : "Semua Game"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </a>
              </div>
              <p className="mt-1 text-xs text-[var(--nata-muted)]">
                {lang === "en"
                  ? "No login needed. Pick a game and nominal directly."
                  : "Tanpa login. Pilih game dan nominal langsung di sini."}
              </p>

              {/* Game Switcher dengan efek berpindah & bingkai putih */}
              {quickTopupGames.length > 0 ? (
                <div
                  className="mt-3.5 flex items-center gap-2 overflow-x-auto pb-1 pt-1"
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
                <span className="text-xs font-bold text-white">
                  {lang === "en" ? "Select Nominal" : "Pilih Nominal"}
                </span>
                {kilatSubGroups.length > 1 ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setKilatSubGroup("all")}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        kilatSubGroup === "all"
                          ? "border-[#ededef] bg-[#ededef] text-[#08090a]"
                          : "border-[var(--nata-border)] text-[var(--nata-muted)] hover:text-white"
                      }`}
                    >
                      Semua
                    </button>
                    {kilatSubGroups.slice(0, 2).map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setKilatSubGroup(grp)}
                        className={`max-w-[96px] truncate rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          kilatSubGroup === grp
                            ? "border-[#ededef] bg-[#ededef] text-[#08090a]"
                            : "border-[var(--nata-border)] text-[var(--nata-muted)] hover:text-white"
                        }`}
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                ) : activeKilatGame ? (
                  <span className="text-[11px] font-medium text-[var(--nata-muted)]">
                    {activeKilatGame.name}
                  </span>
                ) : null}
              </div>

              {isLoading ? (
                <div className="mt-3 space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-12 animate-pulse rounded-xl bg-[var(--nata-surface-2)]" />
                  ))}
                </div>
              ) : !activeKilatGame || kilatVisibleSkus.length === 0 ? (
                <div className="mt-3 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-4 text-center text-xs text-[var(--nata-muted)]">
                  {activeKilatGame ? (
                    <>
                      <p>Nominal {activeKilatGame.name} sedang disinkronkan.</p>
                      <a
                        href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                        className="mt-2 inline-flex font-bold text-white hover:underline"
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
                          className="group flex items-center justify-between gap-2.5 px-3.5 py-3 transition-colors hover:bg-[var(--nata-surface-2)]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] p-1">
                              <NataItemCurrencyIcon
                                gameSlug={activeKilatGame.slug}
                                skuName={sku.display_name}
                                alt={sku.display_name}
                                size={22}
                              />
                            </span>
                            <span className="truncate text-xs font-semibold text-[var(--nata-text)] group-hover:text-white">
                              {sku.display_name}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className="nata-num text-xs font-bold text-[var(--nata-gold-text)]">
                              {formatIdr(sku.selling_price_idr)}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-[var(--nata-subtle)] group-hover:text-white" />
                          </div>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}

              {activeKilatGame ? (
                <div className="mt-3.5 flex items-center justify-between border-t border-[var(--nata-border)] pt-3">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--nata-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--nata-emerald)]" />
                    QRIS 0% Admin
                  </span>
                  <a
                    href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                    className="inline-flex items-center gap-0.5 text-xs font-bold text-white hover:text-[var(--nata-gold-text)]"
                  >
                    <span>{lang === "en" ? "All Nominals" : "Semua Nominal"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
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
