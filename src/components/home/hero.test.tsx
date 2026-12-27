import { readFileSync, statSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  settings: null as Record<string, unknown> | null,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search: _search,
    ...props
  }: ComponentProps<"a"> & { to: string; search?: unknown }) =>
    createElement("a", { ...props, href: to }),
  useRouterState: (opts?: { select?: (s: unknown) => unknown }) => {
    const routerState = { matches: [{ loaderData: { values: state.settings } }] };
    return opts?.select ? opts.select(routerState) : routerState;
  },
}));

import { HomeHero, PromoBannerCarousel } from "./hero";
import { PillarShowcase } from "./pillar-showcase";
import { EcosystemCapsules } from "./ecosystem-capsules";
import { SaasEtalaseHeader } from "./saas-etalase-header";
import { SellerJoinSection } from "./home-hero";
import { FaqSection, TrackingPreviewSection } from "./sections";
import { ShimmerButton } from "@/components/ui/shimmer-button";
import { ScrollProgressBar, SlidingNumber } from "@/components/home/motion-primitives";
import { homeBannerSlides } from "@/lib/website-settings";

beforeEach(() => {
  state.settings = null;
});

describe("HomeHero (Dark Precision)", () => {
  it("renders one display heading, centered CTAs, real app window, QRIS strip, APK link, and honest fallback without fake metrics", () => {
    const html = renderToStaticMarkup(<HomeHero />);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('aria-labelledby="hero-heading"');
    expect(html).toContain("Jualan digital, konten, dan chat pembeli. Satu tempat.");
    expect(html).toContain("ala WhatsApp");
    expect(html).toContain('href="/auth"');
    expect(html).toContain("Mulai gratis");
    expect(html).toContain('href="#etalase-langsung"');
    expect(html).toContain('href="#download-app"');
    expect(html).toContain('href="#bukti-testimoni"');
    expect(html).toContain(
      "Setiap toko ditinjau sebelum tayang, setiap transaksi dilindungi escrow Ebrystore.",
    );
    expect(html).toContain('href="/terasppob"');
    expect(html).toContain("Unduh APK");
    expect(html).toContain("QRIS, Saldo &amp; escrow aktif");
    expect(html).toContain("Bayar lewat QRIS dari aplikasi apa pun");
    for (const label of ["DANA", "OVO", "GoPay", "ShopeePay", "m-Banking"]) {
      expect(html).toContain(label);
    }
    for (const icon of [
      "dana.webp",
      "ovo.webp",
      "gopay.webp",
      "shopeepay.webp",
      "bca-mobile.webp",
      "livin-mandiri.webp",
      "brimo.webp",
    ]) {
      expect(html).toContain(`/images/payments/${icon}`);
      expect(statSync(`public/images/payments/${icon}`).size).toBeGreaterThan(500);
    }
    expect(html).toContain('role="img"');
    expect(html).toContain("hp-window");
    expect(html).toContain("astryx-button");
    expect(html).not.toContain("astryx-segmented-control");
    expect(html).not.toMatch(/2\.3M|98%|min-h-screen|h-screen|100vh|—/);
  });

  it("renders real database catalog counts, real products in the app window without links, and authenticated CTA", () => {
    const html = renderToStaticMarkup(
      <HomeHero
        isAuthenticated
        stats={{
          productCount: 18,
          serviceCount: 7,
          activeStoreCount: 6,
          publicThreadCount: 14,
          error: null,
        }}
        previewProducts={[
          {
            id: "p-1",
            name: "Template UI Kit",
            slug: "template-ui-kit",
            thumbnail_url: null,
            price: 90000,
            discount_price: 75000,
            sold_count: 5,
            store_name: "Studio Karya",
            store_slug: "studio-karya",
            store_logo_url: null,
            is_official: false,
            store_rating: 4.9,
            store_presence: { online: true, lastSeenAt: null },
          },
        ]}
      />,
    );
    expect(html).toContain("Buka Teras");
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain("25 produk &amp; jasa");
    expect(html).toContain("dari 6 toko");
    expect(html).toContain("Template UI Kit");
    expect(html).toMatch(/75[.]000/);
    expect(html).not.toContain('href="/produk/template-ui-kit"');
    expect(html).not.toContain("—");
  });

  it("renders accessible native scroll-snap PromoBannerCarousel with LCP fetchPriority when admin banners exist", () => {
    const u1 = "0f8f86a1-2b3c-4d5e-6f70-8a9b0c1d2e3f";
    const u2 = "1f8f86a1-2b3c-4d5e-6f70-8a9b0c1d2e3f";
    const slides = homeBannerSlides({
      home_banner_image_url: `/api/public/catalog-image/branding/home/${u1}.png`,
      home_banner_mobile_image_url: `/api/public/catalog-image/branding/home/${u1}.webp`,
      home_banner_alt: "Promo Ebrystore",
      home_banner_slides: [
        {
          imageUrl: `/api/public/catalog-image/branding/home/${u2}.png`,
          mobileUrl: "",
          alt: "Promo Kedua",
        },
      ],
    });
    const html = renderToStaticMarkup(<PromoBannerCarousel slides={slides} posX={50} posY={50} />);
    expect(html).toContain('aria-roledescription="carousel"');
    expect(html).toContain('aria-roledescription="slide"');
    expect(html).toContain('aria-label="Slide 1 dari 2"');
    expect(html).toContain('aria-label="Slide 2 dari 2"');
    expect(html).toContain('aria-label="Slide promo sebelumnya"');
    expect(html).toContain('aria-label="Slide promo berikutnya"');
    expect(html).toContain('aria-label="Pilih slide promo"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain('fetchPriority="high"');
    expect(html).toContain('fetchPriority="low"');
    expect(html).toContain('loading="lazy"');
  });
});

describe("SaaS Homepage 3-pillar supporting sections", () => {
  it("keeps home copy free of repeated pillar cards, internal jargon, fictional stores, and mixed address forms", () => {
    const sections = [
      renderToStaticMarkup(<HomeHero />),
      renderToStaticMarkup(
        <PillarShowcase activePillar="marketplace" onSelectPillar={vi.fn()} />,
      ),
      renderToStaticMarkup(<EcosystemCapsules stats={null} />),
      renderToStaticMarkup(<SaasEtalaseHeader />),
      renderToStaticMarkup(<SellerJoinSection />),
      renderToStaticMarkup(<TrackingPreviewSection />),
    ].join("\n");
    expect(sections).not.toMatch(/\bAnda\b/);
    expect(sections).not.toContain("Toko Terverifikasi");
    expect(sections).not.toContain("Alur Sinkronisasi Server");
    expect(sections).not.toContain("3 dalam 1");
    expect(sections).not.toContain("Pesanan real-time");
    expect(sections).not.toContain("REKBER OTOMATIS");
    expect(sections).not.toContain("—");

    const appSrc = readFileSync("src/components/home/mobile-app-download.tsx", "utf8");
    expect(appSrc).not.toContain("MyPay");
    expect(appSrc).not.toContain("14 MB");

    const routeSrc = readFileSync("src/routes/index.tsx", "utf8");
    expect(routeSrc).not.toContain("<EcosystemStrip");
  });

  it("renders PillarShowcase as asymmetric numbered rows with UI crops and no duplicated product links", () => {
    const html = renderToStaticMarkup(
      <PillarShowcase
        sampleProduct={{
          id: "p-1",
          name: "Template UI Kit",
          slug: "template-ui-kit",
          thumbnail_url: null,
          price: 90000,
          discount_price: 75000,
          sold_count: 5,
          store_name: "Studio Karya",
          store_slug: "studio-karya",
          store_logo_url: null,
          is_official: false,
          store_rating: 4.9,
          store_presence: { online: true, lastSeenAt: null },
        }}
      />,
    );
    expect(html).toContain('id="pilar-ekosistem"');
    expect(html).toContain("Dari kiriman Teras sampai dana cair");
    expect(html).toContain("Teras &amp; Klip");
    expect(html).toContain("Marketplace &amp; Escrow");
    expect(html).toContain("Chat Toko");
    expect(html).toContain("Template UI Kit");
    expect(html).toMatch(/75[.]000/);
    expect(html.match(/<li\b/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).not.toContain('href="/produk/template-ui-kit"');
    expect(html).not.toContain("—");
  });

  it("renders EcosystemCapsules as a borderless stat band with real counts or honest mechanism fallbacks", () => {
    const emptyHtml = renderToStaticMarkup(<EcosystemCapsules stats={null} />);
    expect(emptyHtml).toContain("Instan");
    expect(emptyHtml).toContain("Escrow");
    expect(emptyHtml).toContain("QRIS");
    expect(emptyHtml).toContain("24/7");
    expect(emptyHtml).not.toContain("astryx-card");
    expect(emptyHtml).not.toMatch(/98%|200\+|—/);

    const populatedHtml = renderToStaticMarkup(
      <EcosystemCapsules
        stats={{
          productCount: 42,
          serviceCount: 11,
          activeStoreCount: 9,
          publicThreadCount: 27,
          error: null,
        }}
      />,
    );
    expect(populatedHtml).toContain("53");
    expect(populatedHtml).toContain("9");
    expect(populatedHtml).toContain("27");
    expect(populatedHtml).toContain("<dl");
    expect(populatedHtml).not.toContain("—");
  });

  it("home motion stays calm: one-shot in-view demos, final state in SSR, no loops or layout-animating width", () => {
    const primitives = readFileSync("src/components/home/motion-primitives.tsx", "utf8");
    expect(primitives).toContain("export function useOnceReveal");
    expect(primitives).toContain("observer.disconnect()");

    const capsules = readFileSync("src/components/home/ecosystem-capsules.tsx", "utf8");
    expect(capsules).toContain("<SlidingNumber");

    const pillar = readFileSync("src/components/home/pillar-showcase.tsx", "utf8");
    const rating = readFileSync("src/components/home/platform-rating-section.tsx", "utf8");
    for (const src of [pillar, rating]) {
      expect(src).toContain("useOnceReveal");
      expect(src).toContain("initial={false}");
      expect(src).not.toMatch(/repeat:\s*Infinity|type:\s*"spring"[^}]*bounce/);
    }
    expect(pillar).toContain("pathLength");
    expect(rating).not.toContain("transition-[width]");

    // SSR selalu merender keadaan akhir (konten tidak tersangkut tersembunyi)
    const pillarHtml = renderToStaticMarkup(<PillarShowcase />);
    expect(pillarHtml).toContain("Dana cair ke seller");
    expect(pillarHtml).toContain("Bisa, langsung terpotong.");
    expect(pillarHtml).toContain(">24<");
    expect(pillarHtml).not.toMatch(/opacity:\s*0[;"]/);
  });

  it("renders TrackingPreviewSection, native details FaqSection, and SellerJoinSection cleanly in SSR", () => {
    const trackingHtml = renderToStaticMarkup(<TrackingPreviewSection />);
    expect(trackingHtml).toContain("Pantau pesanan tanpa");
    expect(trackingHtml).toContain('href="/dashboard/pesanan"');
    expect(trackingHtml).toContain("Putar simulasi");
    expect(trackingHtml).not.toContain("—");

    const faqHtml = renderToStaticMarkup(<FaqSection />);
    expect(faqHtml).toContain("<details");
    expect(faqHtml).toContain("<summary");
    expect(faqHtml).toContain("Buka semua");
    expect(faqHtml).toContain('aria-expanded="false"');
    expect(faqHtml).not.toContain("—");

    const sellerHtml = renderToStaticMarkup(
      <SellerJoinSection stores={[{ name: "Studio Karya", slug: "studio-karya" }]} />,
    );
    expect(sellerHtml).toContain("Punya produk digital atau jasa untuk");
    expect(sellerHtml).toContain("Studio Karya");
    expect(sellerHtml).not.toContain("Jeda animasi latar WebGL");
    expect(sellerHtml).not.toContain("—");

    const etalaseHeaderHtml = renderToStaticMarkup(<SaasEtalaseHeader />);
    expect(etalaseHeaderHtml).toContain("Etalase langsung dari kreator dan toko aktif");
    expect(etalaseHeaderHtml).toContain("Isi pulsa, paket data, dan token PLN");
    expect(etalaseHeaderHtml).not.toContain("Produk Digital Instan");
    expect(etalaseHeaderHtml).not.toContain("Jasa Seller Ber-Escrow");
    expect(etalaseHeaderHtml).not.toContain("—");
  });
});

describe("ShimmerButton opt-in link composition", () => {
  it("preserves the default button element and its content", () => {
    const html = renderToStaticMarkup(<ShimmerButton>Continue</ShimmerButton>);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain("Continue</button>");
    expect(html).not.toContain("<a");
  });

  it("puts the shimmer inside a single link and merges its styles without swallowing link props", () => {
    const html = renderToStaticMarkup(
      <ShimmerButton asChild className="min-h-12" background="#ffffff">
        <a href="/produk" className="font-semibold" aria-label="Jelajahi produk">
          Jelajahi produk
        </a>
      </ShimmerButton>,
    );
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/produk"');
    expect(html).toContain('aria-label="Jelajahi produk"');
    expect(html).toContain("min-h-12");
    expect(html).toContain("font-semibold");
    expect(html).toContain("animate-shimmer-slide");
    expect(html).toContain("inset-[var(--cut)]");
    expect(html).not.toContain("<button");
    expect(html).not.toContain('type="button"');
  });
});

describe("Home Astryx Full Redesign & Anti-Slop Craft Guards", () => {
  it("uses real Astryx components and strips nested bezels, grids, meshes, infinite BorderTrail, decorative WebGL, and footer watermark", () => {
    const heroHtml = renderToStaticMarkup(<HomeHero />);
    expect(heroHtml).toContain("astryx-button");
    expect(heroHtml).toContain("hp-window");
    expect(heroHtml).toContain("hp-display");
    expect(heroHtml).not.toContain("astryx-card");
    expect(heroHtml).not.toContain("saas-hero-canvas");
    expect(heroHtml).not.toContain("saas-bezel-stage");
    expect(heroHtml).not.toContain("saas-stage-card");
    expect(heroHtml).not.toContain("saas-btn-primary");
    expect(heroHtml).not.toContain("ebry-patterncraft-grid");
    expect(heroHtml).not.toContain("ebry-feral-mesh");
    expect(heroHtml).not.toContain("ebry-border-trail-beam");
    expect(heroHtml).not.toContain("ebry-spotlight-surface");
    expect(heroHtml).not.toContain("home-sticky-note");
    expect(heroHtml).not.toContain("home-studio-dots");
    expect(heroHtml).not.toContain("text-muted-foreground/75");
    expect(heroHtml).toContain('href="/terasppob"');

    const etalaseHtml = renderToStaticMarkup(<SaasEtalaseHeader />);
    expect(etalaseHtml).toContain("TerasPPOB");
    expect(etalaseHtml).toContain('href="/terasppob"');
    expect(etalaseHtml).not.toContain("astryx-card");
    expect(etalaseHtml).toContain("astryx-button");
    expect(etalaseHtml).not.toContain("saas-bezel-stage");
    expect(etalaseHtml).not.toContain("ebry-patterncraft-grid");
    expect(etalaseHtml).not.toContain("backdrop-blur");
    expect(etalaseHtml).not.toContain("home-nexiron-dark");

    const sellerHtml = renderToStaticMarkup(<SellerJoinSection />);
    expect(sellerHtml).toContain("astryx-button");
    expect(sellerHtml).not.toContain("saas-bezel-stage");
    expect(sellerHtml).not.toContain("ebry-patterncraft-grid");
    expect(sellerHtml).not.toContain("backdrop-blur");
    expect(sellerHtml).not.toContain("home-nexiron-dark");
    expect(sellerHtml).not.toContain("—");

    const progressHtml = renderToStaticMarkup(<ScrollProgressBar />);
    expect(progressHtml).toContain("ebry-scroll-progress-bar");

    const numHtml = renderToStaticMarkup(
      <SlidingNumber value={1250} prefix="Total " suffix=" produk" />,
    );
    expect(numHtml).toContain("Total 1.250 produk");

    const homeFiles = [
      "src/routes/index.tsx",
      "src/components/home/home-astryx.tsx",
      "src/components/home/home-product-card.tsx",
      "src/components/home/hero-app-window.tsx",
      "src/components/home/hero.tsx",
      "src/components/home/pillar-showcase.tsx",
      "src/components/home/ecosystem-capsules.tsx",
      "src/components/home/saas-etalase-header.tsx",
      "src/components/home/featured-sellers.tsx",
      "src/components/home/home-hero.tsx",
      "src/components/home/mobile-app-download.tsx",
      "src/components/home/platform-rating-section.tsx",
      "src/components/home/testimonial-proof-section.tsx",
      "src/components/home/live-order-scroll-toast.tsx",
      "src/components/site-footer.tsx",
    ];
    for (const file of homeFiles) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} must not contain em dash`).not.toContain("\u2014");
      expect(src, `${file} must not import Sparkles or Zap`).not.toMatch(/\b(Sparkles|Zap)\b/);
      expect(src, `${file} must not render EbryWebglSurface`).not.toContain("EbryWebglSurface");
      expect(src, `${file} must not hardcode pure black #111418`).not.toContain("#111418");
      expect(src, `${file} must not nest bezels`).not.toContain("saas-bezel-stage");
    }

    const indexSrc = readFileSync("src/routes/index.tsx", "utf8");
    expect(indexSrc).toContain("<HomeAstryxProvider>");
    expect(indexSrc).toContain('<PageShell tone="precision">');
    expect(indexSrc).not.toContain("ReviewMarqueeSection");
    expect(indexSrc).not.toContain("<TrackingPreviewSection");
    expect(indexSrc.indexOf("<HomeHero")).toBeLessThan(indexSrc.indexOf("<PillarShowcase"));
    expect(indexSrc.indexOf("<PillarShowcase")).toBeLessThan(indexSrc.indexOf("<SaasEtalaseHeader"));

    const footerSrc = readFileSync("src/components/site-footer.tsx", "utf8");
    expect(footerSrc).not.toContain("home-footer-watermark");
    expect(footerSrc).not.toContain("home-float-card");

    const homeAstryxCss = readFileSync("src/components/home/home-astryx.css", "utf8");
    expect(homeAstryxCss).toContain('@import "@astryxdesign/core/astryx.css"');
    expect(homeAstryxCss).toContain('@import "@astryxdesign/theme-neutral/theme.css"');
    expect(homeAstryxCss).toContain("forced-colors: active");
    expect(homeAstryxCss).toContain(".home-precision");
    expect(homeAstryxCss).toContain("#c6f432");

    const stylesSrc = readFileSync("src/styles.css", "utf8");
    expect(stylesSrc).toContain("animation-timeline: scroll(root block)");
    expect(stylesSrc).toContain("animation-timeline: view(block)");
    expect(stylesSrc).toContain(
      "@supports ((animation-timeline: view()) and (animation-range: entry))",
    );
    expect(stylesSrc).not.toContain(".home-nexiron-dark");
  });
});
