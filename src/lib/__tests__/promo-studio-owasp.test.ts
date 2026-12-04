import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

import {
  STOCK_MEDIA_ALLOWED_HOSTS,
  assertInternalEbrystorePath,
  assertSafeExternalUrl,
  assertSafeTrendReferenceUrl,
  decryptPromoToken,
  detectSafeMediaMagicBytes,
  encryptPromoToken,
  escapeCsvCell,
  isPrivateOrReservedIp,
  isPromoTokenVaultReady,
  scrubPiiForPrompt,
} from "@/lib/promo-security.server";
import {
  PROMO_TEMPLATE_CATALOG_FALLBACK,
  computeCaptionReadability,
  computeWcagContrastRatio,
  detectProhibitedPromoClaims,
  estimateReadingSeconds,
  formatWibDateTime,
} from "@/lib/promo-studio.shared";
import { ALL_PROMO_NAV_ITEMS, PROMO_STUDIO_NAV_GROUPS } from "@/lib/promo-nav";

describe("Promo Studio OWASP Security Gate (Tahap P1-1)", () => {
  const originalVaultKey = process.env["PROMO_TOKEN_ENCRYPTION_KEY"];

  afterEach(() => {
    if (originalVaultKey === undefined) {
      delete process.env["PROMO_TOKEN_ENCRYPTION_KEY"];
    } else {
      process.env["PROMO_TOKEN_ENCRYPTION_KEY"] = originalVaultKey;
    }
  });

  it("enforces fail-closed AES-256-GCM OAuth token vault without service-role fallback (A04:2025, A10:2025, ASVS V11)", () => {
    delete process.env["PROMO_TOKEN_ENCRYPTION_KEY"];
    expect(isPromoTokenVaultReady()).toBe(false);
    expect(() => encryptPromoToken("ya29.secret-token")).toThrow(/PROMO_VAULT_KEY_MISSING|belum dikonfigurasi/i);

    // Kunci kurang dari 32 byte tetap ditolak fail-closed
    process.env["PROMO_TOKEN_ENCRYPTION_KEY"] = Buffer.from("short-key").toString("base64");
    expect(isPromoTokenVaultReady()).toBe(false);
    expect(() => encryptPromoToken("ya29.secret-token")).toThrow();

    // Kunci 32 byte valid sukses enkripsi/dekripsi & mendeteksi tamper
    process.env["PROMO_TOKEN_ENCRYPTION_KEY"] = randomBytes(32).toString("base64");
    expect(isPromoTokenVaultReady()).toBe(true);
    const ciphertext = encryptPromoToken("ya29.live-youtube-token");
    expect(ciphertext.startsWith("k1:")).toBe(true);
    expect(ciphertext).not.toContain("ya29.live-youtube-token");
    expect(decryptPromoToken(ciphertext)).toBe("ya29.live-youtube-token");

    const parts = ciphertext.split(":");
    parts[3] = Buffer.from("tampered-ciphertext").toString("base64");
    expect(() => decryptPromoToken(parts.join(":"))).toThrow();
  });

  it("blocks SSRF to loopback, RFC1918, cloud metadata, non-HTTPS, and unapproved domains (A01:2025, API7:2023)", async () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrReservedIp("172.16.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.10")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("104.18.24.5")).toBe(false);

    const publicDns = async () => [{ address: "104.18.24.5" }];
    const metadataDns = async () => [{ address: "169.254.169.254" }];
    const loopbackDns = async () => [{ address: "127.0.0.1" }];

    await expect(
      assertSafeExternalUrl("http://127.0.0.1:3000/api", STOCK_MEDIA_ALLOWED_HOSTS, publicDns),
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("http://169.254.169.254/latest/meta-data", STOCK_MEDIA_ALLOWED_HOSTS, publicDns),
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://evil.example/video.mp4", STOCK_MEDIA_ALLOWED_HOSTS, publicDns),
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://videos.pexels.com/video.mp4", STOCK_MEDIA_ALLOWED_HOSTS, metadataDns),
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://cdn.pixabay.com/video.mp4", STOCK_MEDIA_ALLOWED_HOSTS, loopbackDns),
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://user:pass@videos.pexels.com/video.mp4", STOCK_MEDIA_ALLOWED_HOSTS, publicDns),
    ).rejects.toThrow();

    const safe = await assertSafeExternalUrl(
      "https://videos.pexels.com/video-files/12345/demo.mp4",
      STOCK_MEDIA_ALLOWED_HOSTS,
      publicDns,
    );
    expect(safe.hostname).toBe("videos.pexels.com");
  });

  it("validates trend reference URLs against HTTPS official host allowlist (A01:2025, A05:2025)", () => {
    expect(assertSafeTrendReferenceUrl("https://www.tiktok.com/@ebrystore/video/123")).toContain(
      "tiktok.com",
    );
    expect(assertSafeTrendReferenceUrl("https://youtu.be/abc123")).toContain("youtu.be");
    expect(() => assertSafeTrendReferenceUrl("javascript:alert(1)")).toThrow();
    expect(() => assertSafeTrendReferenceUrl("http://www.tiktok.com/@ebrystore")).toThrow();
    expect(() => assertSafeTrendReferenceUrl("https://evil-phishing.example/reel")).toThrow();
  });

  it("rejects spoofed PHP, HTML, and SVG payloads using binary magic-bytes inspection (ASVS V5, A05:2025)", () => {
    expect(detectSafeMediaMagicBytes(new TextEncoder().encode("<?php system($_GET['c']); ?>"))).toBeNull();
    expect(detectSafeMediaMagicBytes(new TextEncoder().encode("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(detectSafeMediaMagicBytes(new TextEncoder().encode('<svg onload="alert(1)"></svg>'))).toBeNull();

    // Header PNG valid
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    expect(detectSafeMediaMagicBytes(png)?.mime).toBe("image/png");

    // Header MP4 valid (`....ftypisom`)
    const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    expect(detectSafeMediaMagicBytes(mp4)?.mime).toBe("video/mp4");

    // Header WebM valid
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(detectSafeMediaMagicBytes(webm)?.mime).toBe("video/webm");
  });

  it("enforces PII scrubbing, academic claim guardrails, CSV formula neutralization, and anti-open-redirect", () => {
    const scrubbed = scrubPiiForPrompt(
      "Hubungi budi@example.com atau WA 0812-3456-7890 untuk order EBS-20261205-9912.",
    );
    expect(scrubbed).not.toContain("budi@example.com");
    expect(scrubbed).not.toContain("0812-3456-7890");
    expect(scrubbed).not.toContain("EBS-20261205-9912");

    expect(detectProhibitedPromoClaims("Jasa bimbingan dan formatting makalah rapi")).toEqual([]);
    expect(detectProhibitedPromoClaims("Dijamin lulus 100% dan kerjakan tugasmu cepat").length).toBeGreaterThan(0);

    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(escapeCsvCell("Normal")).toBe(`"Normal"`);

    expect(assertInternalEbrystorePath("/produk/template-cv")).toBe("/produk/template-cv");
    expect(() => assertInternalEbrystorePath("https://evil.example")).toThrow();
    expect(() => assertInternalEbrystorePath("//evil.example/path")).toThrow();

    expect(computeWcagContrastRatio("#0F5C5C", "#FFFFFF")).toBeGreaterThan(7);
  });

  it("enforces full P1+P2+P3 Studio contracts, OWASP backend guardrails, and separation of OWASP UI out of Studio", () => {
    const migrationP1 = readFileSync(
      "supabase/migrations/20261205010000_promo_studio_foundation.sql",
      "utf8",
    );
    const migrationP2 = readFileSync(
      "supabase/migrations/20261205020000_promo_studio_p2_p3.sql",
      "utf8",
    );
    const authzSrc = readFileSync("src/lib/authz.server.ts", "utf8");
    const rateLimitSrc = readFileSync("src/lib/rate-limit.server.ts", "utf8");
    const fnSrc = readFileSync("src/lib/promo-studio.functions.ts", "utf8");
    const prodFnSrc = readFileSync("src/lib/promo-production.functions.ts", "utf8");
    const distFnSrc = readFileSync("src/lib/promo-distribution.functions.ts", "utf8");
    const routeSrc = readFileSync("src/routes/see/_dashboard/route.tsx", "utf8");

    // UI OWASP dipisahkan keluar dari Studio Promosi
    expect(existsSync("src/routes/see/_dashboard/studio.status.tsx")).toBe(false);
    expect(ALL_PROMO_NAV_ITEMS.some((i) => i.to.includes("/status"))).toBe(false);

    // 8 grup sidebar terstruktur & 23 menu aktif (semua modul P1+P2+P3) + 12 template animasi
    expect(PROMO_STUDIO_NAV_GROUPS.length).toBe(8);
    expect(ALL_PROMO_NAV_ITEMS.length).toBe(23);
    expect(PROMO_TEMPLATE_CATALOG_FALLBACK.length).toBe(12);

    // Helper P2/P3 bekerja akurat
    expect(estimateReadingSeconds("satu dua tiga empat lima enam tujuh delapan")).toBeGreaterThanOrEqual(3);
    expect(computeCaptionReadability("Caption singkat rapi untuk produk Ebrystore. #ebrystore").score).toBeGreaterThan(70);
    expect(formatWibDateTime("2026-12-05T05:00:00.000Z")).toContain("WIB");

    const uiFiles = [
      routeSrc,
      readFileSync("src/components/studio/studio-ui.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.index.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.tren.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.momen.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.ide.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.naskah.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.template.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.editor.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.render.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.aset.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.stok.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.audio.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.brand.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.kalender.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.posting.baru.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.publikasi.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.akun.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.analitik.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.laporan.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.inbox.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.persetujuan.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.tim.tsx", "utf8"),
      readFileSync("src/routes/see/_dashboard/studio.pengaturan.tsx", "utf8"),
    ];

    // Portal gate `/see` mencakup prefix `promo` & seluruh server fn pakai serverFn:see:promo.
    expect(authzSrc).toContain("campaigns|see|promo");
    expect(fnSrc).toContain("serverFn:see:promo.");
    expect(prodFnSrc).toContain("serverFn:see:promo.");
    expect(distFnSrc).toContain("serverFn:see:promo.");
    expect(fnSrc).not.toContain("access_token_ciphertext");
    expect(fnSrc).not.toContain("refresh_token_ciphertext");

    // 6 bucket Studio Promosi ada di FAIL_CLOSED_BUCKETS
    for (const bucket of [
      "promo.ai.generate",
      "promo.video.render",
      "promo.publish",
      "promo.oauth.connect",
      "promo.stock.import",
      "promo.comment.reply",
    ]) {
      expect(rateLimitSrc).toContain(`"${bucket}"`);
    }

    // Kedua migrasi memiliki RLS default-deny dan guard integritas DB
    expect(migrationP1).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migrationP1).toContain("CHECK (approver_id <> author_id)");
    expect(migrationP1).toContain("PROMO_SCRIPT_LOCKED_AFTER_APPROVAL");
    expect(migrationP1).toContain("UNIQUE (post_id, platform, idempotency_key)");
    expect(migrationP1).toContain("public = false");
    expect(migrationP2).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migrationP2).toContain("promo_moments");
    expect(migrationP2).toContain("promo_editor_projects");
    expect(migrationP2).toContain("promo_shortlinks");

    // Anti-slop & bersih dari label OWASP di seluruh UI Studio Promosi
    for (const src of uiFiles) {
      expect(src).not.toContain("\u2014");
      expect(src).not.toContain("<Sparkles");
      expect(src).not.toContain("<Zap");
      expect(src).not.toContain("OWASP");
    }
  });
});
