import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  SUPPORTED_LANGUAGES,
  getLanguageOption,
  normalizeCountryCode,
  normalizeLanguageCode,
  parseAcceptLanguage,
  resolveVisitorLocale,
  shouldSkipTranslationText,
} from "@/lib/i18n-catalog";
import {
  buildVisitorLangCookieHeader,
  parseTranslatedJsonArray,
  readCookieValue,
  resolveRequestVisitorLocale,
  sanitizeTranslatedText,
} from "@/lib/i18n-translate.server";

describe("Visitor I18n Geo-Detection & 48-Language Catalog", () => {
  it("exposes 48 unique languages including RTL scripts (ar, he, fa, ur)", () => {
    expect(SUPPORTED_LANGUAGES.length).toBe(48);
    const codes = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));
    expect(codes.size).toBe(48);

    for (const rtlCode of ["ar", "he", "fa", "ur"]) {
      expect(getLanguageOption(rtlCode).dir).toBe("rtl");
    }
    expect(getLanguageOption("id").dir).toBe("ltr");
    expect(getLanguageOption("ja").dir).toBe("ltr");
  });

  it("normalizes BCP-47 tags and legacy aliases safely", () => {
    expect(normalizeLanguageCode("en-US")).toBe("en");
    expect(normalizeLanguageCode("en_GB")).toBe("en");
    expect(normalizeLanguageCode("zh-Hant-TW")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-HK")).toBe("zh-TW");
    expect(normalizeLanguageCode("zh-Hans")).toBe("zh-CN");
    expect(normalizeLanguageCode("fil-PH")).toBe("tl");
    expect(normalizeLanguageCode("nb-NO")).toBe("no");
    expect(normalizeLanguageCode("iw")).toBe("he");
    expect(normalizeLanguageCode("in-ID")).toBe("id");
    expect(normalizeLanguageCode("xx-unknown")).toBeNull();
    expect(normalizeLanguageCode("a".repeat(40))).toBeNull();
  });

  it("resolves visitor locale from Cloudflare CF-IPCountry, Accept-Language, and manual cookie", () => {
    expect(resolveVisitorLocale({ cfCountry: "ID" })).toMatchObject({
      lang: "id",
      dir: "ltr",
      source: "geo",
      country: "ID",
    });

    expect(resolveVisitorLocale({ cfCountry: "JP" })).toMatchObject({
      lang: "ja",
      dir: "ltr",
      source: "geo",
      country: "JP",
    });

    expect(resolveVisitorLocale({ cfCountry: "SA" })).toMatchObject({
      lang: "ar",
      dir: "rtl",
      source: "geo",
      country: "SA",
    });

    expect(resolveVisitorLocale({ cfCountry: "MY" })).toMatchObject({
      lang: "ms",
      dir: "ltr",
      source: "geo",
      country: "MY",
    });

    // Negara multinasional (SG) menghormati Accept-Language browser
    expect(
      resolveVisitorLocale({
        cfCountry: "SG",
        acceptLanguage: "zh-CN,zh;q=0.9,en;q=0.8",
      }),
    ).toMatchObject({
      lang: "zh-CN",
      source: "geo",
      country: "SG",
    });

    // Negara tidak dikenal / Tor (T1/XX) fallback ke Accept-Language lalu default "id"
    expect(normalizeCountryCode("XX")).toBeNull();
    expect(normalizeCountryCode("T1")).toBeNull();
    expect(
      resolveVisitorLocale({
        cfCountry: "XX",
        acceptLanguage: "fr-FR,fr;q=0.9,en;q=0.5",
      }),
    ).toMatchObject({
      lang: "fr",
      source: "browser",
      country: null,
    });

    // Cookie manual selalu mengalahkan geo lokasi
    expect(
      resolveVisitorLocale({
        cfCountry: "ID",
        cookieLang: "ko",
      }),
    ).toMatchObject({
      lang: "ko",
      source: "manual",
      country: "ID",
      autoLang: "id",
    });

    // Cookie "auto" kembali ke hasil deteksi geo
    expect(
      resolveVisitorLocale({
        cfCountry: "DE",
        cookieLang: "auto",
      }),
    ).toMatchObject({
      lang: "de",
      source: "geo",
      country: "DE",
      autoLang: "de",
    });
  });

  it("parses Accept-Language quality weights in descending priority", () => {
    expect(parseAcceptLanguage("en;q=0.6, ja-JP;q=0.9, id;q=0.3")).toBe("ja");
    expect(parseAcceptLanguage("zz-ZZ;q=1.0, es-MX;q=0.8")).toBe("es");
    expect(parseAcceptLanguage("")).toBeNull();
  });

  it("extracts request headers and builds hardened SameSite=Lax cookies", () => {
    const req = new Request("https://app.ebrystore.my.id/api/public/i18n/locale", {
      headers: {
        "cf-ipcountry": "KR",
        cookie: "foo=bar; ebry_lang=fr; baz=1",
      },
    });
    expect(readCookieValue(req.headers.get("cookie"), "ebry_lang")).toBe("fr");
    expect(resolveRequestVisitorLocale(req)).toMatchObject({
      lang: "fr",
      source: "manual",
      country: "KR",
      autoLang: "ko",
    });

    const secureCookie = buildVisitorLangCookieHeader("ja", true);
    expect(secureCookie).toContain("ebry_lang=ja");
    expect(secureCookie).toContain("SameSite=Lax");
    expect(secureCookie).toContain("Secure");
    expect(secureCookie).toContain("Path=/");

    const invalidFallback = buildVisitorLangCookieHeader("evil; HttpOnly", false);
    expect(invalidFallback).toContain("ebry_lang=id");
    expect(invalidFallback).not.toContain("evil");
  });
});

