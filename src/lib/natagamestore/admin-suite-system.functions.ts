/**
 * Server Functions Suite — Bagian 2 (Pengaturan Website 1:1 Ebrystore,
 * Domain 5 Marketing/Top Up Kilat/Afiliasi/Pop-Up, Domain 6 Reward/Turnamen/Livescore,
 * Domain 7 Notifikasi SMTP/Mailgun + WhatsApp OpenWA + Bot Alert + RBAC + Keamanan/Sesi).
 *
 * Seluruh modul `.server` diimpor dinamis di dalam `handler()`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  DEFAULT_NATA_WEBSITE_SETTINGS,
  NATA_PROTECTED_NAV_URLS,
  isSafeBotWebhookUrl,
  isValidHexColor,
  isValidVerificationToken,
  maskSensitiveValue,
  sanitizeNataUrl,
  type NataWebsiteSettingsConfig,
} from "./admin-modules";

function isMissingRelationError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? "");
  return msg.includes("does not exist") || msg.includes("Could not find the table") || msg.includes("schema cache");
}

/* -------------------------------------------------------------------------- */
/* 1. PENGATURAN WEBSITE LENGKAP 1:1 EBRYSTORE (MODUL #13, #19, #37, #38)     */
/* -------------------------------------------------------------------------- */

export const getNataWebsiteSettingsFull = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("settings");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Sesi admin diperlukan.",
    };
  }
  const sb = supabaseAdmin as any;
  const { data: row } = await sb.from("nata_brand_settings").select("*").eq("singleton", true).maybeSingle();

  const stored = (row?.website_config_json && typeof row.website_config_json === "object"
    ? row.website_config_json
    : {}) as Partial<NataWebsiteSettingsConfig>;

  const merged: NataWebsiteSettingsConfig = {
    ...DEFAULT_NATA_WEBSITE_SETTINGS,
    ...stored,
    // Selaraskan kolom inti dari tabel `nata_brand_settings`
    store_name: String(row?.brand_name || stored.store_name || DEFAULT_NATA_WEBSITE_SETTINGS.store_name),
    site_tagline: String(row?.tagline || stored.site_tagline || DEFAULT_NATA_WEBSITE_SETTINGS.site_tagline),
    domain: String(row?.domain || stored.domain || DEFAULT_NATA_WEBSITE_SETTINGS.domain),
    site_logo_url: String(row?.logo_url ?? stored.site_logo_url ?? ""),
    site_logo_dark_url: String(row?.logo_dark_url ?? stored.site_logo_dark_url ?? ""),
    site_favicon_url: String(row?.favicon_url || stored.site_favicon_url || "/favicon.ico"),
    site_accent_color: String(row?.accent_color || stored.site_accent_color || "#E11D48"),
    site_whatsapp: String(row?.whatsapp_cs ?? stored.site_whatsapp ?? ""),
    site_support_email: String(row?.support_email ?? stored.site_support_email ?? ""),
    site_operating_hours: String(row?.operational_hours || stored.site_operating_hours || DEFAULT_NATA_WEBSITE_SETTINGS.site_operating_hours),
    instagram_url: String(row?.instagram_url ?? stored.instagram_url ?? ""),
    tiktok_url: String(row?.tiktok_url ?? stored.tiktok_url ?? ""),
    discord_url: String(row?.discord_url ?? stored.discord_url ?? ""),
    seo_default_title: String(row?.seo_title || stored.seo_default_title || DEFAULT_NATA_WEBSITE_SETTINGS.seo_default_title),
    seo_default_description: String(row?.seo_description || stored.seo_default_description || DEFAULT_NATA_WEBSITE_SETTINGS.seo_default_description),
    seo_keywords: String(row?.seo_keywords || stored.seo_keywords || DEFAULT_NATA_WEBSITE_SETTINGS.seo_keywords),
    seo_og_image: String(row?.seo_og_image_url ?? stored.seo_og_image ?? ""),
    terms_markdown: String(row?.terms_markdown || stored.terms_markdown || DEFAULT_NATA_WEBSITE_SETTINGS.terms_markdown),
    privacy_markdown: String(row?.privacy_markdown || stored.privacy_markdown || DEFAULT_NATA_WEBSITE_SETTINGS.privacy_markdown),
    maintenance_active: Boolean(row?.maintenance_mode ?? stored.maintenance_active ?? false),
    maintenance_message: String(row?.maintenance_message || stored.maintenance_message || DEFAULT_NATA_WEBSITE_SETTINGS.maintenance_message),
    storefront_show_ppob: Boolean(row?.show_ppob_categories ?? stored.storefront_show_ppob ?? true),
    announcement_active: Boolean(row?.announcement_active ?? stored.announcement_active ?? true),
    announcement_text: String(row?.announcement_text || stored.announcement_text || DEFAULT_NATA_WEBSITE_SETTINGS.announcement_text),
  };

  return { ok: true as const, settings: merged };
});

