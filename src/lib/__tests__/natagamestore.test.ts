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
  isPrivateOrReservedIp,
  isSafeBotWebhookUrl,
  isSafeSmtpHost,
  isValidHexColor,
  isValidVerificationToken,
  sanitizeNataUrl,
  sanitizePostgrestQuery,
  searchNataAdminModules,
} from "../natagamestore/admin-modules";
import { hashNataPassword, verifyNataPassword } from "../natagamestore/auth.server";
import {
  combineGameTarget,
  computeCustomSkuSellingPrice,
  computeNataTieredAdminFee,
  computeSellingPrice,
  formatNataFulfillmentStatusLabel,
  formatNataPaymentStatusLabel,
  formatNataSkuAvailabilityLabel,
  formatNataSkuCardTitle,
  formatPlnToken20,
  isDigiflazzSkuOutageSignal,
  isInternalInquiryDigiflazzSku,
  isNataSpotlightSku,
  isValidIndonesianWhatsapp,
  maskWhatsappNumber,
  parseNataCustomProfitStore,
  resolveNataHref,
  sanitizeNataProviderMessage,
} from "../natagamestore/types";
import { matchSkusForGame } from "../natagamestore/digiflazz.server";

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

  it("Hardening Transaksi QRIS, Digiflazz, RBAC & Anti-Slop 40 Modul Admin (2026-12-26)", () => {
    // 1. Bebas crash `.rpc(...).catch(` / `.insert(...).catch(` pada seluruh backend NataGamestore
    const backendFiles = walkTsx("src/lib/natagamestore");
    for (const file of backendFiles) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} memanggil .rpc(...).catch() yang crash pada Supabase PostgrestBuilder`).not.toMatch(
        /\.rpc\([^)]*\)\s*\.catch\(/,
      );
      expect(src, `${file} memanggil .insert(...).catch() yang crash pada Supabase PostgrestBuilder`).not.toMatch(
        /\.insert\([^)]*\)\s*\.catch\(/,
      );
    }

    // 2. Digiflazz check balance memakai RPC nyata `digiflazz_record_deposit` (bukan `digiflazz_record_deposit_snapshot`)
    const dfzSrc = readFileSync("src/lib/natagamestore/digiflazz.server.ts", "utf8");
    expect(dfzSrc).toContain("digiflazz_record_deposit");
    expect(dfzSrc).not.toContain("digiflazz_record_deposit_snapshot");
    expect(dfzSrc).toContain("nata_supplier_logs");
    expect(dfzSrc).toContain("nata_cost_history");
    expect(dfzSrc).toContain("dispatchNataOrderEventNotifications");

    // 3. QRIS sidecar mendeteksi login timeout / code 200020 pada HTTP 400/500 & melakukan uji langsung token
    const qrisSrc = readFileSync("src/lib/natagamestore/qris.server.ts", "utf8");
    expect(qrisSrc).toContain("isShopeepayTokenInvalidPayload");
    expect(qrisSrc).toContain("200020");
    expect(qrisSrc).toContain("login timeout");
    expect(qrisSrc).toContain("forceLive");

    const ebryQrisSrc = readFileSync("src/lib/shopeepay-qris.server.ts", "utf8");
    expect(ebryQrisSrc).toContain("200020");
    expect(ebryQrisSrc).toContain("GATEWAY_TOKEN_INVALID");

    // 4. Storefront menegakkan Non-Multi Guard, Fee Tiers, Quick Top-Up Config & Expiry Blacklist
    const sfSrc = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(sfSrc).toContain("enforceNonMultiGuard");
    expect(sfSrc).toContain("nata_fee_tiers");
    expect(sfSrc).toContain("quick_topup_config");
    expect(sfSrc).toContain("expires_at.is.null");

    // 5. Reconcile memulihkan order `dispatching` macet & mencatat ke `nata_reconcile_runs`
    const recSrc = readFileSync("src/routes/api/public/jobs/nata-reconcile.ts", "utf8");
    expect(recSrc).toContain("dispatching");
    expect(recSrc).toContain("nata_reconcile_runs");

    // 6. Admin actions memiliki guard `needsForceConfirm`, refund saldo member, URL sanitization & RBAC
    const adminFnSrc = readFileSync("src/lib/natagamestore/admin.functions.ts", "utf8");
    expect(adminFnSrc).toContain("needsForceConfirm");
    expect(adminFnSrc).toContain("refund_to_member_balance");
    expect(adminFnSrc).toContain("getNataAdminAlertsSummary");
    expect(adminFnSrc).toContain("sanitizeNataUrl");

    // 7. Penolakan klaim reward mengembalikan poin member & stok item secara aman
    const sysFnSrc = readFileSync("src/lib/natagamestore/admin-suite-system.functions.ts", "utf8");
    expect(sysFnSrc).toContain("pointsRefunded");
    expect(sysFnSrc).toContain('.eq("status", "pending")');
    expect(sysFnSrc).toContain("toggleNataRewardItem");
    expect(sysFnSrc).toContain("deleteNataRewardItem");

    // 8. Template email & WA default bebas em-dash
    const emailSrv = readFileSync("src/lib/natagamestore/email.server.ts", "utf8");
    const waSrv = readFileSync("src/lib/natagamestore/whatsapp.server.ts", "utf8");
    expect(emailSrv).not.toContain("\u2014");
    expect(waSrv).not.toContain("\u2014");

    // 9. Seluruh file UI Admin NataGamestore bebas pola AI slop, bebas window.confirm, bebas dark-only classes
    const adminUiFiles = walkTsx("src/components/natagamestore/admin");
    expect(adminUiFiles.length).toBeGreaterThanOrEqual(14);
    for (const file of adminUiFiles) {
      const content = readFileSync(file, "utf8");
      expect(content, `${file} memakai window.confirm`).not.toContain("window.confirm");
      expect(content, `${file} memakai warna gelap hardcoded bg-[#0d121c] / bg-[#0f1c2e]`).not.toMatch(
        /bg-\[#0[df]/i,
      );
      expect(content, `${file} memakai kelas kontras dark-only text-emerald/rose/amber-200/300/400`).not.toMatch(
        /\btext-(emerald|rose|amber)-(200|300|400)\b/,
      );
      expect(content, `${file} mengandung kata tidak profesional "milik teman" / "Khusus Teman"`).not.toMatch(
        /milik teman|khusus teman|akun teman/i,
      );
      expect(content, `${file} mengandung em-dash`).not.toContain("\u2014");
      expect(content, `${file} mengandung Sparkles atau Zap`).not.toMatch(/\b(Sparkles|Zap)\b/);
    }

    // 10. Perbaikan bug spesifik UI terverifikasi di kode sumber
    const teamSrc = readFileSync("src/components/natagamestore/admin/nata-admin-team.tsx", "utf8");
    expect(teamSrc).toContain("hadAll");
    expect(teamSrc).toContain("reset_password");

    const catSrc = readFileSync("src/components/natagamestore/admin/nata-admin-catalog.tsx", "utf8");
    expect(catSrc).toContain("parseServerOptions");
    expect(catSrc).toContain("serializeServerOptions");

    const finSrc = readFileSync(
      "src/components/natagamestore/admin/modules/domain-finance-supplier-views.tsx",
      "utf8",
    );
    expect(finSrc).toContain("getNataDigiflazzAntiBoncos");
    expect(finSrc).toContain("Daftar Refund");

    const mktSrc = readFileSync(
      "src/components/natagamestore/admin/modules/domain-marketing-community-views.tsx",
      "utf8",
    );
    expect(mktSrc).toContain("Katalog Hadiah Poin");
    expect(mktSrc).toContain("toggleNataRewardItem");

    const sysUiSrc = readFileSync(
      "src/components/natagamestore/admin/modules/domain-system-views.tsx",
      "utf8",
    );
    expect(sysUiSrc).toContain("Peristiwa Pengiriman WhatsApp Otomatis");
    expect(sysUiSrc).toContain('activeNavKey="seo-legal"');
  });

  it("Custom Profit Engine per SKU & Brand + Executive Command Center (2026-12-27)", () => {
    const fromArr = parseNataCustomProfitStore([{ min: 0, max: 10000, pct: 5 }]);
    expect(fromArr.version).toBe(2);
    expect(fromArr.tiers.length).toBe(1);
    expect(Object.keys(fromArr.skuRules)).toHaveLength(0);
    expect(Object.keys(fromArr.brandRules)).toHaveLength(0);

    const parsed = parseNataCustomProfitStore({
      version: 2,
      tiers: [],
      skuRules: {
        ff50: { mode: "fixed", value: 500, roundTo: 100, updatedAt: "2026-12-27T00:00:00Z" },
        ml86: { mode: "percent", value: 9999, roundTo: 500, updatedAt: "2026-12-27T00:00:00Z" },
        bad: { mode: "invalid", value: -10, roundTo: 999 },
      },
      brandRules: {
        "free fire": { mode: "fixed", value: 350, roundTo: 100, updatedAt: "2026-12-27T00:00:00Z" },
      },
    });
    expect(parsed.skuRules.ff50?.mode).toBe("fixed");
    expect(parsed.skuRules.ff50?.value).toBe(500);
    expect(parsed.skuRules.ml86?.value).toBe(500);
    expect(parsed.skuRules.bad).toBeUndefined();
    expect(parsed.brandRules["FREE FIRE"]?.value).toBe(350);

    expect(computeCustomSkuSellingPrice(7413, "default", 0, 100, 7800)).toBe(7800);
    expect(computeCustomSkuSellingPrice(7413, "fixed", 500, 100, 7800)).toBe(8000);
    expect(computeCustomSkuSellingPrice(7413, "fixed", 500, 1, 7800)).toBe(7913);
    expect(computeCustomSkuSellingPrice(10000, "percent", 5, 100, 10400)).toBe(10500);
    expect(computeCustomSkuSellingPrice(7413, "manual", 8250, 100, 7800)).toBe(8250);
    expect(computeCustomSkuSellingPrice(7413, "manual", 100, 1, 7800)).toBe(500);

    const adminFnSrc = readFileSync("src/lib/natagamestore/admin.functions.ts", "utf8");
    expect(adminFnSrc).toContain("batchSaveNataSkuProfitRules");
    expect(adminFnSrc).toContain("saveNataBrandProfitRule");
    expect(adminFnSrc).toContain('requireNataPermission("catalog")');

    const sysCss = readFileSync(
      "src/components/natagamestore/admin/nata-admin-system.css",
      "utf8",
    );
    expect(sysCss).toContain("@layer components");

    const studioSrc = readFileSync(
      "src/components/natagamestore/admin/nata-sku-pricing-studio.tsx",
      "utf8",
    );
    expect(studioSrc).toContain("batchSaveNataSkuProfitRules");
    expect(studioSrc).toContain("saveNataBrandProfitRule");
    expect(studioSrc).not.toContain("\u2014");
  });

  it("Storefront Wave 1-4: Anti-IDOR, Inquiry SKU Filter, 12 Brand PPOB, Fee Tier & Light Mode Hygiene (2026-12-27)", () => {
    // 1. resolveNataHref aman terhadap URL eksternal https dan blokir skema berbahaya
    expect(resolveNataHref("https://instagram.com/natagamestore", "localhost")).toBe(
      "https://instagram.com/natagamestore",
    );
    expect(resolveNataHref("javascript:alert(1)", "localhost")).toBe("/nata");
    expect(resolveNataHref("//evil.example/phish", "natagamestore.com")).toBe("/");

    // 2. SKU inquiry internal Digiflazz wajib tersaring dari etalase publik
    expect(isInternalInquiryDigiflazzSku("Cek Nama Token PLN", "pln-cek")).toBe(true);
    expect(isInternalInquiryDigiflazzSku("Cek Status Voucher Telkomsel", "tsel-chk")).toBe(true);
    expect(isInternalInquiryDigiflazzSku("Token Listrik PLN 20.000", "pln20")).toBe(false);
    expect(isInternalInquiryDigiflazzSku("Telkomsel 10.000", "tsel10")).toBe(false);

    // 3. Sanitasi pesan provider agar detail teknis tidak bocor ke pembeli
    expect(sanitizeNataProviderMessage("TypeError: fetch failed ECONNREFUSED 127.0.0.1")).not.toContain("127.0.0.1");
    expect(sanitizeNataProviderMessage("Nomor tujuan salah")).toBe("Nomor tujuan salah");
    expect(formatNataPaymentStatusLabel("waiting_payment")).toBe("Menunggu Pembayaran");
    expect(formatNataFulfillmentStatusLabel("succeeded")).toBe("Berhasil Terkirim");

    // 4. Perhitungan biaya admin QRIS bertingkat
    const tiers = [
      { min_amount_idr: 1_000, max_amount_idr: 50_000, fee_flat_idr: 500, fee_percent: 0 },
      { min_amount_idr: 50_001, max_amount_idr: 500_000, fee_flat_idr: 0, fee_percent: 1 },
    ];
    expect(computeNataTieredAdminFee(20_000, tiers, 0, 0)).toBe(500);
    expect(computeNataTieredAdminFee(100_000, tiers, 0, 0)).toBe(1_000);
    expect(computeNataTieredAdminFee(600_000, tiers, 300, 0.5)).toBe(3_300);

    // 5. matchSkusForGame untuk 12 brand PPOB spesifik tidak lagi bocor lintas operator/e-wallet
    const sampleSkus = [
      { buyer_sku_code: "tsel10", brand: "TELKOMSEL", category: "Pulsa", availability: "ready" },
      { buyer_sku_code: "isat10", brand: "INDOSAT", category: "Pulsa", availability: "ready" },
      { buyer_sku_code: "dana20", brand: "DANA", category: "E-Money", availability: "ready" },
      { buyer_sku_code: "ovo20", brand: "OVO", category: "E-Money", availability: "ready" },
    ] as any[];

    const telkomselMatches = matchSkusForGame(
      {
        category: "pulsa",
        digiflazz_brands: ["TELKOMSEL"],
        digiflazz_categories: ["Pulsa", "Data"],
      } as any,
      sampleSkus,
    );
    expect(telkomselMatches.map((s) => s.buyer_sku_code)).toEqual(["tsel10"]);

    const danaMatches = matchSkusForGame(
      {
        category: "ewallet",
        digiflazz_brands: ["DANA"],
        digiflazz_categories: ["E-Money"],
      } as any,
      sampleSkus,
    );
    expect(danaMatches.map((s) => s.buyer_sku_code)).toEqual(["dana20"]);

    // 6. Anti-IDOR pada member state & invoice: wajib berbasis member_id, bukan guest_whatsapp
    const storefrontSrc = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(storefrontSrc).toContain('.eq("member_id", member.id)');
    expect(storefrontSrc).toContain("rollbackClaimedPromo");
    expect(storefrontSrc).toContain("listNataMemberRewardsFn");
    expect(storefrontSrc).toContain("redeemNataMemberRewardFn");

    // 7. Cron anti-starvation pada nata-reconcile
    const reconcileSrc = readFileSync("src/routes/api/public/jobs/nata-reconcile.ts", "utf8");
    expect(reconcileSrc).toContain("Anti-starvation");
    expect(reconcileSrc).toContain("updated_at: new Date().toISOString()");

    // 8. Light Mode & Mobile Checkout Hygiene: tidak ada text-white / bg-[#0b0c0e] / bg-[#0d1624] hardcoded di halaman publik
    for (const file of [
      "src/components/natagamestore/nata-articles-index-view.tsx",
      "src/components/natagamestore/nata-article-detail-view.tsx",
      "src/components/natagamestore/nata-tournament-detail-view.tsx",
      "src/components/natagamestore/nata-member-modal.tsx",
      "src/components/natagamestore/nata-invoice-view.tsx",
      "src/components/natagamestore/nata-track-view.tsx",
      "src/components/natagamestore/nata-pricelist-view.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} masih mengandung bg-[#0b0c0e]`).not.toContain("bg-[#0b0c0e]");
      expect(src, `${file} masih mengandung bg-[#0d1624]`).not.toContain("bg-[#0d1624]");
      expect(src, `${file} masih mengandung text-[#D4D6DC]`).not.toContain("text-[#D4D6DC]");
    }
    const topupSrc = readFileSync("src/components/natagamestore/nata-topup-view.tsx", "utf8");
    expect(topupSrc).toContain("hideMobileBottomNav");
    expect(topupSrc).toContain("computeNataTieredAdminFee");
  });

  it("Security Hardening + Top-Up Algorithm Suite: Anti-IDOR Idempotency, Spray/CSRF/SMTP SSRF, 85d Guard, Webhook NATA- & CAS Points (2026-12-27)", () => {
    // 1. Anti-SSRF Custom SMTP Host & DNS IP Guard
    expect(isSafeSmtpHost("smtp.mailgun.org")).toBe(true);
    expect(isSafeSmtpHost("smtp.sumopod.com")).toBe(true);
    expect(isSafeSmtpHost("smtp.gmail.com")).toBe(true);
    expect(isSafeSmtpHost("127.0.0.1")).toBe(false);
    expect(isSafeSmtpHost("localhost")).toBe(false);
    expect(isSafeSmtpHost("169.254.169.254")).toBe(false);
    expect(isSafeSmtpHost("10.0.0.5")).toBe(false);
    expect(isSafeSmtpHost("192.168.1.10")).toBe(false);
    expect(isSafeSmtpHost("metadata.google.internal")).toBe(false);
    expect(isSafeSmtpHost("redis.local")).toBe(false);
    expect(isSafeSmtpHost("::1")).toBe(false);
    expect(isSafeSmtpHost("https://smtp.gmail.com")).toBe(false);

    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("172.16.5.2")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("100.64.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("fc00::1")).toBe(true);
    expect(isPrivateOrReservedIp("fe80::1")).toBe(true);
    expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
    expect(isPrivateOrReservedIp("34.117.59.81")).toBe(false);

    // 2. Anti-IDOR idempotency replay, anti-DoS pool QRIS, dual rate limit, constant-time scrypt & reward join
    const storefrontSrc = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(storefrontSrc).toContain("String(existingIdem.target_combined) === target.combined");
    expect(storefrontSrc).toContain("String(existingIdem.guest_whatsapp) === cleanWa");
    expect(storefrontSrc).toContain("member.login.ip");
    expect(storefrontSrc).toContain("DUMMY_NATA_SCRYPT_HASH");
    expect(storefrontSrc).toContain("NATA_ENFORCE_TURNSTILE");
    expect(storefrontSrc).toContain("nata_reward_items(title)");
    expect(storefrontSrc).toContain("member.register.day");

    // 3. Admin login anti-spray + constant-time scrypt
    const adminFnSrc = readFileSync("src/lib/natagamestore/admin.functions.ts", "utf8");
    expect(adminFnSrc).toContain("admin.login.ip");
    expect(adminFnSrc).toContain("DUMMY_NATA_SCRYPT_HASH");

    // 4. Anti-CSRF Origin & Sec-Fetch-Site pada mutasi /_serverFn/*
    const serverSrc = readFileSync("src/server.ts", "utf8");
    expect(serverSrc).toContain("isCrossSiteMutationToServerFn");
    expect(serverSrc).toContain("CSRF_ORIGIN_MISMATCH");

    // 5. Anti-SSRF SMTP DNS resolution guard di runtime email
    const emailSrc = readFileSync("src/lib/natagamestore/email.server.ts", "utf8");
    expect(emailSrc).toContain("isSafeSmtpHost(host)");
    expect(emailSrc).toContain("isPrivateOrReservedIp");

    // 6. Algoritma top-up Digiflazz: hard-guard <85 hari, 60s cooldown, anti-boncos, CAS poin, webhook NATA-
    const dfzSrc = readFileSync("src/lib/natagamestore/digiflazz.server.ts", "utf8");
    expect(dfzSrc).toContain("checkPrepaidStatus");
    expect(dfzSrc).toContain("age_85d_guard");
    expect(dfzSrc).toContain("60_000");
    expect(dfzSrc).toContain("depositCriticalFloorIdr");
    expect(dfzSrc).toContain("minProfitIdr");
    expect(dfzSrc).toContain("applyNataDigiflazzWebhookUpdate");
    expect(dfzSrc).toContain("poin_awarded:");

    const dfzRuntimeSrc = readFileSync("src/lib/digiflazz-runtime.server.ts", "utf8");
    expect(dfzRuntimeSrc).toContain('tx.ref_id.startsWith("NATA-")');
    expect(dfzRuntimeSrc).toContain("applyNataDigiflazzWebhookUpdate");

    const reconcileSrc = readFileSync("src/routes/api/public/jobs/nata-reconcile.ts", "utf8");
    expect(reconcileSrc).toContain("lateRecovered");
    expect(reconcileSrc).toContain("lateExpiredRows");
  });

  it("Top-Up Checkout Anti-Slop & UX Helpers: formatNataSkuCardTitle, isNataSpotlightSku & Modern Web Guidance", () => {
    expect(
      formatNataSkuCardTitle("MOBILE LEGENDS 85 Diamond", "Mobile Legends: Bang Bang", "mlbb", "MOBILE LEGENDS"),
    ).toBe("85 Diamond");
    expect(
      formatNataSkuCardTitle("Free Fire 70 Diamond", "Free Fire", "free-fire", "FREE FIRE"),
    ).toBe("70 Diamond");
    expect(
      formatNataSkuCardTitle("PLN 20.000", "Token Listrik PLN", "token-pln", "PLN", "Token Listrik"),
    ).toBe("Token 20.000");
    expect(
      formatNataSkuCardTitle("Telkomsel Data Internet Sakti 4 GB 30 Hari", "Telkomsel", "telkomsel", "TELKOMSEL", "Paket Internet"),
    ).toBe("Data Internet Sakti 4 GB 30 Hari");
    expect(
      formatNataSkuCardTitle("Telkomsel 10.000", "Telkomsel", "telkomsel", "TELKOMSEL", "Pulsa Reguler"),
    ).toBe("Pulsa 10.000");
    expect(
      formatNataSkuCardTitle("MOBILE LEGENDS WEEKLY DIAMOND PASS", "Mobile Legends: Bang Bang", "mlbb"),
    ).toBe("Weekly Diamond Pass");

    expect(
      isNataSpotlightSku({ availability: "ready", flash_sale: null, display_name: "MOBILE LEGENDS Weekly Diamond Pass" }),
    ).toBe(true);
    expect(
      isNataSpotlightSku({ availability: "unavailable", flash_sale: null, display_name: "MOBILE LEGENDS Weekly Diamond Pass" }),
    ).toBe(false);
    expect(
      isNataSpotlightSku({ availability: "ready", flash_sale: null, display_name: "MOBILE LEGENDS 85 Diamond" }),
    ).toBe(false);

    const topupSrc = readFileSync("src/components/natagamestore/nata-topup-view.tsx", "utf8");
    expect(topupSrc).toContain("nata-sku-grid-container");
    expect(topupSrc).toContain("nata-disclosure");
    expect(topupSrc).toContain('aria-invalid={uidInvalid ? "true" : "false"}');
    expect(topupSrc).toContain('aria-live="polite"');
    expect(topupSrc).not.toContain("\u2014");

    const css = readFileSync("src/styles/natagamestore.css", "utf8");
    expect(css).toContain("container: sku-grid / inline-size");
    expect(css).toContain("scroll-padding-bottom");
    expect(css).toContain(".nata-disclosure > summary::before");
    expect(css).toContain(".nata-store-tile");
    expect(css).toContain(".nata-elevated-panel");

    // Home Anti-Slop: bebas marquee duplikat, bebas eyebrow badge palsu di atas H1, bersih nama SKU di Top Up Kilat
    const homeSrc = readFileSync("src/components/natagamestore/nata-home-view.tsx", "utf8");
    expect(homeSrc).toContain("formatNataSkuCardTitle");
    expect(homeSrc).toContain("nata-store-tile");
    expect(homeSrc).toContain("nata-elevated-panel");
    expect(homeSrc).not.toContain("nata-marquee-track");
    expect(homeSrc).not.toContain("MEMBER_TEASER_SLIDES");
    expect(homeSrc).not.toContain("INSTAN 24 JAM");
  });

  it("Auto-Quarantine Produk Gangguan Digiflazz (RC 43/55/60/66) & Label Keterangan Jelas", () => {
    // Sinyal gangguan / nonaktif / cut-off / stok habis harus memicu auto-quarantine
    expect(isDigiflazzSkuOutageSignal("43", "Produk sedang Gangguan (Non Aktif)")).toBe(true);
    expect(isDigiflazzSkuOutageSignal("55", "Produk Sedang Gangguan")).toBe(true);
    expect(isDigiflazzSkuOutageSignal("60", "Transaksi di luar jam operasional")).toBe(true);
    expect(isDigiflazzSkuOutageSignal("66", "Cut off seller")).toBe(true);
    expect(isDigiflazzSkuOutageSignal("02", "Produk sedang gangguan sementara")).toBe(true);

    // Sukses, Pending, salah ID pembeli (RC 14/50), dan multi-guard (RC 63) TIDAK boleh mengkarantina SKU
    expect(isDigiflazzSkuOutageSignal("00", "Transaksi Sukses")).toBe(false);
    expect(isDigiflazzSkuOutageSignal("03", "Transaksi Pending")).toBe(false);
    expect(isDigiflazzSkuOutageSignal("14", "Nomor tujuan salah")).toBe(false);
    expect(isDigiflazzSkuOutageSignal("63", "Tidak support transaksi multi")).toBe(false);

    // Label ketersediaan yang eksplisit bagi pembeli
    expect(
      formatNataSkuAvailabilityLabel({ availability: "ready", start_cut_off: "", end_cut_off: "" }),
    ).toBeNull();
    expect(
      formatNataSkuAvailabilityLabel({ availability: "outage", start_cut_off: "", end_cut_off: "" }),
    ).toBe("Gangguan");
    expect(
      formatNataSkuAvailabilityLabel({ availability: "unavailable", start_cut_off: "", end_cut_off: "" }),
    ).toBe("Gangguan / Kosong");
    expect(
      formatNataSkuAvailabilityLabel({ availability: "cutoff", start_cut_off: "23:40", end_cut_off: "0:15" }),
    ).toBe("Cut-off 23:40-0:15 WIB");

    // Kontrak integrasi server & storefront
    const dfzSrc = readFileSync("src/lib/natagamestore/digiflazz.server.ts", "utf8");
    expect(dfzSrc).toContain("isDigiflazzSkuOutageSignal");
    expect(dfzSrc).toContain('availability = "outage"');
    const rtSrc = readFileSync("src/lib/digiflazz-runtime.server.ts", "utf8");
    expect(rtSrc).toContain('clearServerCache("nata-dfz")');
    const sfSrc = readFileSync("src/lib/natagamestore/storefront.functions.ts", "utf8");
    expect(sfSrc).toContain('sku.availability === "outage"');
    const topupSrc = readFileSync("src/components/natagamestore/nata-topup-view.tsx", "utf8");
    expect(topupSrc).toContain("Sedang Gangguan / Tidak Tersedia");
    expect(topupSrc).toContain("initialBlockedSkuNotice");
  });

  it("Katalog Mandiri Admin NataGamestore (Terpisah dari Kurasi Admin Ebrystore + E-Money + Toggle 1-Klik)", () => {
    const dfzSrc = readFileSync("src/lib/natagamestore/digiflazz.server.ts", "utf8");
    expect(dfzSrc).toContain("export async function mirrorDigiflazzItemsToNataCatalogCache");
    expect(dfzSrc).toContain("nata_dedicated_catalog_cache");
    expect(dfzSrc).toContain("const costKnown = row.cost_idr > 0;");

    const rtSrc = readFileSync("src/lib/digiflazz-runtime.server.ts", "utf8");
    expect(rtSrc).toContain("mirrorDigiflazzItemsToNataCatalogCache");

    const studioSrc = readFileSync(
      "src/components/natagamestore/admin/nata-sku-pricing-studio.tsx",
      "utf8",
    );
    expect(studioSrc).toContain("selectedCategory");
    expect(studioSrc).toContain("handleQuickToggleActive");
    expect(studioSrc).toContain("Tayangkan");
    expect(studioSrc).toContain("Sembunyikan");
    expect(studioSrc).not.toContain("\u2014");
  });

  it("Redesain Invoice & QRIS Transisi Splash Loading -> Centang Lunas -> Chime (Anti-Slop & Modern Web Guidance)", () => {
    const invoiceSrc = readFileSync(
      "src/components/natagamestore/nata-invoice-view.tsx",
      "utf8",
    );
    const css = readFileSync("src/styles/natagamestore.css", "utf8");

    // 1. State machine transisi QRIS (tanpa false-success: hanya terpicu saat prev === waiting_payment -> paid)
    expect(invoiceSrc).toContain('prevStatus === "waiting_payment" && nextStatus === "paid"');
    expect(invoiceSrc).toContain('qrOverlayStage === "checking"');
    expect(invoiceSrc).toContain('qrOverlayStage === "verifying_splash"');
    expect(invoiceSrc).toContain('qrOverlayStage === "paid_checkmark"');
    expect(invoiceSrc).toContain("AnimatedCheckStamp");
    expect(invoiceSrc).toContain("playNataSuccessChime");
    expect(invoiceSrc).toContain("unlockNataAudio");
    expect(invoiceSrc).toContain("visibilitychange");
    expect(invoiceSrc).toContain("nataPollMs(Date.now() - Date.parse(order.created_at))");
    expect(invoiceSrc).toContain("FULFILLMENT_POLL_INTERVAL_MS = 3_000");

    // 2. Identitas visual produk + 4-step stepper + progressive disclosure
    expect(invoiceSrc).toContain("NataGameAppIcon");
    expect(invoiceSrc).toContain("NataItemCurrencyIcon");
    expect(invoiceSrc).toContain("nata-stepper");
    expect(invoiceSrc).toContain('aria-current={step.state === "active" ? "step" : undefined}');
    expect(invoiceSrc).toContain("nata-disclosure");

    // 3. Modern Web Guidance: semantic <progress>, role="status" di luar tombol + VoiceOver \u00A0 dedup, fallback copy, reduced-motion, forced-colors
    expect(invoiceSrc).toContain("<progress");
    expect(invoiceSrc).toContain('role="status" aria-live="polite"');
    expect(invoiceSrc).toContain("\\u00A0");
    expect(invoiceSrc).toContain("legacyCopyFallback");
    expect(invoiceSrc).not.toContain("\u2014");
    expect(invoiceSrc).not.toMatch(/\bSparkles\b/);

    expect(css).toContain("progress.nata-spinner:indeterminate");
    expect(css).toContain("background-clip: border-area");
    expect(css).toContain("@supports not (background-clip: border-area)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("--_used-spinner-duration: 6s");
    expect(css).toContain(".nata-check-stamp");
    expect(css).toContain(".nata-check-path");
    expect(css).toContain(".nata-qr-overlay-paid");
  });
});
