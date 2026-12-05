import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_GATEWAY_PROFILES,
  DEFAULT_SCALE_PRICING_POLICY,
  RECOMMENDED_ANTI_BONCOS_POLICY,
  SCALE_ROADMAP_200,
  computeBreakEvenMetrics,
  computeBuyerServiceFee,
  computeGatewayFee,
  computeHybridWithdrawalFee,
  evaluateGuardrailTiers,
  simulatePricingPoint,
} from "../scale-economics";
import {
  PORTAL_HOSTS,
  computePortalHostRedirect,
  defaultPathForPortal,
  isIsolatedPortalHost,
  isTrustedPortalHandoffUrl,
  portalKindFromHost,
  safeTargetPathForPortal,
} from "../portal-domains";
import { isScopeAllowedForTargetPortal } from "../portal-handoff.server";

describe("Scale Produk Economics Engine (Anti-Boncos Math)", () => {
  const midtrans = DEFAULT_GATEWAY_PROFILES.find((p) => p.provider === "midtrans")!;

  it("computes Midtrans Connect tiered gateway fee accurately (< Rp100rb vs >= Rp100rb)", () => {
    // < Rp100.000 -> 0,7% + Rp500
    expect(computeGatewayFee(10_000, midtrans)).toBe(570);
    expect(computeGatewayFee(50_000, midtrans)).toBe(850);
    expect(computeGatewayFee(99_000, midtrans)).toBe(1_193);
    // >= Rp100.000 -> 1%
    expect(computeGatewayFee(100_000, midtrans)).toBe(1_000);
    expect(computeGatewayFee(250_000, midtrans)).toBe(2_500);
    expect(computeGatewayFee(500_000, midtrans)).toBe(5_000);
  });

  it("computes dynamic buyer service fee across flat, percent, and hybrid modes with min/max caps", () => {
    expect(computeBuyerServiceFee(50_000, DEFAULT_SCALE_PRICING_POLICY)).toBe(2_500);

    // Hybrid: 1,5% + Rp1.000, min Rp1.500, max Rp10.000
    expect(computeBuyerServiceFee(10_000, RECOMMENDED_ANTI_BONCOS_POLICY)).toBe(1_500);
    expect(computeBuyerServiceFee(50_000, RECOMMENDED_ANTI_BONCOS_POLICY)).toBe(1_750);
    expect(computeBuyerServiceFee(150_000, RECOMMENDED_ANTI_BONCOS_POLICY)).toBe(3_250);
    expect(computeBuyerServiceFee(500_000, RECOMMENDED_ANTI_BONCOS_POLICY)).toBe(8_500);
    expect(computeBuyerServiceFee(1_000_000, RECOMMENDED_ANTI_BONCOS_POLICY)).toBe(10_000);
  });

  it("detects boncos on flat Rp2.500 + 0% commission and proves Recommended preset has 0 losses across all 8 price tiers", () => {
    const flatEval = evaluateGuardrailTiers("digital_seller", DEFAULT_SCALE_PRICING_POLICY, midtrans);
    expect(flatEval.hasAnyLoss).toBe(true);
    expect(flatEval.worstNetProfit).toBeLessThan(0);

    const safeDigital = evaluateGuardrailTiers(
      "digital_seller",
      RECOMMENDED_ANTI_BONCOS_POLICY,
      midtrans,
    );
    expect(safeDigital.hasAnyLoss).toBe(false);
    expect(safeDigital.lossCount).toBe(0);
    expect(safeDigital.worstNetProfit).toBeGreaterThan(0);

    const safeService = evaluateGuardrailTiers(
      "service_marketplace",
      RECOMMENDED_ANTI_BONCOS_POLICY,
      midtrans,
    );
    expect(safeService.hasAnyLoss).toBe(false);
    expect(safeService.lossCount).toBe(0);

    const sample500k = simulatePricingPoint(
      500_000,
      "service_marketplace",
      RECOMMENDED_ANTI_BONCOS_POLICY,
      midtrans,
    );
    expect(sample500k.buyerFee).toBe(8_500);
    expect(sample500k.commissionFee).toBe(50_000);
    expect(sample500k.merchantGatewayFee).toBe(5_085);
    expect(sample500k.platformNet).toBe(53_415);
  });

  it("computes hybrid withdrawal fee and break-even metrics accurately", () => {
    expect(computeHybridWithdrawalFee(100_000, 0, 4_000)).toEqual({ fee: 4_000, net: 96_000 });
    expect(computeHybridWithdrawalFee(100_000, 1_500, 0)).toEqual({ fee: 15_000, net: 85_000 });

    const be = computeBreakEvenMetrics({
      totalOpexIdr: 2_000_000,
      currentNetContributionIdr: 1_000_000,
      avgNetTakeRateRatio: 0.07,
      avgOrderValueIdr: 50_000,
    });
    expect(be.coveragePercent).toBe(50);
    expect(be.remainingOpexIdr).toBe(1_000_000);
    expect(be.isProfitable).toBe(false);
    expect(be.estimatedGmvNeededIdr).toBeGreaterThan(14_000_000);
    expect(be.estimatedOrdersNeeded).toBeGreaterThan(280);
  });

  it("maps all 200 features across 10 balanced domains", () => {
    expect(SCALE_ROADMAP_200).toHaveLength(10);
    const total = SCALE_ROADMAP_200.reduce(
      (s, d) => s + d.activeP0 + d.plannedP1 + d.plannedP2,
      0,
    );
    expect(total).toBe(200);
  });
});