export const saveNataWebsiteSettingsSection = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        section: z.enum([
          "umum",
          "branding",
          "kontak",
          "navigasi",
          "seo",
          "storefront",
          "transaksi",
          "fitur",
          "maintenance",
          "legal",
        ]),
        patch: z.record(z.string(), z.unknown()),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, { clearNataBrandCache }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./brand.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;

    const { data: row } = await sb.from("nata_brand_settings").select("*").eq("singleton", true).maybeSingle();
    const current = {
      ...DEFAULT_NATA_WEBSITE_SETTINGS,
      ...((row?.website_config_json && typeof row.website_config_json === "object"
        ? row.website_config_json
        : {}) as Partial<NataWebsiteSettingsConfig>),
    };

    const p = data.patch;
    const next: NataWebsiteSettingsConfig = { ...current };
    const safeUrlOrErr = (val: unknown, label: string): string => {
      const cleaned = sanitizeNataUrl(String(val ?? ""), true);
      if (cleaned === null) throw new Error(`URL ${label} tidak aman (hanya izinkan /path atau https://).`);
      return cleaned;
    };

    try {
      if (data.section === "umum") {
        next.store_name = String(p.store_name ?? next.store_name).trim().slice(0, 60) || "NataGamestore";
        next.site_business_name = String(p.site_business_name ?? next.site_business_name).trim().slice(0, 80);
        next.site_tagline = String(p.site_tagline ?? next.site_tagline).trim().slice(0, 120);
        next.site_description = String(p.site_description ?? next.site_description).trim().slice(0, 320);
        next.domain = String(p.domain ?? next.domain).trim().toLowerCase().slice(0, 120) || "natagamestore.com";
        next.site_language = p.site_language === "en" ? "en" : "id";
        next.site_timezone = (["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"].includes(String(p.site_timezone))
          ? p.site_timezone
          : "Asia/Jakarta") as any;
        next.site_date_format = (["dd MMM yyyy", "dd/MM/yyyy", "yyyy-MM-dd"].includes(String(p.site_date_format))
          ? p.site_date_format
          : "dd MMM yyyy") as any;
        next.site_time_format = p.site_time_format === "hh:mm a" ? "hh:mm a" : "HH:mm";
        next.site_status = p.site_status === "soft_launch" ? "soft_launch" : "live";
        next.site_primary_email = String(p.site_primary_email ?? next.site_primary_email).trim().slice(0, 120);
        next.announcement_active = Boolean(p.announcement_active ?? next.announcement_active);
        next.announcement_text = String(p.announcement_text ?? next.announcement_text).trim().slice(0, 220);
      } else if (data.section === "branding") {
        next.site_logo_url = safeUrlOrErr(p.site_logo_url, "Logo Utama");
        next.site_logo_dark_url = safeUrlOrErr(p.site_logo_dark_url, "Logo Dark");
        next.site_favicon_url = safeUrlOrErr(p.site_favicon_url, "Favicon") || "/favicon.ico";
        next.site_square_logo_url = safeUrlOrErr(p.site_square_logo_url, "Logo Kotak");
        next.site_brand_short = String(p.site_brand_short ?? next.site_brand_short).trim().slice(0, 20) || "Nata";

        for (const [key, label] of [
          ["site_accent_color", "Warna Aksen"],
          ["site_website_color", "Warna Website"],
          ["site_background_color", "Warna Background"],
        ] as const) {
          const hex = String(p[key] ?? next[key]).trim();
          if (!isValidHexColor(hex)) throw new Error(`${label} harus berformat hex #RRGGBB.`);
          (next as any)[key] = hex;
        }

        next.home_banner_image_url = safeUrlOrErr(p.home_banner_image_url, "Banner Home Desktop");
        next.home_banner_mobile_image_url = safeUrlOrErr(p.home_banner_mobile_image_url, "Banner Home Mobile");
        next.home_banner_alt = String(p.home_banner_alt ?? next.home_banner_alt).trim().slice(0, 200);

        const posX = Math.round(Number(p.home_banner_position_x ?? next.home_banner_position_x));
        const posY = Math.round(Number(p.home_banner_position_y ?? next.home_banner_position_y));
        if (!Number.isFinite(posX) || posX < 0 || posX > 100) throw new Error("Fokus horizontal banner harus 0–100%.");
        if (!Number.isFinite(posY) || posY < 0 || posY > 100) throw new Error("Fokus vertikal banner harus 0–100%.");
        next.home_banner_position_x = posX;
        next.home_banner_position_y = posY;

        if (Array.isArray(p.home_banner_slides)) {
          next.home_banner_slides = p.home_banner_slides.slice(0, 5).map((s: any, idx: number) => ({
            imageUrl: safeUrlOrErr(s?.imageUrl, `Banner Tambahan #${idx + 1}`),
            mobileUrl: safeUrlOrErr(s?.mobileUrl, `Banner Tambahan Mobile #${idx + 1}`),
            alt: String(s?.alt ?? "").trim().slice(0, 200),
            targetUrl: safeUrlOrErr(s?.targetUrl, `Tautan Banner Tambahan #${idx + 1}`),
          }));
        }
      } else if (data.section === "kontak") {
        next.site_support_email = String(p.site_support_email ?? next.site_support_email).trim().slice(0, 120);
        next.site_whatsapp = String(p.site_whatsapp ?? next.site_whatsapp).trim().slice(0, 24);
        next.site_phone = String(p.site_phone ?? next.site_phone).trim().slice(0, 24);
        next.site_address = String(p.site_address ?? next.site_address).trim().slice(0, 240);
        next.site_operating_hours = String(p.site_operating_hours ?? next.site_operating_hours).trim().slice(0, 120);
        next.site_help_cta_label = String(p.site_help_cta_label ?? next.site_help_cta_label).trim().slice(0, 40) || "Hubungi kami";
        next.site_help_url = safeUrlOrErr(p.site_help_url, "URL Bantuan") || "/lacak";
        next.instagram_url = safeUrlOrErr(p.instagram_url, "Instagram");
        next.tiktok_url = safeUrlOrErr(p.tiktok_url, "TikTok");
        next.discord_url = safeUrlOrErr(p.discord_url, "Discord");
        next.manual_payment_holder = String(p.manual_payment_holder ?? next.manual_payment_holder).trim().slice(0, 80);
        next.manual_payment_number = String(p.manual_payment_number ?? next.manual_payment_number).trim().slice(0, 40);
      } else if (data.section === "navigasi") {
        if (!Array.isArray(p.site_nav_items)) throw new Error("Daftar navigasi tidak valid.");
        const cleaned = p.site_nav_items.slice(0, 40).map((item: any, i: number) => {
          const url = safeUrlOrErr(item?.url, `Navigasi #${i + 1}`);
          if (!url) throw new Error(`URL navigasi #${i + 1} wajib diisi.`);
          const loc = (["header", "footer_product", "footer_help", "footer_legal"].includes(String(item?.location))
            ? item.location
            : "header") as any;
          const isProtected = (NATA_PROTECTED_NAV_URLS as readonly string[]).includes(url);
          return {
            label: String(item?.label ?? "").trim().slice(0, 40) || "Tautan",
            url,
            location: loc,
            sort_order: Number(item?.sort_order ?? i + 1),
            is_active: isProtected ? true : Boolean(item?.is_active ?? true),
            open_in_new_tab: Boolean(item?.open_in_new_tab ?? false),
          };
        });
        next.site_nav_items = cleaned;
      } else if (data.section === "seo") {
        next.seo_default_title = String(p.seo_default_title ?? next.seo_default_title).trim().slice(0, 80);
        next.seo_title_template = String(p.seo_title_template ?? next.seo_title_template).trim().slice(0, 60) || "%s | NataGamestore";
        next.seo_default_description = String(p.seo_default_description ?? next.seo_default_description).trim().slice(0, 180);
        next.seo_keywords = String(p.seo_keywords ?? next.seo_keywords).trim().slice(0, 400);
        next.seo_canonical_base = safeUrlOrErr(p.seo_canonical_base, "Canonical Base URL") || "https://natagamestore.com";
        next.seo_robots = p.seo_robots === "noindex, nofollow" ? "noindex, nofollow" : "index, follow";
        next.seo_og_title = String(p.seo_og_title ?? next.seo_og_title).trim().slice(0, 80);
        next.seo_og_description = String(p.seo_og_description ?? next.seo_og_description).trim().slice(0, 180);
        next.seo_og_image = safeUrlOrErr(p.seo_og_image, "Open Graph Image");
        next.seo_twitter_card = p.seo_twitter_card === "summary" ? "summary" : "summary_large_image";
        const gVer = String(p.seo_google_verification ?? "").trim();
        const bVer = String(p.seo_bing_verification ?? "").trim();
        if (!isValidVerificationToken(gVer) || !isValidVerificationToken(bVer)) {
          throw new Error("Token verifikasi Google/Bing hanya boleh berisi huruf, angka, titik, garis bawah, atau strip.");
        }
        next.seo_google_verification = gVer;
        next.seo_bing_verification = bVer;
      } else if (data.section === "storefront") {
        next.storefront_show_catalog_public = Boolean(p.storefront_show_catalog_public ?? true);
        next.storefront_show_ppob = Boolean(p.storefront_show_ppob ?? true);
        next.storefront_show_flash_sale = Boolean(p.storefront_show_flash_sale ?? true);
        next.storefront_show_quick_topup = Boolean(p.storefront_show_quick_topup ?? true);
        next.storefront_show_explore = Boolean(p.storefront_show_explore ?? true);
        next.storefront_featured_games = Math.max(4, Math.min(24, Number(p.storefront_featured_games ?? 8)));
        next.storefront_default_sort = (["popular", "newest", "name", "manual"].includes(String(p.storefront_default_sort))
          ? p.storefront_default_sort
          : "popular") as any;
        next.storefront_show_strike_price = Boolean(p.storefront_show_strike_price ?? true);
        next.storefront_show_stock_badge = Boolean(p.storefront_show_stock_badge ?? true);
      } else if (data.section === "transaksi") {
        next.order_expiry_minutes = Math.max(5, Math.min(120, Number(p.order_expiry_minutes ?? 15)));
        next.qris_expiry_minutes = Math.max(5, Math.min(30, Number(p.qris_expiry_minutes ?? 15)));
        next.order_min_amount_idr = Math.max(100, Number(p.order_min_amount_idr ?? 1000));
        next.order_max_umi_amount_idr = Math.max(1000, Number(p.order_max_umi_amount_idr ?? 500_000));
        next.invoice_number_prefix = String(p.invoice_number_prefix ?? "NTG").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "NTG";
        next.auto_cancel_unpaid = Boolean(p.auto_cancel_unpaid ?? true);
        next.auto_retry_digiflazz = Boolean(p.auto_retry_digiflazz ?? true);
        next.refund_window_hours = Math.max(1, Math.min(168, Number(p.refund_window_hours ?? 24)));
        next.manual_payment_active = Boolean(p.manual_payment_active ?? false);
        next.qris_shopeepay_active = Boolean(p.qris_shopeepay_active ?? true);
      } else if (data.section === "fitur") {
        for (const key of [
          "feature_guest_checkout",
          "feature_member_login",
          "feature_rewards_points",
          "feature_referral_affiliate",
          "feature_voucher_promo",
          "feature_flash_sale",
          "feature_explore_articles",
          "feature_tournaments",
          "feature_livescore",
          "feature_ppob_services",
          "feature_wa_receipt",
          "feature_email_receipt",
        ] as const) {
          if (key in p) next[key] = Boolean(p[key]);
        }
      } else if (data.section === "maintenance") {
        next.maintenance_active = Boolean(p.maintenance_active ?? false);
        next.maintenance_title = String(p.maintenance_title ?? next.maintenance_title).trim().slice(0, 100);
        next.maintenance_message = String(p.maintenance_message ?? next.maintenance_message).trim().slice(0, 400);
        next.maintenance_eta = String(p.maintenance_eta ?? next.maintenance_eta).trim().slice(0, 60);
        next.maintenance_allow_admin = true;
        if (Array.isArray(p.maintenance_excluded_routes)) {
          next.maintenance_excluded_routes = p.maintenance_excluded_routes
            .map((r: any) => String(r ?? "").trim())
            .filter((r: string) => r.startsWith("/"))
            .slice(0, 10);
        }
      } else if (data.section === "legal") {
        next.terms_markdown = String(p.terms_markdown ?? next.terms_markdown).trim().slice(0, 12_000);
        next.privacy_markdown = String(p.privacy_markdown ?? next.privacy_markdown).trim().slice(0, 12_000);
      }
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : "Validasi pengaturan gagal." };
    }

    const updateCols: Record<string, unknown> = {
      brand_name: next.store_name,
      tagline: next.site_tagline,
      domain: next.domain,
      logo_url: next.site_logo_url,
      logo_dark_url: next.site_logo_dark_url,
      favicon_url: next.site_favicon_url,
      accent_color: next.site_accent_color,
      whatsapp_cs: next.site_whatsapp,
      support_email: next.site_support_email,
      operational_hours: next.site_operating_hours,
      instagram_url: next.instagram_url,
      tiktok_url: next.tiktok_url,
      discord_url: next.discord_url,
      seo_title: next.seo_default_title,
      seo_description: next.seo_default_description,
      seo_keywords: next.seo_keywords,
      seo_og_image_url: next.seo_og_image,
      terms_markdown: next.terms_markdown,
      privacy_markdown: next.privacy_markdown,
      maintenance_mode: next.maintenance_active,
      maintenance_message: next.maintenance_message,
      show_ppob_categories: next.storefront_show_ppob,
      announcement_active: next.announcement_active,
      announcement_text: next.announcement_text,
      website_config_json: next,
      updated_at: new Date().toISOString(),
    };

    let { error } = await sb.from("nata_brand_settings").update(updateCols).eq("singleton", true);
    if (error && String(error.message || "").includes("website_config_json")) {
      delete updateCols.website_config_json;
      const retry = await sb.from("nata_brand_settings").update(updateCols).eq("singleton", true);
      error = retry.error;
    }
    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan website." };

    clearNataBrandCache();
    await auth.writeNataAuditLog({
      admin,
      action: `nata.website_settings.${data.section}`,
      entityType: "nata_brand_settings",
      afterData: {
        section: data.section,
        manual_payment_number: next.manual_payment_number ? "[REDACTED]" : "",
      },
    });
    return { ok: true as const, message: `Bagian "${data.section}" berhasil disimpan.` };
  });

