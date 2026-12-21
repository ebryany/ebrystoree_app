import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Global Anti-Slop Cleanup (Wave A)", () => {
  it("FinalCtaSection di sections.tsx bebas bg-hero-gradient dan blur-2xl glow orb", () => {
    const code = readFileSync("src/components/home/sections.tsx", "utf8");
    expect(code).not.toMatch(/bg-hero-gradient/);
    expect(code).not.toMatch(/\bblur-(2xl|3xl)\b/);
  });

  it("catalog-cards.tsx, scale/promo.tsx, dan scale/tarif.tsx bebas ikon Sparkles AI slop", () => {
    for (const file of [
      "src/components/home/catalog-cards.tsx",
      "src/routes/as/scale/promo.tsx",
      "src/routes/as/scale/tarif.tsx",
    ]) {
      const code = readFileSync(file, "utf8");
      expect(code, `${file} masih memakai Sparkles`).not.toMatch(/\bSparkles\b/);
    }
    const catalogCode = readFileSync("src/components/home/catalog-cards.tsx", "utf8");
    expect(catalogCode).not.toContain("\u2014");
  });

  it("BalanceCard di ebry/cards.tsx bebas linear-gradient dekoratif dan blur-2xl", () => {
    const code = readFileSync("src/components/ebry/cards.tsx", "utf8");
    expect(code).not.toMatch(/linear-gradient\(/);
    expect(code).not.toMatch(/\bblur-(2xl|3xl)\b/);
    expect(code).not.toMatch(/\bLiquidGlassCard\b/);
  });

  it("online-status.tsx bebas animate-ping dekoratif tanpa henti", () => {
    const code = readFileSync("src/components/ebry/online-status.tsx", "utf8");
    expect(code).not.toMatch(/\banimate-ping\b/);
  });

  it("Dialog rating & testimoni Home bebas shadow-2xl berlebihan", () => {
    for (const file of [
      "src/components/home/platform-rating-section.tsx",
      "src/components/home/testimonial-proof-section.tsx",
    ]) {
      const code = readFileSync(file, "utf8");
      expect(code, `${file} masih memakai shadow-2xl`).not.toMatch(/\bshadow-2xl\b/);
    }
  });
});

describe("TerasPPOB (/terasppob) Precision SaaS Adaptive Light/Dark Redesign (Wave B)", () => {
  it("natagamestore.css menyediakan tema adaptif Light Porcelain + Dark Obsidian dan tab underline non-warna", () => {
    const css = readFileSync("src/styles/natagamestore.css", "utf8");
    expect(css).toContain('.nata-root[data-nata-theme="light"]');
    expect(css).toContain("color-scheme: only light");
    expect(css).toContain("color-scheme: only dark");
    expect(css).toContain('.nata-tab-btn[aria-selected="true"]::after');
    expect(css).toContain("container-type: inline-size");
    expect(css).not.toContain("\u2014");
  });

  it("nata-shell.tsx default Light saat embeddedInEbrystore, memiliki toggle Light/Dark dan pintasan '/'", () => {
    const shell = readFileSync("src/components/natagamestore/nata-shell.tsx", "utf8");
    expect(shell).toContain("data-nata-theme={theme}");
    expect(shell).toContain('embeddedInEbrystore ? "light" : "dark"');
    expect(shell).toContain("natagamestore.theme.v1");
    expect(shell).toContain("toggleTheme");
    expect(shell).toMatch(/e\.key\s*!==\s*"\/"/);
    expect(shell).not.toMatch(/bg-\[#08090a\]|bg-\[#0b0c0e\]|bg-\[#141518\]/);
  });

  it("nata-home-view.tsx bebas ikon Zap AI slop, bebas badge Promo palsu pada semua game, dan bebas gradient inline", () => {
    const home = readFileSync("src/components/natagamestore/nata-home-view.tsx", "utf8");
    expect(home).not.toMatch(/\bZap\b/);
    expect(home).not.toMatch(/linear-gradient\(/);
    expect(home).not.toContain("|| game.is_popular");
    expect(home).toContain("gameSlugsWithPromo.has(game.slug)");
    expect(home).toContain("Top Up Kilat");
  });

  it("terasppob.tsx memakai theme-color terang #fbfbfa yang serasi dengan Porcelain Light", () => {
    const route = readFileSync("src/routes/terasppob.tsx", "utf8");
    expect(route).toContain("#fbfbfa");
    expect(route).toContain("embeddedInEbrystore");
  });
});
