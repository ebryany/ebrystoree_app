import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const checkoutPage = readFileSync(
  "src/routes/_authenticated/dashboard.pesanan.$id.tsx",
  "utf8",
);
const qrisCard = readFileSync("src/components/ebry/qris-payment.tsx", "utf8");

describe("Checkout QRIS UX & Responsive Layout Contract (Opsi A)", () => {
  it("positions payment card sticky right on desktop and immediately after compact 1-row summary on mobile without CSS order hacks", () => {
    expect(checkoutPage).toContain("lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]");
    expect(checkoutPage).toContain(
      "lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1",
    );
    expect(checkoutPage).toContain('aria-controls="checkout-summary-body"');
    expect(checkoutPage).toContain("Lihat rincian");
    expect(checkoutPage).not.toMatch(/\border-(first|last|1|2)\b/);
    expect(checkoutPage).not.toContain("flex-col-reverse");
  });

  it("defers LiveOrderTimeline below checkout grid while canPay is true and restores it on top post-payment", () => {
    const canPayBranchStart = checkoutPage.indexOf("{canPay ? (");
    const postPayMarker = "{/* Mode Pelacakan Pasca-Bayar";
    const postPayBranchStart = checkoutPage.indexOf(postPayMarker, canPayBranchStart);
    expect(canPayBranchStart).toBeGreaterThan(0);
    expect(postPayBranchStart).toBeGreaterThan(canPayBranchStart);

    const checkoutBranch = checkoutPage.slice(canPayBranchStart, postPayBranchStart);
    const qrisIdx = checkoutBranch.indexOf("<QrisPayment");
    const timelineIdx = checkoutBranch.indexOf("{timelineElement}");
    expect(qrisIdx).toBeGreaterThan(0);
    expect(timelineIdx).toBeGreaterThan(qrisIdx);

    const postPayBranch = checkoutPage.slice(postPayBranchStart);
    const postTimelineIdx = postPayBranch.indexOf("{timelineElement}");
    const postGridIdx = postPayBranch.indexOf("lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]");
    expect(postTimelineIdx).toBeGreaterThan(0);
    expect(postGridIdx).toBeGreaterThan(postTimelineIdx);
  });

  it("validates external QR image and pay URLs safely before DOM render or download fallback", () => {
    expect(qrisCard).toContain("safeExternalHref(qris?.qrImageUrl)");
    expect(qrisCard).toContain("safeExternalHref(qris?.payUrl)");
    expect(qrisCard).toContain("toSafeUiErrorMessage");
  });

  it("provides QRIS PNG download, container queries, aspect-square stability, 44px tap targets, and accessible copy announcement", () => {
    expect(qrisCard).toContain("@container");
    expect(qrisCard).toContain("Simpan QRIS");
    expect(qrisCard).toContain("buildBrandedQrPng");
    expect(qrisCard).toContain("aspect-square");
    expect(qrisCard).toContain("mx-auto flex w-full max-w-[248px] items-center justify-center");
    expect(qrisCard).toContain("block aspect-square h-auto w-full object-contain");
    expect(qrisCard).not.toContain("w-[min(100%,216px)]");
    expect(qrisCard).toContain("min-h-11");
    expect(qrisCard).toContain("Scan dari Galeri");
    expect(qrisCard).toContain('role="status"');
    expect(qrisCard).not.toContain("size=\"sm\"");
    expect(qrisCard).not.toContain("\u2014");
  });

  it("keeps copy free of em dashes and preserves orderNumber forwarding to QrisPayment", () => {
    expect(checkoutPage).toContain("orderNumber={order.order_number}");
    expect(checkoutPage).not.toContain("\u2014");
  });
});