describe("Portal Isolation & Security for scaleproduk.ebrystore.my.id", () => {
  it("isolates scaleproduk.ebrystore.my.id routing and blocks cross-portal path traversal", () => {
    expect(PORTAL_HOSTS.scale).toBe("scaleproduk.ebrystore.my.id");
    expect(portalKindFromHost("scaleproduk.ebrystore.my.id")).toBe("scale");
    expect(isIsolatedPortalHost("scaleproduk.ebrystore.my.id")).toBe(true);
    expect(defaultPathForPortal("scale")).toBe("/as/scale");

    expect(computePortalHostRedirect("scaleproduk.ebrystore.my.id", "/")).toBe(
      "https://scaleproduk.ebrystore.my.id/as/scale",
    );
    expect(computePortalHostRedirect("scaleproduk.ebrystore.my.id", "/as/scale/tarif")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/scale/tarif")).toBe(
      "https://scaleproduk.ebrystore.my.id/as/scale/tarif",
    );
    expect(computePortalHostRedirect("scaleproduk.ebrystore.my.id", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/admin",
    );
    expect(computePortalHostRedirect("scaleproduk.ebrystore.my.id", "/produk")).toBe(
      "https://app.ebrystore.my.id/produk",
    );

    expect(safeTargetPathForPortal("scale", "/as/scale/laba-rugi")).toBe("/as/scale/laba-rugi");
    expect(safeTargetPathForPortal("scale", "/as/scale/../../admin")).toBe("/as/scale");
    expect(
      isTrustedPortalHandoffUrl("https://scaleproduk.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(true);
    expect(
      isTrustedPortalHandoffUrl("https://scaleproduk.ebrystore.my.id.evil.com/as/portal-handoff"),
    ).toBe(false);
  });

  it("enforces privilege boundary: Studio scope (`see`) cannot escalate to Scale Produk", () => {
    expect(isScopeAllowedForTargetPortal("see", "scale")).toBe(false);
    expect(isScopeAllowedForTargetPortal("admin", "scale")).toBe(true);
  });

  it("enforces SQL RLS, hard CHECK caps, and UI accessibility/hygiene contracts", () => {
    const migration = readFileSync(
      "supabase/migrations/20261205080000_scale_produk_economics_engine.sql",
      "utf8",
    );
    expect(migration).toContain("CREATE OR REPLACE FUNCTION public.compute_buyer_service_fee");
    expect(migration).toContain("'digital_commission'");
    expect(migration).toContain("ALTER TABLE public.gateway_fee_profiles ENABLE ROW LEVEL SECURITY");
    expect(migration).toContain(
      "ALTER TABLE public.platform_operating_expenses ENABLE ROW LEVEL SECURITY",
    );
    expect(migration).toContain("REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE public.gateway_fee_profiles");
    expect(migration).toContain("withdrawals_fee_amount_hybrid_check");

    const scaleRoute = readFileSync("src/routes/as/scale/route.tsx", "utf8");
    const scaleUi = readFileSync("src/components/scale/scale-ui.tsx", "utf8");
    const scaleFns = readFileSync("src/lib/scale-economics.functions.ts", "utf8");
    const scaleDomainFns = readFileSync("src/lib/scale-domains.functions.ts", "utf8");
    const scaleNav = readFileSync("src/lib/scale-nav.ts", "utf8");
    expect(scaleRoute).toContain("adminPortalVerified");
    expect(scaleRoute).toContain("noindex, nofollow, noarchive");
    expect(scaleRoute).toContain('aria-current={active ? "page" : undefined}');
    expect(scaleRoute).toContain("<aside");
    expect(scaleRoute).toContain("Ctrl+K");
    expect(scaleNav).toContain("/as/scale/gateway");
    expect(scaleNav).toContain("/as/scale/escrow");
    expect(scaleNav).toContain("/as/scale/promo");
    expect(scaleNav).toContain("/as/scale/analitik");
    expect(scaleNav).toContain("/as/scale/seller-ops");
    expect(scaleNav).toContain("/as/scale/fraud");
    expect(scaleUi).toContain('role="region"');
    expect(scaleUi).toContain("tabIndex={0}");
    expect(scaleFns).toContain("readAdminPortalState");
    expect(scaleFns).toContain("writeAudit");
    expect(scaleFns).toContain(".strict()");
    expect(scaleDomainFns).toContain("readAdminPortalState");
    expect(scaleDomainFns).toContain(".strict()");
    expect(scaleRoute).not.toContain("\u2014");
    expect(scaleUi).not.toContain("\u2014");
    expect(scaleDomainFns).not.toContain("\u2014");
  });
});
