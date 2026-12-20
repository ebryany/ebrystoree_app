import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Flame,
  Gift,
  Instagram,
  Loader2,
  MessageCircle,
  Pause,
  Play,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
  Zap,
} from "@/components/icons/lucide-compat";
import {
  getNataStorefrontHome,
  registerNataTournamentTeam,
} from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  normalizeWhatsappNumber,
  resolveNataHref,
  type NataArticleItem,
  type NataBannerItem,
  type NataGameItem,
  type NataPromoDealItem,
  type NataTournamentItem,
} from "@/lib/natagamestore/types";
import { safeExternalHref } from "@/lib/utils";
import {
  NATA_DIGITAL_STRIP_ITEMS,
  NataBrandEmblem,
  NataGameAppIcon,
} from "./nata-game-artwork";
import { NataNativeDialog, NataShell, useNataShell } from "./nata-shell";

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
    textId: "Cek promo spesial Nata Gaming Fest dengan QRIS 0% biaya admin hari ini!",
    textEn: "Explore Nata Gaming Fest deals with zero-fee QRIS today!",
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
  const queryClient = useQueryClient();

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

  // 6. Explore Artikel, Turnamen & Marquee state
  const articleTrackRef = useRef<HTMLDivElement | null>(null);
  const [readingArticle, setReadingArticle] = useState<NataArticleItem | null>(null);
  const [registerTarget, setRegisterTarget] = useState<NataTournamentItem | null>(null);
  const [marqueePaused, setMarqueePaused] = useState(false);

  // Form daftar turnamen
  const [teamName, setTeamName] = useState("");
  const [captainName, setCaptainName] = useState("");
  const [captainWa, setCaptainWa] = useState("");
  const [captainGameId, setCaptainGameId] = useState("");
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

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

  // Daftar banner hero (pastikan minimal 3 kartu editorial saat DB hanya punya 1)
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

  // Auto-slide Hero Banner (menghormati prefers-reduced-motion & tombol Jeda)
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

  // Auto-advance bar putih-putih pada kartu teaser member kanan atas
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

  // Promo Fest filter logic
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

  // Filter grid TOP UP GAME & PPOB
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

  const handleTournamentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registerTarget) return;
    setRegBusy(true);
    setRegError(null);
    setRegSuccess(null);
    try {
      const res = await registerNataTournamentTeam({
        data: {
          tournamentId: registerTarget.id,
          teamName: teamName.trim(),
          captainName: captainName.trim(),
          whatsapp: captainWa.trim(),
          captainGameId: captainGameId.trim(),
        },
      });
      if (!res.ok) {
        setRegError(res.error);
        return;
      }
      setRegSuccess(
        `Tim "${teamName.trim()}" berhasil terdaftar! Slot terisi: ${res.registeredTeams}/${res.maxTeams} Tim.`,
      );
      setTeamName("");
      setCaptainName("");
      setCaptainWa("");
      setCaptainGameId("");
      void queryClient.invalidateQueries({ queryKey: ["nata-home"] });
    } catch {
      setRegError("Gangguan koneksi saat mengirim pendaftaran.");
    } finally {
      setRegBusy(false);
    }
  };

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
    <div className="mx-auto max-w-[1260px] px-4 py-5 sm:px-6">
      {/* Peringatan Layanan (hanya bila nonaktif/deposit menipis) */}
      {data && (!data.serviceActive || data.depositBlocked) ? (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <Clock className="h-4 w-4 shrink-0 text-[var(--nata-gold-text)]" />
          <span>
            {!data.serviceActive
              ? "Layanan pemrosesan otomatis sedang dijeda sementara oleh admin."
              : "Saldo server sedang dalam pengisian ulang rutin. Transaksi baru akan segera dibuka kembali."}
          </span>
        </div>
      ) : null}

      {/* Layout Asimetris 2 Kolom ala DuniaGames (Kiri 8 col Stream + Kanan 4 col Sticky) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* ================= KOLOM UTAMA KIRI (8 COL) ================= */}
        <div className="min-w-0 space-y-8 lg:col-span-8">
          {/* 1. HERO BANNER CAROUSEL */}
          <section aria-label="Promo unggulan">
            {isLoading ? (
              <div className="h-48 animate-pulse rounded-2xl bg-[var(--nata-surface)] sm:h-56" />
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
                    const safeAccent =
                      b.accent_hex && !b.accent_hex.toLowerCase().startsWith("#38b")
                        ? b.accent_hex
                        : idx % 2 === 0
                          ? "#E11D48"
                          : "#F59E0B";
                    const href = resolveNataHref(b.target_url || "/topup/mlbb");
                    return (
                      <a
                        key={b.id}
                        href={href}
                        className="nata-carousel-slide group relative flex min-h-[188px] w-[88%] flex-col justify-between overflow-hidden rounded-2xl border border-[var(--nata-border-strong)] p-5 sm:min-h-[214px] sm:w-[78%] sm:p-6"
                        style={{
                          background: b.image_url
                            ? `linear-gradient(95deg, rgba(20,21,29,0.92) 0%, rgba(20,21,29,0.62) 55%, rgba(20,21,29,0.28) 100%), url(${b.image_url}) center/cover`
                            : `linear-gradient(115deg, #1B1822 0%, #241920 55%, ${safeAccent}38 100%)`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <NataBrandEmblem size={24} />
                            {b.badge ? (
                              <span
                                className="rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white"
                                style={{ backgroundColor: safeAccent }}
                              >
                                {b.badge}
                              </span>
                            ) : null}
                          </div>
                          <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 text-[10px] font-bold text-[var(--nata-gold-text)]">
                            QRIS 0% Admin
                          </span>
                        </div>

                        <div className="mt-4 max-w-md">
                          {idx === 0 ? (
                            <h1 className="nata-display text-lg font-extrabold leading-tight text-white sm:text-2xl">
                              {b.title}
                            </h1>
                          ) : (
                            <p className="nata-display text-lg font-extrabold leading-tight text-white sm:text-2xl">
                              {b.title}
                            </p>
                          )}
                          {b.subtitle ? (
                            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#D4D8E8] sm:text-sm">
                              {b.subtitle}
                            </p>
                          ) : null}
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nata-accent)] px-4 py-1.5 text-xs font-bold text-white transition-colors group-hover:bg-[var(--nata-accent-hover)]">
                            {b.cta_label || "Top Up Sekarang"}
                            <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-[11px] font-medium text-[#A1A8BD]">
                            Otomatis 24 Jam
                          </span>
                        </div>
                      </a>
                    );
                  })}
                </div>

                {/* Indikator Slide Horizontal + Tombol Jeda (WCAG 2.2.2) + Semua Promo > */}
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
                      className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                    >
                      {heroPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                    </button>
                  </div>

                  <a
                    href="#promo"
                    className="inline-flex items-center gap-1 text-xs font-bold text-white hover:text-[var(--nata-gold-text)]"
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

          {/* 2. PROMO SHOWCASE: NATA GAMING FEST (Bebas Gradien Biru-Ungu!) */}
          <section
            id="promo"
            className="relative overflow-hidden rounded-2xl border border-[#462630] bg-[#1E171D] p-4 sm:p-5"
            style={{
              backgroundImage:
                "repeating-linear-gradient(135deg, rgba(225,29,72,0.05) 0px, rgba(225,29,72,0.05) 14px, transparent 14px, transparent 28px)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-5 w-5 text-[var(--nata-gold-text)]" />
                <h2 className="nata-display text-lg font-extrabold text-white">
                  Nata Gaming Fest
                </h2>
              </div>

              <div className="flex items-center gap-4 text-xs font-bold" role="tablist" aria-label="Status promo">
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
                      ? "border-b-2 border-[var(--nata-gold-text)] text-white"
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
                      ? "border-b-2 border-[var(--nata-gold-text)] text-white"
                      : "text-[var(--nata-muted)] hover:text-white"
                  }`}
                >
                  {lang === "en" ? "Upcoming" : "Akan Datang"}
                </button>
              </div>
            </div>

            {/* Filter Game pada Promo Fest */}
            <div className="nata-tablist mt-3.5" role="group" aria-label="Filter game promo">
              <button
                type="button"
                aria-selected={promoGameFilter === "all"}
                onClick={() => setPromoGameFilter("all")}
                className="nata-tab-btn !min-h-[34px] !py-1 !text-xs"
              >
                {lang === "en" ? "All" : "Semua"}
              </button>
              {promoGameFilterOptions.map(([slug, name]) => (
                <button
                  key={slug}
                  type="button"
                  aria-selected={promoGameFilter === slug}
                  onClick={() => setPromoGameFilter(slug)}
                  className="nata-tab-btn !min-h-[34px] !py-1 !text-xs"
                >
                  {name}
                </button>
              ))}
            </div>

            {/* Slider Kartu Promo Fest */}
            <div className="relative mt-4">
              {filteredPromoDeals.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#181922] p-6 text-center text-xs text-[var(--nata-muted)]">
                  {promoTab === "upcoming"
                    ? "Belum ada jadwal Flash Sale berikutnya. Pantau terus atau cek promo yang sedang berlangsung!"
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
                          className="nata-carousel-slide flex w-[205px] flex-col justify-between overflow-hidden rounded-xl border border-[var(--nata-border-strong)] bg-[#1A1C28] transition-colors hover:border-[var(--nata-gold)]"
                        >
                          <div className="p-3.5">
                            <p className="truncate text-[11px] font-semibold text-[var(--nata-muted)]">
                              {deal.game_name}
                            </p>
                            <p className="mt-1 line-clamp-2 min-h-[36px] text-xs font-bold leading-snug text-white">
                              {deal.title}
                            </p>

                            <div className="mt-2.5 flex items-center gap-1.5">
                              <span className="nata-num text-base font-extrabold text-[var(--nata-gold-text)]">
                                {formatIdr(deal.promo_price_idr)}
                              </span>
                              {deal.discount_pct > 0 ? (
                                <span className="rounded bg-[var(--nata-gold)] px-1.5 py-0.5 text-[10px] font-extrabold text-[#14151D]">
                                  {deal.discount_pct}%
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

                            <div className="mt-3 space-y-1 border-t border-[var(--nata-border)] pt-2.5 text-[11px] text-[#D4D8E8]">
                              <p className="flex items-center gap-1">
                                <Check className="h-3 w-3 text-[var(--nata-emerald)]" />
                                <span>Bonus {deal.points_bonus} Nata Poin</span>
                              </p>
                              <p className="flex items-center gap-1">
                                <Check className="h-3 w-3 text-[var(--nata-emerald)]" />
                                <span>QRIS 0% Admin</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 bg-[var(--nata-accent)] px-3 py-1.5 text-[11px] font-bold text-white">
                            <Zap className="h-3 w-3 text-[var(--nata-gold-text)]" />
                            <span>
                              {remaining !== null
                                ? `Tersisa ${remaining}`
                                : deal.quota_used > 0
                                  ? `Terjual > ${deal.quota_used}`
                                  : "Tersedia 24 Jam"}
                            </span>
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
                      className="absolute right-1 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-[#14151D]/90 text-white shadow-lg hover:bg-[var(--nata-accent)] sm:inline-flex"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </section>

          {/* 3. TOP UP GAME & PPOB (Grid App-Icon 8 Kolom Desktop / 4 Kolom Mobile) */}
          <section id="topup">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="nata-display text-base font-extrabold uppercase tracking-wide text-white">
                {lang === "en" ? "TOP UP GAMES & PPOB" : "TOP UP GAME & PPOB"}
              </h2>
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

            {/* Tab Kategori Single-Row Scrollable */}
            <div className="nata-tablist mt-3" role="tablist" aria-label="Kategori top up">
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

            {/* Grid App-Icon Tile */}
            {isLoading ? (
              <div className="mt-5 grid grid-cols-4 gap-3 sm:grid-cols-6 xl:grid-cols-8">
                {Array.from({ length: 16 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <div className="aspect-square animate-pulse rounded-2xl bg-[var(--nata-surface)]" />
                    <div className="mx-auto h-3 w-12 animate-pulse rounded bg-[var(--nata-surface)]" />
                  </div>
                ))}
              </div>
            ) : visibleCatalogGames.length === 0 ? (
              <div className="nata-card mt-5 p-8 text-center">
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
                <div className="mt-5 grid grid-cols-4 gap-x-3 gap-y-5 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-8">
                  {visibleCatalogGames.map((game) => {
                    const hasPromo = gameSlugsWithPromo.has(game.slug) || game.is_popular;
                    return (
                      <a
                        key={game.id}
                        href={resolveNataHref(`/topup/${game.slug}`)}
                        className="group flex flex-col items-center text-center"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] shadow-sm transition-transform duration-150 group-hover:-translate-y-1 group-hover:border-[var(--nata-accent)]">
                          {hasPromo ? (
                            <span className="absolute inset-x-0 top-0 z-10 bg-[var(--nata-gold)] py-0.5 text-center text-[9px] font-extrabold uppercase tracking-wide text-[#14151D]">
                              Ada Promo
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
                        <span className="mt-2 line-clamp-2 text-[11px] font-semibold leading-tight text-[#E2E8F0] group-hover:text-white">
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

                {/* Tombol Tampilkan Lebih Banyak (mirip Screenshot #3) */}
                <div className="mt-6 text-center">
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
                    className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-white/75 px-7 py-2 text-xs font-bold text-white transition-colors hover:border-[var(--nata-accent)] hover:bg-[var(--nata-accent)]"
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

          {/* 4. EXPLORE SECTION: ARTIKEL, TOURNAMENT, LIVESCORE & KOMUNITAS */}
          <section id="explore" className="space-y-8 border-t border-[var(--nata-border)] pt-7">
            <div>
              <h2 className="nata-display text-lg font-extrabold uppercase tracking-wide text-white">
                EXPLORE
              </h2>
              <p className="mt-1 text-xs text-[var(--nata-muted)]">
                {lang === "en"
                  ? "Read guides, join community tournaments, track esports livescores, and connect!"
                  : "Baca panduan terbaru, ikuti turnamen komunitas, pantau livescore, dan gabung komunitas!"}
              </p>
            </div>

            {/* 4A. ARTIKEL */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-white">
                  <Flame className="h-4 w-4 text-[var(--nata-gold-text)]" />
                  <span>{lang === "en" ? "ARTICLES" : "ARTIKEL"}</span>
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(articleTrackRef, -310)}
                    aria-label="Artikel sebelumnya"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(articleTrackRef, 310)}
                    aria-label="Artikel berikutnya"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] text-[var(--nata-muted)] hover:text-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {articles.length === 0 ? (
                <div className="nata-card mt-3 p-5 text-xs text-[var(--nata-muted)]">
                  Belum ada artikel panduan diterbitkan.
                </div>
              ) : (
                <div ref={articleTrackRef} className="nata-carousel-track mt-3.5 pb-1">
                  {articles.map((art, i) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => setReadingArticle(art)}
                      className="nata-carousel-slide group relative flex min-h-[178px] w-[280px] flex-col justify-between overflow-hidden rounded-2xl border border-[var(--nata-border)] p-4 text-left transition-colors hover:border-[var(--nata-accent)] sm:w-[315px]"
                      style={{
                        background: art.cover_url
                          ? `linear-gradient(180deg, rgba(20,21,29,0.28) 0%, rgba(20,21,29,0.94) 85%), url(${art.cover_url}) center/cover`
                          : i % 2 === 0
                            ? "linear-gradient(135deg, #27171E 0%, #171822 100%)"
                            : "linear-gradient(135deg, #261F15 0%, #171822 100%)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md bg-black/45 px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--nata-gold-text)]">
                          {art.category}
                        </span>
                        <NataBrandEmblem size={20} />
                      </div>
                      <div className="mt-6">
                        <p className="line-clamp-2 text-sm font-bold leading-snug text-white group-hover:text-[var(--nata-gold-text)]">
                          {art.title}
                        </p>
                        <p className="mt-2 text-[11px] text-[var(--nata-muted)]">
                          {art.game_name} · {formatRelativeDateId(art.published_at)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 4B. TOURNAMENT */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-white">
                  <Award className="h-4 w-4 text-[var(--nata-gold-text)]" />
                  <span>TOURNAMENT</span>
                </h3>
                <span className="text-xs font-medium text-[var(--nata-muted)]">
                  {tournaments.length} Turnamen Aktif
                </span>
              </div>

              {tournaments.length === 0 ? (
                <div className="nata-card mt-3 p-5 text-xs text-[var(--nata-muted)]">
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
                          <div
                            className="flex items-center justify-between gap-2 border-b border-[var(--nata-border)] px-4 py-3.5"
                            style={{
                              background: trn.cover_url
                                ? `linear-gradient(180deg, rgba(20,21,29,0.5) 0%, rgba(20,21,29,0.92) 100%), url(${trn.cover_url}) center/cover`
                                : "linear-gradient(125deg, #2A161D 0%, #1B1D29 100%)",
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-white/15">
                                <NataGameAppIcon
                                  slug={trn.game_slug}
                                  name={trn.game_name}
                                  category="game"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-[11px] font-semibold text-[#D4D8E8]">
                                  {trn.game_name}
                                </p>
                                <p className="truncate text-xs font-extrabold text-white">
                                  {trn.title}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2 p-4 text-xs text-[var(--nata-muted)]">
                            <p className="flex items-center gap-2">
                              <Gift className="h-3.5 w-3.5 shrink-0 text-[var(--nata-gold-text)]" />
                              <span className="truncate text-white font-semibold">
                                {trn.prize_pool || "Hadiah Diamond"}
                              </span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Users className="h-3.5 w-3.5 shrink-0 text-[var(--nata-muted)]" />
                              <span className="nata-num">
                                {trn.registered_teams} / {trn.max_teams} Tim
                              </span>
                            </p>
                            <p className="flex items-center gap-2">
                              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--nata-muted)]" />
                              <span className="truncate">{trn.schedule_label || "Segera hadir"}</span>
                            </p>
                          </div>
                        </div>

                        <div className="px-4 pb-4">
                          <button
                            type="button"
                            disabled={isFull}
                            onClick={() => {
                              setRegisterTarget(trn);
                              setRegError(null);
                              setRegSuccess(null);
                            }}
                            className={`w-full rounded-full border py-2 text-xs font-bold transition-colors ${
                              isFull
                                ? "cursor-not-allowed border-[var(--nata-border)] text-[var(--nata-subtle)]"
                                : "border-white/75 text-white hover:border-[var(--nata-accent)] hover:bg-[var(--nata-accent)]"
                            }`}
                          >
                            {isFull
                              ? trn.status === "ongoing"
                                ? "Sedang Berlangsung"
                                : "Slot Penuh"
                              : lang === "en"
                                ? "Register Team"
                                : "Daftar"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4C. LIVESCORE */}
            <div>
              <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-white">
                <TrendingUp className="h-4 w-4 text-[var(--nata-gold-text)]" />
                <span>LIVESCORE</span>
              </h3>

              {livescores.length === 0 ? (
                <div className="nata-card mt-3 p-5 text-xs text-[var(--nata-muted)]">
                  Belum ada jadwal pertandingan aktif hari ini.
                </div>
              ) : (
                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {livescores.map((m) => (
                    <div key={m.id} className="nata-card p-4">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-bold text-[var(--nata-muted)]">
                          {m.league_name} · {m.game_name}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            m.status === "live"
                              ? "bg-[var(--nata-accent)] text-white"
                              : m.status === "finished"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-200"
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
                        <span className="truncate text-sm font-bold text-white">{m.team_a}</span>
                        <span className="nata-mono shrink-0 rounded-lg border border-[var(--nata-border-strong)] bg-[var(--nata-bg)] px-3 py-1 text-sm font-extrabold text-[var(--nata-gold-text)]">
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
              <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-white">
                <Users className="h-4 w-4 text-[var(--nata-gold-text)]" />
                <span>{lang === "en" ? "COMMUNITY" : "KOMUNITAS"}</span>
              </h3>

              <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="nata-card flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                      <MessageCircle className="h-5 w-5" />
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
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
                    >
                      Gabung
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={openMemberModal}
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
                    >
                      Daftar
                    </button>
                  )}
                </div>

                <div className="nata-card flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
                      <Instagram className="h-5 w-5" />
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
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
                    >
                      Ikuti
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <a
                      href="#promo"
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
                    >
                      Lihat Promo
                    </a>
                  )}
                </div>

                {communityDc ? (
                  <div className="nata-card flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-[var(--nata-gold-text)]">
                        <Users className="h-5 w-5" />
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
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
                    >
                      Masuk
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : null}

                {communityTt ? (
                  <div className="nata-card flex items-center justify-between gap-3 p-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
                        <Play className="h-5 w-5" />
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
                      className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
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
          <section className="border-t border-[var(--nata-border)] pt-7">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="nata-display text-sm font-extrabold uppercase tracking-wide text-white">
                  {lang === "en" ? "DIGITAL PRODUCTS" : "PRODUK DIGITAL"}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                  Klik layanan mana saja untuk top-up langsung via QRIS otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarqueePaused((v) => !v)}
                className="nata-btn-secondary !min-h-[34px] !px-3 !text-xs shrink-0"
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
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border-strong)]">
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

                {/* Duplikasi visual murni untuk animasi slide-out tanpa putus (disembunyikan dari screen reader & keyboard) */}
                {NATA_DIGITAL_STRIP_ITEMS.map((item) => (
                  <a
                    key={`${item.id}-dup`}
                    href={resolveNataHref(`/topup/${item.slug}`)}
                    aria-hidden="true"
                    tabIndex={-1}
                    className="nata-card-interactive flex w-[212px] shrink-0 items-center gap-3 p-3"
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border-strong)]">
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
        <aside className="space-y-5 lg:sticky lg:top-[76px] lg:col-span-4">
          {/* 1. KARTU TEASER MEMBER / MASUK KANAN ATAS (Crimson-Charcoal, Bebas Gradien Biru) */}
          {teaserVisible ? (
            <div
              className="relative overflow-hidden rounded-2xl border border-[#4A2530] p-4"
              style={{
                background:
                  "linear-gradient(125deg, #251920 0%, #1C1A24 65%, #2D1F18 100%)",
              }}
            >
              <button
                type="button"
                onClick={() => setTeaserVisible(false)}
                aria-label="Tutup kartu informasi member"
                className="absolute right-3 top-3 inline-flex h-6 w-6 items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>

              <p className="pr-7 text-xs font-semibold leading-relaxed text-white">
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
                    className="inline-flex min-h-[34px] items-center justify-center rounded-full bg-white px-5 py-1.5 text-xs font-extrabold text-[#14151D] hover:bg-slate-100"
                  >
                    {member ? "Lihat Profil" : lang === "en" ? activeTeaser.ctaEn : activeTeaser.ctaId}
                  </button>
                ) : (
                  <a
                    href="#promo"
                    className="inline-flex min-h-[34px] items-center justify-center rounded-full bg-white px-5 py-1.5 text-xs font-extrabold text-[#14151D] hover:bg-slate-100"
                  >
                    {lang === "en" ? activeTeaser.ctaEn : activeTeaser.ctaId}
                  </a>
                )}

                <span className="rounded-lg border border-amber-500/35 bg-amber-500/15 px-2.5 py-1 text-[10px] font-extrabold tracking-wider text-[var(--nata-gold-text)]">
                  {activeTeaser.badge}
                </span>
              </div>

              {/* Indikator garis putih-putih berpindah otomatis */}
              <div className="mt-2.5 flex items-center justify-center gap-1.5 px-14">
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

          {/* 2. WIDGET TOP UP KILAT STICKY (Crimson Header + Game Switcher + Nominal Langsung) */}
          <div className="nata-card overflow-hidden shadow-lg">
            {/* Header Crimson */}
            <div className="nata-kilat-header">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="nata-display text-sm font-extrabold tracking-wide text-white">
                    TOP UP KILAT
                  </span>
                  <Zap className="h-4 w-4 text-[var(--nata-gold-text)]" />
                </div>
                <a
                  href="#topup"
                  className="inline-flex items-center gap-0.5 text-xs font-bold text-white/95 hover:underline"
                >
                  <span>{lang === "en" ? "All Games" : "Semua Game"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </a>
              </div>
              <p className="mt-0.5 text-xs text-rose-100">
                {lang === "en"
                  ? "No login required, pick nominal right here!"
                  : "Gak perlu ribet, top up langsung di sini!"}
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

            {/* Body Nominal Langsung */}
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
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        kilatSubGroup === "all"
                          ? "border-white bg-white/10 text-white"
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
                        className={`max-w-[96px] truncate rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          kilatSubGroup === grp
                            ? "border-white bg-white/10 text-white"
                            : "border-[var(--nata-border)] text-[var(--nata-muted)] hover:text-white"
                        }`}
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
                        className="mt-2 inline-flex font-bold text-[var(--nata-gold-text)] hover:underline"
                      >
                        Buka halaman {activeKilatGame.name}
                      </a>
                    </>
                  ) : (
                    "Katalog produk sedang dimuat."
                  )}
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {kilatVisibleSkus.map((sku) => {
                    const href = resolveNataHref(
                      `/topup/${activeKilatGame.slug}?sku=${encodeURIComponent(sku.buyer_sku_code)}`,
                    );
                    return (
                      <a
                        key={sku.buyer_sku_code}
                        href={href}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-2.5 transition-colors hover:border-[var(--nata-accent)] hover:bg-[var(--nata-surface-3)]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-7 w-7 shrink-0 overflow-hidden rounded-lg border border-white/10">
                            <NataGameAppIcon
                              slug={activeKilatGame.slug}
                              name={activeKilatGame.name}
                              category={activeKilatGame.category}
                              coverUrl={activeKilatGame.cover_url}
                              accentHex={activeKilatGame.accent_hex}
                            />
                          </div>
                          <span className="truncate text-xs font-bold text-white">
                            {sku.display_name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className="nata-num text-xs font-extrabold text-[var(--nata-gold-text)]">
                            {formatIdr(sku.selling_price_idr)}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--nata-muted)]" />
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}

              {activeKilatGame ? (
                <div className="mt-3.5 flex items-center justify-between border-t border-[var(--nata-border)] pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--nata-muted)]">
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

      {/* Modal Pembaca Artikel */}
      <NataNativeDialog
        open={Boolean(readingArticle)}
        onClose={() => setReadingArticle(null)}
        title={readingArticle?.title ?? "Artikel"}
      >
        {readingArticle ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-[var(--nata-accent)]/20 px-2 py-0.5 font-bold text-rose-200">
                {readingArticle.category}
              </span>
              <span className="text-[var(--nata-muted)]">{readingArticle.game_name}</span>
              <span className="text-[var(--nata-subtle)]">
                · {formatRelativeDateId(readingArticle.published_at)}
              </span>
            </div>
            {readingArticle.excerpt ? (
              <p className="font-semibold text-white">{readingArticle.excerpt}</p>
            ) : null}
            <div className="whitespace-pre-line leading-relaxed text-[#D4D8E8]">
              {readingArticle.content}
            </div>
            <div className="flex justify-end pt-2">
              <a href="#topup" onClick={() => setReadingArticle(null)} className="nata-btn-primary">
                Top-Up Sekarang
              </a>
            </div>
          </div>
        ) : null}
      </NataNativeDialog>

      {/* Modal Pendaftaran Tim Turnamen (Atomik DB RPC) */}
      <NataNativeDialog
        open={Boolean(registerTarget)}
        onClose={() => setRegisterTarget(null)}
        title={registerTarget ? `Daftar: ${registerTarget.title}` : "Daftar Turnamen"}
      >
        {registerTarget ? (
          <form onSubmit={handleTournamentSubmit} className="space-y-3.5">
            <div className="rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-3 text-xs">
              <p className="font-bold text-white">
                {registerTarget.game_name} · {registerTarget.prize_pool}
              </p>
              <p className="mt-0.5 text-[var(--nata-muted)]">
                Slot: {registerTarget.registered_teams}/{registerTarget.max_teams} Tim ·{" "}
                {registerTarget.schedule_label}
              </p>
            </div>

            {regError ? (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{regError}</span>
              </div>
            ) : null}

            {regSuccess ? (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{regSuccess}</span>
              </div>
            ) : null}

            <div>
              <label htmlFor="nata-trn-team" className="block text-xs font-bold text-white">
                Nama Tim *
              </label>
              <input
                id="nata-trn-team"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Contoh: Nata Squad ID"
                className="nata-input mt-1"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="nata-trn-cap" className="block text-xs font-bold text-white">
                  Nama Kapten *
                </label>
                <input
                  id="nata-trn-cap"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={captainName}
                  onChange={(e) => setCaptainName(e.target.value)}
                  placeholder="Nama kapten tim"
                  className="nata-input mt-1"
                />
              </div>
              <div>
                <label htmlFor="nata-trn-wa" className="block text-xs font-bold text-white">
                  WhatsApp Kapten *
                </label>
                <input
                  id="nata-trn-wa"
                  type="tel"
                  inputMode="tel"
                  required
                  pattern="(08|628)[0-9]{8,12}"
                  value={captainWa}
                  onChange={(e) => setCaptainWa(e.target.value)}
                  placeholder="081234567890"
                  className="nata-input mt-1 nata-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="nata-trn-gid" className="block text-xs font-bold text-white">
                User ID Game Kapten *
              </label>
              <input
                id="nata-trn-gid"
                type="text"
                required
                minLength={3}
                maxLength={64}
                value={captainGameId}
                onChange={(e) => setCaptainGameId(e.target.value)}
                placeholder="Contoh: 123456789 (1234)"
                className="nata-input mt-1 nata-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRegisterTarget(null)}
                className="nata-btn-secondary"
              >
                Tutup
              </button>
              <button type="submit" disabled={regBusy} className="nata-btn-primary">
                {regBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Kirim Pendaftaran
              </button>
            </div>
          </form>
        ) : null}
      </NataNativeDialog>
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