/* -------------------------------------------------------------------------- */
/* 2. DOMAIN 5 & 6 — TOP UP KILAT, AFILIASI, POPUP, REWARD, TURNAMEN, SCORE   */
/* -------------------------------------------------------------------------- */

export const getNataQuickTopupConfig = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("marketing");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pemasaran diperlukan.",
      selectedSlugs: [] as string[],
      maxNominals: 5,
      games: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [brandRes, gamesRes] = await Promise.all([
    sb.from("nata_brand_settings").select("quick_topup_config").eq("singleton", true).maybeSingle(),
    sb.from("nata_games").select("slug, name, category, is_popular, is_active").eq("is_active", true).order("sort_order", { ascending: true }),
  ]);
  const cfg = brandRes.data?.quick_topup_config ?? {};
  return {
    ok: true as const,
    forbidden: false as const,
    selectedSlugs: Array.isArray(cfg.selectedSlugs) ? cfg.selectedSlugs : ["mlbb", "free-fire", "pubg-mobile", "garena-shell", "roblox"],
    maxNominals: Number(cfg.maxNominals ?? 5),
    games: gamesRes.data ?? [],
  };
});

export const saveNataQuickTopupConfig = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        selectedSlugs: z.array(z.string().trim().min(1).max(60)).min(1).max(6),
        maxNominals: z.number().int().min(3).max(8),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, { clearNataBrandCache }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./brand.server"),
    ]);
    const admin = await auth.requireNataPermission("marketing");
    const { error } = await (supabaseAdmin as any)
      .from("nata_brand_settings")
      .update({ quick_topup_config: data, updated_at: new Date().toISOString() })
      .eq("singleton", true);
    if (error) return { ok: false as const, error: "Jalankan migrasi DB 20261220180000 terlebih dahulu." };
    clearNataBrandCache();
    await auth.writeNataAuditLog({ admin, action: "nata.quick_topup.save", entityType: "nata_brand_settings", afterData: data });
    return { ok: true as const, message: "Konfigurasi widget TOP UP KILAT tersimpan." };
  });

