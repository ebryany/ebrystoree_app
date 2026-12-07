import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeAccount } from "@/lib/account-stock";
import { parseSafeOpenWaBaseUrl } from "@/lib/openwa.server";
import {
  buildAwaitingPaymentMessageFromOrder,
  buildCancelledOrderMessageFromOrder,
} from "@/lib/wa-dispatch.server";
import {
  DEFAULT_WA_TEMPLATES,
  WA_DISPATCH_EVENTS,
  WA_EVENT_META,
  extractWaFirstName,
  formatDigitalDeliverySnippet,
  formatWaDeadlineWib,
  formatWaRupiah,
  maskWhatsAppPhone,
  normalizeWhatsAppDigits,
  renderWhatsAppTemplate,
  resolveWaSpintax,
  toOpenWaChatId,
} from "@/lib/whatsapp-openwa.shared";

describe("OpenWA WhatsApp Gateway (Security, Normalization, Lifecycle & Unique Copy)", () => {
  it("normalizes Indonesian and international WhatsApp phone numbers accurately", () => {
    expect(normalizeWhatsAppDigits("0812-3456-7890")).toBe("6281234567890");
    expect(normalizeWhatsAppDigits("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizeWhatsAppDigits("81234567890")).toBe("6281234567890");
    expect(normalizeWhatsAppDigits("006281234567890")).toBe("6281234567890");
    expect(normalizeWhatsAppDigits("+65 9123 4567")).toBe("6591234567");
    expect(normalizeWhatsAppDigits("12345")).toBeNull();
    expect(normalizeWhatsAppDigits("abc")).toBeNull();
    expect(normalizeWhatsAppDigits("")).toBeNull();

    expect(toOpenWaChatId("081234567890")).toBe("6281234567890@c.us");
    expect(maskWhatsAppPhone("081234567890")).toBe("62812****7890");
    expect(extractWaFirstName("Febryanus Tambing")).toBe("Febryanus");
    expect(extractWaFirstName("   ")).toBe("Kak");
  });

  it("blocks SSRF targets while allowing loopback OpenWA VPS or public HTTPS URLs", () => {
    expect(parseSafeOpenWaBaseUrl("http://127.0.0.1:2785").ok).toBe(true);
    expect(parseSafeOpenWaBaseUrl("http://localhost:2785/").ok).toBe(true);
    expect(parseSafeOpenWaBaseUrl("https://wa.internal-example.id").ok).toBe(true);

    expect(parseSafeOpenWaBaseUrl("http://169.254.169.254/latest/meta-data").ok).toBe(false);
    expect(parseSafeOpenWaBaseUrl("https://169.254.169.254").ok).toBe(false);
    expect(parseSafeOpenWaBaseUrl("http://10.0.0.5:2785").ok).toBe(false);
    expect(parseSafeOpenWaBaseUrl("http://user:pass@127.0.0.1:2785").ok).toBe(false);
    expect(parseSafeOpenWaBaseUrl("ftp://127.0.0.1:2785").ok).toBe(false);
  });

  it("formats digital delivery snippets cleanly for code, account, and file products", () => {
    const encodedAcc = encodeAccount({
      login: "user@demo.id",
      password: "secret-pass-99",
      note: "Jangan ubah email utama",
    });

    const withCreds = formatDigitalDeliverySnippet(
      [
        {
          productName: "Akun Pro 30 Hari",
          quantity: 1,
          deliveryMode: "code",
          codeKind: "account",
          codeValue: encodedAcc,
          usageNotes: "Login via browser desktop",
        },
      ],
      true,
    );
    expect(withCreds).toContain("Login: user@demo.id");
    expect(withCreds).toContain("Password: secret-pass-99");
    expect(withCreds).toContain("Jangan ubah email utama");
    expect(withCreds).toContain("Login via browser desktop");

    const linkOnly = formatDigitalDeliverySnippet(
      [
        {
          productName: "Akun Pro 30 Hari",
          quantity: 1,
          deliveryMode: "code",
          codeKind: "account",
          codeValue: encodedAcc,
        },
      ],
      false,
    );
    expect(linkOnly).not.toContain("secret-pass-99");
    expect(linkOnly).toContain("Dashboard Pesanan");

    const fileSnippet = formatDigitalDeliverySnippet(
      [
        {
          productName: "Template Skripsi Word",
          quantity: 1,
          deliveryMode: "shared",
          fileName: "template-skripsi-v2.zip",
          usageNotes: "Ekstrak folder sebelum membuka dokumen.",
        },
      ],
      true,
    );
    expect(fileSnippet).toContain("template-skripsi-v2.zip");
    expect(fileSnippet).toContain("tombol Unduh di Dashboard Pesanan");
  });

  it("renders templates safely within WhatsApp 4096-character limit and protects secrets from spintax mutation", () => {
    const rendered = renderWhatsAppTemplate(
      DEFAULT_WA_TEMPLATES.order_paid,
      {
        buyer_name: "Budi",
        order_number: "EBS-20261205-0001",
        product_name: "UI Kit",
        total: formatWaRupiah(49000),
        status_note: "Sedang disiapkan.",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/123",
      },
      "order.paid:123:user-1",
    );
    expect(rendered).toContain("EBS-20261205-0001");
    expect(rendered).toContain("Rp49.000");
    expect(rendered).not.toMatch(/\{[^{}]+\|[^{}]+\}/);

    // Password atau kode lisensi dengan karakter `{a|b}` TIDAK BOLEH termodifikasi oleh mesin spintax
    const trickyPassword = "P@ss{Alpha|Beta}!99";
    const digitalText = renderWhatsAppTemplate(
      DEFAULT_WA_TEMPLATES.digital_ready,
      {
        buyer_name: "Rina",
        order_number: "EBS-20261207-7777",
        product_name: "Akun Cloud",
        total: "Rp75.000",
        delivery_content: `Login: rina@demo.id\nPassword: ${trickyPassword}`,
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/777",
      },
      "digital.ready:777:user-2",
    );
    expect(digitalText).toContain(trickyPassword);

    const huge = renderWhatsAppTemplate("{{delivery_content}}", {
      delivery_content: "A".repeat(6000),
    });
    expect(huge.length).toBeLessThanOrEqual(4050);
  });

  it("builds unique, actionable order.awaiting_payment messages with order link & skips settled/expired orders", () => {
    const nowMs = Date.parse("2026-12-07T12:00:00Z");
    const futureExpiry = "2026-12-07T13:30:00Z";

    const built = buildAwaitingPaymentMessageFromOrder({
      order: {
        id: "11111111-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9001",
        status: "awaiting_payment",
        total: 10000,
        credit_used: 0,
        amount_due: 10000,
        expired_at: futureExpiry,
        order_items: [
          {
            id: "item-1",
            name_snapshot: "Template Presentasi Pitch Deck",
            quantity: 1,
            product_id: "prod-1",
            metadata: null,
          },
        ],
      },
      recipientFullName: "Febryanus Tambing",
      recipientId: "user-febry-1",
      template: DEFAULT_WA_TEMPLATES.order_awaiting_payment,
      nowMs,
    });

    expect("text" in built).toBe(true);
    if ("text" in built) {
      expect(built.templateName).toBe("order-awaiting-payment");
      expect(built.text).toContain("Febryanus");
      expect(built.text).toContain("EBS-20261207-9001");
      expect(built.text).toContain("Template Presentasi Pitch Deck");
      expect(built.text).toContain("Rp10.000");
      expect(built.text).toContain("Batas waktu bayar:");
      expect(built.text).toContain("WIB");
      expect(built.text).toContain(
        "https://app.ebrystore.my.id/dashboard/pesanan/11111111-2222-3333-4444-555555555555",
      );
      expect(built.text.toLowerCase()).toMatch(/menunggu (pembayaran|pelunasan)/);
      expect(built.text.toLowerCase()).toMatch(/lunasi|selesaikan pembayaran/);
      expect(built.text).not.toContain("\u2014");
    }

    // Saldo parsial: menampilkan sisa tagihan nyata setelah pemotongan saldo
    const partialBuilt = buildAwaitingPaymentMessageFromOrder({
      order: {
        id: "22222222-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9002",
        status: "awaiting_payment",
        total: 50000,
        credit_used: 15000,
        amount_due: 35000,
        expired_at: futureExpiry,
        order_items: [
          {
            id: "item-2",
            name_snapshot: "Source Code Toko Online",
            quantity: 1,
            product_id: "prod-2",
            metadata: null,
          },
        ],
      },
      recipientFullName: "Citra",
      recipientId: "user-citra",
      template: DEFAULT_WA_TEMPLATES.order_awaiting_payment,
      nowMs,
    });
    expect("text" in partialBuilt && partialBuilt.text).toContain(
      "Rp35.000 (setelah potong saldo Rp15.000)",
    );

    // Bila langsung lunas via Saldo penuh -> dilewati agar tidak dobel dengan `order.paid`
    const paidSkip = buildAwaitingPaymentMessageFromOrder({
      order: {
        id: "33333333-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9003",
        status: "paid",
        total: 10000,
        credit_used: 10000,
        amount_due: 0,
        expired_at: futureExpiry,
        order_items: [],
      },
      recipientFullName: "Budi",
      recipientId: "user-budi",
      template: DEFAULT_WA_TEMPLATES.order_awaiting_payment,
      nowMs,
    });
    expect(paidSkip).toEqual({ skipReason: "order_no_longer_awaiting_payment" });

    // Bila batas waktu bayar sudah terlewati -> dilewati agar tidak mengirim pengingat usang
    const expiredSkip = buildAwaitingPaymentMessageFromOrder({
      order: {
        id: "44444444-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9004",
        status: "awaiting_payment",
        total: 10000,
        credit_used: 0,
        amount_due: 10000,
        expired_at: "2026-12-07T11:59:00Z",
        order_items: [],
      },
      recipientFullName: "Budi",
      recipientId: "user-budi",
      template: DEFAULT_WA_TEMPLATES.order_awaiting_payment,
      nowMs,
    });
    expect(expiredSkip).toEqual({ skipReason: "payment_window_expired" });
  });

  it("builds interactive order.cancelled messages for customer cancellation, partial credit reversal, and auto-expiry", () => {
    const manualCancel = buildCancelledOrderMessageFromOrder({
      order: {
        id: "55555555-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9101",
        status: "cancelled",
        total: 25000,
        credit_used: 0,
        cancellation_reason: "Ingin ganti ke paket varian Pro {{order_url}}",
        order_items: [
          {
            id: "item-c1",
            name_snapshot: "Template Dashboard Admin",
            quantity: 1,
            product_id: "prod-c1",
            metadata: null,
          },
        ],
      },
      recipientFullName: "Febryanus Tambing",
      recipientId: "user-febry-1",
      template: DEFAULT_WA_TEMPLATES.order_cancelled,
    });

    expect("text" in manualCancel).toBe(true);
    if ("text" in manualCancel) {
      expect(manualCancel.templateName).toBe("order-cancelled");
      expect(manualCancel.text).toContain("Febryanus");
      expect(manualCancel.text).toContain("EBS-20261207-9101");
      expect(manualCancel.text).toContain("Template Dashboard Admin");
      expect(manualCancel.text).toContain(
        "Catatan pembatalan: \"Ingin ganti ke paket varian Pro {{order_url}}\".",
      );
      expect(manualCancel.text).toContain("Tidak ada dana yang terpotong");
      expect(manualCancel.text).toContain(
        "https://app.ebrystore.my.id/dashboard/pesanan/55555555-2222-3333-4444-555555555555",
      );
      expect(manualCancel.text).not.toContain("\u2014");
    }

    // Saldo parsial sempat terpotong -> memberi tahu saldo sudah kembali otomatis
    const creditReversed = buildCancelledOrderMessageFromOrder({
      order: {
        id: "66666666-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9102",
        status: "cancelled",
        total: 40000,
        credit_used: 12000,
        cancellation_reason: "Batal pesan sementara",
        order_items: [
          {
            id: "item-c2",
            name_snapshot: "E-Book Arsitektur Sistem",
            quantity: 1,
            product_id: "prod-c2",
            metadata: null,
          },
        ],
      },
      recipientFullName: "Citra",
      recipientId: "user-citra",
      template: DEFAULT_WA_TEMPLATES.order_cancelled,
    });
    expect("text" in creditReversed && creditReversed.text).toContain(
      "Saldo Ebrystore sebesar *Rp12.000* yang sempat terpakai sudah otomatis dikembalikan",
    );

    // Kedaluwarsa otomatis -> menjelaskan batas waktu habis dan QRIS lama nonaktif
    const autoExpired = buildCancelledOrderMessageFromOrder({
      order: {
        id: "77777777-2222-3333-4444-555555555555",
        order_number: "EBS-20261207-9103",
        status: "cancelled",
        total: 15000,
        credit_used: 0,
        cancellation_reason: "Kedaluwarsa otomatis: batas waktu pembayaran terlewati.",
        order_items: [],
      },
      recipientFullName: "Andi",
      recipientId: "user-andi",
      template: DEFAULT_WA_TEMPLATES.order_cancelled,
    });
    expect("text" in autoExpired && autoExpired.text).toContain("dinonaktifkan");
    expect("text" in autoExpired && autoExpired.text).not.toContain("Catatan pembatalan:");

    // Pesanan belum dibatalkan -> skip
    expect(
      buildCancelledOrderMessageFromOrder({
        order: {
          id: "88888888-2222-3333-4444-555555555555",
          order_number: "EBS-20261207-9104",
          status: "awaiting_payment",
          total: 15000,
          credit_used: 0,
          cancellation_reason: null,
          order_items: [],
        },
        recipientFullName: "Andi",
        recipientId: "user-andi",
        template: DEFAULT_WA_TEMPLATES.order_cancelled,
      }),
    ).toEqual({ skipReason: "order_not_cancelled" });
  });

  it("generates distinct phrasing variations across orders while remaining deterministic per seed", () => {
    const variants = new Set<string>();
    for (let i = 1; i <= 12; i += 1) {
      const seed = `order.awaiting_payment:order-uuid-${i}:buyer-${i}`;
      const text = renderWhatsAppTemplate(
        DEFAULT_WA_TEMPLATES.order_awaiting_payment,
        {
          buyer_name: "Andi",
          order_number: "EBS-20261207-0001",
          product_name: "Template UI",
          amount_due: "Rp25.000",
          deadline_line: "",
          order_url: "https://app.ebrystore.my.id/dashboard/pesanan/demo",
        },
        seed,
      );
      variants.add(text);
      // Deterministik untuk seed yang sama
      expect(
        renderWhatsAppTemplate(
          DEFAULT_WA_TEMPLATES.order_awaiting_payment,
          {
            buyer_name: "Andi",
            order_number: "EBS-20261207-0001",
            product_name: "Template UI",
            amount_due: "Rp25.000",
            deadline_line: "",
            order_url: "https://app.ebrystore.my.id/dashboard/pesanan/demo",
          },
          seed,
        ),
      ).toBe(text);
    }
    expect(variants.size).toBeGreaterThanOrEqual(4);
    expect(resolveWaSpintax("{Satu|Dua|Tiga}", "seed-a")).toMatch(/^(Satu|Dua|Tiga)$/);
    expect(formatWaDeadlineWib("2026-12-07T14:30:00Z")).toContain("WIB");
  });

  it("covers all 11 transaction lifecycle events with zero em-dashes and zero unresolved tokens", () => {
    expect(WA_DISPATCH_EVENTS).toHaveLength(11);
    expect(WA_EVENT_META).toHaveLength(11);

    for (const meta of WA_EVENT_META) {
      const tpl = DEFAULT_WA_TEMPLATES[meta.templateKey];
      expect(tpl).not.toContain("\u2014");
      expect(tpl).not.toContain("--");
      const rendered = renderWhatsAppTemplate(
        tpl,
        {
          buyer_name: "Febry",
          order_number: "EBS-20261207-1122",
          product_name: "Produk Contoh",
          total: "Rp50.000",
          amount_due: "Rp50.000",
          deadline_line: "\nBatas waktu bayar: 7 Des 2026, 22.00 WIB",
          cancel_intro: "pembatalan pesanan *Produk Contoh* sudah kami proses sesuai permintaanmu.",
          status_note: "Catatan status pengujian.",
          delivery_content: "File: demo.zip",
          order_url: "https://app.ebrystore.my.id/dashboard/pesanan/1122",
        },
        `${meta.event}:entity-1:user-1`,
      );
      expect(rendered).not.toContain("\u2014");
      expect(rendered).not.toContain("{{");
      expect(rendered).not.toMatch(/\{[^{}]+\|[^{}]+\}/);
      expect(rendered).toContain("https://app.ebrystore.my.id/");
    }
  });

  it("enforces database isolation, v2 overload cleanup, order creation hooks, and UI hygiene", () => {
    const sqlV1 = readFileSync(
      "supabase/migrations/20261205120000_openwa_whatsapp_gateway.sql",
      "utf8",
    );
    expect(sqlV1).toContain("CREATE SCHEMA IF NOT EXISTS wa_private");
    expect(sqlV1).toContain("REVOKE ALL ON SCHEMA wa_private FROM PUBLIC, anon, authenticated");
    expect(sqlV1).toContain("UNIQUE (recipient_id, event, entity_id)");
    expect(sqlV1).toContain("activated_at timestamptz");
    expect(sqlV1).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sqlV1).toContain("whatsapp_notifications_enabled boolean");

    const sqlV3 = readFileSync(
      "supabase/migrations/20261207210000_whatsapp_gateway_order_cancelled_event.sql",
      "utf8",
    );
    expect(sqlV3).toContain("DROP FUNCTION IF EXISTS public.wa_save_config(");
    expect(sqlV3).toContain("REVOKE ALL ON FUNCTION public.wa_save_config(");
    expect(sqlV3).toContain("GRANT EXECUTE ON FUNCTION public.wa_save_config(");
    for (const ev of WA_DISPATCH_EVENTS) {
      expect(sqlV3).toContain(`'${ev}'`);
    }

    // Pastikan baseline dedup revisi jasa v2+, trigger pembuatan, dan pembatalan pesanan terpasang
    const dispatchSrc = readFileSync("src/lib/wa-dispatch.server.ts", "utf8");
    expect(dispatchSrc).toContain("entityIdOverride: row.latest_delivery_id ?? undefined");
    expect(dispatchSrc).toContain("scheduleOrderCreatedWhatsApp");
    expect(dispatchSrc).toContain("dispatchOrderCancelledWhatsAppNow");
    expect(dispatchSrc).not.toContain("\u2014");

    expect(readFileSync("src/lib/orders.functions.ts", "utf8")).toContain(
      "dispatchOrderCancelledWhatsAppNow",
    );

    for (const hookFile of [
      "src/lib/orders.functions.ts",
      "src/lib/marketplace-service.functions.ts",
      "src/lib/academic.functions.ts",
    ]) {
      expect(readFileSync(hookFile, "utf8")).toContain("scheduleOrderCreatedWhatsApp");
    }

    const uiSrc = readFileSync(
      "src/routes/_authenticated/admin/settings.whatsapp.tsx",
      "utf8",
    );
    expect(uiSrc).not.toContain("\u2014");
    expect(uiSrc).not.toContain("<Sparkles");
    expect(uiSrc).not.toContain("<Zap");
    expect(uiSrc).toContain('role="status"');
    expect(uiSrc).toContain('inputMode="tel"');
  });
});
