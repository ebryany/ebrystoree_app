import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { verifyOpenWaWebhookSignature } from "../openwa.server";
import {
  extractBuyerPhoneDigits,
  isPersonalDirectChatId,
} from "../wa-commerce-agent.server";
import {
  buildWaCsSystemPrompt,
  formatWaProductPreviewCaption,
  formatWaQrisCaption,
  maskBuyerNameForSocial,
  maskOrderNumberForSocial,
  sanitizeAndDeSlopWaReply,
} from "../wa-commerce-copy";
import {
  deriveWaGuestUserId,
  extractSafeCatalogImagePath,
  isAllowedQrisImageUrl,
  renderQrisToWaPngBase64,
} from "../wa-commerce-media.server";
import { renderSocialReceiptCardJpeg } from "../wa-social-receipt.server";
import {
  renderWaOrderReceiptImage,
  resolveWaReceiptPaymentMethodLabel,
} from "../wa-order-receipt-image.server";
import {
  formatWaMainMenu,
  isExplicitMenuWakeCommand,
  isQuickMenuCommand,
  parseWaMenuState,
} from "../wa-commerce-menu.server";

describe("WA Commerce - OpenWA Webhook HMAC & Anti-Ban Filters", () => {
  it("memverifikasi X-OpenWA-Signature secara fail-closed", () => {
    const secret = "super-test-webhook-secret-2026";
    const body = JSON.stringify({ event: "message.received", data: { body: "halo" } });
    const validSig = `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

    expect(verifyOpenWaWebhookSignature(body, validSig, secret)).toBe(true);
    expect(verifyOpenWaWebhookSignature(body, validSig, "")).toBe(false);
    expect(verifyOpenWaWebhookSignature(body, "", secret)).toBe(false);
    expect(verifyOpenWaWebhookSignature(body, "md5=1234", secret)).toBe(false);
    expect(verifyOpenWaWebhookSignature(`${body} `, validSig, secret)).toBe(false);
  });

  it("hanya menerima chat personal langsung dan menolak grup, broadcast, dan channel", () => {
    expect(isPersonalDirectChatId("628123456789@c.us")).toBe(true);
    expect(isPersonalDirectChatId("628123456789@s.whatsapp.net")).toBe(true);
    expect(isPersonalDirectChatId("123456789012345@lid")).toBe(true);

    expect(isPersonalDirectChatId("120363044112233@g.us")).toBe(false);
    expect(isPersonalDirectChatId("status@broadcast")).toBe(false);
    expect(isPersonalDirectChatId("120363044@newsletter")).toBe(false);
    expect(isPersonalDirectChatId("0@c.us")).toBe(false);
    expect(isPersonalDirectChatId("0@s.whatsapp.net")).toBe(false);
    expect(isPersonalDirectChatId("")).toBe(false);
  });

  it("mengekstrak digit nomor WhatsApp pembeli dengan aman dan memprioritaskan nomor asli atas @lid", () => {
    expect(extractBuyerPhoneDigits({ from: "6281234567890@s.whatsapp.net" })).toBe("6281234567890");
    expect(extractBuyerPhoneDigits({ senderPhone: "0812-3456-7890" })).toBe("6281234567890");
    expect(extractBuyerPhoneDigits({ from: "151720189509885@lid", senderPhone: "6282292579301" })).toBe(
      "6282292579301",
    );
    expect(extractBuyerPhoneDigits({})).toBeNull();
  });

  it("createOpenWaWebhook mematuhi CreateWebhookDto OpenWA (tanpa properti active non-whitelist)", () => {
    const openwaSrc = readFileSync(resolve(process.cwd(), "src/lib/openwa.server.ts"), "utf8");
    const startIdx = openwaSrc.indexOf("export async function createOpenWaWebhook");
    const endIdx = openwaSrc.indexOf("export async function resolveOpenWaChatPhone");
    const createBlock = openwaSrc.slice(startIdx, endIdx);
    expect(startIdx).toBeGreaterThan(-1);
    expect(endIdx).toBeGreaterThan(startIdx);
    expect(createBlock).not.toMatch(/\bactive\s*:/);
    expect(createBlock).toContain("retryCount");
  });
});

describe("WA Commerce - Copywriting Anti-Slop & Format Caption", () => {
  it("membersihkan pembuka robotik, penutup chatbot, buzzword, em-dash, dan emoji berlebih", () => {
    const slop =
      "Halo Kak! Terima kasih telah menghubungi Ebrystore! 🌟🔥🎉✨ Tentu! Dengan senang hati saya akan membantu Anda. ### Canva Pro\nPengalaman seamless \u2014 solusi digital terpercaya Anda.\nSemoga informasi ini membantu! Apakah ada hal lain yang bisa saya bantu hari ini?";
    const clean = sanitizeAndDeSlopWaReply(slop);

    expect(clean).not.toMatch(/terima kasih telah menghubungi/i);
    expect(clean).not.toMatch(/dengan senang hati/i);
    expect(clean).not.toMatch(/semoga informasi ini membantu/i);
    expect(clean).not.toMatch(/apakah ada hal lain/i);
    expect(clean).not.toMatch(/seamless/i);
    expect(clean).not.toContain("###");
    expect(clean).not.toContain("\u2014");
    const emojiMatches = clean.match(/\p{Extended_Pictographic}/gu) ?? [];
    expect(emojiMatches.length).toBeLessThanOrEqual(1);
  });

  it("merakit caption pratinjau produk dan QRIS secara padat & akurat", () => {
    const prodCap = formatWaProductPreviewCaption({
      name: "Canva Pro Private",
      price: 25000,
      discountPrice: 15000,
      stockLabel: "Stok ready: 6",
      shortDescription: "Akses penuh fitur pro untuk 1 bulan.",
      variants: [{ name: "1 Bulan", price: 15000 }],
    });
    expect(prodCap).toContain("*Canva Pro Private*");
    expect(prodCap).toContain("Rp15.000");
    expect(prodCap).toContain("Stok ready: 6");

    const qrisCap = formatWaQrisCaption({
      orderNumber: "EBS-20261210-001",
      itemName: "Canva Pro Private - 1 Bulan",
      quantity: 1,
      totalPayment: 15347,
      hasUniqueCodeOrFee: true,
      expiredAt: "2026-12-10T10:30:00.000Z",
    });
    expect(qrisCap).toContain("Rp15.347");
    expect(qrisCap).toContain("kode unik");
    expect(qrisCap).toContain("WIB");
  });
});

describe("WA Commerce - Zero-SSRF Media, QRIS PNG, Guest UUID & Social Receipt Zero PII", () => {
  it("menolak path traversal, SVG, dan host SSRF pada katalog & QRIS", () => {
    expect(extractSafeCatalogImagePath("/api/public/catalog-image/products/canva.webp")).toBe(
      "products/canva.webp",
    );
    expect(extractSafeCatalogImagePath("/api/public/catalog-image/../../etc/passwd.png")).toBeNull();
    expect(extractSafeCatalogImagePath("/api/public/catalog-image/xss.svg")).toBeNull();
    expect(extractSafeCatalogImagePath("https://evil.example/img.jpg")).toBeNull();

    expect(isAllowedQrisImageUrl("https://pay.digitalpedia.id/qr/abc.png")).toBe(true);
    expect(isAllowedQrisImageUrl("https://cdn.zpr0.com/file/CmbAkZPEC1.png")).toBe(true);
    expect(isAllowedQrisImageUrl("http://cdn.zpr0.com/file/CmbAkZPEC1.png")).toBe(false);
    expect(isAllowedQrisImageUrl("http://pay.digitalpedia.id/qr/abc.png")).toBe(false);
    expect(isAllowedQrisImageUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedQrisImageUrl("https://127.0.0.1/qr.png")).toBe(false);
    expect(isAllowedQrisImageUrl("https://evil.example/qr.png")).toBe(false);
  });

  it("menghasilkan UUID guest deterministik unik per nomor telepon", () => {
    const u1 = deriveWaGuestUserId("6281234567890");
    const u1Again = deriveWaGuestUserId("6281234567890");
    const u2 = deriveWaGuestUserId("6289876543210");
    expect(u1).toBe(u1Again);
    expect(u1).not.toBe(u2);
    expect(u1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(() => deriveWaGuestUserId("123")).toThrow("INVALID_GUEST_PHONE");
  });

  it("merender QRIS string menjadi PNG valid dan kartu struk social proof menjadi JPEG valid (nol PII)", async () => {
    const png = await renderQrisToWaPngBase64({
      qrString: "00020101021226580014ID.CO.EBRYSTORE.WWW01189360000000000000005802ID5909EBRYSTORE6304ABCD",
    });
    expect(png?.mimetype).toBe("image/png");
    const pngBuf = Buffer.from(png!.base64, "base64");
    expect(pngBuf.subarray(0, 4).toString("hex")).toBe("89504e47");

    expect(maskBuyerNameForSocial("Febryanus Tambing")).toBe("Fe***s");
    expect(maskBuyerNameForSocial("Rina")).toBe("R**a");
    expect(maskOrderNumberForSocial("EBS-20261210-0021")).toBe("#EBS-••••021");

    const jpegBuf = await renderSocialReceiptCardJpeg({
      orderNumberMasked: "#EBS-••••021",
      buyerLabelMasked: "Fe***s",
      productTitle: "Canva Pro Private (1 Bulan)",
      channelLabel: "WhatsApp Commerce",
      paidAtWib: "10 Des, 14:20 WIB",
      format: "story_9_16",
    });
    expect(jpegBuf.length).toBeGreaterThan(5000);
    expect(jpegBuf[0]).toBe(0xff);
    expect(jpegBuf[1]).toBe(0xd8);
    expect(jpegBuf[2]).toBe(0xff);
  });

  it("merender gambar Struk Tagihan + QRIS terpadu (PNG) dan Struk Lunas resmi (JPEG) serta menjaga anti-duplikat dispatch", async () => {
    const qrPng = await renderQrisToWaPngBase64({
      qrString: "00020101021226580014ID.CO.EBRYSTORE.WWW01189360000000000000005802ID5909EBRYSTORE6304ABCD",
    });
    expect(qrPng?.base64).toBeTruthy();

    const invoiceWithQr = await renderWaOrderReceiptImage({
      variant: "awaiting_payment",
      orderNumber: "EBS-20261210-0099",
      buyerName: "Pembeli WhatsApp",
      timestampIso: "2026-12-10T05:00:00.000Z",
      expiredAtIso: "2026-12-10T05:15:00.000Z",
      paymentMethodLabel: resolveWaReceiptPaymentMethodLabel("qris", "digitalpedia"),
      items: [{ name: "Hotmail Fresh Account", quantity: 1, total: 1000 }],
      subtotal: 1000,
      gatewayExtraFee: 215,
      totalPayable: 1215,
      hasUniqueCodeOrFee: true,
      qrPngBase64: qrPng!.base64,
    });
    expect(invoiceWithQr.mimetype).toBe("image/png");
    expect(invoiceWithQr.filename).toBe("struk-qris-EBS-20261210-0099.png");
    const invoiceBuf = Buffer.from(invoiceWithQr.base64, "base64");
    expect(invoiceBuf.length).toBeGreaterThan(10_000);
    expect(invoiceBuf.subarray(0, 4).toString("hex")).toBe("89504e47");

    const paidReceipt = await renderWaOrderReceiptImage({
      variant: "paid",
      orderNumber: "EBS-20261210-0099",
      buyerName: "Pembeli WhatsApp",
      timestampIso: "2026-12-10T05:02:00.000Z",
      paymentMethodLabel: resolveWaReceiptPaymentMethodLabel("credit", "credit", 1000, 0),
      items: [{ name: "Hotmail Fresh Account", quantity: 1, total: 1000 }],
      subtotal: 1000,
      totalPayable: 1000,
    });
    expect(paidReceipt.mimetype).toBe("image/jpeg");
    expect(paidReceipt.filename).toBe("struk-lunas-EBS-20261210-0099.jpg");
    const paidBuf = Buffer.from(paidReceipt.base64, "base64");
    expect(paidBuf.length).toBeGreaterThan(5_000);
    expect(paidBuf[0]).toBe(0xff);
    expect(paidBuf[1]).toBe(0xd8);
    expect(paidBuf[2]).toBe(0xff);

    expect(resolveWaReceiptPaymentMethodLabel("qris", "digitalpedia")).toBe(
      "QRIS Otomatis (DigitalPedia)",
    );
    expect(resolveWaReceiptPaymentMethodLabel("credit", "credit", 5000, 0)).toBe("Saldo Ebrystore");
    expect(resolveWaReceiptPaymentMethodLabel("manual_transfer", "manual")).toBe(
      "Transfer Manual DANA",
    );

    const dispatchSrc = readFileSync(resolve(process.cwd(), "src/lib/wa-dispatch.server.ts"), "utf8");
    expect(dispatchSrc).toContain("wa_bot_already_sent_qris_receipt");
    expect(dispatchSrc).toContain("sendOpenWaImage");
    expect(dispatchSrc).toContain("buildWaOrderReceiptImageSafe");
  });
});

describe("WA Commerce - Kontrak SQL & Invarian Anti-Slop UI Baseline 2", () => {
  it("migrasi SQL menerapkan fail-closed, least-privilege, dan RLS (SELECT auth.uid())", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261210100000_wa_commerce_and_social_receipts.sql"),
      "utf8",
    );
    expect(sql).toContain("enabled boolean NOT NULL DEFAULT false");
    expect(sql).toContain("social_receipt_enabled boolean NOT NULL DEFAULT false");
    expect(sql).toContain("REVOKE ALL ON TABLE wa_private.commerce_config FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("public.has_permission((SELECT auth.uid()), 'settings.view')");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.create_wa_guest_digital_order");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.create_wa_guest_digital_order");

    const modelSql = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261210110000_wa_commerce_ai_model.sql"),
      "utf8",
    );
    expect(modelSql).toContain("ADD COLUMN IF NOT EXISTS ai_model");
    expect(modelSql).toContain("CREATE OR REPLACE FUNCTION public.wa_set_commerce_ai_model");
    expect(modelSql).toContain("REVOKE ALL ON FUNCTION public.wa_set_commerce_ai_model");
    expect(modelSql).toContain("settings.manage");

    const menuSql = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261210120000_wa_commerce_menu_bot.sql"),
      "utf8",
    );
    expect(menuSql).toContain("bot_mode text NOT NULL DEFAULT 'menu_only'");
    expect(menuSql).toContain("menu_state_json jsonb NOT NULL DEFAULT '{}'::jsonb");
    expect(menuSql).toContain("CREATE OR REPLACE FUNCTION public.cancel_wa_guest_unpaid_order");
    expect(menuSql).toContain("status <> 'awaiting_payment'");
    expect(menuSql).toContain("REVOKE ALL ON FUNCTION public.cancel_wa_guest_unpaid_order");
  });

  it("helper Bot Menu Interaktif memformat menu 1-6, mendeteksi perintah cepat & wake MENU/0", () => {
    const mainMenu = formatWaMainMenu("");
    expect(mainMenu).toContain("1. Produk Digital");
    expect(mainMenu).toContain("2. Jasa & Layanan");
    expect(mainMenu).toContain("3. Cek & Batalkan Pesanan Saya");
    expect(mainMenu).toContain("4. Stok Ready & Promo Hari Ini");
    expect(mainMenu).toContain("5. Cara Order, Rekber & Garansi");
    expect(mainMenu).toContain("6. Hubungi Admin Manusia");

    expect(isQuickMenuCommand("1")).toBe(true);
    expect(isQuickMenuCommand("BELI 2")).toBe(true);
    expect(isQuickMenuCommand("BATAL")).toBe(true);
    expect(isQuickMenuCommand("CARI canva")).toBe(true);
    expect(isQuickMenuCommand("halo boleh tanya rekomendasi")).toBe(false);

    expect(isExplicitMenuWakeCommand("0")).toBe(true);
    expect(isExplicitMenuWakeCommand("menu")).toBe(true);
    expect(isExplicitMenuWakeCommand("halo")).toBe(false);

    expect(parseWaMenuState({ screen: "invalid_screen" }).screen).toBe("main");
    expect(parseWaMenuState({ screen: "product_detail", activeProductId: "abc" }).screen).toBe("product_detail");
  });

  it("prompt 9Router menyuntikkan konteks sesi aktif agar checkout tidak kirim foto berulang", () => {
    const prompt = buildWaCsSystemPrompt(
      "Jam admin 08.00-22.00 WIB",
      '- Produk aktif yang baru dibahas: "Hotmail" | product_id=17015b4c | foto_sudah_dikirim_15m=YA',
    );
    expect(prompt).toContain("KONTEKS SESI AKTIF SAAT INI");
    expect(prompt).toContain("product_id=17015b4c");
    expect(prompt).toContain("wa_search_help_articles");
  });

  it("komponen tab baru /admin/settings/whatsapp menjaga 0 off-palette, 0 Sparkles, 0 em-dash & AlertDialogCancel autoFocus", () => {
    const files = [
      "src/routes/_authenticated/admin/settings.whatsapp.tsx",
      "src/components/admin/whatsapp/WaCommerceTab.tsx",
      "src/components/admin/whatsapp/WaSocialReceiptTab.tsx",
    ];
    for (const rel of files) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} tidak boleh mengandung warna off-palette`).not.toMatch(
        /\b(?:bg|text|border)-(?:emerald|amber|sky|slate)-/,
      );
      expect(src, `${rel} tidak boleh mengandung ikon Sparkles`).not.toContain("Sparkles");
      expect(src, `${rel} tidak boleh mengandung em-dash`).not.toContain("\u2014");
      expect(src, `${rel} harus memakai AlertDialogCancel autoFocus`).toMatch(
        /<AlertDialogCancel\b[\s\S]*?\bautoFocus\b/,
      );
    }

    const page = readFileSync(
      resolve(process.cwd(), "src/routes/_authenticated/admin/settings.whatsapp.tsx"),
      "utf8",
    );
    expect(page).toContain('role="tablist"');
    expect(page).toContain("aria-selected={selected}");
    expect(page).toContain("after:border-b-2");
    expect(page).toContain('role="tabpanel"');
  });
});