export const listNataAffiliates = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("marketing");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pemasaran diperlukan.",
      migrationPending: false,
      affiliates: [] as any[],
      payouts: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [affRes, payRes] = await Promise.all([
    sb.from("nata_affiliates").select("*").order("created_at", { ascending: false }).limit(100),
    sb.from("nata_affiliate_payouts").select("*").order("created_at", { ascending: false }).limit(50),
  ]);
  return {
    ok: true as const,
    forbidden: false as const,
    migrationPending: Boolean(affRes.error && isMissingRelationError(affRes.error)),
    affiliates: affRes.data ?? [],
    payouts: payRes.data ?? [],
  };
});

export const upsertNataAffiliate = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,24}$/, "Kode referral hanya A-Z, 0-9, -, _ (3–24 karakter)."),
        partnerName: z.string().trim().min(2).max(100),
        whatsapp: z.string().trim().max(24).default(""),
        commissionPercent: z.number().min(0).max(30),
        isActive: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("marketing");
    const { error } = await (supabaseAdmin as any).from("nata_affiliates").upsert(
      {
        code: data.code,
        partner_name: data.partnerName,
        whatsapp: data.whatsapp,
        commission_percent: data.commissionPercent,
        is_active: data.isActive,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "code" },
    );
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menyimpan mitra afiliasi." };
    await auth.writeNataAuditLog({ admin, action: "nata.affiliate.upsert", entityType: "nata_affiliates", afterData: data });
    return { ok: true as const, message: `Kode afiliasi ${data.code} tersimpan.` };
  });

export const createNataAffiliatePayout = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        affiliateId: z.string().uuid(),
        amountIdr: z.number().int().min(1000).max(100_000_000),
        destination: z.string().trim().min(3).max(160),
        note: z.string().trim().max(300).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const { data: rpcRes, error } = await (supabaseAdmin as any).rpc("nata_create_affiliate_payout_atomic", {
      p_affiliate_id: data.affiliateId,
      p_amount_idr: data.amountIdr,
      p_destination: data.destination,
      p_note: data.note,
      p_admin_id: admin.id,
    });
    if (error) return { ok: false as const, error: "Gagal memproses payout komisi." };
    const row = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
    if (!row?.ok) {
      return { ok: false as const, error: "Saldo komisi mitra tidak mencukupi (anti over-payout)." };
    }
    await auth.writeNataAuditLog({ admin, action: "nata.affiliate.payout", entityType: "nata_affiliate_payouts", entityId: String(row.payout_id), afterData: data });
    return { ok: true as const, message: "Payout komisi tercatat aman." };
  });

export const listNataPopups = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("marketing");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin pemasaran diperlukan.",
      migrationPending: false,
      items: [] as any[],
    };
  }
  const { data, error } = await (supabaseAdmin as any).from("nata_popups").select("*").order("created_at", { ascending: false }).limit(50);
  return { ok: true as const, forbidden: false as const, migrationPending: Boolean(error && isMissingRelationError(error)), items: data ?? [] };
});

