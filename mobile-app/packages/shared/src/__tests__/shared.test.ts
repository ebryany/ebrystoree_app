import { describe, expect, it } from "vitest";
import {
  createDigitalOrderSchema,
  detectOffPlatformRisk,
  formatIDR,
  matchQuickReplies,
  priceDetails,
  requestWithdrawalSchema,
  resolveMobileDeepLink,
  safeExternalHref,
  statusLabel,
  statusTone,
  toSafeUiErrorMessage,
} from "../index.js";

describe("@ebrystore/shared utils & security guards", () => {
  it("formats IDR and computes effective discount price accurately", () => {
    expect(formatIDR(150000)).toMatch(/Rp\s*150\.000/);
    expect(priceDetails(100000, 75000)).toEqual({
      effectivePrice: 75000,
      originalPrice: 100000,
      hasDiscount: true,
      discountPercent: 25,
    });
    expect(priceDetails(50000, null).hasDiscount).toBe(false);
  });

  it("maps order and payment statuses to consistent tones and Indonesian labels", () => {
    expect(statusTone("completed")).toBe("success");
    expect(statusTone("awaiting_payment")).toBe("waiting");
    expect(statusTone("in_progress")).toBe("progress");
    expect(statusTone("refunded")).toBe("danger");
    expect(statusLabel("awaiting_payment", "order")).toBe("Menunggu pembayaran");
    expect(statusLabel("paid", "payment")).toBe("Lunas");
  });

  it("validates external links strictly (https only, no credentials/javascript)", () => {
    expect(safeExternalHref("https://app.ebrystore.my.id/produk")).toBe(
      "https://app.ebrystore.my.id/produk",
    );
    expect(safeExternalHref("javascript:alert(1)")).toBeNull();
    expect(safeExternalHref("http://insecure.example.com")).toBeNull();
    expect(safeExternalHref("https://user:pass@evil.com")).toBeNull();
  });

  it("resolves safe internal notification deep-links and blocks admin/traversal/external paths", () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    expect(resolveMobileDeepLink(`/dashboard/pesanan/${uid}`)).toBe(`/order/${uid}`);
    expect(resolveMobileDeepLink(`/seller/chat/${uid}`)).toBe(`/chat/${uid}?mode=seller`);
    expect(resolveMobileDeepLink(`/dashboard/chat/${uid}`)).toBe(`/chat/${uid}?mode=customer`);
    expect(resolveMobileDeepLink("/seller/keuangan")).toBe("/(seller)/finance");
    // Security blocks: admin/operator/SOC, traversal, protocol-relative, invalid UUID
    expect(resolveMobileDeepLink("/admin/payments")).toBeNull();
    expect(resolveMobileDeepLink("/operator/123")).toBeNull();
    expect(resolveMobileDeepLink("/as/see/securityserv")).toBeNull();
    expect(resolveMobileDeepLink("//evil.com/phish")).toBeNull();
    expect(resolveMobileDeepLink("/dashboard/pesanan/../../admin")).toBeNull();
    expect(resolveMobileDeepLink("/dashboard/pesanan/not-a-uuid")).toBeNull();
  });

  it("detects off-platform solicitation and sanitizes technical SQL/PostgREST errors", () => {
    expect(detectOffPlatformRisk("Transfer langsung ke wa.me/6281234567")).toBe(true);
    expect(detectOffPlatformRisk("Apakah produk ini ready kak?")).toBe(false);
    expect(toSafeUiErrorMessage("PGRST116: relation \"orders\" does not exist")).toBe(
      "Terjadi kendala sementara. Periksa koneksi lalu coba lagi.",
    );
    expect(toSafeUiErrorMessage("column digital_products.stock_count does not exist")).toBe(
      "Terjadi kendala sementara. Periksa koneksi lalu coba lagi.",
    );
    expect(toSafeUiErrorMessage("OUT_OF_STOCK")).toBe("Stok produk sedang habis.");
    expect(toSafeUiErrorMessage("USER_ORDER_PENDING")).toContain("pesanan belum dibayar");
    expect(toSafeUiErrorMessage("MANUAL_PAYMENT_UNAVAILABLE")).toContain("transfer manual");
    expect(toSafeUiErrorMessage("OVERDUE_NOT_REACHED")).toContain("Tenggat pengerjaan");
    expect(toSafeUiErrorMessage("SELF_PURCHASE_DENIED")).toContain("milik toko sendiri");
    expect(toSafeUiErrorMessage("MIN_QRIS_REMAINDER")).toContain("minimal pembayaran QRIS");
  });

  it("matches seller and buyer slash quick replies", () => {
    expect(matchQuickReplies("/", "seller").length).toBeGreaterThanOrEqual(4);
    expect(matchQuickReplies("/ready", "seller")[0]?.command).toBe("/ready");
    expect(matchQuickReplies("/cek", "customer")[0]?.command).toBe("/cek");
    expect(matchQuickReplies("halo", "seller")).toEqual([]);
  });

  it("enforces strict Zod schemas rejecting unknown fields", () => {
    const badOrder = createDigitalOrderSchema.safeParse({
      productId: "550e8400-e29b-41d4-a716-446655440000",
      quantity: 1,
      idempotencyKey: "order-key-12345",
      priceOverride: 1, // forbidden extra field
    });
    expect(badOrder.success).toBe(false);

    const overMaxQty = createDigitalOrderSchema.safeParse({
      productId: "550e8400-e29b-41d4-a716-446655440000",
      quantity: 11,
      idempotencyKey: "order-key-12345",
    });
    expect(overMaxQty.success).toBe(false);

    const badWithdraw = requestWithdrawalSchema.safeParse({
      grossAmount: -5000,
      idempotencyKey: "wd-key-12345678",
    });
    expect(badWithdraw.success).toBe(false);
  });
});
