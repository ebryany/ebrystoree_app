import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function readRel(rel: string) {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("Wave 1: Home Hero Official Payment Icons, Teras Precision UI, Top-Up Vault, and Sidebar Cart", () => {
  it("serves all 7 self-hosted official payment app WebP icons in Home Hero without fetchpriority='low'", () => {
    const expectedFiles = [
      "public/images/payments/dana.webp",
      "public/images/payments/ovo.webp",
      "public/images/payments/gopay.webp",
      "public/images/payments/shopeepay.webp",
      "public/images/payments/bca-mobile.webp",
      "public/images/payments/livin-mandiri.webp",
      "public/images/payments/brimo.webp",
    ];

    for (const rel of expectedFiles) {
      const abs = resolve(process.cwd(), rel);
      expect(existsSync(abs), `${rel} harus ada`).toBe(true);
      expect(statSync(abs).size, `${rel} harus valid dan non-kosong`).toBeGreaterThan(500);
    }

    const heroSrc = readRel("src/components/home/hero.tsx");
    expect(heroSrc).toContain("/images/payments/dana.webp");
    expect(heroSrc).toContain("/images/payments/ovo.webp");
    expect(heroSrc).toContain("/images/payments/gopay.webp");
    expect(heroSrc).toContain("/images/payments/shopeepay.webp");
    expect(heroSrc).toContain("/images/payments/bca-mobile.webp");
    expect(heroSrc).toContain("/images/payments/livin-mandiri.webp");
    expect(heroSrc).toContain("/images/payments/brimo.webp");
    expect(heroSrc).toContain('loading="lazy"');
    expect(heroSrc).toContain('decoding="async"');
    expect(heroSrc).not.toContain('fetchPriority="low"');
    expect(heroSrc).not.toContain('fetchpriority="low"');
    expect(heroSrc).not.toContain("\u2014");
  });

  it("redesigned Teras Story Tray with full-bleed Buat Story card, @container 3-action Quick-Launch, and zero decorative dot", () => {
    const traySrc = readRel("src/components/threads/teras-story-tray.tsx");
    const composerSrc = readRel("src/components/threads/teras-story-composer.tsx");

    expect(traySrc).toContain("@container/story-empty");
    expect(traySrc).toContain("overscroll-x-contain");
    expect(traySrc).toContain("Mulai sorotan 24 jam di Teras");
    expect(traySrc).toContain("Aktif 24 jam");
    expect(traySrc).toContain("Foto / Video");
    expect(traySrc).toContain("Kanvas Teks");
    expect(traySrc).toContain("Story Produk");
    expect(traySrc).toContain('openComposerWith("image", "commerce")');
    expect(traySrc).toContain("initialStickerPanel={composerStickerPanel}");
    // Decorative non-live status dot must be eliminated
    expect(traySrc).not.toContain("size-1.5 rounded-full");
    expect(traySrc).not.toContain("\u2014");

    expect(composerSrc).toContain("initialStickerPanel");
    expect(composerSrc).toContain("setStickerPanel(initialStickerPanel)");
    expect(composerSrc).not.toContain("\u2014");
  });

  it("redesigned Pop-Up Isi Saldo with adaptive light-safe Balance Header, Top Layer overscroll containment, and constant-border choice cards", () => {
    const sheetSrc = readRel("src/components/ebry/topup-sheet-dialog.tsx");
    const panelSrc = readRel("src/components/ebry/topup-panel.tsx");

    expect(sheetSrc).toContain("<dialog");
    expect(sheetSrc).toContain("dialog.showModal()");
    expect(sheetSrc).toContain('closedby: "any"');
    expect(sheetSrc).toContain("overscroll-contain");
    expect(sheetSrc).toContain("backdrop:overscroll-contain");
    expect(sheetSrc).toContain("sm:my-auto");
    expect(sheetSrc).toContain("bg-surface/75");
    expect(sheetSrc).not.toContain("bg-[#08090A]");
    expect(sheetSrc).toContain("Estimasi setelah isi");
    expect(sheetSrc).toContain("/images/payments/dana.webp");
    expect(sheetSrc).toContain("/images/payments/shopeepay.webp");
    expect(sheetSrc).toContain("onAmountChange={setSelectedAmount}");
    expect(sheetSrc).toContain("TopUpReceiptTicket");
    expect(sheetSrc).not.toContain('role="dialog"');
    expect(sheetSrc).not.toContain("aria-modal");
    expect(sheetSrc).not.toContain("\u2014");

    expect(panelSrc).toContain("onAmountChange?: (amount: number) => void");
    expect(panelSrc).toContain("border-2");
    expect(panelSrc).toContain("bg-[#C6F432]");
    expect(panelSrc).toContain("Biaya Rp0");
    expect(panelSrc).toContain("QrCodeIcon");
    expect(panelSrc).toContain("LandmarkIcon");
    expect(panelSrc).toContain("WalletIcon");
    expect(panelSrc).toContain("createCreditTopup");
    expect(panelSrc).toContain("checkCreditTopup");
    expect(panelSrc).toContain("useQrisAutoDetect");
    expect(panelSrc).not.toContain("\u2014");
  });

  it("integrates Keranjang in Teras Desktop Rail, tablet tabs, mobile drawer, and /dashboard/keranjang route", () => {
    const navRailSrc = readRel("src/components/threads/threads-nav-rail.tsx");
    const dashboardLayoutSrc = readRel("src/routes/_authenticated/dashboard.tsx");
    const drawerSrc = readRel("src/components/threads/teras-social-drawer.tsx");
    const dashboardCartRouteSrc = readRel("src/routes/_authenticated/dashboard.keranjang.tsx");
    const standaloneCartRouteSrc = readRel("src/routes/keranjang.tsx");
    const cartViewSrc = readRel("src/components/ebry/cart-workspace-view.tsx");
    const routeTreeSrc = readRel("src/routeTree.gen.ts");

    expect(navRailSrc).toContain("SocialCartIcon");
    expect(navRailSrc).toContain("MetaCartIcon");
    expect(navRailSrc).toContain('to="/dashboard/keranjang"');
    expect(navRailSrc).toContain("cartCount");
    expect(navRailSrc).not.toContain("\u2014");

    expect(dashboardLayoutSrc).toContain('to: "/dashboard/keranjang", label: "Keranjang"');
    expect(dashboardLayoutSrc).toContain("cartCount={cart.count}");
    expect(dashboardLayoutSrc).toContain("hydrateCart()");
    expect(dashboardLayoutSrc).toContain("setCartOwner(");

    expect(drawerSrc).toContain('to="/dashboard/keranjang"');
    expect(drawerSrc).toContain("MetaCartIcon");

    expect(dashboardCartRouteSrc).toContain('createFileRoute("/_authenticated/dashboard/keranjang")');
    expect(dashboardCartRouteSrc).toContain('<CartWorkspaceView variant="dashboard" />');
    expect(standaloneCartRouteSrc).toContain('<CartWorkspaceView variant="standalone" />');
    expect(cartViewSrc).toContain("validateCartItems");
    expect(cartViewSrc).toContain("setCartOwner(");
    expect(cartViewSrc).not.toContain("\u2014");

    expect(routeTreeSrc).toContain("/_authenticated/dashboard/keranjang");
    expect(routeTreeSrc).toContain("/dashboard/keranjang");
  });

  it("upgrades custom Teras icons to Ebry Precision Duotone and keeps all 13 ebrystore-* skills valid", () => {
    const brandSrc = readRel("src/components/threads/teras-brand.tsx");
    const composerSrc = readRel("src/components/threads/thread-composer.tsx");

    expect(brandSrc).toContain("--ebry-ic-body");
    expect(brandSrc).toContain("--ebry-ic-detail");
    expect(brandSrc).toContain('shapeRendering="geometricPrecision"');
    expect(brandSrc).not.toContain("\u2014");

    expect(composerSrc).toContain("<TerasReelsIcon active");
    expect(composerSrc).toContain("<TerasProductIcon active");
    expect(composerSrc).toContain("Produk &amp; Jasa");
    expect(composerSrc).not.toContain("Sparkles");
    expect(composerSrc).not.toContain("<Zap");

    const skillNames = [
      "ebrystore-orchestrator",
      "ebrystore-codebase-discovery",
      "ebrystore-product-requirements",
      "ebrystore-system-design",
      "ebrystore-frontend-engineering",
      "ebrystore-backend-api",
      "ebrystore-database-engineering",
      "ebrystore-security-engineering",
      "ebrystore-commerce-payment",
      "ebrystore-qa-engineering",
      "ebrystore-debugging-refactoring",
      "ebrystore-performance-reliability",
      "ebrystore-devops-release",
    ];
    for (const skill of skillNames) {
      const content = readRel(`.agents/skills/${skill}/SKILL.md`);
      expect(content.startsWith("---"), `${skill} wajib memiliki YAML frontmatter`).toBe(true);
      expect(content, `${skill} wajib merujuk ebrystore.com`).toContain("ebrystore.com");
    }
  });
});
