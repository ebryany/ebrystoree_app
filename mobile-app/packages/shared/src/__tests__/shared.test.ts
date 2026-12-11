import { describe, expect, it } from "vitest";
import {
  createDigitalOrderSchema,
  createPpobOrderMobileSchema,
  decodeStockAccount,
  detectIndonesianCarrier,
  detectOffPlatformRisk,
  extractStockCodeUrl,
  formatIDR,
  formatPlnTokenDisplay,
  formatPpobTargetPreview,
  formatStoreLastSeen,
  inquirePlnMobileSchema,
  matchQuickReplies,
  normalizePpobGroupParam,
  parsePpobDenomination,
  parsePpobPackageMeta,
  priceDetails,
  requestWithdrawalSchema,
  classifyNotification,
  resolveMobileDeepLink,
  resolveNotificationFallbackRoute,
  resolvePpobGroup,
  resolveReceiptTicketStateShared,
  safeExternalHref,
  statusLabel,
  statusTone,
  toSafeUiErrorMessage,
  toStorePresence,
  validatePpobCustomerNo,
} from "../index.js";

function route_(actionUrl: string, relatedType: string, relatedId: string): string | null {
  return resolveNotificationFallbackRoute({ type: "order.paid", relatedType, relatedId, actionUrl });
}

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

  it("resolves seller, PO, and store-onboarding deep links", () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    expect(resolveMobileDeepLink("/seller/penarikan")).toBe("/(seller)/finance");
    expect(resolveMobileDeepLink(`/seller/pesanan/${uid}`)).toBe("/(seller)/orders?tab=products");
    expect(resolveMobileDeepLink(`/seller/jasa-pesanan/${uid}`)).toBe("/(seller)/orders?tab=services");
    expect(resolveMobileDeepLink(`/dashboard/po/${uid}`)).toBe("/po");
    expect(resolveMobileDeepLink("/onboarding-store")).toBe("/onboarding-store");
    expect(resolveMobileDeepLink("/buka-toko")).toBe("/onboarding-store");
    expect(resolveMobileDeepLink("/seller/onboarding")).toBe("/onboarding-store");
    expect(resolveMobileDeepLink("/seller/pesanan/not-a-uuid")).toBeNull();
    expect(resolveMobileDeepLink("/dashboard/po/not-a-uuid")).toBeNull();
  });

  it("resolves notification fallback routes for every related entity type", () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    const other = "550e8400-e29b-41d4-a716-446655440001";
    const route = resolveNotificationFallbackRoute;

    // action_url dan metadata.target_url diutamakan
    expect(route({ type: "order.paid", actionUrl: `/dashboard/pesanan/${uid}` })).toBe(`/order/${uid}`);
    expect(route({ type: "x", metadata: { target_url: "/dashboard/saldo" } })).toBe("/wallet");

    // store
    expect(route({ type: "store.approved", relatedType: "store", relatedId: uid })).toBe("/(seller)");
    expect(route({ type: "store.rejected", relatedType: "store", relatedId: uid })).toBe("/onboarding-store");
    // social
    expect(route({ type: "social.reply", relatedType: "social_post", relatedId: uid })).toBe(`/thread/${uid}`);
    expect(route({ type: "social.reply", relatedType: "social_post", relatedId: "bukan-uuid" })).toBe(
      "/(buyer)/teras",
    );
    expect(route({ type: "social.follow", relatedType: "social_profile", relatedId: uid })).toBe(
      "/(buyer)/account",
    );
    // chat
    expect(
      route({
        type: "chat.message",
        relatedType: "product_inquiry",
        relatedId: uid,
        metadata: { recipient_role: "seller" },
      }),
    ).toBe(`/chat/${uid}?mode=seller`);
    expect(route({ type: "chat.message", relatedType: "product_inquiry", relatedId: uid })).toBe(
      `/chat/${uid}?mode=customer`,
    );
    // order
    expect(route({ type: "order.paid", relatedType: "order", relatedId: uid })).toBe(`/order/${uid}`);
    expect(route({ type: "service.delivered", relatedType: "service_order", relatedId: uid })).toBe(
      `/service-order/${uid}`,
    );
    expect(
      route({
        type: "order.created",
        relatedType: "order",
        relatedId: uid,
        metadata: { recipient_role: "seller" },
      }),
    ).toBe("/(seller)/orders");
    // payment / refund
    expect(
      route({ type: "payment.paid", relatedType: "payment", relatedId: other, metadata: { order_id: uid } }),
    ).toBe(`/order/${uid}`);
    expect(route({ type: "refund.approved", relatedType: "refund", relatedId: other })).toBe("/wallet");
    // wallet / payout / PO
    expect(route({ type: "credit.topup", relatedType: "credit_topups", relatedId: uid })).toBe("/wallet");
    expect(route({ type: "credit.entry", relatedType: "credit_ledger", relatedId: uid })).toBe("/wallet");
    expect(route({ type: "payout.paid", relatedType: "payout", relatedId: uid })).toBe("/(seller)/finance");
    expect(route({ type: "po.quote", relatedType: "custom_order", relatedId: uid })).toBe("/po");
    expect(route({ type: "po.paid", relatedType: "po_payment", relatedId: uid })).toBe("/po");
    // produk
    expect(
      route({ type: "product.approved", relatedType: "digital_product", relatedId: uid, metadata: { slug: "kursus-ui" } }),
    ).toBe("/product/kursus-ui");
    expect(
      route({ type: "product.approved", relatedType: "product", relatedId: uid, metadata: { slug: "../admin" } }),
    ).toBe("/(seller)/catalog");
  });

  it("never routes notifications into admin or operator portals", () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    expect(route_("/admin/payments", "order", uid)).toBeNull();
    expect(route_("/operator/tasks", "order", uid)).toBeNull();
    expect(route_("/as/see/securityserv", "payment", uid)).toBeNull();
    expect(resolveNotificationFallbackRoute({ type: "admin.alert", relatedType: "order", relatedId: uid })).toBeNull();
    expect(
      resolveNotificationFallbackRoute({ type: "order.paid", metadata: { target_url: "/admin/orders" } }),
    ).toBeNull();
    expect(resolveNotificationFallbackRoute({ type: "info", relatedType: "unknown" })).toBeNull();
  });

  it("classifies notification types into categories and severities", () => {
    expect(classifyNotification("social.like", null)).toMatchObject({ category: "social", iconKind: "like" });
    expect(classifyNotification("order.paid", null)).toMatchObject({ category: "order", severity: "positive" });
    expect(classifyNotification("order.cancelled", null)).toMatchObject({ category: "order", severity: "warning" });
    expect(classifyNotification("order.overdue", null)).toMatchObject({ category: "order", severity: "urgent" });
    expect(classifyNotification("payment.rejected", null)).toMatchObject({ category: "finance", severity: "urgent" });
    expect(classifyNotification("credit.topup_success", null)).toMatchObject({ category: "finance", severity: "positive" });
    expect(classifyNotification("po_message", null)).toMatchObject({ category: "chat", iconKind: "chat" });
    expect(classifyNotification("seller.profile_updated", null)).toMatchObject({ category: "store" });
    expect(classifyNotification("social_moderation.removed", null)).toMatchObject({ category: "system", iconKind: "moderation" });
    expect(classifyNotification("announcement", null)).toMatchObject({ category: "system", severity: "neutral" });
    expect(classifyNotification("social.reply", { action: "tip" })).toMatchObject({
      category: "finance",
      iconKind: "wallet",
      severity: "positive",
      ctaLabel: "Cek saldo",
      channelHint: "credit",
    });
  });

  it("maps store onboarding RPC codes to Indonesian messages", () => {
    expect(toSafeUiErrorMessage("SLUG_TAKEN")).toContain("sudah dipakai toko lain");
    expect(toSafeUiErrorMessage("INVALID_STORE_NAME")).toContain("3 hingga 80 karakter");
    expect(toSafeUiErrorMessage("INVALID_STORE_SLUG")).toContain("3 hingga 60 karakter");
    expect(toSafeUiErrorMessage(new Error("P0001: INVALID_STORE_SLUG"))).toContain("Slug toko");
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

  it("handles TerasPPOB carrier detection, target validation, denomination parsing, deep-links, and safe error mapping", () => {
    expect(resolveMobileDeepLink("/terasppob")).toBe("/terasppob");
    expect(normalizePpobGroupParam("pln")).toBe("pln");
    expect(normalizePpobGroupParam("unknown")).toBe("pulsa");
    expect(resolvePpobGroup("E-Money", "DANA")).toBe("ewallet");
    expect(resolvePpobGroup("PLN", "PLN")).toBe("pln");

    expect(detectIndonesianCarrier("+6281234567890")?.canonicalBrand).toBe("TELKOMSEL");
    expect(detectIndonesianCarrier("085154123456")?.canonicalBrand).toBe("by.U");
    expect(detectIndonesianCarrier("087712345678")?.canonicalBrand).toBe("XL");

    expect(validatePpobCustomerNo("pulsa", "+62 812-3456-7890")).toEqual({
      ok: true,
      normalized: "081234567890",
    });
    expect(validatePpobCustomerNo("pulsa", "12345").ok).toBe(false);
    expect(validatePpobCustomerNo("pln", "530000000001")).toEqual({
      ok: true,
      normalized: "530000000001",
    });
    expect(validatePpobCustomerNo("pln", "123456").ok).toBe(false);
    expect(formatPpobTargetPreview("pulsa", "081234567890")).toBe("0812-3456-7890");
    expect(formatPpobTargetPreview("pln", "530000000001")).toBe("5300 0000 0001");

    const parsedPulsa = parsePpobDenomination("Telkomsel 10.000", "TELKOMSEL", "Pulsa", "Umum");
    expect(parsedPulsa.headline).toBe("10.000");
    expect(parsedPulsa.faceValueIdr).toBe(10000);

    expect(parsePpobPackageMeta("Flash 2.5GB 5 Hari", "Kuota internet 2.5 GB aktif 5 hari")).toEqual({
      quota: "2,5 GB",
      validity: "5 hari",
    });
    expect(parsePpobPackageMeta("Data Unlimited 10GB", "Masa aktif 28 hari nasional")).toEqual({
      quota: "10 GB",
      validity: "28 hari",
    });
    expect(parsePpobPackageMeta("Paket Harian 500MB", "Berlaku 24 jam")).toEqual({
      quota: "500 MB",
      validity: "24 jam",
    });
    expect(parsePpobPackageMeta("Token PLN 20.000", "Token listrik prabayar")).toEqual({
      quota: null,
      validity: null,
    });

    expect(inquirePlnMobileSchema.safeParse({ customerNo: "530000000001" }).success).toBe(true);
    expect(inquirePlnMobileSchema.safeParse({ customerNo: "abc" }).success).toBe(false);
    expect(
      createPpobOrderMobileSchema.safeParse({
        buyerSkuCode: "tsel10",
        customerNo: "081234567890",
        idempotencyKey: "ppob-key-12345",
        payWithCredit: true,
      }).success,
    ).toBe(true);
    expect(toSafeUiErrorMessage("PPOB_RESELLER_DAILY_LIMIT")).toContain("Batas transaksi harian");
    expect(toSafeUiErrorMessage("PPOB_SKU_IN_CUTOFF")).toContain("cut-off");
  });

  it("decodes digital stock accounts, validates stock URLs, and formats 20-digit PLN tokens 1:1 with website", () => {
    expect(
      decodeStockAccount('{"login":"user@ebry.id","password":"secret!23","note":"Jangan ubah sandi"}'),
    ).toEqual({
      login: "user@ebry.id",
      password: "secret!23",
      note: "Jangan ubah sandi",
    });
    expect(decodeStockAccount("PLAIN-LICENSE-KEY-123")).toBeNull();
    expect(decodeStockAccount('{"login":"only-login"}')).toBeNull();

    expect(extractStockCodeUrl("https://drive.google.com/file/d/abc123")).toBe(
      "https://drive.google.com/file/d/abc123",
    );
    expect(extractStockCodeUrl("javascript:alert(1)")).toBeNull();
    expect(extractStockCodeUrl("http://insecure.test")).toBeNull();

    expect(formatPlnTokenDisplay("12345678901234567890")).toBe("1234 5678 9012 3456 7890");
    expect(formatPlnTokenDisplay("1234-5678-9012-3456-7890/NAMA PELANGGAN/R1/900VA")).toBe(
      "1234 5678 9012 3456 7890 / NAMA PELANGGAN/R1/900VA",
    );
    expect(formatPlnTokenDisplay("SN-PULSA-998877")).toBe("SN-PULSA-998877");

    // Sinkronisasi status Grup 1 Struk dengan state provider TerasPPOB (anti kontradiksi Berhasil vs Review/Gagal)
    expect(resolveReceiptTicketStateShared("paid", "paid", "review")).toMatchObject({
      label: "Menunggu Verifikasi",
      tone: "pending",
    });
    expect(resolveReceiptTicketStateShared("paid", "paid", "failed_refunded")).toMatchObject({
      label: "Gagal · Direfund",
      tone: "danger",
    });
    expect(resolveReceiptTicketStateShared("paid", "paid", "pending")).toMatchObject({
      label: "Diproses",
      tone: "pending",
    });
    expect(resolveReceiptTicketStateShared("completed", "paid", "succeeded")).toMatchObject({
      label: "Selesai",
      tone: "success",
    });
    expect(resolveReceiptTicketStateShared("paid", "paid", null)).toMatchObject({
      label: "Berhasil",
      tone: "success",
    });
  });

  it("evaluates store_presence fail-closed identically to website (3-minute window)", () => {
    const now = Date.parse("2026-12-11T05:00:00.000Z");
    const oneMinAgo = new Date(now - 60_000).toISOString();
    const fiveMinAgo = new Date(now - 5 * 60_000).toISOString();
    const twoHoursAgo = new Date(now - 2 * 60 * 60_000).toISOString();

    expect(toStorePresence(null, now)).toEqual({ online: false, lastSeenAt: null });
    expect(toStorePresence({ online: true, last_seen_at: oneMinAgo }, now)).toEqual({
      online: true,
      lastSeenAt: oneMinAgo,
    });
    expect(toStorePresence({ online: false, last_seen_at: oneMinAgo }, now)).toEqual({
      online: false,
      lastSeenAt: oneMinAgo,
    });
    expect(toStorePresence({ online: true, last_seen_at: fiveMinAgo }, now)).toEqual({
      online: false,
      lastSeenAt: fiveMinAgo,
    });

    expect(formatStoreLastSeen(null, now)).toBeNull();
    expect(formatStoreLastSeen(fiveMinAgo, now)).toBe("Aktif 5 menit lalu");
    expect(formatStoreLastSeen(twoHoursAgo, now)).toBe("Aktif 2 jam lalu");
  });
});
