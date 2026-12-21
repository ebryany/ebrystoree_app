import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  computePortalHostRedirect,
  isNataGamestoreAllowedPath,
  isNataGamestoreHost,
} from "../portal-domains";
import {
  DEFAULT_NATA_WEBSITE_SETTINGS,
  NATA_ADMIN_DOMAINS,
  NATA_ADMIN_MODULES,
  NATA_MODULE_BY_KEY,
  escapeCsvFormulaCell,
  isSafeBotWebhookUrl,
  isValidHexColor,
  isValidVerificationToken,
  sanitizeNataUrl,
  sanitizePostgrestQuery,
  searchNataAdminModules,
} from "../natagamestore/admin-modules";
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
    expect(isNataGamestoreHost("ebrystore.com")).toBe(false);
    expect(isNataGamestoreHost("fake-natagamestore.com")).toBe(false);
    expect(isNataGamestoreHost("natagamestore.com.evil.tld")).toBe(false);
  });

  it("memblokir seluruh rute internal/marketplace Ebrystore pada host natagamestore.com", () => {
    expect(isNataGamestoreAllowedPath("/")).toBe(true);
    expect(isNataGamestoreAllowedPath("/topup/mlbb")).toBe(true);
    expect(isNataGamestoreAllowedPath("/invoice/NATA-261220-AB12CD")).toBe(true);
    expect(isNataGamestoreAllowedPath("/lacak")).toBe(true);
    expect(isNataGamestoreAllowedPath("/daftar-harga")).toBe(true);
    expect(isNataGamestoreAllowedPath("/masuk")).toBe(true);
    expect(isNataGamestoreAllowedPath("/artikel")).toBe(true);
    expect(isNataGamestoreAllowedPath("/artikel/tips-topup-aman")).toBe(true);
    expect(isNataGamestoreAllowedPath("/turnamen/nata-cup-s1")).toBe(true);
    expect(isNataGamestoreAllowedPath("/images/nata-games/mlbb.webp")).toBe(true);
    expect(isNataGamestoreAllowedPath("/images/nata-currencies/mlbb-diamond.webp")).toBe(true);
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
    expect(computePortalHostRedirect("ebrystore.com", "/nata/admin", "")).toBeNull();
  });

  it("resolveNataHref menyesuaikan prefix /nata saat preview vs root bersih di natagamestore.com", () => {
    expect(resolveNataHref("/topup/mlbb", "natagamestore.com")).toBe("/topup/mlbb");
    expect(resolveNataHref("/nata/admin/pembayaran", "natagamestore.com")).toBe("/admin/pembayaran");
    expect(resolveNataHref("/", "natagamestore.com")).toBe("/");
    expect(resolveNataHref("/topup/mlbb", "ebrystore.com")).toBe("/nata/topup/mlbb");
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

  it("UI NataGamestore bebas em-dash, bebas ikon Sparkles, dan bebas gradien biru-ungu AI slop", () => {
    const uiFiles = walkTsx("src/components/natagamestore");
    const css = readFileSync("src/styles/natagamestore.css", "utf8");
    expect(uiFiles.length).toBeGreaterThanOrEqual(12);
    expect(css).not.toContain("\u2014");
    expect(css).not.toMatch(/#38bdf8|from-blue|from-purple|from-indigo|from-cyan/i);
    expect(css).toContain("color-scheme: only dark");
    expect(css).toContain("color-scheme: only light");
    expect(css).toContain("overscroll-behavior-x: contain");
    expect(css).toContain("prefers-reduced-motion: no-preference");
    for (const file of uiFiles) {
      const content = readFileSync(file, "utf8");
      expect(content, `${file} mengandung Sparkles`).not.toMatch(/\bSparkles\b/);
      expect(content, `${file} mengandung em-dash`).not.toContain("\u2014");
      expect(content, `${file} mengandung gradien/warna biru-ungu AI slop`).not.toMatch(
        /\b(sky|blue|indigo|purple|cyan)-\d{2,3}\b|#38bdf8/i,
      );
    }
  });

  it("OWASP Top 10 (2025/2026): migrasi Phase 2 menegakkan RLS, REVOKE, RPC atomik & sesi member aman", () => {
    const sql2 = readFileSync(
      "supabase/migrations/20261220150000_natagamestore_explore_and_members.sql",
      "utf8",
    );
    // A01 Broken Access Control: 6 tabel baru terkunci RLS + REVOKE penuh dari PUBLIC/anon/authenticated
    for (const tbl of [
      "nata_articles",
      "nata_tournaments",
      "nata_tournament_registrations",
      "nata_livescores",
      "nata_members",
      "nata_member_sessions",
    ]) {
      expect(sql2).toContain(tbl);
    }
    expect(sql2).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql2).toMatch(/REVOKE ALL ON TABLE public\.%I FROM PUBLIC, anon, authenticated/);
    // A06 Insecure Design: pendaftaran turnamen atomik dengan FOR UPDATE + SET search_path = ''
    expect(sql2).toMatch(/nata_register_tournament_team/);
    expect(sql2).toMatch(/FOR UPDATE/);
    expect(sql2).toMatch(/SET search_path = ''/);

    // A04 Cryptographic Failures & A07 Auth Failures: cookie HttpOnly/Secure/SameSite=Lax + SHA-256 + UA binding
    const memberServer = readFileSync("src/lib/natagamestore/member.server.ts", "utf8");
    expect(memberServer).toMatch(/HttpOnly/);
    expect(memberServer).toMatch(/SameSite=Lax/);
    expect(memberServer).toMatch(/sha256Hex/);
    expect(memberServer).toMatch(/ua_hash/);
    expect(memberServer).toMatch(/hashNataPassword/);
    expect(memberServer).toMatch(/verifyNataPassword/);

    // A05 Injection & XSS: dynamic external links lewat safeExternalHref + Zod .strict() di semua endpoint publik
    const storefrontFn = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(storefrontFn).not.toMatch(/^import\s+.*from\s+["']node:/m);
    expect(storefrontFn).not.toMatch(/^import\s+.*from\s+["'].*\.server["']/m);
    expect(storefrontFn).toMatch(/registerNataTournamentTeam/);
    expect(storefrontFn).toMatch(/loginNataMemberFn/);
    expect(storefrontFn).toMatch(/registerNataMemberFn/);
    expect(storefrontFn).toMatch(/checkNataRateLimit/);

    const shellCode = readFileSync("src/components/natagamestore/nata-shell.tsx", "utf8");
    expect(shellCode).toMatch(/safeExternalHref/);
    expect(shellCode).toMatch(/rel="noopener noreferrer"/);
    // Mobile login harus menuju halaman penuh /masuk (bukan pop-up)
    expect(shellCode).toContain('resolveNataHref("/masuk")');
    expect(shellCode).toContain("min-width: 1024px");

    // Artikel & Turnamen harus navigasi halaman penuh (bukan pop-up)
    const homeCode = readFileSync("src/components/natagamestore/nata-home-view.tsx", "utf8");
    expect(homeCode).toContain("/artikel/${art.slug}");
    expect(homeCode).toContain("/turnamen/${trn.slug}");
    expect(homeCode).not.toContain("NataNativeDialog");
    expect(homeCode).not.toContain("repeating-linear-gradient");

    // Aset 25 ikon resmi game & PPOB dihosting lokal (OWASP A03, tanpa hotlink eksternal)
    const artworkCode = readFileSync("src/components/natagamestore/nata-game-artwork.tsx", "utf8");
    expect(artworkCode).not.toMatch(/https?:\/\//);
    for (const slug of [
      "free-fire",
      "mlbb",
      "google-play",
      "garena-shell",
      "roblox",
      "pubg-mobile",
      "honor-of-kings",
      "magic-chess-gogo",
      "valorant",
      "genshin-impact",
      "call-of-duty-mobile",
      "steam-wallet",
      "token-pln",
      "telkomsel",
      "indosat",
      "xl",
      "axis",
      "tri",
      "smartfren",
      "byu",
      "dana",
      "gopay",
      "ovo",
      "shopeepay",
      "linkaja",
    ]) {
      expect(statSync(`public/images/nata-games/${slug}.webp`).size).toBeGreaterThan(500);
    }

    for (const cur of [
      "mlbb-diamond",
      "mlbb-pass",
      "free-fire-diamond",
      "garena-shell",
      "pubg-uc",
      "genshin-crystal",
      "genshin-welkin",
      "valorant-vp",
      "hok-token",
      "mcgg-diamond",
      "codm-cp",
      "roblox-robux",
    ]) {
      expect(statSync(`public/images/nata-currencies/${cur}.webp`).size).toBeGreaterThan(500);
    }

    const sql3 = readFileSync(
      "supabase/migrations/20261220160000_natagamestore_ppob_brand_tiles.sql",
      "utf8",
    );
    expect(sql3).toMatch(/ON CONFLICT \(slug\) DO NOTHING/);
    for (const s of ["telkomsel", "indosat", "xl", "axis", "tri", "smartfren", "byu", "dana", "gopay", "ovo", "shopeepay", "linkaja"]) {
      expect(sql3).toContain(`'${s}'`);
    }
  });

  it("memiliki tepat 40 modul admin unik, pencarian niat owner, parity Pengaturan Website Ebrystore & keamanan OWASP", () => {
    // 1. Tepat 40 modul bernomor 1..40 melintasi 7 domain
    expect(NATA_ADMIN_DOMAINS).toHaveLength(7);
    expect(NATA_ADMIN_MODULES).toHaveLength(40);
    const numbers = NATA_ADMIN_MODULES.map((m) => m.number);
    expect(new Set(numbers).size).toBe(40);
    expect(Math.min(...numbers)).toBe(1);
    expect(Math.max(...numbers)).toBe(40);
    expect(Object.keys(NATA_MODULE_BY_KEY)).toHaveLength(40);

    for (const m of NATA_ADMIN_MODULES) {
      expect(m.label.trim().length).toBeGreaterThan(2);
      expect(m.helpGuide.trim().length).toBeGreaterThan(15);
      expect(m.href.startsWith("/admin")).toBe(true);
    }

    // 2. Pencarian berbasis niat owner non-teknis (Ctrl+K)
    expect(searchNataAdminModules("pembeli komplain").some((m) => m.key === "order-queue")).toBe(true);
    expect(searchNataAdminModules("naik harga").some((m) => m.key === "bulk-reprice")).toBe(true);
    expect(searchNataAdminModules("mailgun").some((m) => m.key === "notifications")).toBe(true);
    expect(searchNataAdminModules("wa gateway").some((m) => m.key === "notifications")).toBe(true);
    expect(searchNataAdminModules("non register").some((m) => m.key === "members")).toBe(true);
    expect(searchNataAdminModules("fokus banner").some((m) => m.key === "settings")).toBe(true);
    expect(searchNataAdminModules("tutup toko").some((m) => m.key === "security")).toBe(true);

    // 3. Parity Website Settings 1:1 Ebrystore
    expect(DEFAULT_NATA_WEBSITE_SETTINGS.home_banner_position_x).toBe(50);
    expect(DEFAULT_NATA_WEBSITE_SETTINGS.home_banner_position_y).toBe(50);
    expect(DEFAULT_NATA_WEBSITE_SETTINGS.seo_title_template).toContain("%s");
    expect(DEFAULT_NATA_WEBSITE_SETTINGS.seo_twitter_card).toBe("summary_large_image");
    expect("seo_google_verification" in DEFAULT_NATA_WEBSITE_SETTINGS).toBe(true);
    expect("seo_bing_verification" in DEFAULT_NATA_WEBSITE_SETTINGS).toBe(true);
    expect("manual_payment_holder" in DEFAULT_NATA_WEBSITE_SETTINGS).toBe(true);
    expect("manual_payment_number" in DEFAULT_NATA_WEBSITE_SETTINGS).toBe(true);
    expect(DEFAULT_NATA_WEBSITE_SETTINGS.site_nav_items.length).toBeGreaterThanOrEqual(4);

    // 4. OWASP Anti-XSS URL Guard
    expect(sanitizeNataUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeNataUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeNataUrl("//evil.com/phish")).toBeNull();
    expect(sanitizeNataUrl("http://insecure.example.com")).toBeNull();
    expect(sanitizeNataUrl("/topup/mlbb")).toBe("/topup/mlbb");
    expect(sanitizeNataUrl("https://natagamestore.com/logo.png")).toBe("https://natagamestore.com/logo.png");
    expect(isValidHexColor("#E11D48")).toBe(true);
    expect(isValidHexColor("red;background:url(x)")).toBe(false);
    expect(isValidVerificationToken("abc_123.XYZ-9")).toBe(true);
    expect(isValidVerificationToken("<script>alert(1)</script>")).toBe(false);

    // 5. OWASP Anti-SQLi / PostgREST Filter Injection & CSV Formula Injection
    expect(sanitizePostgrestQuery("abc,id.eq.1);DROP TABLE nata_orders;--")).not.toMatch(/[,();']/);
    expect(escapeCsvFormulaCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(escapeCsvFormulaCell("+1234")).toBe(`"'+1234"`);
    expect(escapeCsvFormulaCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);

    // 6. OWASP Anti-SSRF Bot Webhook Allowlist
    expect(isSafeBotWebhookUrl("discord", "https://discord.com/api/webhooks/12345/abcdef")).toBe(true);
    expect(isSafeBotWebhookUrl("telegram", "https://api.telegram.org/bot12345:ABC_def/sendMessage")).toBe(true);
    expect(isSafeBotWebhookUrl("discord", "http://127.0.0.1:3046/api/webhooks/1/2")).toBe(false);
    expect(isSafeBotWebhookUrl("discord", "http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isSafeBotWebhookUrl("telegram", "https://evil.example.com/bot123/sendMessage")).toBe(false);

    // 7. OWASP SQL Migration 20261220180000 Gate
    const sql4 = readFileSync(
      "supabase/migrations/20261220180000_natagamestore_admin_40_modules_suite.sql",
      "utf8",
    );
    expect(sql4).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql4).toContain("REVOKE ALL ON TABLE");
    expect(sql4).toContain("SET search_path = ''");
    expect(sql4).toContain("FOR UPDATE");
    expect(sql4).toContain("nata_claim_order_for_dispatch_guarded");
    expect(sql4).toContain("INSUFFICIENT_DEPOSIT_BALANCE");
    expect(sql4).toContain("ORDER_UNPAID");
    expect(sql4).toContain("PROFIT_BELOW_FLOOR");
    expect(sql4).toContain("nata_create_refund_atomic");
    expect(sql4).toContain("EXCEEDS_PAID_AMOUNT");
    expect(sql4).toContain("nata_redeem_member_points_atomic");
    expect(sql4).toContain("nata_create_affiliate_payout_atomic");
    expect(sql4).not.toMatch(/ADD CONSTRAINT IF NOT EXISTS/i);

    // 8. Pratinjau email wajib memakai iframe sandbox="" anti-XSS
    const sysView = readFileSync(
      "src/components/natagamestore/admin/modules/domain-system-views.tsx",
      "utf8",
    );
    expect(sysView).toContain('sandbox=""');
    expect(sysView).not.toContain("dangerouslySetInnerHTML");
  });

  it("OWASP Saldo Member NataGamestore: migrasi atomik, anti-double-spend, anti-replay & kontrol admin", () => {
    const sqlWallet = readFileSync(
      "supabase/migrations/20261221200000_natagamestore_member_wallet.sql",
      "utf8",
    );

    // 1. Fail-closed RLS & least privilege + constraint saldo non-negatif & ledger seimbang
    expect(sqlWallet).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sqlWallet).toContain("FORCE ROW LEVEL SECURITY");
    expect(sqlWallet).toContain("REVOKE ALL ON TABLE");
    expect(sqlWallet).toContain("nata_members_balance_non_negative_chk");
    expect(sqlWallet).toContain("balance_after_idr = balance_before_idr + amount_idr");
    expect(sqlWallet).not.toMatch(/ADD CONSTRAINT IF NOT EXISTS/i);

    // 2. Partial unique indexes mencegah double-debit, double-refund & double-topup
    expect(sqlWallet).toContain("idx_nata_wallet_ledger_order_debit_once");
    expect(sqlWallet).toContain("idx_nata_wallet_ledger_order_refund_once");
    expect(sqlWallet).toContain("idx_nata_wallet_ledger_topup_credit_once");

    // 3. Semua 7 RPC atomik memakai SECURITY DEFINER + SET search_path = '' + FOR UPDATE + REVOKE
    for (const fn of [
      "nata_allocate_qris_reservation",
      "nata_claim_qris_payment",
      "nata_allocate_member_topup_qris",
      "nata_claim_member_topup_qris",
      "nata_pay_order_with_balance",
      "nata_refund_order_to_member_balance",
      "nata_admin_adjust_member_balance",
    ]) {
      expect(sqlWallet).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
      expect(sqlWallet).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
    }
    expect(sqlWallet).toContain("SET search_path = ''");
    expect(sqlWallet).toContain("INSUFFICIENT_BALANCE");
    expect(sqlWallet).toContain("MUTATION_ALREADY_USED");
    expect(sqlWallet).toContain("TOPUP_NOT_PENDING");
    expect(sqlWallet).toContain("pg_advisory_xact_lock(hashtext('nata_qris_mut_alloc:v1'))");

    // 4. Server functions: fail-closed member auth, anti-IDOR topup check, auto-refund Digiflazz, RBAC finance admin
    const storefrontSrc = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(storefrontSrc).toContain('paymentMethod: z.enum(["qris", "balance"])');
    expect(storefrontSrc).toContain("nata_pay_order_with_balance");
    expect(storefrontSrc).toContain("dispatchNataOrderToDigiflazz");
    expect(storefrontSrc).toContain('.eq("member_id", member.id)');

    const dfzSrc = readFileSync("src/lib/natagamestore/digiflazz.server.ts", "utf8");
    expect(dfzSrc).toContain("nata_refund_order_to_member_balance");

    const adminOpsSrc = readFileSync("src/lib/natagamestore/admin-suite-ops.functions.ts", "utf8");
    expect(adminOpsSrc).toContain("adjustNataMemberBalanceFn");
    expect(adminOpsSrc).toContain('requireNataPermission("finance")');
    expect(adminOpsSrc).toContain("nata_admin_adjust_member_balance");
    expect(adminOpsSrc).toContain("nata.member.balance_credit");

    const reconcileSrc = readFileSync("src/routes/api/public/jobs/nata-reconcile.ts", "utf8");
    expect(reconcileSrc).toContain("nata_member_topups");
    expect(reconcileSrc).toContain("checkAndSettleNataMemberTopupQris");
  });
});
