import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildDailySalesTrend, normalizeStoreFinances } from "@/lib/seller-finances";

describe("Seller finances schema compatibility & reseller-only product gating", () => {
  it("normalizes live get_store_finances payload (available/held/reserved without released_trend)", () => {
    const result = normalizeStoreFinances({
      available: 125000,
      ledger_balance: 150000,
      held: 45000,
      held_digital: 30000,
      held_service: 15000,
      reserved: 25000,
      released_total: 500000,
      payout_total: 350000,
      refund_total: 0,
    });

    expect(result).toEqual({
      available: 125000,
      held: 45000,
      heldDigital: 30000,
      heldService: 15000,
      reserved: 25000,
      releasedTotal: 500000,
      releasedTrend: null,
    });
  });

  it("normalizes legacy get_store_finances payload (available_balance/held_receipt/refund_reserved/released_trend)", () => {
    const result = normalizeStoreFinances({
      available_balance: "90000",
      held_receipt: "20000",
      held_digital: "20000",
      held_service: "0",
      refund_reserved: "5000",
      released_total: "250000",
      released_trend: [{ date: "2026-12-05", total: "50000" }],
    });

    expect(result).toEqual({
      available: 90000,
      held: 20000,
      heldDigital: 20000,
      heldService: 0,
      reserved: 5000,
      releasedTotal: 250000,
      releasedTrend: [{ date: "2026-12-05", total: 50000 }],
    });
  });

  it("never returns NaN for empty, null, or malformed finance payloads", () => {
    const empty = normalizeStoreFinances(null);
    expect(empty.available).toBe(0);
    expect(empty.held).toBe(0);
    expect(empty.reserved).toBe(0);
    expect(empty.releasedTotal).toBe(0);
    expect(empty.releasedTrend).toBeNull();

    const malformed = normalizeStoreFinances({
      available: "not-a-number",
      held_digital: 12000,
      held_service: 8000,
      reserved: undefined,
      released_total: null,
    });
    expect(malformed.available).toBe(0);
    expect(malformed.held).toBe(20000);
    expect(malformed.reserved).toBe(0);
    expect(malformed.releasedTotal).toBe(0);
  });

  it("builds a 30-day UTC daily sales trend from seller_ledger rows", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const trend = buildDailySalesTrend(
      [
        { amount: 25000, created_at: "2026-12-06T03:15:00.000Z" },
        { amount: 30000, created_at: "2026-12-06T10:30:00+07:00" },
        { amount: 15000, created_at: "2026-11-07T00:00:00.000Z" },
        { amount: 99999, created_at: "2026-10-01T00:00:00.000Z" },
        { amount: 5000, created_at: "invalid-date" },
      ],
      now,
    );

    expect(trend).toHaveLength(30);
    expect(trend[0]).toEqual({ date: "2026-11-07", total: 15000 });
    expect(trend[29]).toEqual({ date: "2026-12-06", total: 55000 });
  });

  it("selects reseller_enabled in getMyStore and avoids held_receipt/refund_reserved regressions in admin seller detail", () => {
    const sellerFns = readFileSync("src/lib/seller.functions.ts", "utf8");
    const adminSeller = readFileSync("src/routes/_authenticated/admin/seller.$id.tsx", "utf8");

    expect(sellerFns).toContain("reseller_enabled");
    expect(sellerFns).toContain("normalizeStoreFinances");
    expect(sellerFns).toContain("buildDailySalesTrend");
    expect(adminSeller).toContain("s.finances?.held_receipt ?? s.finances?.held ?? 0");
    expect(adminSeller).toContain("s.finances?.refund_reserved ?? s.finances?.reserved ?? 0");
  });

  it("strictly gates automatic reseller product entry points behind reseller_enabled across seller & buyer dashboards", () => {
    const layout = readFileSync("src/routes/_authenticated/seller.tsx", "utf8");
    const sidebar = readFileSync("src/components/seller/seller-sidebar.tsx", "utf8");
    const overview = readFileSync("src/routes/_authenticated/seller.index.tsx", "utf8");
    const products = readFileSync("src/routes/_authenticated/seller.produk.index.tsx", "utf8");
    const newProduct = readFileSync("src/routes/_authenticated/seller.produk.baru.tsx", "utf8");
    const resellerPage = readFileSync("src/routes/_authenticated/seller.produk.reseller.tsx", "utf8");
    const threadsRail = readFileSync("src/components/threads/threads-nav-rail.tsx", "utf8");

    expect(layout).toContain("const isReseller = isActive && Boolean(store.reseller_enabled);");
    expect(layout).toContain("isReseller={isReseller}");

    expect(sidebar).toContain("isReseller?: boolean");
    expect(sidebar).toContain("{isReseller ? (");
    expect(sidebar).toContain('to="/seller/produk/reseller"');

    expect(overview).toContain("const isReseller = isActiveStore && Boolean(store?.reseller_enabled);");
    expect(overview).toContain("ErrorState");
    expect(overview).toContain("onRetry={() => void refetch()}");
    expect(overview).not.toContain("\u2014");
    expect(overview.toLowerCase()).not.toContain("lhie");

    expect(products).toContain("enabled: isResellerStore");
    expect(products).toContain("Boolean(storeRecord?.reseller_enabled)");

    expect(newProduct).toContain("const isReseller = storeRecord?.status === \"active\" && Boolean(storeRecord?.reseller_enabled);");
    expect(newProduct).toContain("{isReseller ? (");
    expect(newProduct).toContain('to="/seller/produk/reseller"');
    expect(newProduct).not.toContain("\u2014");
    expect(newProduct.toLowerCase()).not.toContain("lhie");

    expect(resellerPage).toContain('to="/seller/produk/baru"');
    expect(resellerPage).not.toContain("\u2014");

    expect(threadsRail).toContain("storeResellerEnabled");
    expect(threadsRail).toContain("{storeResellerEnabled ? (");
  });

  it("delivers modern labeled SellerBottomNav, QuickCreateSheet reseller gating, and engaging Seller overview interactions", () => {
    const bottomNav = readFileSync("src/components/seller/seller-bottom-nav.tsx", "utf8");
    const layout = readFileSync("src/routes/_authenticated/seller.tsx", "utf8");
    const overview = readFileSync("src/routes/_authenticated/seller.index.tsx", "utf8");
    const css = readFileSync("src/styles.css", "utf8");

    expect(bottomNav).toContain("SellerBottomNav");
    expect(bottomNav).toContain("SellerQuickCreateSheet");
    expect(bottomNav).toContain("seller-bottom-active-pill");
    expect(bottomNav).toContain("useReducedMotion");
    expect(bottomNav).toContain("{isReseller ? (");
    expect(bottomNav).toContain('to="/seller/produk/reseller"');
    expect(bottomNav).not.toContain("\u2014");
    expect(bottomNav.toLowerCase()).not.toContain("lhie");

    expect(layout).toContain("<SellerBottomNav");
    expect(layout).toContain("<SellerQuickCreateSheet");

    expect(overview).toContain("seller-vault-surface");
    expect(overview).toContain("toggleHideBalance");
    expect(overview).toContain("StoreReadinessCard");
    expect(overview).toContain("seller-trend-range-pill");
    expect(overview).toContain("Aktivitas pesanan terbaru");
    expect(overview).toContain("handleCopyStoreLink");

    expect(css).toContain(".seller-bottom-dock");
    expect(css).toContain(".seller-vault-surface");
    expect(css).toContain(".seller-interactive-card");
    expect(css).toContain(".seller-vault-layout");
    expect(css).toContain(".seller-metrics-row");
    expect(css).toContain("grid-template-rows: subgrid;");
    expect(css).toContain(".seller-queue-grid");
    expect(css).toContain(".seller-readiness-grid");
    expect(css).toContain(".seller-lower-split");
    expect(css).toContain("@media (pointer: coarse)");

    expect(overview).toContain("seller-vault-layout");
    expect(overview).toContain("seller-metrics-row");
    expect(overview).toContain("seller-queue-grid");
    expect(overview).toContain("seller-readiness-grid");
    expect(overview).toContain("seller-lower-split");
    expect(overview).toContain("dark:text-warning");
    expect(overview).not.toContain("xl:grid-cols-6");
    expect(overview).not.toContain("xl:grid-cols-[minmax(20rem,1.15fr)_minmax(0,1.85fr)]");
    expect(layout).toContain("max-w-6xl");
    expect(layout).toContain("md:sticky md:top-[56px]");
  });
});