export const upsertNataPopup = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(2).max(120),
        body: z.string().trim().max(600).default(""),
        badge: z.string().trim().max(40).default("Info"),
        ctaLabel: z.string().trim().max(40).default(""),
        ctaUrl: z.string().trim().max(240).default(""),
        placement: z.enum(["home_bar", "checkout_notice", "promo_popup"]),
        isActive: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("marketing");
    const safeCta = sanitizeNataUrl(data.ctaUrl, true);
    if (safeCta === null) return { ok: false as const, error: "URL CTA tidak valid (anti-XSS)." };
    const { error } = await (supabaseAdmin as any).from("nata_popups").insert({
      title: data.title,
      body: data.body,
      badge: data.badge,
      cta_label: data.ctaLabel,
      cta_url: safeCta,
      placement: data.placement,
      is_active: data.isActive,
    });
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menambah pengumuman." };
    await auth.writeNataAuditLog({ admin, action: "nata.popup.create", entityType: "nata_popups", afterData: { title: data.title } });
    return { ok: true as const, message: "Pengumuman / pop-up promo tersimpan." };
  });

export const deleteNataPopup = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("marketing");
    await (supabaseAdmin as any).from("nata_popups").delete().eq("id", data.id);
    await auth.writeNataAuditLog({ admin, action: "nata.popup.delete", entityType: "nata_popups", entityId: data.id });
    return { ok: true as const };
  });

export const listNataRewardsSuite = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("community");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin komunitas diperlukan.",
      migrationPending: false,
      items: [] as any[],
      redemptions: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [itemsRes, redRes] = await Promise.all([
    sb.from("nata_reward_items").select("*").order("sort_order", { ascending: true }),
    sb.from("nata_reward_redemptions").select("*, nata_members(display_name, whatsapp), nata_reward_items(title)").order("created_at", { ascending: false }).limit(80),
  ]);
  return {
    ok: true as const,
    forbidden: false as const,
    migrationPending: Boolean(itemsRes.error && isMissingRelationError(itemsRes.error)),
    items: itemsRes.data ?? [],
    redemptions: redRes.data ?? [],
  };
});

export const upsertNataRewardItem = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(2).max(120),
        description: z.string().trim().max(400).default(""),
        rewardType: z.enum(["voucher", "diamond", "merchandise"]),
        pointsCost: z.number().int().min(10).max(10_000_000),
        stockRemaining: z.number().int().min(0).nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    const { error } = await (supabaseAdmin as any).from("nata_reward_items").insert({
      title: data.title,
      description: data.description,
      reward_type: data.rewardType,
      points_cost: data.pointsCost,
      stock_remaining: data.stockRemaining,
      is_active: true,
    });
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menyimpan hadiah." };
    await auth.writeNataAuditLog({ admin, action: "nata.reward_item.create", entityType: "nata_reward_items", afterData: data });
    return { ok: true as const, message: "Hadiah tukar poin ditambahkan." };
  });

export const toggleNataRewardItem = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid(), isActive: z.boolean() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    const { error } = await (supabaseAdmin as any)
      .from("nata_reward_items")
      .update({ is_active: data.isActive, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) return { ok: false as const, error: "Gagal mengubah status hadiah." };
    await auth.writeNataAuditLog({ admin, action: "nata.reward_item.toggle", entityType: "nata_reward_items", entityId: data.id, afterData: { isActive: data.isActive } });
    return { ok: true as const, message: data.isActive ? "Hadiah diaktifkan." : "Hadiah dinonaktifkan." };
  });

export const deleteNataRewardItem = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    const { error } = await (supabaseAdmin as any).from("nata_reward_items").delete().eq("id", data.id);
    if (error) {
      return { ok: false as const, error: "Hadiah sudah pernah ditukar member; nonaktifkan saja agar riwayat tetap utuh." };
    }
    await auth.writeNataAuditLog({ admin, action: "nata.reward_item.delete", entityType: "nata_reward_items", entityId: data.id });
    return { ok: true as const, message: "Hadiah dihapus dari katalog." };
  });

export const updateNataRedemptionStatus = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["fulfilled", "rejected"]),
        adminNote: z.string().trim().max(240).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    const sb = supabaseAdmin as any;

    // Transisi atomik dari pending saja agar klik ganda tidak mengembalikan poin 2 kali
    const { data: updated, error: updErr } = await sb
      .from("nata_reward_redemptions")
      .update({
        status: data.status,
        admin_note: data.adminNote,
        processed_by_admin_id: admin.id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("status", "pending")
      .select("id, member_id, reward_item_id, points_spent")
      .maybeSingle();

    if (updErr) {
      return { ok: false as const, error: "Gagal memperbarui status penukaran poin." };
    }
    if (!updated) {
      return { ok: false as const, error: "Penukaran ini sudah diproses sebelumnya atau tidak ditemukan." };
    }

    let pointsRefunded = 0;
    if (data.status === "rejected") {
      const spent = Math.max(0, Number(updated.points_spent ?? 0));
      if (spent > 0 && updated.member_id) {
        const { data: memberRow } = await sb
          .from("nata_members")
          .select("points")
          .eq("id", updated.member_id)
          .maybeSingle();
        if (memberRow) {
          await sb
            .from("nata_members")
            .update({
              points: Math.max(0, Number(memberRow.points ?? 0)) + spent,
              updated_at: new Date().toISOString(),
            })
            .eq("id", updated.member_id);
          pointsRefunded = spent;
        }
      }
      if (updated.reward_item_id) {
        const { data: itemRow } = await sb
          .from("nata_reward_items")
          .select("stock_remaining")
          .eq("id", updated.reward_item_id)
          .maybeSingle();
        if (itemRow && itemRow.stock_remaining !== null) {
          await sb
            .from("nata_reward_items")
            .update({
              stock_remaining: Math.max(0, Number(itemRow.stock_remaining)) + 1,
              updated_at: new Date().toISOString(),
            })
            .eq("id", updated.reward_item_id);
        }
      }
    }

    await auth.writeNataAuditLog({
      admin,
      action: `nata.reward_redemption.${data.status}`,
      entityType: "nata_reward_redemptions",
      entityId: data.id,
      afterData: { status: data.status, pointsRefunded },
    });
    return {
      ok: true as const,
      message:
        data.status === "rejected"
          ? `Penukaran ditolak dan ${pointsRefunded.toLocaleString("id-ID")} poin dikembalikan ke member.`
          : "Penukaran ditandai selesai dikirim.",
    };
  });

