import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeAccount } from "@/lib/account-stock";
import { parseSafeOpenWaBaseUrl } from "@/lib/openwa.server";
import {
  DEFAULT_WA_TEMPLATES,
  formatDigitalDeliverySnippet,
  formatWaRupiah,
  maskWhatsAppPhone,
  normalizeWhatsAppDigits,
  renderWhatsAppTemplate,
  toOpenWaChatId,
} from "@/lib/whatsapp-openwa.shared";

describe("OpenWA WhatsApp Gateway (Security, Normalization & Delivery)", () => {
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

  it("renders templates safely within WhatsApp 4096-character limit", () => {
    const rendered = renderWhatsAppTemplate(DEFAULT_WA_TEMPLATES.order_paid, {
      buyer_name: "Budi",
      order_number: "EBS-20261205-0001",
      product_name: "UI Kit",
      total: formatWaRupiah(49000),
      status_note: "Sedang disiapkan.",
      order_url: "https://app.ebrystore.my.id/dashboard/pesanan/123",
    });
    expect(rendered).toContain("EBS-20261205-0001");
    expect(rendered).toContain("Rp49.000");

    const huge = renderWhatsAppTemplate("{{delivery_content}}", {
      delivery_content: "A".repeat(6000),
    });
    expect(huge.length).toBeLessThanOrEqual(4050);
  });

  it("enforces database isolation, idempotency, anti-historical-spam cutoff, and UI hygiene", () => {
    const sql = readFileSync(
      "supabase/migrations/20261205120000_openwa_whatsapp_gateway.sql",
      "utf8",
    );
    expect(sql).toContain("CREATE SCHEMA IF NOT EXISTS wa_private");
    expect(sql).toContain("REVOKE ALL ON SCHEMA wa_private FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("UNIQUE (recipient_id, event, entity_id)");
    expect(sql).toContain("activated_at timestamptz");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("whatsapp_notifications_enabled boolean");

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
