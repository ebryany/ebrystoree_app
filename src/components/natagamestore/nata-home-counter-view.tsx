import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, LazyMotion, MotionConfig, domMax, m } from "motion/react";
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
  Users,
  Wallet,
} from "@/components/icons/lucide-compat";
import { onceRevealTransition, useOnceReveal } from "@/components/home/motion-primitives";
import { getNataDiscovery } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatNataSkuAvailabilityLabel,
  formatNataSkuCardTitle,
  normalizeWhatsappNumber,
  readLocalNataOrders,
  type NataBannerItem,
  type NataGameItem,
  type NataLocalOrderBookmark,
  type NataPromoDealItem,
  type NataQuickTopupSku,
} from "@/lib/natagamestore/types";
import { safeExternalHref } from "@/lib/utils";
import { NataGameAppIcon, NataItemCurrencyIcon } from "./nata-game-artwork";
import { NataShell, useNataShell } from "./nata-shell";
import { homeHref as resolveNataHref } from "@/lib/natagamestore/home-href";
import { NataHomeFeature, NataOrderHelp } from "./nata-home-feature";
import {
  matchesService,
  sortServices,
  startingPrice,
  validOffer,
  type HomeSort,
} from "@/lib/natagamestore/home-discovery";

/**
 * Beranda NataGamestore "Konter Voucher".
 * Motif identitas: tiket voucher berlubang (notch + garis perforasi) karena yang dijual
 * memang voucher dan kode top-up. Motion (motion/react) dipakai hanya untuk memberi
 * konteks perubahan: pilihan game berpindah, daftar nominal berganti, katalog tersaring,
 * dan meter kuota promo terisi sekali saat terlihat. Tanpa loop tak berujung.
 */

type TopupTabKey = "voucher_game" | "trending" | "pulsa_data" | "pln_ewallet" | "all";

const VALID_TOPUP_TABS = new Set<TopupTabKey>([
  "voucher_game",
  "trending",
  "pulsa_data",
  "pln_ewallet",
  "all",
]);