export const listNataTournamentRegistrations = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  try {
    await auth.requireNataPermission("community");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Izin komunitas diperlukan.",
      registrations: [] as any[],
      tournaments: [] as any[],
    };
  }
  const sb = supabaseAdmin as any;
  const [regRes, tourRes] = await Promise.all([
    sb
      .from("nata_tournament_registrations")
      .select("*, nata_tournaments(title, game_name)")
      .order("created_at", { ascending: false })
      .limit(150),
    sb
      .from("nata_tournaments")
      .select("id, title, game_name, prize_pool, max_teams, registered_teams, schedule_label, status, is_active")
      .order("sort_order", { ascending: true })
      .limit(40),
  ]);
  return {
    ok: true as const,
    forbidden: false as const,
    registrations: regRes.data ?? [],
    tournaments: tourRes.data ?? [],
  };
});

export const quickUpdateNataLivescore = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        scoreA: z.number().int().min(0).max(99),
        scoreB: z.number().int().min(0).max(99),
        status: z.enum(["upcoming", "live", "finished"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataPermission("community");
    await (supabaseAdmin as any)
      .from("nata_livescores")
      .update({ score_a: data.scoreA, score_b: data.scoreB, status: data.status })
      .eq("id", data.id);
    await auth.writeNataAuditLog({ admin, action: "nata.livescore.quick_update", entityType: "nata_livescores", entityId: data.id, afterData: data });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 3. DOMAIN 7 — NOTIFIKASI (SMTP/MAILGUN, WHATSAPP OPENWA, BOT) (#36)        */
/* -------------------------------------------------------------------------- */

export const getNataNotificationsHub = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth, emailSrv, waSrv, { loadNataBrandSettingsServer }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
    import("./email.server"),
    import("./whatsapp.server"),
    import("./brand.server"),
  ]);
  try {
    await auth.requireNataAdmin("owner");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Hanya Owner yang dapat membuka konfigurasi notifikasi.",
    };
  }
  const sb = supabaseAdmin as any;

  const [emailCfg, emailLogsRes, waStatus, botsRes, brand] = await Promise.all([
    emailSrv.loadNataEmailConfigRow().catch(() => null),
    sb.from("nata_email_logs").select("*").order("created_at", { ascending: false }).limit(25).then((r: any) => r, () => ({ data: [] })),
    waSrv.loadNataWhatsAppStatus().catch(() => ({ health: { ok: false, configured: false, baseUrlLabel: "-", statusText: "Belum aktif" }, config: null, session: null, qrDataUrl: null, logs: [] })),
    sb.from("nata_notification_channels").select("id, channel_type, label, chat_id, events_json, is_active, last_test_status, last_test_at").order("created_at", { ascending: false }).then((r: any) => r, () => ({ data: [] })),
    loadNataBrandSettingsServer(),
  ]);

  return {
    ok: true as const,
    brandName: brand.brand_name,
    accentColor: brand.accent_color,
    smtpPresets: emailSrv.NATA_SMTP_PRESETS,
    defaultEmailTemplates: emailSrv.DEFAULT_NATA_EMAIL_TEMPLATES,
    emailConfig: {
      enabled: Boolean(emailCfg?.enabled),
      providerPreset: String(emailCfg?.provider_preset || "mailgun"),
      smtpHost: String(emailCfg?.smtp_host || ""),
      smtpPort: Number(emailCfg?.smtp_port || 587),
      smtpSecure: Boolean(emailCfg?.smtp_secure),
      smtpUser: String(emailCfg?.smtp_user || ""),
      hasPassword: Boolean(emailCfg?.smtp_password_enc),
      smtpFromEmail: String(emailCfg?.smtp_from_email || ""),
      smtpFromName: String(emailCfg?.smtp_from_name || brand.brand_name),
      smtpReplyTo: String(emailCfg?.smtp_reply_to || ""),
      notifyInappEnabled: emailCfg?.notify_inapp_enabled ?? true,
      notifyEmailEnabled: emailCfg?.notify_email_enabled ?? true,
      notifyOrderCreated: emailCfg?.notify_order_created ?? true,
      notifyPaymentReceived: emailCfg?.notify_payment_received ?? true,
      notifyOrderCompleted: emailCfg?.notify_order_completed ?? true,
      notifyOrderFailed: emailCfg?.notify_order_failed ?? true,
      notifyRefundUpdated: emailCfg?.notify_refund_updated ?? true,
      notifyLowDepositOwner: emailCfg?.notify_low_deposit_owner ?? true,
      ownerAlertEmail: String(emailCfg?.owner_alert_email || ""),
      templates: emailCfg?.templates_json ?? {},
    },
    emailLogs: emailLogsRes.data ?? [],
    whatsapp: waStatus,
    botChannels: botsRes.data ?? [],
  };
});

