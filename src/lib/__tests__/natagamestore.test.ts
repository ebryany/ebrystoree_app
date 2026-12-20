import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  computePortalHostRedirect,
  isNataGamestoreAllowedPath,
  isNataGamestoreHost,
} from "../portal-domains";
import { hashNataPassword, verifyNataPassword } from "../natagamestore/auth.server";
import {
  combineGameTarget,
  computeSellingPrice,
  formatPlnToken20,
  isValidIndonesianWhatsapp,
  maskWhatsappNumber,
  resolveNataHref,
} from "../natagamestore/types";

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkTsx(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("NataGamestore white-label host & path isolation", () => {
  it("mengenali host natagamestore.com dan menolak domain tiruan", () => {
    expect(isNataGamestoreHost("natagamestore.com")).toBe(true);
    expect(isNataGamestoreHost("www.natagamestore.com")).toBe(true);
    expect(isNataGamestoreHost("admin.natagamestore.com")).toBe(true);
    expect(isNataGamestoreHost("app.ebrystore.my.id")).toBe(false);
    expect(isNataGamestoreHost("fake-natagamestore.com")).toBe(false);
    expect(isNataGamestoreHost("natagamestore.com.evil.tld")).toBe(false);
  });

  it("memblokir seluruh rute internal/marketplace Ebrystore pada host natagamestore.com", () => {
    expect(isNataGamestoreAllowedPath("/")).toBe(true);
    expect(isNataGamestoreAllowedPath("/topup/mlbb")).toBe(true);
    expect(isNataGamestoreAllowedPath("/invoice/NATA-261220-AB12CD")).toBe(true);
    expect(isNataGamestoreAllowedPath("/lacak")).toBe(true);
    expect(isNataGamestoreAllowedPath("/daftar-harga")).toBe(true);
    expect(isNataGamestoreAllowedPath("/admin")).toBe(true);
    expect(isNataGamestoreAllowedPath("/admin/pembayaran")).toBe(true);

    // Rute Ebrystore wajib ditolak di host natagamestore.com
    expect(isNataGamestoreAllowedPath("/seller")).toBe(false);
    expect(isNataGamestoreAllowedPath("/checkout")).toBe(false);
    expect(isNataGamestoreAllowedPath("/teras")).toBe(false);
    expect(isNataGamestoreAllowedPath("/as/feb/auth/admin")).toBe(false);
    expect(isNataGamestoreAllowedPath("/as/finance-os")).toBe(false);
    expect(isNataGamestoreAllowedPath("/see/studio")).toBe(false);
  });

  it("mengarahkan www.natagamestore.com ke kanonis tanpa pernah membocorkan host Ebrystore", () => {
    expect(computePortalHostRedirect("www.natagamestore.com", "/topup/mlbb", "")).toBe(
      "https://natagamestore.com/topup/mlbb",
    );
    expect(computePortalHostRedirect("admin.natagamestore.com", "/", "")).toBe(
      "https://admin.natagamestore.com/admin",
    );
    expect(computePortalHostRedirect("natagamestore.com", "/topup/mlbb", "")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/nata/admin", "")).toBeNull();
  });

  it("resolveNataHref menyesuaikan prefix /nata saat preview vs root bersih di natagamestore.com", () => {
    expect(resolveNataHref("/topup/mlbb", "natagamestore.com")).toBe("/topup/mlbb");
    expect(resolveNataHref("/nata/admin/pembayaran", "natagamestore.com")).toBe("/admin/pembayaran");
    expect(resolveNataHref("/", "natagamestore.com")).toBe("/");
    expect(resolveNataHref("/topup/mlbb", "app.ebrystore.my.id")).toBe("/nata/topup/mlbb");
    expect(resolveNataHref("/", "localhost")).toBe("/nata");
  });
});

describe("NataGamestore isolated admin password security", () => {
  it("menggunakan scrypt tersalt acak dan memverifikasi secara timing-safe", () => {
    const h1 = hashNataPassword("NataOwner#2026Strong");
    const h2 = hashNataPassword("NataOwner#2026Strong");
    expect(h1).not.toBe(h2);
    expect(h1.startsWith("scrypt:v1:")).toBe(true);
    expect(verifyNataPassword("NataOwner#2026Strong", h1)).toBe(true);
    expect(verifyNataPassword("SalahPassword", h1)).toBe(false);
    expect(verifyNataPassword("NataOwner#2026Strong", "plain:not-valid")).toBe(false);
  });
});

describe("NataGamestore guest checkout target, pricing & receipt helpers", () => {
  it("memvalidasi dan menggabungkan target game/PPOB secara ketat", () => {
    const ml = combineGameTarget("user_id_and_zone", "123456789", "2345");
    expect(ml).toEqual({
      ok: true,
      userId: "123456789",
      zoneId: "2345",
      combined: "1234567892345",
    });

    expect(combineGameTarget("user_id_and_zone", "123456789", "").ok).toBe(false);
    expect(combineGameTarget("phone_number", "+6281234567890", "")).toEqual({
      ok: true,
      userId: "081234567890",
      zoneId: "",
      combined: "081234567890",
    });
    expect(combineGameTarget("pln_meter", "530000000001", "").ok).toBe(true);
    expect(combineGameTarget("pln_meter", "12345", "").ok).toBe(false);
  });

  it("memvalidasi & menyamarkan nomor WhatsApp untuk proteksi PII tamu", () => {
    expect(isValidIndonesianWhatsapp("081234567890")).toBe(true);
    expect(isValidIndonesianWhatsapp("6281234567890")).toBe(true);
    expect(isValidIndonesianWhatsapp("12345")).toBe(false);
    expect(maskWhatsappNumber("081234567890")).toBe("0812••••7890");
  });

  it("menghitung harga jual anti-boncos selalu di atas modal & memformat token PLN 20 digit", () => {
    expect(computeSellingPrice(19_500, "percent", 4, 100)).toBe(20_300);
    expect(computeSellingPrice(10_000, "fixed", 1_500, 500)).toBe(11_500);
    expect(formatPlnToken20("12345678901234567890")).toBe("1234-5678-9012-3456-7890");
  });
});

describe("NataGamestore SQL migration & UI Anti-Slop invariants", () => {
  it("migrasi SQL menegakkan RLS fail-closed, REVOKE anon/authenticated, dan RPC aman", () => {
    const sql = readFileSync(
      "supabase/migrations/20261220120000_natagamestore_isolated_brand.sql",
      "utf8",
    );
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.%I FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/nata_allocate_qris_reservation/);
    expect(sql).toMatch(/nata_claim_qris_payment/);
    expect(sql).toMatch(/nata_claim_order_for_dispatch/);
    expect(sql).toMatch(/nata_redeem_voucher_atomic/);
    expect(sql).toMatch(/idx_nata_qris_active_amount/);
    expect(sql).toMatch(/idx_nata_qris_mutation_id/);
  });

  it("UI NataGamestore bebas em-dash dan bebas ikon Sparkles", () => {
    const uiFiles = walkTsx("src/components/natagamestore");
    expect(uiFiles.length).toBeGreaterThanOrEqual(10);
    for (const file of uiFiles) {
      const content = readFileSync(file, "utf8");
      expect(content, `${file} mengandung Sparkles`).not.toMatch(/\bSparkles\b/);
      // Em-dash tidak dipakai pada teks tampilan UI
      expect(content, `${file} mengandung em-dash`).not.toContain("\u2014");
    }
  });
});