const CALM_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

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
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(`Halo Komunitas ${brandName}, saya ingin bergabung.`)}`;
}

/** Pilih hingga 5 nominal siap kirim yang tersebar dari hemat sampai menengah. */
function pickRepresentativeQuickSkus(skus: NataQuickTopupSku[]): NataQuickTopupSku[] {
  const ready = skus.filter((s) => s.availability === "ready");
  const source = ready.length > 0 ? ready : skus;
  if (source.length <= 5) return source;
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

/** Bagian yang muncul sekali saat digulir ke layar; HTML SSR selalu berisi keadaan akhir. */
function RevealBlock({
  children,
  className,
  delay = 0,
  id,
  as = "div",
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  id?: string;
  as?: "div" | "section";
  ariaLabel?: string;
}) {
  const { ref, state } = useOnceReveal<HTMLElement>(0.12);
  const Comp = as === "section" ? m.section : m.div;
  return (
    <Comp
      ref={ref as never}
      id={id}
      aria-label={ariaLabel}
      className={className}
      initial={false}
      animate={state === "armed" ? { opacity: 0, y: 16 } : { opacity: 1, y: 0 }}
      transition={onceRevealTransition(state, delay, 0.44)}
    >
      {children}
    </Comp>
  );
}

/** Handler panah kiri/kanan/atas/bawah untuk tablist (pilihan mengikuti fokus). */
function handleTablistKeys(e: KeyboardEvent<HTMLDivElement>) {
  const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const current = tabs.findIndex((t) => t === document.activeElement);
  if (current < 0 || tabs.length === 0) return;
  e.preventDefault();
  let next = current;
  if (e.key === "Home") next = 0;
  else if (e.key === "End") next = tabs.length - 1;
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (current + 1) % tabs.length;
  else next = (current - 1 + tabs.length) % tabs.length;
  tabs[next]?.focus();
  tabs[next]?.click();
}

function NataHomeCounterInner({
  data,
  isLoading,
  isError,
  onRetry,
  search,
  onClearSearch,
  initialTab,
}: {
  data: Awaited<ReturnType<typeof getNataDiscovery>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  search: string;
  onClearSearch: () => void;
  initialTab: TopupTabKey;
}) {
  const { lang, member, recentOrders, openMemberModal } = useNataShell();
  const en = lang === "en";

  const brand = data?.brand;
  const showPpob = brand?.show_ppob_categories !== false;
  const banners = data?.banners ?? [];
  const games = data?.games ?? [];
  const quickTopupGames = data?.quickTopupGames ?? [];
  const ready = !!data?.serviceActive && !data.depositBlocked;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const promoDeals = useMemo(
    () =>
      ready
        ? (data?.promoDeals ?? []).filter(
            (d) => data?.availableOfferIds.includes(d.id) && validOffer(d, games, now),
          )
        : [],
    [ready, data, games, now],
  );
  const articles = data?.articles ?? [];
  const tournaments = data?.tournaments ?? [];
  const livescores = data?.livescores ?? [];

  const [localOrders, setLocalOrders] = useState<NataLocalOrderBookmark[]>([]);
  useEffect(() => {
    setLocalOrders(readLocalNataOrders().slice(0, 4));
  }, []);

  const repeatOrderChips = useMemo(() => {
    const items: Array<{
      key: string;
      title: string;
      subtitle: string;
      href: string;
      amount: number;
      repeat?: boolean;
    }> = [];
    const seen = new Set<string>();
    for (const ord of recentOrders) {
      if (items.length >= 4) break;
      if (
        ord.payment_status !== "paid" ||
        ord.fulfillment_status !== "succeeded" ||
        ord.wallet_refund_state ||
        !games.some((g) => g.slug === ord.game_slug)
      )
        continue;
      const k = `${ord.game_slug}:${ord.buyer_sku_code}:${ord.target_user_id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      seen.add(ord.invoice_number);
      items.push({
        key: ord.invoice_number,
        title: ord.game_name,
        subtitle: formatNataSkuCardTitle(ord.product_name, ord.game_name, ord.game_slug),
        href: resolveNataHref(
          `/topup/${ord.game_slug}?sku=${encodeURIComponent(ord.buyer_sku_code)}`,
        ),
        repeat: true,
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
        href: resolveNataHref(`/invoice/${encodeURIComponent(loc.invoiceNumber)}`),
        amount: loc.payableAmount,
      });
    }
    return items.slice(0, 4);
  }, [recentOrders, localOrders, games]);

  const quickLaunchItems = useMemo(() => {
    return games.filter((g) => g.is_popular && startingPrice(g)).slice(0, 6);
  }, [games]);

  // Banner admin (slider bila ada banner aktif)
  const heroTrackRef = useRef<HTMLDivElement | null>(null);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(true);
  const canShowMessage = (text: string) => {
    if (/QRIS/i.test(text) && (!data?.qrisReady || !ready)) return false;
    return !/(?:^|\s)0%|bebas biaya/i.test(text) || data?.noQrisFee === true;
  };
  const customBanners: NataBannerItem[] = banners.filter((b) => {
    if (b.ends_at && Date.parse(b.ends_at) <= now) return false;
    if (!canShowMessage(`${b.title} ${b.subtitle}`)) return false;
    const target = b.target_url.match(/^\/(?:nata\/)?topup\/([^?#/]+)/);
    return !target || games.some((g) => g.slug === target[1] && g.ready_sku_count);
  });
  useEffect(() => {
    if (heroIdx >= customBanners.length) setHeroIdx(0);
  }, [heroIdx, customBanners.length]);
  const hasBannerSlider = customBanners.length > 0;

  useEffect(() => {
    if (!hasBannerSlider || heroPaused || customBanners.length <= 1) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => {
        const next = (prev + 1) % customBanners.length;
        const track = heroTrackRef.current;
        const slide = track?.children[next] as HTMLElement | undefined;
        if (track && slide) track.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
        return next;
      });
    }, 5500);
    return () => window.clearInterval(timer);
  }, [hasBannerSlider, heroPaused, customBanners.length]);

  const scrollHeroTo = (index: number) => {
    setHeroIdx(index);
    const track = heroTrackRef.current;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (track && slide) track.scrollTo({ left: slide.offsetLeft, behavior: "auto" });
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

  // Tiket Top Up Kilat
  const [selectedKilatSlug, setSelectedKilatSlug] = useState("");
  const [kilatSubGroup, setKilatSubGroup] = useState("all");

  const activeKilatGame = useMemo(() => {
    if (quickTopupGames.length === 0) return null;
    if (selectedKilatSlug)
      return quickTopupGames.find((g) => g.slug === selectedKilatSlug) ?? quickTopupGames[0];
    return (
      quickTopupGames.find((g) => g.skus.some((s) => s.availability === "ready")) ??
      quickTopupGames[0]
    );
  }, [quickTopupGames, selectedKilatSlug]);

  const kilatSubGroups = useMemo(() => {
    if (!activeKilatGame) return [];
    const set = new Set<string>();
    for (const s of activeKilatGame.skus) if (s.sub_group) set.add(s.sub_group);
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

  // Kios promo
  const promoTrackRef = useRef<HTMLDivElement | null>(null);
  const [promoTab, setPromoTab] = useState<"ongoing" | "upcoming">("ongoing");
  const [promoGameFilter, setPromoGameFilter] = useState("all");

  const promoDealsByTab = useMemo(
    () => promoDeals.filter((d) => (promoTab === "upcoming" ? d.is_upcoming : !d.is_upcoming)),
    [promoDeals, promoTab],
  );
  const promoGameFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of promoDealsByTab) if (!map.has(d.game_slug)) map.set(d.game_slug, d.game_name);
    return Array.from(map.entries()).slice(0, 6);
  }, [promoDealsByTab]);
  const filteredPromoDeals: NataPromoDealItem[] = useMemo(
    () =>
      promoGameFilter === "all"
        ? promoDealsByTab
        : promoDealsByTab.filter((d) => d.game_slug === promoGameFilter),
    [promoDealsByTab, promoGameFilter],
  );
  const gameSlugsWithPromo = useMemo(() => {
    const set = new Set<string>();
    for (const d of promoDeals) if (!d.is_upcoming) set.add(d.game_slug);
    return set;
  }, [promoDeals]);

  // Etalase katalog
  const [category, setTopupTab] = useState<TopupTabKey>(initialTab);
  const [sort, setSort] = useState<HomeSort>("catalog");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [expandedCatalog, setExpandedCatalog] = useState(false);
  useEffect(() => {
    setTopupTab(initialTab);
  }, [initialTab]);

  const tabCounts = useMemo(
    () =>
      ({
        voucher_game: games.filter((g) => g.category === "game" || g.category === "voucher").length,
        trending: games.filter((g) => g.is_popular).length,
        pulsa_data: games.filter((g) => g.category === "pulsa" || g.category === "data").length,
        pln_ewallet: games.filter((g) => g.category === "pln" || g.category === "ewallet").length,
        all: games.length,
      }) satisfies Record<TopupTabKey, number>,
    [games],
  );

  const topupTab = tabCounts[category] ? category : "all";
  const searching = !!search.trim();
  useEffect(() => {
    if (searching) {
      setTopupTab("all");
      setExpandedCatalog(false);
      document.getElementById("etalase")?.scrollIntoView({ block: "start" });
    }
  }, [searching]);

  const filteredCatalogGames: NataGameItem[] = useMemo(() => {
    return sortServices(
      games.filter((g) => {
        if (availableOnly && (!ready || !g.ready_sku_count)) return false;
        if (search.trim() && !matchesService(g, search)) return false;
        if (topupTab === "all") return true;
        if (topupTab === "trending") return g.is_popular;
        if (topupTab === "voucher_game") return g.category === "game" || g.category === "voucher";
        if (topupTab === "pulsa_data") return g.category === "pulsa" || g.category === "data";
        if (topupTab === "pln_ewallet") return g.category === "pln" || g.category === "ewallet";
        return true;
      }),
      sort,
    );
  }, [games, search, availableOnly, ready, sort, topupTab]);

  const visibleCatalogGames =
    expandedCatalog || search.trim() ? filteredCatalogGames : filteredCatalogGames.slice(0, 12);
  // Animasi tata letak hanya untuk jumlah ubin wajar agar tetap ringan di ponsel
  const animateCatalogLayout = visibleCatalogGames.length <= 36;

  const realCommunityLinks = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      href: string;
      kind: "wa" | "ig" | "dc" | "tt";
    }> = [];
    const wa = buildCommunityWaUrl(brand?.whatsapp_cs ?? "", brand?.brand_name ?? "NataGamestore");
    const ig = safeExternalHref(brand?.instagram_url);
    const dc = safeExternalHref(brand?.discord_url);
    const tt = safeExternalHref(brand?.tiktok_url);
    if (wa) items.push({ key: "wa", label: "WhatsApp Resmi", href: wa, kind: "wa" });
    if (ig) items.push({ key: "ig", label: "Instagram", href: ig, kind: "ig" });
    if (dc) items.push({ key: "dc", label: "Discord", href: dc, kind: "dc" });
    if (tt) items.push({ key: "tt", label: "TikTok", href: tt, kind: "tt" });
    return items;
  }, [brand]);

  const topupTabs: Array<{ key: TopupTabKey; labelId: string; labelEn: string }> = showPpob
    ? [
        { key: "voucher_game", labelId: "Game & Voucher", labelEn: "Games & Vouchers" },
        { key: "trending", labelId: "Populer", labelEn: "Popular" },
        { key: "pulsa_data", labelId: "Pulsa & Data", labelEn: "Credit & Data" },
        { key: "pln_ewallet", labelId: "PLN & E-Wallet", labelEn: "PLN & E-Wallet" },
        { key: "all", labelId: "Semua Layanan", labelEn: "Everything" },
      ]
    : [
        { key: "voucher_game", labelId: "Game & Voucher", labelEn: "Games & Vouchers" },
        { key: "trending", labelId: "Populer", labelEn: "Popular" },
        { key: "all", labelId: "Semua Layanan", labelEn: "Everything" },
      ];

  const leadArticle = articles[0] ?? null;
  const secondaryArticles = articles.slice(1, 5);
  const hasExploreContent =
    articles.length > 0 ||
    tournaments.length > 0 ||
    livescores.length > 0 ||
    realCommunityLinks.length > 0;

  const scrollTrackBy = (ref: React.RefObject<HTMLDivElement | null>, delta: number) => {
    ref.current?.scrollBy({
      left: delta,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <div className="nh-root nh-shop mx-auto max-w-[1240px] px-4 pt-5 pb-14 sm:px-6 sm:pt-8 sm:pb-20">
      {isError ? (
        <div role="alert" className="nh-notice nh-notice-bad mb-6">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[var(--nata-text)]">Katalog belum termuat</p>
            <p className="text-xs text-[var(--nata-muted)]">
              Periksa koneksi internet, lalu muat ulang katalognya.
            </p>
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

      {data && (!data.serviceActive || data.depositBlocked) ? (
        <div role="status" className="nh-notice nh-notice-warn mb-6">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="text-xs font-medium">
            {en
              ? "New orders are paused. You can still track existing orders."
              : "Pesanan baru sedang dijeda. Anda tetap bisa melacak pesanan sebelumnya."}
          </span>
        </div>
      ) : null}

      {!searching &&
        ready &&
        brand?.announcement_active &&
        brand.announcement_text?.trim() &&
        canShowMessage(brand.announcement_text) && (
          <p className="nh-announcement">{brand.announcement_text}</p>
        )}
      <section aria-label="Konter top up" className="nh-counter nh-market" hidden={searching}>
        <NataHomeFeature
          game={games.find((g) => g.slug === activeKilatGame?.slug)}
          en={en}
          loading={isLoading}
          ready={ready}
        />
        {hasBannerSlider ? (
          <details
            className="nh-campaign"
            onToggle={(e) => {
              if (!e.currentTarget.open) setHeroPaused(true);
            }}
          >
            <summary>
              {en ? "Store announcements" : "Info layanan Nata"} ({customBanners.length})
            </summary>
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
                const Title = "h2";
                return (
                  <article
                    inert={idx !== heroIdx}
                    key={b.id}
                    role="group"
                    aria-roledescription="slide"
                    aria-label={`${idx + 1} dari ${customBanners.length}`}
                    className={`nata-carousel-slide nh-banner ${hasCover ? "nh-banner-cover" : ""}`}
                  >
                    {hasCover ? (
                      <>
                        <img
                          src={b.image_url}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          decoding="async"
                          fetchPriority="low"
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 bg-[#08090a]/72"
                        />
                      </>
                    ) : null}
                    <div className="relative max-w-xl">
                      <Title
                        className={`nh-hero-title !text-[clamp(1.6rem,1.15rem+1.9vw,2.5rem)] ${hasCover ? "!text-white" : ""}`}
                      >
                        {b.title}
                      </Title>
                      {b.subtitle ? (
                        <p
                          className={`mt-3 line-clamp-2 text-sm leading-relaxed ${hasCover ? "text-white/85" : "text-[var(--nata-muted)]"}`}
                        >
                          {b.subtitle}
                        </p>
                      ) : null}
                      <div className="mt-5 flex flex-wrap items-center gap-3">
                        <a href={href} className="nata-btn-primary !min-h-[46px] !px-5">
                          <span>{b.cta_label || "Top Up Sekarang"}</span>
                        </a>
                        {href !== resolveNataHref("/daftar-harga") && (
                          <a
                            href={resolveNataHref("/daftar-harga")}
                            className={
                              hasCover
                                ? "inline-flex min-h-[46px] items-center rounded-xl border border-white/30 px-4 text-xs font-bold text-white hover:bg-white/10"
                                : "nata-btn-secondary !min-h-[46px]"
                            }
                          >
                            {en ? "Price List" : "Daftar Harga"}
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {customBanners.length > 1 ? (
              <div className="mt-3 flex items-center gap-1">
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
                  className="nh-icon-btn ml-1"
                >
                  {heroPaused ? (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            ) : null}
            <p className="sr-only" role="status" aria-live="polite">
              {`Banner ${heroIdx + 1} dari ${customBanners.length}`}
            </p>
          </details>
        ) : null}
        {quickLaunchItems.length > 0 && ready && (
          <div className="nh-picks">
            <div className="nh-shelf-head">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">
                {en ? "Store picks" : "Pilihan Nata"}
              </h2>
              <a href={resolveNataHref("/daftar-harga")} className="nh-text-link !min-h-11 !px-0">
                {en ? "Price list" : "Daftar harga"}
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <ul
              className="nh-quick-rail nata-no-scrollbar"
              aria-label={en ? "Quick shortcuts" : "Pintasan cepat"}
            >
              {quickLaunchItems.map((item) => (
                <li key={item.slug}>
                  <m.a
                    href={resolveNataHref(`/topup/${item.slug}`)}
                    className="nh-quick-tile group"
                    whileTap={{ scale: 0.96 }}
                  >
                    <span className="nh-quick-art" aria-hidden="true">
                      <NataGameAppIcon
                        slug={item.slug}
                        name={item.name}
                        category={item.category}
                        coverUrl={item.cover_url}
                        accentHex={item.accent_hex}
                      />
                    </span>
                    <span>
                      <strong>{item.name}</strong>
                      <span className="nata-num block">
                        {en ? "From" : "Mulai"} {formatIdr(item.min_price_idr!)}
                      </span>
                    </span>
                  </m.a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <aside aria-labelledby="nh-kilat-title" className="min-w-0">
          <div className="nh-ticket">
            <div className="nh-ticket-head">
              <div className="flex items-baseline justify-between gap-3">
                <h2
                  id="nh-kilat-title"
                  className="text-base font-extrabold text-[var(--nata-text)]"
                >
                  Top Up Kilat
                </h2>
                <span className="text-[11px] font-semibold text-[var(--nata-muted)]">
                  {en ? "Select a pack to continue" : "Pilih paket untuk lanjut"}
                </span>
              </div>

              <p className="nh-step">
                <span className="nh-step-no">1</span>
                {en ? "Choose a game" : "Pilih game"}
                {activeKilatGame ? (
                  <span className="nh-step-value">{activeKilatGame.name}</span>
                ) : null}
              </p>

              {quickTopupGames.length > 0 ? (
                <div
                  className="nh-kilat-games nata-no-scrollbar"
                  role="tablist"
                  aria-label="Pilih game top up kilat"
                  onKeyDown={handleTablistKeys}
                >
                  {quickTopupGames.map((g) => {
                    const active = activeKilatGame?.slug === g.slug;
                    return (
                      <button
                        key={g.slug}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        aria-label={g.name}
                        onClick={() => {
                          setSelectedKilatSlug(g.slug);
                          setKilatSubGroup("all");
                        }}
                        className="nh-chip"
                      >
                        {active ? (
                          <m.span
                            layoutId="nh-kilat-ring"
                            className="nh-chip-ring"
                            transition={{ type: "spring", stiffness: 520, damping: 40 }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="nh-chip-art">
                          <NataGameAppIcon
                            slug={g.slug}
                            name={g.name}
                            category={g.category}
                            coverUrl={g.cover_url}
                            accentHex={g.accent_hex}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : isLoading ? (
                <div className="mt-3 flex gap-2" aria-hidden="true">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-[52px] w-[52px] animate-pulse rounded-[14px] bg-[var(--nata-surface-2)]"
                    />
                  ))}
                </div>
              ) : null}
            </div>

            <div className="nh-perf" aria-hidden="true" />

            <div className="nh-ticket-body">
              <div className="flex items-center justify-between gap-3">
                <p className="nh-step !mt-0">
                  <span className="nh-step-no">2</span>
                  {en ? "Choose a nominal" : "Pilih nominal"}
                </p>
                {kilatSubGroups.length > 1 ? (
                  <div
                    className="flex items-center gap-1 overflow-x-auto"
                    role="group"
                    aria-label="Jenis nominal"
                  >
                    <button
                      type="button"
                      aria-pressed={kilatSubGroup === "all"}
                      onClick={() => setKilatSubGroup("all")}
                      className="nh-mini-pill"
                    >
                      Semua
                    </button>
                    {kilatSubGroups.map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        aria-pressed={kilatSubGroup === grp}
                        onClick={() => setKilatSubGroup(grp)}
                        className="nh-mini-pill max-w-[110px] truncate"
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="nh-sku-stage mt-3">
                {isLoading ? (
                  <div className="space-y-2" aria-hidden="true">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-12 animate-pulse rounded-xl bg-[var(--nata-surface-2)]"
                      />
                    ))}
                  </div>
                ) : !activeKilatGame || kilatVisibleSkus.length === 0 ? (
                  <div className="nh-empty">
                    {activeKilatGame ? (
                      <>
                        <p>Nominal {activeKilatGame.name} sedang diperbarui.</p>
                        <a
                          href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                          className="nh-text-link !min-h-9"
                        >
                          Buka halaman {activeKilatGame.name}
                        </a>
                      </>
                    ) : (
                      <p>
                        {isError
                          ? "Nominal belum termuat. Muat ulang halaman."
                          : "Belum ada game kilat yang aktif."}
                      </p>
                    )}
                  </div>
                ) : (
                  <AnimatePresence mode="popLayout" initial={false}>
                    <m.ul
                      key={`${activeKilatGame.slug}:${kilatSubGroup}`}
                      className="nh-sku-list"
                      initial={false}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -18 }}
                      transition={{ duration: 0.24, ease: CALM_EASE }}
                    >
                      {kilatVisibleSkus.map((sku) => {
                        const isReady = ready && sku.availability === "ready";
                        const unavailLabel = formatNataSkuAvailabilityLabel({
                          availability: sku.availability,
                          start_cut_off: "",
                          end_cut_off: "",
                        });
                        const cleanLabel = formatNataSkuCardTitle(
                          sku.display_name,
                          activeKilatGame.name,
                          activeKilatGame.slug,
                          undefined,
                          sku.sub_group,
                        );
                        return (
                          <m.li key={sku.buyer_sku_code} initial={false}>
                            {isReady ? (
                              <a
                                href={resolveNataHref(
                                  `/topup/${activeKilatGame.slug}?sku=${encodeURIComponent(sku.buyer_sku_code)}`,
                                )}
                                className="nh-sku-row group"
                              >
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <NataItemCurrencyIcon
                                    gameSlug={activeKilatGame.slug}
                                    skuName={sku.display_name}
                                    alt=""
                                    size={24}
                                  />
                                  <span className="truncate text-[13px] font-semibold text-[var(--nata-text)]">
                                    {cleanLabel}
                                  </span>
                                </span>
                                <span className="nh-sku-price nata-num">
                                  {formatIdr(sku.selling_price_idr)}
                                </span>
                              </a>
                            ) : (
                              <div aria-disabled="true" className="nh-sku-row nh-sku-row-off">
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <NataItemCurrencyIcon
                                    gameSlug={activeKilatGame.slug}
                                    skuName={sku.display_name}
                                    alt=""
                                    size={24}
                                  />
                                  <span className="truncate text-[13px] font-semibold text-[var(--nata-muted)]">
                                    {cleanLabel}
                                  </span>
                                </span>
                                <span className="nh-tag-bad">
                                  {ready ? (unavailLabel ?? "Gangguan") : "Dijeda"}
                                </span>
                              </div>
                            )}
                          </m.li>
                        );
                      })}
                    </m.ul>
                  </AnimatePresence>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--nata-border-strong)] pt-3 text-xs">
                {member ? (
                  <button
                    type="button"
                    onClick={() => openMemberModal("wallet")}
                    className="nh-ghost-btn !px-0 !text-[var(--nata-text)]"
                  >
                    <Wallet
                      className="h-3.5 w-3.5 text-[var(--nata-gold-text)]"
                      aria-hidden="true"
                    />
                    <span className="nata-num font-bold">{formatIdr(member.balanceIdr)}</span>
                    <span className="text-[var(--nata-muted)]">
                      · {member.points.toLocaleString("id-ID")} Poin
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openMemberModal("wallet")}
                    className="nh-ghost-btn !px-0"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{en ? "Sign in to use your balance" : "Masuk untuk pakai saldo"}</span>
                  </button>
                )}
                {activeKilatGame ? (
                  <a
                    href={resolveNataHref(`/topup/${activeKilatGame.slug}`)}
                    className="nh-text-link !min-h-9 !px-0 !text-[var(--nata-rose)]"
                  >
                    {en ? "All nominals" : "Semua nominal"}
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </aside>
      </section>

      {/* BELI LAGI: struk mini dari transaksi sebelumnya */}
      {!searching && repeatOrderChips.length > 0 ? (
        <RevealBlock as="section" ariaLabel="Beli lagi" className="mt-10">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--nata-text)]">
              <History className="h-4 w-4 text-[var(--nata-muted)]" aria-hidden="true" />
              {en ? "Buy again or view invoices" : "Beli lagi atau buka invoice"}
            </h2>
            <a href={resolveNataHref("/lacak")} className="nh-text-link !min-h-9 !px-0">
              {en ? "Order history" : "Riwayat transaksi"}
            </a>
          </div>
          <ul className="nh-receipt-row nata-no-scrollbar mt-3">
            {repeatOrderChips.map((chip) => (
              <li key={chip.key}>
                <a
                  href={chip.href}
                  className="nh-receipt"
                  onClick={() => {
                    if (!chip.repeat || !member) return;
                    try {
                      sessionStorage.setItem(
                        "nata-repeat",
                        JSON.stringify({ owner: member.id, invoice: chip.key, at: Date.now() }),
                      );
                    } catch {
                      /* Tujuan tetap dapat diisi manual. */
                    }
                  }}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-[var(--nata-text)]">
                      {chip.repeat ? (en ? "Buy again" : "Beli lagi") : "Invoice"} · {chip.title}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--nata-muted)]">
                      {chip.subtitle}
                    </span>
                  </span>
                  <span className="nata-num shrink-0 text-xs font-extrabold text-[var(--nata-text)]">
                    {formatIdr(chip.amount)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </RevealBlock>
      ) : null}

      <section id="etalase" className="nh-etalase" aria-busy={isLoading} tabIndex={-1}>
        {/* id lama tetap tersedia untuk tautan #topup dari halaman lain */}
        <span id="topup" className="sr-only" />
        <div className="nh-etalase-head">
          <div>
            {searching ? (
              <h1 className="nh-section-title">{en ? "Search results" : "Hasil pencarian"}</h1>
            ) : (
              <h2 className="nh-section-title">{en ? "Service catalog" : "Katalog layanan"}</h2>
            )}
            <p className="text-sm text-[var(--nata-muted)]" role="status">
              {isLoading
                ? en
                  ? "Loading…"
                  : "Memuat…"
                : isError
                  ? null
                  : `${visibleCatalogGames.length} ${en ? "of" : "dari"} ${filteredCatalogGames.length} ${en ? "services" : "layanan"}`}
            </p>
          </div>
          <div className="nh-tools">
            <label>
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => {
                  setAvailableOnly(e.target.checked);
                  setExpandedCatalog(false);
                }}
              />
              {en ? "Available only" : "Tersedia saja"}
            </label>
            <select
              aria-label={en ? "Sort by" : "Urutkan layanan"}
              value={sort}
              onChange={(e) => setSort(e.target.value as HomeSort)}
            >
              <option value="catalog">{en ? "Store order" : "Urutan toko"}</option>
              <option value="price">{en ? "Lowest price" : "Harga terendah"}</option>
              <option value="name">{en ? "Name A-Z" : "Nama A-Z"}</option>
            </select>
          </div>
        </div>

        <div className="nh-etalase-grid">
          <div
            className="nh-rail nata-no-scrollbar"
            role="tablist"
            aria-label="Kategori etalase"
            onKeyDown={handleTablistKeys}
          >
            {topupTabs
              .filter((t) => t.key === "all" || tabCounts[t.key] > 0)
              .map((t) => {
                const selected = topupTab === t.key;
                return (
                  <button
                    key={t.key}
                    id={`nh-tab-${t.key}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls="nh-results"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => {
                      setTopupTab(t.key);
                      setExpandedCatalog(false);
                    }}
                    className="nh-rail-tab"
                  >
                    {selected ? (
                      <m.span
                        layoutId="nh-rail-indicator"
                        className="nh-rail-indicator"
                        transition={{ type: "spring", stiffness: 480, damping: 42 }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative">{en ? t.labelEn : t.labelId}</span>
                    <span className="nh-rail-count nata-num">{tabCounts[t.key]}</span>
                  </button>
                );
              })}
          </div>

          <div
            id="nh-results"
            role="tabpanel"
            aria-labelledby={`nh-tab-${topupTab}`}
            className="min-w-0"
          >
            {search.trim() ? (
              <div className="mb-4 flex items-center justify-between gap-2 text-xs text-[var(--nata-muted)]">
                <span>
                  {en ? "Filtered by" : "Disaring dengan"} &ldquo;{search.trim()}&rdquo;
                </span>
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="nh-text-link !min-h-9 !px-0 !text-[var(--nata-rose)]"
                >
                  {en ? "Clear" : "Hapus saringan"}
                </button>
              </div>
            ) : null}

            {isLoading ? (
              <div className="nh-tiles" aria-hidden="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <div className="aspect-square animate-pulse rounded-[18px] bg-[var(--nata-surface-2)]" />
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--nata-surface-2)]" />
                  </div>
                ))}
              </div>
            ) : visibleCatalogGames.length === 0 ? (
              <div className="nh-empty !py-10">
                <p className="text-sm font-bold text-[var(--nata-text)]">
                  {isError
                    ? "Etalase belum termuat"
                    : en
                      ? "No matching services"
                      : "Tidak ada layanan yang cocok"}
                </p>
                <p className="mt-1">
                  {isError
                    ? "Muat ulang halaman untuk mencoba lagi."
                    : "Buka kategori lain atau tampilkan semua layanan."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (isError) {
                      onRetry();
                      return;
                    }
                    onClearSearch();
                    setAvailableOnly(false);
                    setExpandedCatalog(true);
                    setTopupTab("all");
                  }}
                  className="nata-btn-secondary mt-4"
                >
                  {isError ? "Muat Ulang" : "Tampilkan Semua Layanan"}
                </button>
              </div>
            ) : (
              <>
                <m.ul className="nh-tiles" layout={animateCatalogLayout ? "position" : false}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {visibleCatalogGames.map((game) => {
                      const hasRealPromo = gameSlugsWithPromo.has(game.slug);
                      const isAllDisrupted = !ready || !game.ready_sku_count;
                      return (
                        <m.li
                          key={game.id}
                          layout={animateCatalogLayout ? "position" : false}
                          initial={false}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.94 }}
                          transition={{ duration: 0.22, ease: CALM_EASE }}
                        >
                          <a
                            href={resolveNataHref(`/topup/${game.slug}`)}
                            className="nh-tile group"
                          >
                            <span className="nh-tile-art" aria-hidden="true">
                              {isAllDisrupted ? (
                                <span className="nh-tile-tag nh-tile-tag-bad">
                                  {en ? "Unavailable" : "Belum tersedia"}
                                </span>
                              ) : hasRealPromo ? (
                                <span className="nh-tile-tag">Promo</span>
                              ) : null}
                              <NataGameAppIcon
                                slug={game.slug}
                                name={game.name}
                                category={game.category}
                                coverUrl={game.cover_url}
                                accentHex={game.accent_hex}
                              />
                            </span>
                            <span className="mt-2.5 block truncate text-[13px] font-bold leading-snug text-[var(--nata-text)]">
                              {game.name}
                            </span>
                            <span
                              className={`nata-num mt-0.5 block truncate text-[11.5px] ${
                                isAllDisrupted
                                  ? "font-semibold text-[var(--nata-bad-ink)]"
                                  : "text-[var(--nata-muted)]"
                              }`}
                            >
                              {hasRealPromo && !isAllDisrupted && (
                                <span className="sr-only">Promo </span>
                              )}
                              {isAllDisrupted
                                ? en
                                  ? "Unavailable"
                                  : "Belum tersedia"
                                : game.min_price_idr
                                  ? `${en ? "From" : "Mulai"} ${formatIdr(game.min_price_idr)}`
                                  : game.publisher}
                            </span>
                          </a>
                        </m.li>
                      );
                    })}
                  </AnimatePresence>
                </m.ul>

                {!search.trim() && (filteredCatalogGames.length > 12 || topupTab !== "all") ? (
                  <div className="mt-8 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          !expandedCatalog &&
                          topupTab !== "all" &&
                          filteredCatalogGames.length <= 12
                        ) {
                          setTopupTab("all");
                          setExpandedCatalog(true);
                        } else {
                          setExpandedCatalog((v) => !v);
                        }
                      }}
                      className="nata-btn-secondary !px-7"
                    >
                      {expandedCatalog
                        ? en
                          ? "Show less"
                          : "Ringkas Etalase"
                        : filteredCatalogGames.length > 12
                          ? `${en ? "Show more" : "Lihat lainnya"} (${filteredCatalogGames.length - 12})`
                          : en
                            ? "All categories"
                            : "Semua kategori"}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      </section>
      {promoDeals.length > 0 ? (
        <PromoKiosk
          en={en}
          promoTab={promoTab}
          setPromoTab={(t) => {
            setPromoTab(t);
            setPromoGameFilter("all");
          }}
          promoGameFilter={promoGameFilter}
          setPromoGameFilter={setPromoGameFilter}
          promoGameFilterOptions={promoGameFilterOptions}
          deals={filteredPromoDeals}
          trackRef={promoTrackRef}
          onScrollBy={(d) => scrollTrackBy(promoTrackRef, d)}
        />
      ) : (
        <section id="promo" className="nh-kiosk" aria-labelledby="nh-empty-promo">
          <h2 id="nh-empty-promo" className="nh-section-title">
            Promo
          </h2>
          <p className="mt-2 text-sm text-[var(--nata-muted)]" role="status">
            {isLoading
              ? en
                ? "Loading offers…"
                : "Memuat promo…"
              : isError
                ? en
                  ? "Could not load offers."
                  : "Promo gagal dimuat."
                : en
                  ? "No offers available right now."
                  : "Belum ada promo yang tersedia."}
          </p>
          <a className="nh-text-link mt-3" href="#topup">
            {en ? "Browse products" : "Lihat etalase"}
          </a>
        </section>
      )}

      <NataOrderHelp en={en} qris={!!data?.qrisReady && ready} />
      {!hasExploreContent && (
        <div id="explore">
          <a className="nh-text-link" href={resolveNataHref("/artikel")}>
            {en ? "View guides" : "Lihat panduan"}
          </a>
        </div>
      )}
      {hasExploreContent ? (
        <section id="explore" className="mt-16 space-y-12">
          {leadArticle ? (
            <RevealBlock>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="nh-section-title">
                  {en ? "Guides & patch notes" : "Panduan & artikel"}
                </h2>
                <a
                  href={resolveNataHref("/artikel")}
                  className="nh-text-link !min-h-9 !px-0 !text-[var(--nata-rose)]"
                >
                  {en ? "All articles" : "Semua artikel"}
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
              <div className="nh-editorial mt-5">
                <a href={resolveNataHref(`/artikel/${leadArticle.slug}`)} className="nh-lead group">
                  <article>
                    <span className="nh-index nata-num" aria-hidden="true">
                      01
                    </span>
                    <p className="mt-4 flex flex-wrap items-center gap-2 text-xs">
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
                    </p>
                    <h3 className="mt-2 text-xl font-extrabold leading-snug text-[var(--nata-text)] group-hover:underline sm:text-2xl">
                      {leadArticle.title}
                    </h3>
                    {leadArticle.excerpt ? (
                      <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[var(--nata-muted)]">
                        {leadArticle.excerpt}
                      </p>
                    ) : null}
                    <span className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--nata-text)]">
                      {en ? "Read the guide" : "Baca panduan"}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </article>
                </a>
                {secondaryArticles.length > 0 ? (
                  <ol className="nh-article-list">
                    {secondaryArticles.map((art, idx) => (
                      <li key={art.id}>
                        <a
                          href={resolveNataHref(`/artikel/${art.slug}`)}
                          className="nh-article-row group"
                        >
                          <span className="nh-index-sm nata-num" aria-hidden="true">
                            {String(idx + 2).padStart(2, "0")}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-[11px] text-[var(--nata-muted)]">
                              <span className="font-semibold text-[var(--nata-rose)]">
                                {art.game_name}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatRelativeDateId(art.published_at)}</span>
                            </span>
                            <span className="mt-1 block line-clamp-2 text-sm font-bold text-[var(--nata-text)] group-hover:underline">
                              {art.title}
                            </span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>
            </RevealBlock>
          ) : null}

          {tournaments.length > 0 || livescores.length > 0 ? (
            <RevealBlock className="nh-arena">
              {tournaments.length > 0 ? (
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="nh-section-title !text-lg">
                      {en ? "Community tournaments" : "Turnamen komunitas"}
                    </h2>
                    <span className="nata-num text-xs text-[var(--nata-muted)]">
                      {tournaments.length} {en ? "events" : "jadwal"}
                    </span>
                  </div>
                  <ul className="nh-board mt-4">
                    {tournaments.map((trn) => {
                      const isFull = trn.registered_teams >= trn.max_teams || trn.status !== "open";
                      const fillPct =
                        trn.max_teams > 0
                          ? Math.min(100, Math.round((trn.registered_teams / trn.max_teams) * 100))
                          : 0;
                      return (
                        <li key={trn.id} className="nh-board-row">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)]">
                              <NataGameAppIcon
                                slug={trn.game_slug}
                                name={trn.game_name}
                                category="game"
                              />
                            </span>
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-bold text-[var(--nata-text)]">
                                {trn.title}
                              </h3>
                              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--nata-muted)]">
                                <span className="inline-flex items-center gap-1 font-semibold text-[var(--nata-gold-text)]">
                                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                                  {trn.prize_pool || "Hadiah Diamond"}
                                </span>
                                {trn.schedule_label ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                    {trn.schedule_label}
                                  </span>
                                ) : null}
                              </p>
                              <div className="mt-2 flex items-center gap-2">
                                <span className="nh-meter w-28" aria-hidden="true">
                                  <span
                                    className="nh-meter-fill"
                                    style={{ transform: `scaleX(${fillPct / 100})` }}
                                  />
                                </span>
                                <span className="nata-num inline-flex items-center gap-1 text-[11px] text-[var(--nata-muted)]">
                                  <Users className="h-3 w-3" aria-hidden="true" />
                                  {trn.registered_teams}/{trn.max_teams} {en ? "teams" : "tim"}
                                </span>
                              </div>
                            </div>
                          </div>
                          <a
                            href={resolveNataHref(`/turnamen/${trn.slug}`)}
                            className={`shrink-0 ${isFull ? "nata-btn-secondary" : "nata-btn-primary"} !min-h-[40px] !px-4 !text-xs`}
                          >
                            {isFull
                              ? en
                                ? "View details"
                                : "Lihat Detail"
                              : en
                                ? "Register team"
                                : "Daftar Tim"}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {livescores.length > 0 ? (
                <div className="min-w-0">
                  <h2 className="nh-section-title !text-lg">
                    {en ? "Match scores" : "Papan skor"}
                  </h2>
                  <ul className="nh-board mt-4">
                    {livescores.map((mt) => (
                      <li key={mt.id} className="nh-score">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-medium text-[var(--nata-muted)]">
                            {mt.league_name} · {mt.game_name}
                          </span>
                          <span
                            className={`nh-score-status ${
                              mt.status === "live"
                                ? "is-live"
                                : mt.status === "finished"
                                  ? "is-done"
                                  : ""
                            }`}
                          >
                            {mt.status === "live"
                              ? "LIVE"
                              : mt.status === "finished"
                                ? "Selesai"
                                : "Jadwal"}
                          </span>
                        </div>
                        <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                          <span className="truncate text-sm font-bold text-[var(--nata-text)]">
                            {mt.team_a}
                          </span>
                          <span className="nh-score-num nata-num">
                            {mt.score_a}
                            <span aria-hidden="true" className="px-1 text-[var(--nata-subtle)]">
                              :
                            </span>
                            <span className="sr-only">{en ? " to " : " lawan "}</span>
                            {mt.score_b}
                          </span>
                          <span className="truncate text-right text-sm font-bold text-[var(--nata-text)]">
                            {mt.team_b}
                          </span>
                        </div>
                        {mt.match_time_label ? (
                          <p className="mt-1.5 text-[11px] text-[var(--nata-subtle)]">
                            {mt.match_time_label}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </RevealBlock>
          ) : null}

          {realCommunityLinks.length > 0 ? (
            <RevealBlock className="nh-channels">
              <div>
                <h2 className="text-base font-extrabold text-[var(--nata-text)]">
                  {en ? "Official channels" : "Kanal resmi komunitas"}
                </h2>
                <p className="mt-1 text-xs text-[var(--nata-muted)]">
                  {en
                    ? "Sudden promos, order help, and squad schedules."
                    : "Info promo mendadak, bantuan transaksi, dan jadwal mabar."}
                </p>
              </div>
              <ul className="flex flex-wrap items-center gap-2">
                {realCommunityLinks.map((ch) => (
                  <li key={ch.key}>
                    <a
                      href={ch.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[44px] !px-4 !text-xs"
                    >
                      {ch.kind === "wa" ? (
                        <MessageCircle
                          className="h-3.5 w-3.5 text-[var(--nata-good-ink)]"
                          aria-hidden="true"
                        />
                      ) : ch.kind === "ig" ? (
                        <Instagram
                          className="h-3.5 w-3.5 text-[var(--nata-rose)]"
                          aria-hidden="true"
                        />
                      ) : ch.kind === "dc" ? (
                        <Users
                          className="h-3.5 w-3.5 text-[var(--nata-gold-text)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{ch.label}</span>
                      <ExternalLink
                        className="h-3 w-3 text-[var(--nata-subtle)]"
                        aria-hidden="true"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </RevealBlock>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function PromoKiosk({
  en,
  promoTab,
  setPromoTab,
  promoGameFilter,
  setPromoGameFilter,
  promoGameFilterOptions,
  deals,
  trackRef,
  onScrollBy,
}: {
  en: boolean;
  promoTab: "ongoing" | "upcoming";
  setPromoTab: (t: "ongoing" | "upcoming") => void;
  promoGameFilter: string;
  setPromoGameFilter: (slug: string) => void;
  promoGameFilterOptions: Array<[string, string]>;
  deals: NataPromoDealItem[];
  trackRef: React.RefObject<HTMLDivElement | null>;
  onScrollBy: (delta: number) => void;
}) {
  // Meter kuota terisi sekali saat kios masuk layar (memperlihatkan sisa kuota nyata)
  const { ref, state } = useOnceReveal<HTMLElement>(0.25);

  return (
    <section ref={ref as never} id="promo" className="nh-kiosk" aria-labelledby="nh-promo-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="nh-promo-title" className="nh-section-title">
            Nata Gaming Fest
          </h2>
          <p className="mt-1 text-sm text-[var(--nata-muted)]">
            {en
              ? "Special prices on selected packs while quota lasts."
              : "Harga khusus paket pilihan selama kuota masih ada."}
          </p>
        </div>
        <div
          className="nh-seg"
          role="tablist"
          aria-label="Status promo"
          onKeyDown={handleTablistKeys}
        >
          {(["ongoing", "upcoming"] as const).map((t) => {
            const selected = promoTab === t;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setPromoTab(t)}
                className="nh-seg-btn"
              >
                {selected ? (
                  <m.span
                    layoutId="nh-promo-seg"
                    className="nh-seg-thumb"
                    transition={{ type: "spring", stiffness: 520, damping: 42 }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="relative">
                  {t === "ongoing"
                    ? en
                      ? "Running"
                      : "Berlangsung"
                    : en
                      ? "Upcoming"
                      : "Akan Datang"}
                </span>
              </button>
            );
          })}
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
            {en ? "All" : "Semua"}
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

      <div className="relative mt-5">
        {deals.length === 0 ? (
          <div className="nh-empty">
            {promoTab === "upcoming"
              ? en
                ? "No upcoming flash sale yet."
                : "Belum ada jadwal Flash Sale berikutnya."
              : en
                ? "No running promo for this filter."
                : "Belum ada promo aktif untuk filter ini."}
          </div>
        ) : (
          <>
            <div
              ref={trackRef}
              className="nh-stub-track"
              role="region"
              aria-label={en ? "Promo packs" : "Paket promo"}
            >
              {deals.map((deal, i) => {
                const remaining =
                  deal.quota_total > 0 ? Math.max(0, deal.quota_total - deal.quota_used) : null;
                const ratio =
                  deal.quota_total > 0
                    ? Math.min(1, Math.max(0, remaining! / deal.quota_total))
                    : null;
                const cleanTitle = formatNataSkuCardTitle(
                  deal.title,
                  deal.game_name,
                  deal.game_slug,
                );
                return (
                  <a
                    key={deal.id}
                    href={resolveNataHref(
                      `/topup/${deal.game_slug}?sku=${encodeURIComponent(deal.buyer_sku_code)}`,
                    )}
                    className="nh-stub"
                  >
                    <span className="nh-stub-top">
                      <span className="min-w-0">
                        <span className="block truncate text-[11px] font-medium text-[var(--nata-muted)]">
                          {deal.game_name}
                        </span>
                        <span className="mt-1 block line-clamp-2 text-[14px] font-bold leading-snug text-[var(--nata-text)]">
                          {cleanTitle}
                        </span>
                      </span>
                      <NataItemCurrencyIcon
                        gameSlug={deal.game_slug}
                        skuName={deal.title}
                        alt=""
                        size={30}
                      />
                    </span>
                    <span className="nh-perf nh-perf-tight" aria-hidden="true" />
                    <span className="nh-stub-bottom">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="nata-num text-lg font-extrabold text-[var(--nata-text)]">
                          {formatIdr(deal.promo_price_idr)}
                        </span>
                        {deal.discount_pct > 0 ? (
                          <span className="nh-discount nata-num">-{deal.discount_pct}%</span>
                        ) : null}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--nata-muted)]">
                        {deal.original_price_idr > deal.promo_price_idr ? (
                          <span className="nata-num text-[var(--nata-subtle)] line-through">
                            {formatIdr(deal.original_price_idr)}
                          </span>
                        ) : (
                          <span>{en ? "Offer" : "Promo"}</span>
                        )}
                        {remaining !== null ? (
                          <span className="nata-num font-semibold text-[var(--nata-warn-ink)]">
                            {en ? "Left" : "Sisa"} {remaining}
                          </span>
                        ) : null}
                      </span>
                      {ratio !== null ? (
                        <span className="nh-meter mt-2.5" aria-hidden="true">
                          <m.span
                            className="nh-meter-fill"
                            initial={false}
                            animate={{ scaleX: state === "armed" ? 0 : ratio }}
                            transition={
                              state === "armed"
                                ? { duration: 0 }
                                : { duration: 0.7, delay: 0.08 * Math.min(i, 5), ease: CALM_EASE }
                            }
                          />
                        </span>
                      ) : null}
                    </span>
                  </a>
                );
              })}
            </div>
            {deals.length > 3 ? (
              <div className="mt-3 hidden justify-end gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => onScrollBy(-280)}
                  aria-label="Geser paket promo ke kiri"
                  className="nh-icon-btn"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onScrollBy(280)}
                  aria-label="Geser paket promo ke kanan"
                  className="nh-icon-btn"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

export function NataHomeCounterView({
  embeddedInEbrystore = false,
  initialData,
}: {
  embeddedInEbrystore?: boolean;
  initialData?: Awaited<ReturnType<typeof getNataDiscovery>>;
}) {
  const [search, setSearch] = useState("");
  const [initialTab, setInitialTab] = useState<TopupTabKey>("voucher_game");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q) setSearch(q);
    const tab = params.get("tab") as TopupTabKey | null;
    if (tab && VALID_TOPUP_TABS.has(tab)) setInitialTab(tab);
  }, []);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-home", "discovery"],
    initialData,
    queryFn: () => getNataDiscovery(),
    staleTime: 25_000,
    refetchInterval: 60_000,
  });

  return (
    <NataShell
      brand={data?.brand}
      embeddedInEbrystore={embeddedInEbrystore}
      onQuickSearch={setSearch}
      searchValue={search}
      activeNav="topup"
      homeDiscovery
    >
      <LazyMotion features={domMax}>
        <MotionConfig reducedMotion="user">
          <NataHomeCounterInner
            data={data}
            isLoading={isLoading}
            isError={isError}
            onRetry={() => void refetch()}
            search={search}
            onClearSearch={() => setSearch("")}
            initialTab={initialTab}
          />
        </MotionConfig>
      </LazyMotion>
    </NataShell>
  );
}