export const saveNataEmailConfigAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        providerPreset: z.enum(["mailgun", "sumopod_ssl", "sumopod", "gmail", "brevo", "resend", "custom"]),
        smtpHost: z.string().trim().max(160),
        smtpPort: z.number().int().min(1).max(65535),
        smtpSecure: z.boolean(),
        smtpUser: z.string().trim().max(160),
        smtpPassword: z.string().max(256).default(""),
        smtpFromEmail: z.string().trim().max(160),
        smtpFromName: z.string().trim().max(80),
        smtpReplyTo: z.string().trim().max(160).default(""),
        notifyInappEnabled: z.boolean(),
        notifyEmailEnabled: z.boolean(),
        notifyOrderCreated: z.boolean(),
        notifyPaymentReceived: z.boolean(),
        notifyOrderCompleted: z.boolean(),
        notifyOrderFailed: z.boolean(),
        notifyRefundUpdated: z.boolean(),
        notifyLowDepositOwner: z.boolean(),
        ownerAlertEmail: z.string().trim().max(160).default(""),
        templatesJson: z.record(z.string(), z.unknown()).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, emailSrv, { isSafeSmtpHost }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./email.server"),
      import("./admin-modules"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const sb = supabaseAdmin as any;

    if (data.smtpHost.trim() && !isSafeSmtpHost(data.smtpHost)) {
      return {
        ok: false as const,
        error: "Host SMTP ditolak (wajib domain publik valid seperti smtp.mailgun.org; IP lokal/privat dilarang).",
      };
    }

    const patch: Record<string, unknown> = {
      enabled: data.enabled,
      provider_preset: data.providerPreset,
      smtp_host: data.smtpHost,
      smtp_port: data.smtpPort,
      smtp_secure: data.smtpSecure,
      smtp_user: data.smtpUser,
      smtp_from_email: data.smtpFromEmail,
      smtp_from_name: data.smtpFromName || "NataGamestore",
      smtp_reply_to: data.smtpReplyTo,
      notify_inapp_enabled: data.notifyInappEnabled,
      notify_email_enabled: data.notifyEmailEnabled,
      notify_order_created: data.notifyOrderCreated,
      notify_payment_received: data.notifyPaymentReceived,
      notify_order_completed: data.notifyOrderCompleted,
      notify_order_failed: data.notifyOrderFailed,
      notify_refund_updated: data.notifyRefundUpdated,
      notify_low_deposit_owner: data.notifyLowDepositOwner,
      owner_alert_email: data.ownerAlertEmail,
      updated_at: new Date().toISOString(),
    };
    if (data.smtpPassword.trim()) {
      patch.smtp_password_enc = emailSrv.encryptNataSmtpPassword(data.smtpPassword.trim());
    }
    if (data.templatesJson) {
      patch.templates_json = data.templatesJson;
    }

    const { error } = await sb.from("nata_email_config").update(patch).eq("singleton", true);
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Jalankan migrasi DB 20261220180000 terlebih dahulu." : "Gagal menyimpan konfigurasi SMTP." };
    await auth.writeNataAuditLog({
      admin,
      action: "nata.email.config_save",
      entityType: "nata_email_config",
      afterData: { enabled: data.enabled, host: data.smtpHost, port: data.smtpPort, passwordUpdated: Boolean(data.smtpPassword.trim()) },
    });
    return { ok: true as const, message: "Pengaturan SMTP/Mailgun & Notifikasi Email tersimpan terenkripsi." };
  });

export const previewNataEmailAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        templateKey: z.enum(["order_created", "payment_received", "order_completed", "order_failed", "refund_completed", "test_email"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, emailSrv, { loadNataBrandSettingsServer }] = await Promise.all([
      import("./auth.server"),
      import("./email.server"),
      import("./brand.server"),
    ]);
    await auth.requireNataAdmin("owner");
    const [cfg, brand] = await Promise.all([
      emailSrv.loadNataEmailConfigRow().catch(() => null),
      loadNataBrandSettingsServer(),
    ]);
    const rendered = emailSrv.renderNataEmailTemplate({
      templateKey: data.templateKey,
      customTemplates: cfg?.templates_json ?? {},
      brandName: brand.brand_name,
      accentColor: brand.accent_color,
    });
    return { ok: true as const, ...rendered };
  });

export const sendNataTestEmailAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ to: z.string().trim().email().max(160) }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, emailSrv, { loadNataBrandSettingsServer }] = await Promise.all([
      import("./auth.server"),
      import("./email.server"),
      import("./brand.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    if (!(await auth.checkNataRateLimit("admin.email_test", admin.id, 5, 300))) {
      return { ok: false as const, error: "Terlalu banyak tes kirim email. Tunggu 5 menit." };
    }
    const brand = await loadNataBrandSettingsServer();
    const res = await emailSrv.sendNataSmtpEmail({
      to: data.to,
      eventKey: "test_email",
      brandName: brand.brand_name,
      accentColor: brand.accent_color,
    });
    return res.ok
      ? { ok: true as const, message: `Email uji coba berhasil dikirim ke ${data.to}.` }
      : { ok: false as const, error: res.error || "Gagal mengirim email tes." };
  });

export const saveNataWhatsAppConfigAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        sessionName: z.string().trim().regex(/^[a-zA-Z0-9-]{3,50}$/, "Nama sesi hanya huruf, angka, dan tanda hubung."),
        ownerAlertPhone: z.string().trim().max(24).default(""),
        sendOnOrderCreated: z.boolean(),
        sendOnPaymentReceived: z.boolean(),
        sendOnOrderCompleted: z.boolean(),
        sendOnOrderFailed: z.boolean(),
        sendOnRefundCompleted: z.boolean(),
        sendOnLowDepositOwner: z.boolean(),
        templates: z.record(z.string(), z.string().min(5).max(2000)).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const { error } = await (supabaseAdmin as any)
      .from("nata_whatsapp_config")
      .update({
        enabled: data.enabled,
        session_name: data.sessionName,
        owner_alert_phone: data.ownerAlertPhone,
        send_on_order_created: data.sendOnOrderCreated,
        send_on_payment_received: data.sendOnPaymentReceived,
        send_on_order_completed: data.sendOnOrderCompleted,
        send_on_order_failed: data.sendOnOrderFailed,
        send_on_refund_completed: data.sendOnRefundCompleted,
        send_on_low_deposit_owner: data.sendOnLowDepositOwner,
        ...(data.templates ? { templates_json: data.templates } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("singleton", true);
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Jalankan migrasi DB 20261220180000 terlebih dahulu." : "Gagal menyimpan konfigurasi WhatsApp." };
    await auth.writeNataAuditLog({ admin, action: "nata.whatsapp.config_save", entityType: "nata_whatsapp_config", afterData: { enabled: data.enabled, sessionName: data.sessionName } });
    return { ok: true as const, message: "Pengaturan WhatsApp Gateway (OpenWA) tersimpan." };
  });

export const controlNataWhatsAppAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        action: z.enum(["start", "stop", "logout", "pairing_code"]),
        pairingPhone: z.string().trim().max(24).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, waSrv] = await Promise.all([import("./auth.server"), import("./whatsapp.server")]);
    const admin = await auth.requireNataAdmin("owner");
    const res = await waSrv.controlNataOpenWaSession(data);
    await auth.writeNataAuditLog({ admin, action: `nata.whatsapp.${data.action}`, entityType: "nata_whatsapp_config" });
    return res;
  });

export const sendNataTestWhatsAppAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        phone: z.string().trim().min(8).max(24),
        message: z.string().trim().min(3).max(1000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [auth, waSrv] = await Promise.all([import("./auth.server"), import("./whatsapp.server")]);
    const admin = await auth.requireNataAdmin("owner");
    if (!(await auth.checkNataRateLimit("admin.wa_test", admin.id, 5, 300))) {
      return { ok: false as const, error: "Terlalu banyak tes WhatsApp. Tunggu 5 menit." };
    }
    const res = await waSrv.sendNataWhatsAppMessage({
      phone: data.phone,
      message: data.message,
      eventKey: "test_admin",
    });
    return res.ok
      ? { ok: true as const, message: "Pesan WhatsApp uji coba berhasil terkirim." }
      : { ok: false as const, error: res.error || "Gagal mengirim WhatsApp tes." };
  });

export const upsertNataBotChannelAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        channelType: z.enum(["discord", "telegram"]),
        label: z.string().trim().min(2).max(80),
        endpointUrl: z.string().trim().min(12).max(400),
        chatId: z.string().trim().max(60).default(""),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, waSrv] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./whatsapp.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    if (!isSafeBotWebhookUrl(data.channelType, data.endpointUrl)) {
      return {
        ok: false as const,
        error:
          data.channelType === "discord"
            ? "URL wajib HTTPS dari https://discord.com/api/webhooks/... (SSRF guard)."
            : "URL wajib HTTPS dari https://api.telegram.org/bot<TOKEN>/sendMessage (SSRF guard).",
      };
    }
    const enc = waSrv.encryptBotWebhookUrl(data.endpointUrl);
    const { error } = await (supabaseAdmin as any).from("nata_notification_channels").insert({
      channel_type: data.channelType,
      label: data.label,
      endpoint_url_enc: enc,
      chat_id: data.chatId,
      is_active: true,
    });
    if (error) return { ok: false as const, error: isMissingRelationError(error) ? "Migrasi DB belum dijalankan." : "Gagal menyimpan bot alert." };
    await auth.writeNataAuditLog({ admin, action: "nata.bot_channel.create", entityType: "nata_notification_channels", afterData: { type: data.channelType, label: data.label } });
    return { ok: true as const, message: "Channel bot alert owner tersimpan terenkripsi." };
  });

export const testNataBotChannelAction = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [auth, waSrv, { loadNataBrandSettingsServer }] = await Promise.all([
      import("./auth.server"),
      import("./whatsapp.server"),
      import("./brand.server"),
    ]);
    await auth.requireNataAdmin("owner");
    const brand = await loadNataBrandSettingsServer();
    return waSrv.sendNataBotAlertTest(data.id, brand.brand_name);
  });

export const deleteNataBotChannelAction = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    await (supabaseAdmin as any).from("nata_notification_channels").delete().eq("id", data.id);
    await auth.writeNataAuditLog({ admin, action: "nata.bot_channel.delete", entityType: "nata_notification_channels", entityId: data.id });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 4. DOMAIN 7 — HAK AKSES GRANULAR (#39) & KEAMANAN / SESI AKTIF (#40)       */
/* -------------------------------------------------------------------------- */

export const updateNataAdminPermissionsAction = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        memberId: z.string().uuid(),
        permissions: z.record(z.string(), z.boolean()),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    const { error } = await (supabaseAdmin as any)
      .from("nata_admins")
      .update({ permissions_json: data.permissions, updated_at: new Date().toISOString() })
      .eq("id", data.memberId);
    if (error) return { ok: false as const, error: "Jalankan migrasi DB 20261220180000 terlebih dahulu." };
    await auth.writeNataAuditLog({ admin, action: "nata.admin.permissions_update", entityType: "nata_admins", entityId: data.memberId, afterData: data.permissions });
    return { ok: true as const, message: "Hak akses granular operator berhasil diperbarui." };
  });

export const getNataSecuritySuite = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, auth] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./auth.server"),
  ]);
  let admin;
  try {
    admin = await auth.requireNataAdmin("owner");
  } catch (err) {
    return {
      ok: false as const,
      forbidden: true as const,
      error: err instanceof auth.NataForbiddenError ? err.message : "Hanya Owner yang dapat membuka keamanan & sesi.",
    };
  }
  const sb = supabaseAdmin as any;
  const [sessionsRes, auditsRes, brandRes] = await Promise.all([
    sb
      .from("nata_admin_sessions")
      .select("id, admin_id, ip_address, expires_at, revoked_at, created_at, nata_admins(email, full_name, role)")
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(40),
    sb.from("nata_audit_logs").select("*").order("created_at", { ascending: false }).limit(80),
    sb.from("nata_brand_settings").select("maintenance_mode, maintenance_message, website_config_json").eq("singleton", true).maybeSingle(),
  ]);
  return {
    ok: true as const,
    currentSessionId: admin.sessionId,
    sessions: sessionsRes.data ?? [],
    audits: auditsRes.data ?? [],
    maintenance: {
      active: Boolean(brandRes.data?.maintenance_mode),
      title: String(brandRes.data?.website_config_json?.maintenance_title || "Sedang Pemeliharaan Singkat"),
      message: String(brandRes.data?.maintenance_message || ""),
      eta: String(brandRes.data?.website_config_json?.maintenance_eta || "±15 menit"),
    },
  };
});

export const revokeNataAdminSessionAction = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ sessionId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const admin = await auth.requireNataAdmin("owner");
    if (data.sessionId === admin.sessionId) {
      return { ok: false as const, error: "Gunakan tombol Keluar untuk menutup sesi Anda sendiri." };
    }
    await (supabaseAdmin as any)
      .from("nata_admin_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.sessionId);
    await auth.writeNataAuditLog({ admin, action: "nata.session.revoke", entityType: "nata_admin_sessions", entityId: data.sessionId });
    return { ok: true as const, message: "Sesi login admin berhasil dicabut." };
  });