describe("Visitor I18n Protections & Sanitization", () => {
  it("protects brand names, currency amounts, order IDs, PLN tokens, emails, and URLs", () => {
    const protectedSamples = [
      "Ebrystore",
      "Teras",
      "TerasPPOB",
      "QRIS",
      "ShopeePay",
      "Rp 149.000",
      "Rp25.000",
      "ORD-20261218-001",
      "PAY-993812",
      "1234 5678 9012 3456 7890",
      "founder@ebrystore.my.id",
      "@ebrystore",
      "https://app.ebrystore.my.id/produk",
      "14:30 WIB",
      "100%",
      "A",
    ];
    for (const sample of protectedSamples) {
      expect(shouldSkipTranslationText(sample), `expected skip for: ${sample}`).toBe(true);
    }

    const translatableSamples = [
      "Belanja produk digital siap unduh",
      "Ajukan brief gratis sekarang",
      "Dana aman di Escrow hingga pesanan selesai",
      "Masuk",
    ];
    for (const sample of translatableSamples) {
      expect(shouldSkipTranslationText(sample), `expected translate for: ${sample}`).toBe(false);
    }
  });

  it("parses JSON arrays strictly 1:1 and strips injected HTML/control characters", () => {
    expect(parseTranslatedJsonArray('["Home","Products"]', 2)).toEqual(["Home", "Products"]);
    expect(
      parseTranslatedJsonArray('```json\n["ホーム", "商品"]\n```', 2),
    ).toEqual(["ホーム", "商品"]);
    expect(parseTranslatedJsonArray('{"translations":["Inicio","Productos"]}', 2)).toEqual([
      "Inicio",
      "Productos",
    ]);
    // Panjang tidak cocok harus ditolak
    expect(parseTranslatedJsonArray('["Only one"]', 2)).toBeNull();
    expect(parseTranslatedJsonArray("not json at all", 1)).toBeNull();

    // Sanitasi tag HTML & control char
    expect(sanitizeTranslatedText("<b>Products</b><script>alert(1)</script>", "Produk")).toBe(
      "Productsalert(1)",
    );
    expect(sanitizeTranslatedText("Home\u0000\u0007", "Beranda")).toBe("Home");
    // Panjang tak wajar (prompt injection runaway) kembali ke teks asli
    expect(sanitizeTranslatedText("x".repeat(500), "Masuk")).toBe("Masuk");
    expect(sanitizeTranslatedText("   ", "Masuk")).toBe("Masuk");
  });

  it("enforces security-by-design locks across routes, rate-limiter, root shell, and UI", () => {
    const rootDir = process.cwd();
    const rateLimitSrc = readFileSync(resolve(rootDir, "src/lib/rate-limit.server.ts"), "utf8");
    const localeRouteSrc = readFileSync(
      resolve(rootDir, "src/routes/api/public/i18n/locale.ts"),
      "utf8",
    );
    const translateRouteSrc = readFileSync(
      resolve(rootDir, "src/routes/api/public/i18n/translate.ts"),
      "utf8",
    );
    const translateServerSrc = readFileSync(
      resolve(rootDir, "src/lib/i18n-translate.server.ts"),
      "utf8",
    );
    const rootRouteSrc = readFileSync(resolve(rootDir, "src/routes/__root.tsx"), "utf8");
    const switcherSrc = readFileSync(
      resolve(rootDir, "src/components/ebry/language-switcher.tsx"),
      "utf8",
    );

    expect(rateLimitSrc).toContain('"i18n.translate"');
    expect(localeRouteSrc).toContain(".strict()");
    expect(translateRouteSrc).toContain(".strict()");
    expect(translateRouteSrc).toContain('enforceRateLimit(`i18n:${ip}`, "i18n.translate")');
    expect(translateServerSrc).toContain("if (!verifiedBase || !verifiedBase.ok) return null;");

    // Kunci regresi p1-security-hardening.test.ts tetap terjaga utuh
    expect(rootRouteSrc).toContain('const lang = s.site_language === "en" ? "en" : "id"');
    expect(rootRouteSrc).toContain("<html lang={lang}>");
    expect(rootRouteSrc).toContain("<VisitorI18nProvider>");

    // UI Switcher: bebas em-dash, bebas role="menu" palsu, bebas lucide-react
    expect(switcherSrc).not.toContain("—");
    expect(switcherSrc).not.toContain('role="menu"');
    expect(switcherSrc).not.toContain('role="menuitem"');
    expect(switcherSrc).not.toContain("lucide-react");
    expect(switcherSrc).toContain('translate="no"');
  });
});
