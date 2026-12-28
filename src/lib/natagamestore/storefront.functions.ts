/**
 * Server Functions Publik & Guest Checkout untuk NataGamestore.
 * Seluruh modul `.server` & `node:crypto` dimuat dinamis di dalam `handler()`
 * agar aman dari kebocoran ke client bundle Vite/TanStack Start.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  combineGameTarget,
  computeNataTieredAdminFee,
  isValidIndonesianWhatsapp,
  maskWhatsappNumber,
  normalizeWhatsappNumber,
  sanitizeNataProviderMessage,
  type NataArticleItem,
  type NataBannerItem,
  type NataFeeTierPublic,
  type NataFlashSaleItem,
  type NataGameItem,
  type NataGuestOrderView,
  type NataLivescoreItem,
  type NataPromoDealItem,
  type NataPublicSku,
  type NataQuickTopupGame,
  type NataTournamentItem,
} from "./types";

function mapGameRow(row: any): NataGameItem {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    publisher: String(row.publisher ?? ""),
    category: row.category,
    digiflazz_brands: Array.isArray(row.digiflazz_brands) ? row.digiflazz_brands.map(String) : [],
    digiflazz_categories: Array.isArray(row.digiflazz_categories)
      ? row.digiflazz_categories.map(String)
      : [],
    cover_url: String(row.cover_url ?? ""),
    banner_url: String(row.banner_url ?? ""),
    accent_hex: String(row.accent_hex || "#E11D48"),
    input_mode: row.input_mode ?? "user_id_only",
    user_id_label: String(row.user_id_label || "User ID"),
    user_id_placeholder: String(row.user_id_placeholder || "Masukkan User ID"),
    zone_id_label: String(row.zone_id_label || ""),
    zone_id_placeholder: String(row.zone_id_placeholder || ""),
    server_options: Array.isArray(row.server_options)
      ? row.server_options
          .filter((o: any) => o && typeof o.label === "string" && typeof o.value === "string")
          .map((o: any) => ({ label: String(o.label), value: String(o.value) }))
      : [],
    id_guide: String(row.id_guide ?? ""),
    description: String(row.description ?? ""),
    is_popular: Boolean(row.is_popular),
    is_active: row.is_active !== false,
    sort_order: Number(row.sort_order ?? 100),
  };
}

function toPublicSku(sku: any): NataPublicSku {
  return {
    buyer_sku_code: sku.buyer_sku_code,
    display_name: sku.display_name,
    brand: sku.brand,
    category: sku.category,
    type: sku.type,
    sub_group: sku.sub_group,
    selling_price_idr: sku.selling_price_idr,
    strike_price_idr: sku.strike_price_idr,
    badge_text: sku.badge_text,
    availability: sku.availability,
    availability_note: sku.availability_note ?? null,
    start_cut_off: sku.start_cut_off,
    end_cut_off: sku.end_cut_off,
    multi: sku.multi,
    description: sku.description,
    sort_order: sku.sort_order,
    flash_sale: sku.flash_sale,
  };
}

function toGuestOrderView(row: any): NataGuestOrderView {
  return {
    invoice_number: String(row.invoice_number),
    game_slug: String(row.game_slug),
    game_name: String(row.game_name),
    buyer_sku_code: String(row.buyer_sku_code),
    product_name: String(row.product_name),
    category: String(row.category ?? ""),
    brand: String(row.brand ?? ""),
    target_user_id: String(row.target_user_id),
    target_zone_id: String(row.target_zone_id ?? ""),
    target_combined: String(row.target_combined),
    target_nickname: typeof row.target_nickname === "string" ? row.target_nickname : null,
    guest_whatsapp_masked: maskWhatsappNumber(String(row.guest_whatsapp ?? "")),
    wallet_refund_state: row.wallet_refund_state ?? null,
    base_price_idr: Number(row.base_price_idr ?? 0),
    discount_idr: Number(row.discount_idr ?? 0),
    voucher_code: typeof row.voucher_code === "string" ? row.voucher_code : null,
    admin_fee_idr: Number(row.admin_fee_idr ?? 0),
    unique_code: Number(row.unique_code ?? 0),
    payable_amount_idr: Number(row.payable_amount_idr ?? 0),
    payment_provider: String(row.payment_provider ?? "nata_shopeepay_qris"),
    payment_status: row.payment_status,
    fulfillment_status: row.fulfillment_status,
    qr_payload: typeof row.qr_payload === "string" ? row.qr_payload : null,
    payment_issuer: typeof row.payment_issuer === "string" ? row.payment_issuer : null,
    provider_sn: typeof row.provider_sn === "string" && row.provider_sn.trim() ? row.provider_sn : null,
    provider_message: sanitizeNataProviderMessage(
      typeof row.provider_message === "string" ? row.provider_message : null,
    ),
    paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
    completed_at: typeof row.completed_at === "string" ? row.completed_at : null,
    expired_at: String(row.expired_at),
    created_at: String(row.created_at),
  };
}

/** Muat konfigurasi brand publik NataGamestore untuk layout & SEO head. */
export const getNataBrandPublic = createServerFn({ method: "GET" }).handler(async () => {
  const { loadNataBrandSettingsServer } = await import("./brand.server");
  return loadNataBrandSettingsServer();
});

/** Muat beranda lengkap NataGamestore. */
export const getNataStorefrontHome = createServerFn({ method: "GET" }).handler(async () => {
  const [
    { supabaseAdmin },
    { loadNataBrandSettingsServer },
    { loadNataResolvedCatalog, matchSkusForGame },
    { isNataQrisReady, loadNataQrisConfig },
  ] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./brand.server"),
    import("./digiflazz.server"),
    import("./qris.server"),
  ]);
  const sb = supabaseAdmin as any;
  const nowIso = new Date().toISOString();

  const [
    brand,
    quickCfgRes,
    bannersRes,
    gamesRes,
    flashRes,
    articlesRes,
    tournamentsRes,
    livescoresRes,
    catalog,
    qrisCfg,
  ] = await Promise.all([
    loadNataBrandSettingsServer(),
    sb
      .from("nata_brand_settings")
      .select("quick_topup_config")
      .eq("singleton", true)
      .maybeSingle()
      .then((r: any) => r, () => ({ data: null })),
    sb.from("nata_banners").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
    sb
      .from("nata_games")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    sb
      .from("nata_flash_sales")
      .select("*")
      .eq("is_active", true)
      .gte("ends_at", nowIso)
      .order("ends_at", { ascending: true })
      .limit(16),
    sb
      .from("nata_articles")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("published_at", { ascending: false })
      .limit(8),
    sb
      .from("nata_tournaments")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(6),
    sb
      .from("nata_livescores")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(8),
    loadNataResolvedCatalog(),
    loadNataQrisConfig(),
  ]);

  const nowMs = Date.now();
  const banners: NataBannerItem[] = (bannersRes.data ?? [])
    .filter((b: any) => {
      const s = b.starts_at ? Date.parse(b.starts_at) : null;
      const e = b.ends_at ? Date.parse(b.ends_at) : null;
      if (s && Number.isFinite(s) && s > nowMs) return false;
      if (e && Number.isFinite(e) && e < nowMs) return false;
      return true;
    })
    .map((b: any) => ({
      id: String(b.id),
      title: String(b.title),
      subtitle: String(b.subtitle ?? ""),
      badge: String(b.badge ?? ""),
      cta_label: String(b.cta_label || "Top-Up Sekarang"),
      target_url: String(b.target_url || "/topup/mlbb"),
      image_url: String(b.image_url ?? ""),
      accent_hex: String(b.accent_hex || "#E11D48"),
      is_active: true,
      sort_order: Number(b.sort_order ?? 10),
      starts_at: b.starts_at ?? null,
      ends_at: b.ends_at ?? null,
    }));

  const rawGames = (gamesRes.data ?? []).map(mapGameRow);
  const filteredGames = brand.show_ppob_categories
    ? rawGames
    : rawGames.filter((g: NataGameItem) => g.category === "game" || g.category === "voucher");

  const gameBySlug = new Map<string, NataGameItem>();
  const matchedBySlug = new Map<string, ReturnType<typeof matchSkusForGame>>();
  const games: NataGameItem[] = filteredGames.map((game: NataGameItem) => {
    const matched = matchSkusForGame(game, catalog.items);
    matchedBySlug.set(game.slug, matched);
    const readyMatched = matched.filter((s) => s.availability === "ready");
    const pricePool = readyMatched.length > 0 ? readyMatched : matched;
    const minPrice =
      pricePool.length > 0
        ? Math.min(
            ...pricePool.map((s) => (s.flash_sale ? s.flash_sale.promo_price_idr : s.selling_price_idr)),
          )
        : null;
    const hydrated: NataGameItem = {
      ...game,
      sku_count: matched.length,
      ready_sku_count: readyMatched.length,
      min_price_idr: minPrice,
    };
    gameBySlug.set(game.slug, hydrated);
    return hydrated;
  });

  // Widget TOP UP KILAT: ikuti konfigurasi Modul #28 (`quick_topup_config`) dengan prioritas game terlaris
  const savedQuickCfg =
    quickCfgRes?.data?.quick_topup_config && typeof quickCfgRes.data.quick_topup_config === "object"
      ? (quickCfgRes.data.quick_topup_config as { selectedSlugs?: unknown; maxNominals?: unknown })
      : null;
  const savedSlugs = Array.isArray(savedQuickCfg?.selectedSlugs)
    ? savedQuickCfg.selectedSlugs.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const quickMaxNominals = Math.max(
    3,
    Math.min(10, Number(savedQuickCfg?.maxNominals ?? 10) || 10),
  );
  const quickTopupPriority =
    savedSlugs.length > 0
      ? savedSlugs
      : [
          "mlbb",
          "free-fire",
          "pubg-mobile",
          "valorant",
          "roblox",
          "token-pln",
          "pulsa",
          "garena-shell",
        ];
  const orderedForQuick = [
    ...quickTopupPriority
      .map((slug) => gameBySlug.get(slug))
      .filter((g): g is NataGameItem => Boolean(g)),
    ...games.filter((g) => !quickTopupPriority.includes(g.slug)),
  ];
  const quickTopupGames: NataQuickTopupGame[] = orderedForQuick.slice(0, 6).map((game) => {
    const rawMatched = matchedBySlug.get(game.slug) ?? [];
    const readyOnly = rawMatched.filter((s) => s.availability === "ready");
    const pool = readyOnly.length > 0 ? readyOnly : rawMatched;
    const popularFirst = pool.filter((s) => {
      const price = s.flash_sale ? s.flash_sale.promo_price_idr : s.selling_price_idr;
      return price >= 5000 || s.sub_group === "Membership & Pass";
    });
    const sorted = [...(popularFirst.length >= 4 ? popularFirst : pool)].sort((a, b) => {
      const pa = a.flash_sale ? a.flash_sale.promo_price_idr : a.selling_price_idr;
      const pb = b.flash_sale ? b.flash_sale.promo_price_idr : b.selling_price_idr;
      return pa - pb;
    });
    const skus = sorted.slice(0, quickMaxNominals).map((s) => ({
      buyer_sku_code: s.buyer_sku_code,
      display_name: s.display_name,
      sub_group: s.sub_group,
      selling_price_idr: s.flash_sale ? s.flash_sale.promo_price_idr : s.selling_price_idr,
      strike_price_idr: s.flash_sale ? s.flash_sale.original_price_idr : s.strike_price_idr,
      availability: s.availability,
    }));
    return {
      slug: game.slug,
      name: game.name,
      category: game.category,
      cover_url: game.cover_url,
      accent_hex: game.accent_hex,
      skus,
    };
  });

  const flashSales: NataFlashSaleItem[] = (flashRes.data ?? [])
    .filter((f: any) => Date.parse(f.starts_at) <= nowMs && Number(f.quota_used) < Number(f.quota_total))
    .map((f: any) => ({
      id: String(f.id),
      buyer_sku_code: String(f.buyer_sku_code),
      game_slug: String(f.game_slug),
      game_name: gameBySlug.get(String(f.game_slug))?.name ?? String(f.game_slug),
      title: String(f.title),
      promo_price_idr: Number(f.promo_price_idr),
      original_price_idr: Number(f.original_price_idr),
      quota_total: Number(f.quota_total),
      quota_used: Number(f.quota_used),
      starts_at: String(f.starts_at),
      ends_at: String(f.ends_at),
      is_active: true,
    }));

  // Kumpulan Promo Fest: hanya flash sale yang kuotanya masih tersedia + fallback paket terlaris nyata
  const promoDeals: NataPromoDealItem[] = (flashRes.data ?? [])
    .filter((f: any) => Number(f.quota_used) < Number(f.quota_total))
    .map((f: any) => {
      const promo = Number(f.promo_price_idr);
      const orig = Math.max(promo, Number(f.original_price_idr));
      const discPct = orig > promo ? Math.round(((orig - promo) / orig) * 100) : 0;
      return {
        id: String(f.id),
        buyer_sku_code: String(f.buyer_sku_code),
        game_slug: String(f.game_slug),
        game_name: gameBySlug.get(String(f.game_slug))?.name ?? String(f.game_slug),
        title: String(f.title),
        promo_price_idr: promo,
        original_price_idr: orig,
        discount_pct: discPct,
        points_bonus: Math.max(10, Math.floor(promo / 100)),
        quota_total: Number(f.quota_total),
        quota_used: Number(f.quota_used),
        ends_at: String(f.ends_at),
        is_upcoming: Date.parse(String(f.starts_at)) > nowMs,
      };
    });

  if (promoDeals.length === 0) {
    for (const g of games.filter((x) => x.is_popular)) {
      const ready = (matchedBySlug.get(g.slug) ?? []).filter((s) => s.availability === "ready");
      const curated = ready.filter(
        (s) =>
          s.sub_group === "Membership & Pass" ||
          (s.strike_price_idr && s.strike_price_idr > s.selling_price_idr) ||
          s.selling_price_idr >= 10_000,
      );
      const pick = (curated.length > 0 ? curated : ready).slice(0, 2);
      for (const s of pick) {
        const orig = s.strike_price_idr && s.strike_price_idr > s.selling_price_idr ? s.strike_price_idr : s.selling_price_idr;
        promoDeals.push({
          id: `featured-${s.buyer_sku_code}`,
          buyer_sku_code: s.buyer_sku_code,
          game_slug: g.slug,
          game_name: g.name,
          title: s.display_name,
          promo_price_idr: s.selling_price_idr,
          original_price_idr: orig,
          discount_pct: orig > s.selling_price_idr ? Math.round(((orig - s.selling_price_idr) / orig) * 100) : 0,
          points_bonus: Math.max(10, Math.floor(s.selling_price_idr / 100)),
          quota_total: 0,
          quota_used: 0,
          ends_at: null,
          is_upcoming: false,
        });
      }
      if (promoDeals.length >= 8) break;
    }
  }

  const articles: NataArticleItem[] = (articlesRes.data ?? []).map((a: any) => ({
    id: String(a.id),
    slug: String(a.slug),
    title: String(a.title),
    excerpt: String(a.excerpt ?? ""),
    content: String(a.content ?? ""),
    category: String(a.category || "Panduan"),
    game_name: String(a.game_name || "Gaming"),
    cover_url: String(a.cover_url ?? ""),
    accent_hex: String(a.accent_hex || "#E11D48"),
    published_at: String(a.published_at ?? a.created_at ?? nowIso),
  }));

  const tournaments: NataTournamentItem[] = (tournamentsRes.data ?? []).map((t: any) => ({
    id: String(t.id),
    slug: String(t.slug),
    title: String(t.title),
    game_name: String(t.game_name),
    game_slug: String(t.game_slug || "mlbb"),
    prize_pool: String(t.prize_pool ?? ""),
    max_teams: Number(t.max_teams ?? 16),
    registered_teams: Number(t.registered_teams ?? 0),
    schedule_label: String(t.schedule_label ?? ""),
    cover_url: String(t.cover_url ?? ""),
    accent_hex: String(t.accent_hex || "#E11D48"),
    status: (t.status === "ongoing" || t.status === "closed" ? t.status : "open") as
      | "open"
      | "ongoing"
      | "closed",
  }));

  const livescores: NataLivescoreItem[] = (livescoresRes.data ?? []).map((l: any) => ({
    id: String(l.id),
    league_name: String(l.league_name),
    game_name: String(l.game_name),
    team_a: String(l.team_a),
    team_b: String(l.team_b),
    score_a: Number(l.score_a ?? 0),
    score_b: Number(l.score_b ?? 0),
    status: (l.status === "live" || l.status === "finished" ? l.status : "upcoming") as
      | "live"
      | "upcoming"
      | "finished",
    match_time_label: String(l.match_time_label ?? ""),
  }));

  return {
    brand,
    banners,
    games,
    quickTopupGames,
    flashSales,
    availableOfferIds: promoDeals.filter(deal =>
      deal.ends_at && matchedBySlug.get(deal.game_slug)?.some(s =>
        s.buyer_sku_code === deal.buyer_sku_code && s.availability === "ready" &&
        (deal.is_upcoming || (s.flash_sale?.id === deal.id && s.flash_sale.promo_price_idr === deal.promo_price_idr))
      )
    ).map(deal => deal.id),
    promoDeals,
    articles,
    tournaments,
    livescores,
    serviceActive: catalog.serviceActive,
    depositBlocked: catalog.depositBlocked,
    qrisReady: isNataQrisReady(qrisCfg),
    qrisMerchantLabel: qrisCfg?.merchantLabel ?? "NataGamestore QRIS",
    qrisAdminFeeFlat: qrisCfg?.adminFeeFlatIdr ?? 0,
    qrisAdminFeePercent: qrisCfg?.adminFeePercent ?? 0,
  };
});

// Only public catalog data may enter this cache. Member state is requested separately.
export const getNataDiscovery = createServerFn({ method: "GET" }).handler(async () => {
  const { getOrLoad } = await import("../server-cache.server");
  return getOrLoad("nata-discovery", "public", 10_000, async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [home, fees] = await Promise.all([
      getNataStorefrontHome(),
      (supabaseAdmin as any).from("nata_fee_tiers").select("fee_flat_idr,fee_percent").eq("is_active", true),
    ]);
    const noQrisFee = home.qrisReady && !fees.error && !home.qrisAdminFeeFlat && !home.qrisAdminFeePercent &&
      fees.data?.every((tier: {fee_flat_idr:number;fee_percent:number}) =>
        Number(tier.fee_flat_idr) === 0 && Number(tier.fee_percent) === 0) === true;
    return { ...home, noQrisFee };
  }, {
    shouldCache: home => home.games.length > 0 && !home.brand.maintenance_mode,
  });
});

/** Muat detail 1 game/layanan + seluruh SKU terkelompok untuk halaman `/topup/$slug`. */
export const getNataGameDetail = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { supabaseAdmin },
      { loadNataBrandSettingsServer },
      { loadNataResolvedCatalog, matchSkusForGame },
      { isNataQrisReady, loadNataQrisConfig },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./brand.server"),
      import("./digiflazz.server"),
      import("./qris.server"),
    ]);
    const sb = supabaseAdmin as any;

    const [brand, gameRes, catalog, qrisCfg, feeTiersRes] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb.from("nata_games").select("*").eq("slug", data.slug).eq("is_active", true).maybeSingle(),
      loadNataResolvedCatalog(),
      loadNataQrisConfig(),
      sb
        .from("nata_fee_tiers")
        .select("min_amount_idr, max_amount_idr, fee_flat_idr, fee_percent")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .then((r: any) => r, () => ({ data: [] })),
    ]);

    if (!gameRes.data) {
      return { found: false as const, brand };
    }

    const game = mapGameRow(gameRes.data);
    const matched = matchSkusForGame(game, catalog.items).map(toPublicSku);
    const feeTiers: NataFeeTierPublic[] = (feeTiersRes?.data ?? []).map((t: any) => ({
      min_amount_idr: Number(t.min_amount_idr ?? 0),
      max_amount_idr: Number(t.max_amount_idr ?? 0),
      fee_flat_idr: Number(t.fee_flat_idr ?? 0),
      fee_percent: Number(t.fee_percent ?? 0),
    }));

    return {
      found: true as const,
      brand,
      game,
      skus: matched,
      serviceActive: catalog.serviceActive,
      depositBlocked: catalog.depositBlocked,
      qrisReady: isNataQrisReady(qrisCfg),
      qrisMerchantLabel: qrisCfg?.merchantLabel ?? "NataGamestore QRIS",
      qrisMinAmount: qrisCfg?.minAmountIdr ?? 1000,
      qrisMaxAmount: qrisCfg?.maxAmountIdr ?? 500_000,
      qrisAdminFeeFlat: qrisCfg?.adminFeeFlatIdr ?? 0,
      qrisAdminFeePercent: qrisCfg?.adminFeePercent ?? 0,
      feeTiers,
    };
  });

/** Pratinjau potongan voucher promo tanpa mengurangi kuota. */
export const previewNataVoucher = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        code: z.string().trim().min(3).max(32),
        gameSlug: z.string().trim().min(1).max(80),
        amountIdr: z.number().int().positive().max(100_000_000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { checkNataRateLimit, getNataClientIp }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const sb = supabaseAdmin as any;
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("voucher.preview", ip, 25, 60))) {
      return { ok: false as const, error: "Terlalu banyak percobaan voucher. Tunggu 1 menit." };
    }

    const code = data.code.toUpperCase();
    const { data: row } = await sb.from("nata_vouchers").select("*").eq("code", code).maybeSingle();
    if (!row || !row.is_active) {
      return { ok: false as const, error: "Kode voucher tidak ditemukan atau tidak aktif." };
    }

    const nowMs = Date.now();
    if (row.starts_at && Date.parse(row.starts_at) > nowMs) {
      return { ok: false as const, error: "Periode voucher belum dimulai." };
    }
    if (row.ends_at && Date.parse(row.ends_at) < nowMs) {
      return { ok: false as const, error: "Kode voucher sudah berakhir." };
    }
    if (Number(row.quota_total) > 0 && Number(row.quota_used) >= Number(row.quota_total)) {
      return { ok: false as const, error: "Kuota voucher sudah habis." };
    }
    if (row.game_slug && String(row.game_slug).trim() && String(row.game_slug) !== data.gameSlug) {
      return { ok: false as const, error: "Voucher ini tidak berlaku untuk produk yang dipilih." };
    }
    if (data.amountIdr < Number(row.min_order_idr ?? 0)) {
      return {
        ok: false as const,
        error: `Minimal belanja Rp${Number(row.min_order_idr).toLocaleString("id-ID")} untuk voucher ini.`,
      };
    }

    let discount =
      row.discount_type === "percent"
        ? Math.floor((data.amountIdr * Number(row.discount_value)) / 100)
        : Math.floor(Number(row.discount_value));
    if (row.discount_type === "percent" && Number(row.max_discount_idr) > 0) {
      discount = Math.min(discount, Number(row.max_discount_idr));
    }
    discount = Math.min(Math.max(discount, 0), Math.max(data.amountIdr - 1000, 0));

    return {
      ok: true as const,
      code: String(row.code),
      title: String(row.title || row.code),
      discountIdr: discount,
    };
  });

/** Cek nama & daya pelanggan PLN Prabayar di NataGamestore. */
export const inquireNataPlnTarget = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        customerNo: z
          .string()
          .trim()
          .regex(/^[0-9]{11,13}$/, "Nomor meter PLN harus 11 sampai 13 digit angka."),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ checkNataRateLimit, getNataClientIp }, { resolveNataPlnCustomer }] = await Promise.all([
      import("./auth.server"),
      import("./pln-inquiry.server"),
    ]);
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("pln.inquiry", ip, 8, 60))) {
      return { ok: false as const, error: "Terlalu banyak cek ID PLN. Tunggu 1 menit." };
    }
    const pln = await resolveNataPlnCustomer(data.customerNo);
    if (pln.status === "found") {
      return { ok: true as const, name: pln.name, segmentPower: pln.segmentPower };
    }
    if (pln.status === "not_found") {
      return {
        ok: false as const,
        notFound: true as const,
        error: "Nomor meter / ID pelanggan PLN tidak ditemukan. Periksa kembali nomornya.",
      };
    }
    return {
      ok: false as const,
      error: "Gagal cek ID PLN saat ini. Anda tetap bisa lanjut bila nomor sudah benar.",
    };
  });

/** Cek nama pemilik akun E-Wallet (DANA, GoPay) sebelum bayar, berdasarkan brand produk game terkait. */
export const inquireNataEwalletOwner = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        gameSlug: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
        customerNo: z
          .string()
          .trim()
          .regex(/^0?8[0-9]{8,13}$/, "Nomor e-wallet harus diawali 08 dan 10 sampai 14 digit."),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { supabaseAdmin },
      { checkNataRateLimit, getNataClientIp },
      { loadNataResolvedCatalog, matchSkusForGame },
      { resolveNataEwalletOwnerName, isNataEwalletOwnerCheckSupported },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./digiflazz.server"),
      import("./ewallet-owner.server"),
    ]);

    const sb = supabaseAdmin as any;
    const { data: gameRow } = await sb
      .from("nata_games")
      .select("*")
      .eq("slug", data.gameSlug)
      .eq("is_active", true)
      .maybeSingle();
    if (!gameRow) {
      return { ok: false as const, unsupported: true as const, error: "Layanan tidak ditemukan." };
    }
    const game = mapGameRow(gameRow);
    if (game.category !== "ewallet") {
      return { ok: false as const, unsupported: true as const, error: "Cek nama hanya untuk E-Wallet." };
    }

    const catalog = await loadNataResolvedCatalog();
    const brandName = matchSkusForGame(game, catalog.items)[0]?.brand ?? "";
    if (!brandName || !(await isNataEwalletOwnerCheckSupported(brandName))) {
      return {
        ok: false as const,
        unsupported: true as const,
        error: "Cek nama pemilik belum tersedia untuk e-wallet ini.",
      };
    }

    const ip = getNataClientIp() ?? "anon";
    const [perMinute, perDay, globalHour] = await Promise.all([
      checkNataRateLimit("ewallet.owner.inquiry", ip, 6, 60),
      checkNataRateLimit("ewallet.owner.inquiry.day", ip, 40, 86_400),
      checkNataRateLimit("ewallet.owner.inquiry.global", "all", 600, 3600),
    ]);
    if (!perMinute || !perDay || !globalHour) {
      return { ok: false as const, error: "Terlalu banyak cek nama. Tunggu sebentar lalu coba lagi." };
    }

    const result = await resolveNataEwalletOwnerName(brandName, data.customerNo);
    if (result.status === "found") {
      return { ok: true as const, name: result.name, brand: brandName };
    }
    if (result.status === "not_found") {
      return {
        ok: false as const,
        notFound: true as const,
        error: `Nomor ini belum terdaftar sebagai akun ${brandName}. Periksa kembali nomornya.`,
      };
    }
    if (result.status === "unsupported") {
      return {
        ok: false as const,
        unsupported: true as const,
        error: "Cek nama pemilik belum tersedia untuk e-wallet ini.",
      };
    }
    return {
      ok: false as const,
      error: "Nama pemilik belum bisa dicek saat ini. Anda tetap bisa lanjut bila nomor sudah benar.",
    };
  });

const createGuestOrderSchema = z
  .object({
    expectedTotalIdr: z.number().int().positive().optional(),
    gameSlug: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
    buyerSkuCode: z.string().trim().min(1).max(80),
    userId: z.string().trim().min(3).max(64),
    zoneId: z.string().trim().max(32).optional().default(""),
    nickname: z.string().trim().max(80).optional().default(""),
    whatsapp: z.string().trim().min(9).max(24),
    email: z.string().trim().email().max(120).optional().or(z.literal("")),
    voucherCode: z.string().trim().max(32).optional().or(z.literal("")),
    paymentMethod: z.enum(["qris", "balance"]).optional().default("qris"),
    idempotencyKey: z.string().trim().min(8).max(64),
    turnstileToken: z.string().trim().max(2048).optional(),
  })
  .strict();

/** Buat Pesanan Tamu Tanpa Login (QRIS) atau Pesanan Instan Menggunakan Saldo Member (Zero-Trust). */
export const createNataGuestOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) => createGuestOrderSchema.parse(input))
  .handler(async ({ data }) => {
    const [
      { randomBytes },
      { supabaseAdmin },
      { verifyTurnstileToken },
      { checkNataRateLimit, getNataClientIp, sha256Hex },
      { loadNataBrandSettingsServer },
      { dispatchNataOrderToDigiflazz, loadNataResolvedCatalog, matchSkusForGame },
      { readCurrentNataMember },
      { computeNataAdminFee, isNataQrisReady, issueNataDynamicQris, loadNataQrisConfig },
    ] = await Promise.all([
      import("node:crypto"),
      import("@/integrations/supabase/client.server"),
      import("../turnstile.server"),
      import("./auth.server"),
      import("./brand.server"),
      import("./digiflazz.server"),
      import("./member.server"),
      import("./qris.server"),
    ]);

    const sb = supabaseAdmin as any;
    const ip = getNataClientIp() ?? "unknown";
    if (!(await checkNataRateLimit("guest.order.create", ip, 12, 300))) {
      return {
        ok: false as const,
        error: "Terlalu banyak permintaan transaksi dalam 5 menit. Tunggu sebentar lalu coba lagi.",
      };
    }

    const payWithBalance = data.paymentMethod === "balance";
    const currentMember = await readCurrentNataMember();
    if (payWithBalance && !currentMember) {
      return {
        ok: false as const,
        error: "Silakan masuk akun member terlebih dahulu untuk membayar langsung menggunakan Saldo.",
      };
    }

    const enforceTurnstile =
      process.env.NATA_ENFORCE_TURNSTILE === "true" && Boolean(process.env.TURNSTILE_SECRET_KEY?.trim());
    if (enforceTurnstile || data.turnstileToken) {
      if (!data.turnstileToken) {
        return { ok: false as const, error: "Verifikasi keamanan anti-bot wajib diselesaikan sebelum melanjutkan." };
      }
      const ts = await verifyTurnstileToken({
        token: data.turnstileToken,
        expectedAction: "login",
        clientIp: ip,
      });
      if (!ts.ok) {
        return { ok: false as const, error: ts.error };
      }
    }

    if (!isValidIndonesianWhatsapp(data.whatsapp)) {
      return {
        ok: false as const,
        error: "Masukkan nomor WhatsApp aktif Indonesia yang valid (contoh: 081234567890).",
      };
    }
    const cleanWa = normalizeWhatsappNumber(data.whatsapp);

    const [brand, gameRes, catalog, qrisCfg, dfzCfg] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb.from("nata_games").select("*").eq("slug", data.gameSlug).eq("is_active", true).maybeSingle(),
      loadNataResolvedCatalog(),
      loadNataQrisConfig(),
      import("./digiflazz.server").then((m) => m.loadNataDigiflazzConfig()),
    ]);

    if (brand.maintenance_mode) {
      return { ok: false as const, error: brand.maintenance_message };
    }
    if (!gameRes.data) {
      return { ok: false as const, error: "Game atau layanan tidak ditemukan." };
    }
    const game = mapGameRow(gameRes.data);

    const target = combineGameTarget(game.input_mode, data.userId, data.zoneId ?? "");
    if (!target.ok) {
      return { ok: false as const, error: target.error };
    }

    // OWASP Anti-Fraud / Blacklist Target Guard (modul #6): tolak WA / User ID / IP terblokir sebelum buat QRIS / potong saldo
    try {
      const { data: blRows } = await sb
        .from("nata_target_rules")
        .select("id")
        .eq("rule_type", "blacklist")
        .eq("is_active", true)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .in("target_value", [cleanWa, target.combined, data.userId.trim(), ip].filter(Boolean))
        .limit(1);
      if (Array.isArray(blRows) && blRows.length > 0) {
        return {
          ok: false as const,
          error: "Transaksi tidak dapat diproses oleh sistem keamanan toko. Hubungi CS resmi jika butuh bantuan.",
        };
      }
    } catch {
      // Tabel opsional sebelum migrasi 20261220180000 dijalankan
    }

    if (!catalog.serviceActive) {
      return { ok: false as const, error: "Layanan top-up sedang jeda pemeliharaan sementara." };
    }
    if (catalog.depositBlocked) {
      return {
        ok: false as const,
        error: "Stok saldo server sedang diisi ulang oleh admin. Silakan coba beberapa menit lagi.",
      };
    }

    const matchedSkus = matchSkusForGame(game, catalog.items);
    const sku = matchedSkus.find((s) => s.buyer_sku_code === data.buyerSkuCode);
    if (!sku) {
      return { ok: false as const, error: "Produk yang dipilih tidak tersedia pada katalog ini." };
    }
    if (sku.availability === "outage") {
      return {
        ok: false as const,
        error: "Produk ini sedang mengalami gangguan dari server penyedia. Pilih nominal lain atau coba lagi beberapa saat lagi.",
      };
    }
    if (sku.availability === "cutoff") {
      return {
        ok: false as const,
        error: `Produk sedang dalam jam cut-off harian (${sku.start_cut_off} - ${sku.end_cut_off} WIB).`,
      };
    }
    if (sku.availability !== "ready") {
      return {
        ok: false as const,
        error: "Nominal ini sedang gangguan atau stok kosong dari server penyedia. Pilih nominal lain.",
      };
    }

    // Gerbang PLN: tolak nomor meter yang tegas ditolak Digiflazz SEBELUM QRIS dibuat / saldo dipotong
    // (mencegah pesanan lunas lalu gagal RC 54 "Nomor Tujuan Salah"). Gangguan sementara tidak memblokir.
    let plnVerifiedName: string | null = null;
    if (game.input_mode === "pln_meter") {
      const { resolveNataPlnCustomer } = await import("./pln-inquiry.server");
      const plnCheck = await Promise.race([
        resolveNataPlnCustomer(target.combined),
        new Promise<{ status: "error" }>((resolve) => setTimeout(() => resolve({ status: "error" }), 8000)),
      ]);
      if (plnCheck.status === "not_found") {
        return {
          ok: false as const,
          error:
            "Nomor meter / ID pelanggan PLN tidak ditemukan oleh server PLN. Periksa kembali nomornya sebelum membayar.",
        };
      }
      if (plnCheck.status === "found") {
        plnVerifiedName = plnCheck.name;
      }
    }

    // Non-Multi Guard (cegah Digiflazz RC 63 "Tidak support transaksi multi" di hari WIB yang sama)
    if (!sku.multi && dfzCfg.enforceNonMultiGuard) {
      const wibNow = new Date(Date.now() + 7 * 3600_000);
      const wibStartUtc = new Date(
        Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate()) - 7 * 3600_000,
      ).toISOString();
      const { data: dupRows } = await sb
        .from("nata_orders")
        .select("id, invoice_number, payment_status, fulfillment_status, expired_at")
        .eq("buyer_sku_code", sku.buyer_sku_code)
        .eq("target_combined", target.combined)
        .gte("created_at", wibStartUtc)
        .in("payment_status", ["paid", "waiting_payment"])
        .limit(5);

      const hasBlockingDup = (dupRows ?? []).some((r: any) => {
        if (r.payment_status === "paid" && r.fulfillment_status !== "failed" && r.fulfillment_status !== "refunded") {
          return true;
        }
        if (r.payment_status === "waiting_payment" && Date.parse(String(r.expired_at ?? "")) > Date.now()) {
          return true;
        }
        return false;
      });

      if (hasBlockingDup) {
        return {
          ok: false as const,
          error:
            "Produk ini hanya mendukung 1 transaksi per hari untuk nomor/ID tujuan yang sama (aturan anti-gagal multi supplier). Pilih nominal lain atau coba lagi besok.",
        };
      }
    }

    if (!payWithBalance && !isNataQrisReady(qrisCfg)) {
      return {
        ok: false as const,
        error: "Metode pembayaran QRIS NataGamestore belum aktif. Hubungi CS WhatsApp.",
      };
    }

    // Idempotency lookup SEBELUM klaim kuota promo / debit saldo / buat QRIS (anti order ganda + anti-IDOR replay)
    const { data: existingIdem } = await sb
      .from("nata_orders")
      .select("*")
      .eq("idempotency_key", data.idempotencyKey)
      .maybeSingle();
    if (existingIdem) {
      const sameOwner =
        String(existingIdem.game_slug) === data.gameSlug &&
        String(existingIdem.buyer_sku_code) === data.buyerSkuCode &&
        String(existingIdem.target_combined) === target.combined &&
        String(existingIdem.guest_whatsapp) === cleanWa &&
        (existingIdem.member_id ? String(existingIdem.member_id) : null) === (currentMember?.id ?? null);
      if (sameOwner) {
        return {
          ok: true as const,
          invoiceNumber: String(existingIdem.invoice_number),
          guestToken: "",
          order: toGuestOrderView(existingIdem),
        };
      }
      return {
        ok: false as const,
        error: "Permintaan ini sudah pernah diproses. Muat ulang halaman untuk transaksi baru.",
      };
    }

    // Anti-DoS Pool Kode Unik QRIS (1-999): batasi maks 3 tagihan QRIS unpaid aktif per IP atau WhatsApp
    if (!payWithBalance) {
      const nowIsoCheck = new Date().toISOString();
      const [ipActiveRes, waActiveRes] = await Promise.all([
        ip && ip !== "unknown"
          ? sb
              .from("nata_orders")
              .select("id", { count: "exact", head: true })
              .eq("payment_status", "waiting_payment")
              .eq("client_ip", ip)
              .gt("expired_at", nowIsoCheck)
          : Promise.resolve({ count: 0 }),
        sb
          .from("nata_orders")
          .select("id", { count: "exact", head: true })
          .eq("payment_status", "waiting_payment")
          .eq("guest_whatsapp", cleanWa)
          .gt("expired_at", nowIsoCheck),
      ]);
      if (Number(ipActiveRes?.count ?? 0) >= 3 || Number(waActiveRes?.count ?? 0) >= 3) {
        return {
          ok: false as const,
          error:
            "Anda masih memiliki 3 tagihan QRIS aktif yang belum dibayar. Selesaikan salah satu transaksi atau tunggu hingga kedaluwarsa.",
        };
      }
    }

    // Muat fee tiers sekali agar pratinjau pra-klaim & perhitungan final 100% identik
    const feeTiersRes = await sb
      .from("nata_fee_tiers")
      .select("min_amount_idr, max_amount_idr, fee_flat_idr, fee_percent")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .then((r: any) => r, () => ({ data: [] }));
    const activeFeeTiers: NataFeeTierPublic[] = (feeTiersRes?.data ?? []).map((t: any) => ({
      min_amount_idr: Number(t.min_amount_idr ?? 0),
      max_amount_idr: Number(t.max_amount_idr ?? 0),
      fee_flat_idr: Number(t.fee_flat_idr ?? 0),
      fee_percent: Number(t.fee_percent ?? 0),
    }));

    // Cek kecukupan saldo & batas min/max QRIS SEBELUM mengklaim kuota flash sale / voucher
    const estimatedInitialPrice =
      sku.flash_sale && sku.flash_sale.remaining > 0
        ? sku.flash_sale.promo_price_idr
        : sku.selling_price_idr;
    const rawVoucher = (data.voucherCode ?? "").trim().toUpperCase();
    if (payWithBalance && currentMember && !rawVoucher && currentMember.balanceIdr < estimatedInitialPrice) {
      return {
        ok: false as const,
        error: `Saldo Anda Rp${currentMember.balanceIdr.toLocaleString("id-ID")} belum mencukupi Rp${estimatedInitialPrice.toLocaleString("id-ID")}. Silakan isi saldo terlebih dahulu atau pilih bayar QRIS.`,
      };
    }
    if (payWithBalance && currentMember && currentMember.balanceIdr <= 0) {
      return {
        ok: false as const,
        error: `Saldo Anda Rp0. Isi saldo terlebih dahulu minimal Rp${estimatedInitialPrice.toLocaleString("id-ID")} atau pilih bayar QRIS.`,
      };
    }

    let basePriceIdr = sku.selling_price_idr;
    let flashSaleId: string | null = null;
    let discountIdr = 0;
    let appliedVoucher: string | null = null;

    // Helper rollback kuota flash sale & voucher bila pembuatan order / QRIS / debit saldo gagal
    const rollbackClaimedPromo = async () => {
      try {
        if (flashSaleId) {
          const { data: fsRow } = await sb
            .from("nata_flash_sales")
            .select("quota_used")
            .eq("id", flashSaleId)
            .maybeSingle();
          if (fsRow && Number(fsRow.quota_used) > 0) {
            await sb
              .from("nata_flash_sales")
              .update({ quota_used: Math.max(0, Number(fsRow.quota_used) - 1) })
              .eq("id", flashSaleId);
          }
        }
        if (appliedVoucher) {
          const { data: vRow } = await sb
            .from("nata_vouchers")
            .select("id, quota_used")
            .eq("code", appliedVoucher)
            .maybeSingle();
          if (vRow && Number(vRow.quota_used) > 0) {
            await sb
              .from("nata_vouchers")
              .update({ quota_used: Math.max(0, Number(vRow.quota_used) - 1) })
              .eq("id", vRow.id);
          }
        }
      } catch {
        // Best-effort rollback kuota promo
      }
    };

    if (sku.flash_sale && sku.flash_sale.remaining > 0) {
      const { data: fsClaim } = await sb.rpc("nata_claim_flash_sale_atomic", {
        _flash_sale_id: sku.flash_sale.id,
        _buyer_sku_code: sku.buyer_sku_code,
      });
      if (fsClaim?.ok && Number(fsClaim.promo_price_idr) > 0) {
        basePriceIdr = Number(fsClaim.promo_price_idr);
        flashSaleId = String(fsClaim.flash_sale_id);
      }
    }

    if (rawVoucher) {
      const { data: vRes } = await sb.rpc("nata_redeem_voucher_atomic", {
        _voucher_code: rawVoucher,
        _game_slug: game.slug,
        _order_amount: basePriceIdr,
      });
      if (!vRes?.ok) {
        await rollbackClaimedPromo();
        return {
          ok: false as const,
          error: String(vRes?.error || "Kode voucher tidak dapat digunakan."),
        };
      }
      discountIdr = Math.min(Math.max(0, Number(vRes.discount_idr ?? 0)), Math.max(0, basePriceIdr - 1000));
      appliedVoucher = String(vRes.code);
    }

    const subtotalAfterDiscount = Math.max(100, basePriceIdr - discountIdr);
    const adminFeeIdr =
      !payWithBalance && qrisCfg
        ? computeNataTieredAdminFee(
            subtotalAfterDiscount,
            activeFeeTiers,
            qrisCfg.adminFeeFlatIdr,
            qrisCfg.adminFeePercent,
          )
        : 0;
    const baseTagihan = subtotalAfterDiscount + adminFeeIdr;
    if(data.expectedTotalIdr!==undefined&&data.expectedTotalIdr!==baseTagihan){
      await rollbackClaimedPromo();
      return {ok:false as const,error:"Harga atau biaya berubah. Muat ulang dan periksa total terbaru sebelum membayar."};
    }

    if (payWithBalance && currentMember && currentMember.balanceIdr < baseTagihan) {
      await rollbackClaimedPromo();
      return {
        ok: false as const,
        error: `Saldo Anda Rp${currentMember.balanceIdr.toLocaleString("id-ID")} belum mencukupi total Rp${baseTagihan.toLocaleString("id-ID")}. Silakan isi saldo terlebih dahulu.`,
      };
    }

    if (!payWithBalance && qrisCfg && (baseTagihan < qrisCfg.minAmountIdr || baseTagihan > qrisCfg.maxAmountIdr)) {
      await rollbackClaimedPromo();
      return {
        ok: false as const,
        error:
          baseTagihan < qrisCfg.minAmountIdr
            ? `Total pembayaran QRIS minimal Rp${qrisCfg.minAmountIdr.toLocaleString("id-ID")} (produk ini Rp${baseTagihan.toLocaleString("id-ID")}). Gunakan Saldo Member untuk nominal di bawah Rp${qrisCfg.minAmountIdr.toLocaleString("id-ID")}.`
            : `Total pembayaran QRIS maksimal Rp${qrisCfg.maxAmountIdr.toLocaleString("id-ID")}.`,
      };
    }

    const now = new Date();
    // Nama pemilik e-wallet hanya dari cache cek nama server (abaikan nickname kiriman browser untuk E-Wallet)
    let resolvedNickname: string | null = data.nickname?.trim() || null;
    if (game.category === "ewallet") {
      const { peekNataEwalletOwnerName } = await import("./ewallet-owner.server");
      resolvedNickname = peekNataEwalletOwnerName(sku.brand, target.userId);
    } else if (game.input_mode === "pln_meter") {
      // Nama pelanggan PLN hanya dari hasil cek server (bukan kiriman browser)
      resolvedNickname = plnVerifiedName;
    }
    const invoiceNumber = `NATA-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const guestToken = randomBytes(32).toString("base64url");
    const accessTokenHash = sha256Hex(guestToken);
    const provisionalExpiry = new Date(
      Date.now() + (qrisCfg?.expiryMinutes ?? 15) * 60_000,
    ).toISOString();

    const insertPayload: Record<string, unknown> = {
      invoice_number: invoiceNumber,
      idempotency_key: data.idempotencyKey,
      access_token_hash: accessTokenHash,
      guest_whatsapp: cleanWa,
      guest_email: data.email?.trim() || null,
      game_slug: game.slug,
      game_name: game.name,
      buyer_sku_code: sku.buyer_sku_code,
      product_name: sku.display_name,
      category: sku.category,
      brand: sku.brand,
      target_user_id: target.userId,
      target_zone_id: target.zoneId,
      target_combined: target.combined,
      target_nickname: resolvedNickname,
      base_price_idr: basePriceIdr,
      discount_idr: discountIdr,
      voucher_code: appliedVoucher,
      flash_sale_id: flashSaleId,
      admin_fee_idr: adminFeeIdr,
      unique_code: 0,
      payable_amount_idr: baseTagihan,
      max_cost_idr: sku.max_cost_idr,
      payment_provider: payWithBalance ? "nata_member_balance" : "nata_shopeepay_qris",
      payment_status: "waiting_payment",
      fulfillment_status: "queued",
      client_ip: ip,
      expired_at: provisionalExpiry,
      ...(currentMember ? { member_id: currentMember.id } : {}),
    };

    let { data: inserted, error: insErr } = await sb
      .from("nata_orders")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insErr && !payWithBalance && /member_id/i.test(String(insErr.message ?? ""))) {
      delete insertPayload.member_id;
      const retry = await sb.from("nata_orders").insert(insertPayload).select("*").single();
      inserted = retry.data;
      insErr = retry.error;
    }

    if (insErr || !inserted) {
      await rollbackClaimedPromo();
      return {
        ok: false as const,
        error: "Gagal membuat pesanan baru. Muat ulang halaman lalu coba kembali.",
      };
    }

    // JALUR 1: Pembayaran Instan Menggunakan Saldo Member NataGamestore (Atomik FOR UPDATE)
    if (payWithBalance && currentMember) {
      const { data: payRes, error: payErr } = await sb.rpc("nata_pay_order_with_balance", {
        _order_id: inserted.id,
        _member_id: currentMember.id,
      });

      if (payErr || !payRes?.ok) {
        await rollbackClaimedPromo();
        await sb
          .from("nata_orders")
          .update({
            payment_status: "cancelled",
            admin_note: `Pembayaran saldo ditolak: ${String(payRes?.code || payErr?.message || "UNKNOWN").slice(0, 120)}`,
            updated_at: new Date().toISOString(),
          })
          .eq("id", inserted.id);

        if (payRes?.code === "INSUFFICIENT_BALANCE") {
          const avail = Number(payRes.available_balance_idr ?? 0);
          return {
            ok: false as const,
            error: `Saldo tidak mencukupi. Sisa saldo Anda Rp${avail.toLocaleString("id-ID")}, dibutuhkan Rp${baseTagihan.toLocaleString("id-ID")}.`,
          };
        }
        return {
          ok: false as const,
          error: String(payRes?.error || "Pembayaran dengan saldo gagal diproses. Pastikan migrasi dompet sudah diterapkan."),
        };
      }

      const { enqueueNataDispatch } = await import("../job-queue.server");
      if (!await enqueueNataDispatch(String(inserted.id))) await dispatchNataOrderToDigiflazz(String(inserted.id));
      const { data: refreshed } = await sb
        .from("nata_orders")
        .select("*")
        .eq("id", inserted.id)
        .maybeSingle();

      return {
        ok: true as const,
        invoiceNumber: String((refreshed ?? inserted).invoice_number),
        guestToken,
        order: toGuestOrderView(refreshed ?? inserted),
        balanceAfterIdr: Number(payRes.balance_after_idr ?? 0),
      };
    }

    // JALUR 2: Guest Checkout QRIS Dinamis ShopeePay NataGamestore
    const issued = await issueNataDynamicQris({
      cfg: qrisCfg!,
      orderId: String(inserted.id),
      baseAmountIdr: baseTagihan,
      verifyToken: true,
    });

    if (!issued.ok) {
      await rollbackClaimedPromo();
      await sb
        .from("nata_orders")
        .update({ payment_status: "cancelled", admin_note: `QRIS gagal terbit: ${issued.code}` })
        .eq("id", inserted.id);
      return { ok: false as const, error: issued.message };
    }

    const { data: finalized, error: updErr } = await sb
      .from("nata_orders")
      .update({
        qr_reservation_id: issued.reservationId,
        unique_code: issued.uniqueCode,
        payable_amount_idr: issued.payableAmountIdr,
        qr_payload: issued.qrPayload,
        expired_at: issued.expiredAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inserted.id)
      .select("*")
      .single();

    if (updErr || !finalized) {
      return { ok: false as const, error: "Gagal menyimpan data QRIS pembayaran." };
    }
    const { scheduleNataScan } = await import("../job-queue.server");
    await scheduleNataScan();

    return {
      ok: true as const,
      invoiceNumber: String(finalized.invoice_number),
      guestToken,
      order: toGuestOrderView(finalized),
    };
  });

/** Ambil detail invoice & QRIS + jalankan polling status pembayaran/fulfillment otomatis. */
export const getNataGuestInvoice = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        invoiceNumber: z
          .string()
          .trim()
          .min(6)
          .max(40)
          .regex(/^NATA-[0-9A-Z-]+$/i),
        guestToken: z.string().trim().max(128).optional(),
        whatsappLast4: z.string().trim().regex(/^[0-9]{4}$/).optional(),
        triggerCheck: z.boolean().optional().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { timingSafeEqual },
      { supabaseAdmin },
      { checkNataRateLimit, getNataClientIp, sha256Hex },
      { loadNataBrandSettingsServer },
      { checkAndSettleNataOrderQris },
      { dispatchNataOrderToDigiflazz, pollNataPendingDigiflazzOrder },
    ] = await Promise.all([
      import("node:crypto"),
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./brand.server"),
      import("./qris.server"),
      import("./digiflazz.server"),
    ]);

    const sb = supabaseAdmin as any;
    const ip = getNataClientIp() ?? "anon";
    const inv = data.invoiceNumber.toUpperCase();

    if (!(await checkNataRateLimit("guest.invoice.view", `${ip}:${inv}`, 40, 60))) {
      return { ok: false as const, error: "Terlalu banyak permintaan pengecekan. Tunggu sebentar." };
    }

    const { data: row } = await sb.from("nata_orders").select("*").eq("invoice_number", inv).maybeSingle();
    if (!row) {
      return { ok: false as const, error: "Nomor invoice tidak ditemukan." };
    }

    let authorized = false;
    if (data.guestToken) {
      const providedHash = Buffer.from(sha256Hex(data.guestToken), "utf8");
      const storedHash = Buffer.from(String(row.access_token_hash ?? ""), "utf8");
      if (providedHash.length === storedHash.length && timingSafeEqual(providedHash, storedHash)) {
        authorized = true;
      }
    }
    if (!authorized && data.whatsappLast4) {
      const wa = String(row.guest_whatsapp ?? "");
      if (wa.length >= 4 && wa.slice(-4) === data.whatsappLast4) {
        authorized = true;
      }
    }
    if (!authorized) {
      // Zero-Trust Anti-IDOR: hanya izinkan auto-akses member pada order milik `member_id` sendiri
      // (tidak lagi mencocokkan guest_whatsapp agar registrasi WA tanpa OTP tidak bisa mencuri SN tamu)
      const { readCurrentNataMember } = await import("./member.server");
      const currentMember = await readCurrentNataMember();
      if (currentMember && row.member_id && String(row.member_id) === currentMember.id) {
        authorized = true;
      }
    }

    if (!authorized) {
      return {
        ok: false as const,
        needsVerification: true as const,
        error: "Masukkan 4 digit terakhir nomor WhatsApp pemesan untuk membuka invoice ini.",
      };
    }

    let currentRow = row;

    if (data.triggerCheck && currentRow.payment_status === "waiting_payment" && currentRow.qr_reservation_id) {
      const expired = Date.parse(String(currentRow.expired_at)) <= Date.now();
      const checkRes = await checkAndSettleNataOrderQris({
        orderId: String(currentRow.id),
        reservationId: String(currentRow.qr_reservation_id),
        payableAmountIdr: Number(currentRow.payable_amount_idr),
        createdAtIso: String(currentRow.created_at),
      }, !expired);

      if (checkRes.paid) {
        const { enqueueNataDispatch } = await import("../job-queue.server");
        if (!await enqueueNataDispatch(String(currentRow.id))) await dispatchNataOrderToDigiflazz(String(currentRow.id));
      } else if (expired && checkRes.checked && !checkRes.error) {
        await sb
          .from("nata_orders")
          .update({ payment_status: "expired", updated_at: new Date().toISOString() })
          .eq("id", currentRow.id)
          .eq("payment_status", "waiting_payment");
      }

      const { data: refreshed } = await sb.from("nata_orders").select("*").eq("id", currentRow.id).maybeSingle();
      if (refreshed) currentRow = refreshed;
    }

    if (
      data.triggerCheck &&
      currentRow.payment_status === "paid" &&
      ((currentRow.fulfillment_status === "queued" && Date.now() - Date.parse(currentRow.updated_at) > 10_000) ||
        currentRow.fulfillment_status === "pending" ||
        currentRow.fulfillment_status === "dispatching")
    ) {
      await pollNataPendingDigiflazzOrder(String(currentRow.id));
      const { data: refreshed } = await sb.from("nata_orders").select("*").eq("id", currentRow.id).maybeSingle();
      if (refreshed) currentRow = refreshed;
    }

    // Lazy cek nama pemilik E-Wallet (DANA/GoPay) sekali per pesanan bila belum tersimpan
    const createdAtMs = Date.parse(String(currentRow.created_at ?? ""));
    if (
      !String(currentRow.target_nickname ?? "").trim() &&
      /e-?money|e-?wallet/i.test(String(currentRow.category ?? "")) &&
      (currentRow.payment_status === "waiting_payment" || currentRow.payment_status === "paid") &&
      Number.isFinite(createdAtMs) &&
      Date.now() - createdAtMs < 24 * 3600_000
    ) {
      try {
        const { isNataEwalletOwnerCheckSupported, peekNataEwalletOwnerName, resolveNataEwalletOwnerName } =
          await import("./ewallet-owner.server");
        const orderBrand = String(currentRow.brand ?? "");
        const orderTarget = String(currentRow.target_user_id ?? "");
        const persistOwnerName = async (name: string) => {
          await sb
            .from("nata_orders")
            .update({ target_nickname: name, updated_at: new Date().toISOString() })
            .eq("id", currentRow.id)
            .is("target_nickname", null);
        };

        let ownerName = peekNataEwalletOwnerName(orderBrand, orderTarget);
        if (!ownerName && (await isNataEwalletOwnerCheckSupported(orderBrand))) {
          const [perOrder, globalHour] = await Promise.all([
            checkNataRateLimit("ewallet.owner.order", String(currentRow.id), 2, 3600),
            checkNataRateLimit("ewallet.owner.inquiry.global", "all", 600, 3600),
          ]);
          if (perOrder && globalHour) {
            const lookup = resolveNataEwalletOwnerName(orderBrand, orderTarget).then(async (res) => {
              if (res.status === "found") {
                await persistOwnerName(res.name).catch(() => undefined);
                return res.name;
              }
              return null;
            });
            // Batasi waktu tunggu invoice; bila belum selesai, hasil tetap tersimpan untuk polling berikutnya
            ownerName = await Promise.race([
              lookup,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
            ]);
          }
        } else if (ownerName) {
          await persistOwnerName(ownerName);
        }

        if (ownerName) {
          currentRow = { ...currentRow, target_nickname: ownerName };
        }
      } catch {
        // Cek nama pemilik bersifat opsional; jangan ganggu tampilan invoice
      }
    }

    const brand = await loadNataBrandSettingsServer();
    return {
      ok: true as const,
      brand,
      order: toGuestOrderView(currentRow),
    };
  });

/** Lacak pesanan tanpa login (Nomor Invoice + 4 digit akhir WhatsApp) beserta penyegaran status langsung. */
export const trackNataGuestOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        invoiceNumber: z.string().trim().min(6).max(40),
        whatsappLast4: z.string().trim().regex(/^[0-9]{4}$/, "Masukkan 4 digit terakhir nomor WhatsApp."),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { supabaseAdmin },
      { checkNataRateLimit, getNataClientIp },
      { checkAndSettleNataOrderQris },
      { dispatchNataOrderToDigiflazz, pollNataPendingDigiflazzOrder },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./qris.server"),
      import("./digiflazz.server"),
    ]);
    const sb = supabaseAdmin as any;
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("guest.order.track", ip, 15, 300))) {
      return { ok: false as const, error: "Terlalu banyak pencarian. Tunggu beberapa menit." };
    }

    const inv = data.invoiceNumber.trim().toUpperCase();
    const { data: row } = await sb.from("nata_orders").select("*").eq("invoice_number", inv).maybeSingle();

    const wa = String(row?.guest_whatsapp ?? "");
    // Pesan error seragam (anti invoice existence oracle)
    if (!row || wa.length < 4 || wa.slice(-4) !== data.whatsappLast4) {
      return {
        ok: false as const,
        error: "Pesanan tidak ditemukan atau 4 digit terakhir WhatsApp tidak cocok.",
      };
    }

    let currentRow = row;
    if (currentRow.payment_status === "waiting_payment" && currentRow.qr_reservation_id) {
      const checkRes = await checkAndSettleNataOrderQris({
        orderId: String(currentRow.id),
        reservationId: String(currentRow.qr_reservation_id),
        payableAmountIdr: Number(currentRow.payable_amount_idr),
        createdAtIso: String(currentRow.created_at),
      });
      if (checkRes.paid) {
        await dispatchNataOrderToDigiflazz(String(currentRow.id));
      } else if (checkRes.checked && !checkRes.error && Date.parse(String(currentRow.expired_at)) <= Date.now()) {
        await sb
          .from("nata_orders")
          .update({ payment_status: "expired", updated_at: new Date().toISOString() })
          .eq("id", currentRow.id)
          .eq("payment_status", "waiting_payment");
      }
      const { data: refreshed } = await sb.from("nata_orders").select("*").eq("id", currentRow.id).maybeSingle();
      if (refreshed) currentRow = refreshed;
    }

    if (
      currentRow.payment_status === "paid" &&
      (currentRow.fulfillment_status === "queued" ||
        currentRow.fulfillment_status === "pending" ||
        currentRow.fulfillment_status === "dispatching")
    ) {
      await pollNataPendingDigiflazzOrder(String(currentRow.id));
      const { data: refreshed } = await sb.from("nata_orders").select("*").eq("id", currentRow.id).maybeSingle();
      if (refreshed) currentRow = refreshed;
    }

    return { ok: true as const, order: toGuestOrderView(currentRow) };
  });

/** Daftar harga publik real-time untuk halaman `/daftar-harga`. */
export const listNataPublicPriceList = createServerFn({ method: "GET" }).handler(async () => {
  const [
    { supabaseAdmin },
    { loadNataBrandSettingsServer },
    { loadNataResolvedCatalog, matchSkusForGame },
  ] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./brand.server"),
    import("./digiflazz.server"),
  ]);
  const sb = supabaseAdmin as any;

  const [brand, gamesRes, catalog] = await Promise.all([
    loadNataBrandSettingsServer(),
    sb.from("nata_games").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
    loadNataResolvedCatalog(),
  ]);

  const games: NataGameItem[] = (gamesRes.data ?? []).map(mapGameRow);

  // Petakan tiap buyer_sku_code ke slug halaman top-up spesifik agar tombol "Beli" langsung presisi
  const genericSlugs = new Set(["pulsa", "paket-data", "ewallet"]);
  const orderedGames = [
    ...games.filter((g) => !genericSlugs.has(g.slug)),
    ...games.filter((g) => genericSlugs.has(g.slug)),
  ];
  const skuToGameSlug = new Map<string, string>();
  for (const g of orderedGames) {
    for (const matched of matchSkusForGame(g, catalog.items)) {
      if (!skuToGameSlug.has(matched.buyer_sku_code)) {
        skuToGameSlug.set(matched.buyer_sku_code, g.slug);
      }
    }
  }

  const rows = catalog.items.map((sku) => ({
    buyer_sku_code: sku.buyer_sku_code,
    display_name: sku.display_name,
    brand: sku.brand,
    category: sku.category,
    sub_group: sku.sub_group,
    game_slug: skuToGameSlug.get(sku.buyer_sku_code) ?? null,
    selling_price_idr: sku.flash_sale ? sku.flash_sale.promo_price_idr : sku.selling_price_idr,
    availability: sku.availability,
    start_cut_off: sku.start_cut_off,
    end_cut_off: sku.end_cut_off,
    is_flash_sale: Boolean(sku.flash_sale),
  }));

  return {
    brand,
    games: games.map((g: NataGameItem) => ({ slug: g.slug, name: g.name, category: g.category })),
    serviceActive: catalog.serviceActive,
    depositBlocked: catalog.depositBlocked,
    rows,
  };
});

/** Pendaftaran tim turnamen komunitas (atomik anti race-condition & rate-limited). */
export const registerNataTournamentTeam = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        tournamentId: z.string().uuid(),
        teamName: z.string().trim().min(2, "Nama tim minimal 2 karakter.").max(60),
        captainName: z.string().trim().min(2, "Nama kapten minimal 2 karakter.").max(80),
        whatsapp: z.string().trim().min(9).max(24),
        captainGameId: z.string().trim().min(3, "User ID kapten wajib diisi.").max(64),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { checkNataRateLimit, getNataClientIp }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("tournament.register", ip, 6, 300))) {
      return { ok: false as const, error: "Terlalu banyak pendaftaran. Coba beberapa menit lagi." };
    }
    if (!isValidIndonesianWhatsapp(data.whatsapp)) {
      return { ok: false as const, error: "Nomor WhatsApp harus format Indonesia diawali 08." };
    }
    const cleanWa = normalizeWhatsappNumber(data.whatsapp);
    const { data: rpcRes, error } = await (supabaseAdmin as any).rpc("nata_register_tournament_team", {
      _tournament_id: data.tournamentId,
      _team_name: data.teamName,
      _captain_name: data.captainName,
      _whatsapp: cleanWa,
      _captain_game_id: data.captainGameId,
      _client_ip: ip,
    });
    if (error || !rpcRes) {
      return { ok: false as const, error: "Gagal memproses pendaftaran turnamen saat ini." };
    }
    if (!rpcRes.ok) {
      return { ok: false as const, error: String(rpcRes.error || "Pendaftaran ditolak.") };
    }
    return {
      ok: true as const,
      registeredTeams: Number(rpcRes.registered_teams ?? 0),
      maxTeams: Number(rpcRes.max_teams ?? 16),
    };
  });

/** Status login Member NataGamestore + riwayat transaksi terisolasi milik `member_id` sendiri (anti-IDOR). */
export const getNataMemberState = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { readCurrentNataMember }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./member.server"),
  ]);
  const member = await readCurrentNataMember();
  if (!member) {
    return { authenticated: false as const, member: null, recentOrders: [] as NataGuestOrderView[] };
  }
  const { data: rows } = await (supabaseAdmin as any)
    .from("nata_orders")
    .select("*")
    .eq("member_id", member.id)
    .order("created_at", { ascending: false })
    .limit(25);

  return {
    authenticated: true as const,
    member,
    recentOrders: (rows ?? []).map(toGuestOrderView),
  };
});

/** Daftar akun Member NataGamestore (WhatsApp + kata sandi scrypt, opsional). */
export const registerNataMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        displayName: z.string().trim().min(2, "Nama minimal 2 karakter.").max(60),
        whatsapp: z.string().trim().min(9).max(24),
        email: z.string().trim().email().max(120).optional().or(z.literal("")),
        password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(128),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, memberMod] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./member.server"),
    ]);
    const ip = auth.getNataClientIp() ?? "anon";
    const [allowedShort, allowedDaily] = await Promise.all([
      auth.checkNataRateLimit("member.register", ip, 4, 600),
      auth.checkNataRateLimit("member.register.day", ip, 10, 86_400),
    ]);
    if (!allowedShort || !allowedDaily) {
      return { ok: false as const, error: "Terlalu banyak percobaan pendaftaran. Coba lagi nanti." };
    }
    if (!isValidIndonesianWhatsapp(data.whatsapp)) {
      return { ok: false as const, error: "Masukkan nomor WhatsApp Indonesia valid diawali 08." };
    }
    const cleanWa = normalizeWhatsappNumber(data.whatsapp);
    const sb = supabaseAdmin as any;
    const { data: created, error } = await sb
      .from("nata_members")
      .insert({
        whatsapp: cleanWa,
        email: data.email?.trim().toLowerCase() || null,
        display_name: data.displayName.trim(),
        password_hash: memberMod.hashNataPassword(data.password),
        points: 100, // Bonus selamat datang member baru
        is_active: true,
        last_login_at: new Date().toISOString(),
      })
      .select("id, whatsapp, email, display_name, points")
      .single();

    if (error || !created) {
      return {
        ok: false as const,
        error: "Pendaftaran tidak dapat dilanjutkan. Jika nomor WhatsApp atau email sudah terdaftar, silakan langsung masuk.",
      };
    }

    await memberMod.createNataMemberSession(String(created.id));
    return {
      ok: true as const,
      member: {
        id: String(created.id),
        whatsapp: String(created.whatsapp),
        whatsappMasked: maskWhatsappNumber(String(created.whatsapp)),
        email: typeof created.email === "string" ? created.email : null,
        displayName: String(created.display_name),
        points: Number(created.points ?? 0),
        balanceIdr: 0,
      },
    };
  });

/** Masuk akun Member NataGamestore (WhatsApp atau Email + kata sandi scrypt). */
export const loginNataMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        identifier: z.string().trim().min(5).max(120),
        password: z.string().min(6).max(128),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, auth, memberMod] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./member.server"),
    ]);
    const ip = auth.getNataClientIp() ?? "anon";
    const idClean = data.identifier.trim();
    const [allowedPair, allowedIp] = await Promise.all([
      auth.checkNataRateLimit("member.login", `${ip}:${idClean.toLowerCase()}`, 8, 300),
      auth.checkNataRateLimit("member.login.ip", ip, 20, 300),
    ]);
    if (!allowedPair || !allowedIp) {
      return { ok: false as const, error: "Terlalu banyak percobaan masuk. Tunggu 5 menit." };
    }

    const sb = supabaseAdmin as any;
    const isEmail = idClean.includes("@");
    const lookupCol = isEmail ? "email" : "whatsapp";
    const lookupVal = isEmail ? idClean.toLowerCase() : normalizeWhatsappNumber(idClean);

    let { data: row, error: loginErr } = await sb
      .from("nata_members")
      .select("id, whatsapp, email, display_name, points, balance_idr, password_hash, is_active")
      .eq(lookupCol, lookupVal)
      .maybeSingle();

    if (loginErr && /balance_idr/i.test(String(loginErr.message ?? ""))) {
      const retry = await sb
        .from("nata_members")
        .select("id, whatsapp, email, display_name, points, password_hash, is_active")
        .eq(lookupCol, lookupVal)
        .maybeSingle();
      row = retry.data;
    }

    // Selalu eksekusi scrypt untuk mencegah timing side-channel enumerasi nomor WA/email
    const passwordOk = memberMod.verifyNataPassword(
      data.password,
      row?.password_hash ? String(row.password_hash) : auth.DUMMY_NATA_SCRYPT_HASH,
    );
    if (!row || !row.is_active || !passwordOk) {
      return { ok: false as const, error: "Nomor WhatsApp / email atau kata sandi salah." };
    }

    await memberMod.createNataMemberSession(String(row.id));
    await sb
      .from("nata_members")
      .update({ last_login_at: new Date().toISOString() })
      .eq("id", row.id);

    return {
      ok: true as const,
      member: {
        id: String(row.id),
        whatsapp: String(row.whatsapp),
        whatsappMasked: maskWhatsappNumber(String(row.whatsapp)),
        email: typeof row.email === "string" ? row.email : null,
        displayName: String(row.display_name),
        points: Number(row.points ?? 0),
        balanceIdr: Math.max(0, Number(row.balance_idr ?? 0)),
      },
    };
  });

export const logoutNataMemberFn = createServerFn({ method: "POST" }).handler(async () => {
  const { clearNataMemberSession } = await import("./member.server");
  await clearNataMemberSession();
  return { ok: true as const };
});

/** Muat detail Dompet Saldo Member (saldo real-time, riwayat mutasi ledger, & daftar top-up QRIS). */
export const getNataMemberWalletFn = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { readCurrentNataMember }, { isNataQrisReady, loadNataQrisConfig }] =
    await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./member.server"),
      import("./qris.server"),
    ]);

  const member = await readCurrentNataMember();
  if (!member) {
    return { authenticated: false as const };
  }

  const sb = supabaseAdmin as any;
  const [qrisCfg, ledgerRes, topupsRes] = await Promise.all([
    loadNataQrisConfig(),
    sb
      .from("nata_member_wallet_ledger")
      .select("id, entry_type, amount_idr, balance_before_idr, balance_after_idr, note, created_at")
      .eq("member_id", member.id)
      .order("created_at", { ascending: false })
      .limit(20)
      .then((r: any) => r)
      .catch(() => ({ data: [] })),
    sb
      .from("nata_member_topups")
      .select(
        "id, topup_number, base_amount_idr, unique_code, payable_amount_idr, status, qr_payload, payment_issuer, paid_at, expires_at, created_at",
      )
      .eq("member_id", member.id)
      .order("created_at", { ascending: false })
      .limit(8)
      .then((r: any) => r)
      .catch(() => ({ data: [] })),
  ]);

  const ledger: Array<{
    id: string;
    entry_type: "topup_qris" | "order_debit" | "order_refund" | "admin_credit" | "admin_debit";
    amount_idr: number;
    balance_before_idr: number;
    balance_after_idr: number;
    note: string;
    created_at: string;
  }> = (ledgerRes?.data ?? []).map((row: any) => ({
    id: String(row.id),
    entry_type: row.entry_type,
    amount_idr: Number(row.amount_idr ?? 0),
    balance_before_idr: Number(row.balance_before_idr ?? 0),
    balance_after_idr: Number(row.balance_after_idr ?? 0),
    note: String(row.note ?? ""),
    created_at: String(row.created_at),
  }));

  const topups: Array<{
    id: string;
    topup_number: string;
    base_amount_idr: number;
    unique_code: number;
    payable_amount_idr: number;
    status: "pending" | "paid" | "expired" | "cancelled";
    qr_payload: string | null;
    payment_issuer: string | null;
    paid_at: string | null;
    expires_at: string;
    created_at: string;
  }> = (topupsRes?.data ?? []).map((row: any) => ({
    id: String(row.id),
    topup_number: String(row.topup_number),
    base_amount_idr: Number(row.base_amount_idr ?? 0),
    unique_code: Number(row.unique_code ?? 0),
    payable_amount_idr: Number(row.payable_amount_idr ?? 0),
    status: row.status,
    qr_payload: typeof row.qr_payload === "string" ? row.qr_payload : null,
    payment_issuer: typeof row.payment_issuer === "string" ? row.payment_issuer : null,
    paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
    expires_at: String(row.expires_at),
    created_at: String(row.created_at),
  }));

  return {
    authenticated: true as const,
    balanceIdr: member.balanceIdr,
    qrisReady: isNataQrisReady(qrisCfg),
    qrisMerchantLabel: qrisCfg?.merchantLabel ?? "NataGamestore QRIS",
    qrisMinTopup: Math.max(5000, qrisCfg?.minAmountIdr ?? 5000),
    qrisMaxTopup: qrisCfg?.maxAmountIdr ?? 500_000,
    ledger,
    topups,
  };
});

/** Buat tagihan Isi Saldo Member via QRIS Dinamis NataGamestore (sidecar port 3046). */
export const createNataMemberTopupFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        amountIdr: z.number().int().min(5000).max(5_000_000),
        idempotencyKey: z.string().trim().min(8).max(80),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { randomBytes },
      { checkNataRateLimit, getNataClientIp },
      { readCurrentNataMember },
      { isNataQrisReady, issueNataMemberTopupQris, loadNataQrisConfig },
    ] = await Promise.all([
      import("node:crypto"),
      import("./auth.server"),
      import("./member.server"),
      import("./qris.server"),
    ]);

    const member = await readCurrentNataMember();
    if (!member) {
      return { ok: false as const, error: "Sesi member tidak ditemukan. Silakan masuk terlebih dahulu." };
    }

    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("member.topup.create", `${member.id}:${ip}`, 8, 300))) {
      return { ok: false as const, error: "Terlalu banyak permintaan isi saldo dalam 5 menit. Tunggu sebentar." };
    }

    const qrisCfg = await loadNataQrisConfig();
    if (!isNataQrisReady(qrisCfg)) {
      return { ok: false as const, error: "Pembayaran QRIS NataGamestore belum aktif. Hubungi CS WhatsApp." };
    }

    // Anti-DoS Pool Kode Unik QRIS: batasi maks 2 tagihan isi saldo pending aktif per member
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count: activeTopupCount } = await (supabaseAdmin as any)
      .from("nata_member_topups")
      .select("id", { count: "exact", head: true })
      .eq("member_id", member.id)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString());
    if (Number(activeTopupCount ?? 0) >= 2) {
      return {
        ok: false as const,
        error: "Anda masih memiliki 2 tagihan isi saldo aktif yang belum dibayar. Selesaikan dulu atau tunggu kedaluwarsa.",
      };
    }

    const now = new Date();
    const topupNumber = `NTUP-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}-${randomBytes(3).toString("hex").toUpperCase()}`;

    const issued = await issueNataMemberTopupQris({
      cfg: qrisCfg,
      memberId: member.id,
      topupNumber,
      idempotencyKey: data.idempotencyKey,
      baseAmountIdr: data.amountIdr,
      clientIp: ip,
      verifyToken: true,
    });

    if (!issued.ok) {
      return { ok: false as const, error: issued.message };
    }

    const { scheduleNataScan } = await import("../job-queue.server");
    await scheduleNataScan();

    return {
      ok: true as const,
      topup: {
        id: issued.topupId,
        topup_number: issued.topupNumber,
        base_amount_idr: issued.baseAmountIdr,
        unique_code: issued.uniqueCode,
        payable_amount_idr: issued.payableAmountIdr,
        status: "pending" as const,
        qr_payload: issued.qrPayload,
        payment_issuer: null,
        paid_at: null,
        expires_at: issued.expiredAt,
        created_at: issued.createdAt,
      },
    };
  });

/** Cek & lunasi mutasi Top-Up Saldo Member (anti-IDOR: wajib milik member yang login). */
export const checkNataMemberTopupStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        topupId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [
      { supabaseAdmin },
      { checkNataRateLimit, getNataClientIp },
      { readCurrentNataMember },
      { checkAndSettleNataMemberTopupQris },
    ] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
      import("./member.server"),
      import("./qris.server"),
    ]);

    const member = await readCurrentNataMember();
    if (!member) {
      return { ok: false as const, error: "Sesi member tidak aktif." };
    }

    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("member.topup.check", `${member.id}:${ip}`, 40, 60))) {
      return { ok: false as const, error: "Terlalu banyak pengecekan. Tunggu beberapa detik." };
    }

    const sb = supabaseAdmin as any;
    const { data: row } = await sb
      .from("nata_member_topups")
      .select("*")
      .eq("id", data.topupId)
      .eq("member_id", member.id)
      .maybeSingle();

    if (!row) {
      return { ok: false as const, error: "Tagihan isi saldo tidak ditemukan." };
    }

    let paid = row.status === "paid";
    let status = String(row.status);
    let balanceIdr = member.balanceIdr;

    if (row.status === "pending") {
      const expired = Date.parse(String(row.expires_at)) <= Date.now();
      const checkRes = await checkAndSettleNataMemberTopupQris({
        topupId: String(row.id),
        payableAmountIdr: Number(row.payable_amount_idr),
        createdAtIso: String(row.created_at),
      }, !expired);

      if (checkRes.paid) {
        paid = true;
        status = "paid";
        if (typeof checkRes.balanceAfterIdr === "number") {
          balanceIdr = checkRes.balanceAfterIdr;
        } else {
          const { data: freshMem } = await sb
            .from("nata_members")
            .select("balance_idr")
            .eq("id", member.id)
            .maybeSingle();
          if (freshMem?.balance_idr != null) {
            balanceIdr = Number(freshMem.balance_idr);
          }
        }
      } else if (expired && checkRes.checked && !checkRes.error) {
        await sb
          .from("nata_member_topups")
          .update({ status: "expired", updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "pending");
        status = "expired";
      }
    } else if (paid) {
      const { data: freshMem } = await sb
        .from("nata_members")
        .select("balance_idr")
        .eq("id", member.id)
        .maybeSingle();
      if (freshMem?.balance_idr != null) {
        balanceIdr = Number(freshMem.balance_idr);
      }
    }

    return {
      ok: true as const,
      paid,
      status,
      balanceIdr,
    };
  });

/** Katalog hadiah tukar Nata Poin & riwayat klaim milik member aktif (anti-IDOR). */
export const listNataMemberRewardsFn = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { readCurrentNataMember }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./member.server"),
  ]);
  const sb = supabaseAdmin as any;
  const member = await readCurrentNataMember();

  const [itemsRes, claimsRes] = await Promise.all([
    sb
      .from("nata_reward_items")
      .select("id, title, description, points_cost, stock_remaining, is_active")
      .eq("is_active", true)
      .order("points_cost", { ascending: true })
      .limit(30)
      .then((r: any) => r, () => ({ data: [] })),
    member
      ? sb
          .from("nata_reward_redemptions")
          .select("id, item_id, points_spent, status, target_note, created_at, nata_reward_items(title)")
          .eq("member_id", member.id)
          .order("created_at", { ascending: false })
          .limit(15)
          .then((r: any) => r, () => ({ data: [] }))
      : Promise.resolve({ data: [] }),
  ]);

  const items: Array<{
    id: string;
    title: string;
    description: string;
    pointsCost: number;
    stockRemaining: number | null;
  }> = (itemsRes?.data ?? []).map((it: any) => ({
    id: String(it.id),
    title: String(it.title),
    description: String(it.description ?? ""),
    pointsCost: Number(it.points_cost ?? 0),
    stockRemaining: it.stock_remaining != null ? Number(it.stock_remaining) : null,
  }));

  const redemptions: Array<{
    id: string;
    rewardTitle: string;
    pointsSpent: number;
    status: string;
    targetNote: string;
    createdAt: string;
  }> = (claimsRes?.data ?? []).map((c: any) => {
    const joinedItem = Array.isArray(c.nata_reward_items) ? c.nata_reward_items[0] : c.nata_reward_items;
    return {
      id: String(c.id),
      rewardTitle: String(joinedItem?.title ?? c.reward_title ?? "Hadiah Nata Poin"),
      pointsSpent: Number(c.points_spent ?? 0),
      status: String(c.status ?? "pending"),
      targetNote: String(c.target_note ?? ""),
      createdAt: String(c.created_at ?? ""),
    };
  });

  return {
    authenticated: Boolean(member),
    points: member?.points ?? 0,
    items,
    redemptions,
  };
});

/** Tukar Nata Poin dengan hadiah secara atomik FOR UPDATE (`nata_redeem_member_points_atomic`). */
export const redeemNataMemberRewardFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        itemId: z.string().uuid(),
        targetNote: z.string().trim().min(3, "Isi catatan tujuan hadiah (ID Game / nomor WA).").max(160),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { checkNataRateLimit, getNataClientIp }, { readCurrentNataMember }] =
      await Promise.all([
        import("@/integrations/supabase/client.server"),
        import("./auth.server"),
        import("./member.server"),
      ]);

    const member = await readCurrentNataMember();
    if (!member) {
      return { ok: false as const, error: "Silakan masuk ke akun member terlebih dahulu." };
    }
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("member.reward.redeem", `${member.id}:${ip}`, 5, 300))) {
      return { ok: false as const, error: "Terlalu banyak permintaan tukar poin. Coba lagi nanti." };
    }

    const sb = supabaseAdmin as any;
    const { data: rpcRows, error } = await sb.rpc("nata_redeem_member_points_atomic", {
      p_member_id: member.id,
      p_item_id: data.itemId,
      p_target_note: data.targetNote,
    });

    const res = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (error || !res?.ok) {
      const code = String(res?.reason_code ?? "");
      if (code === "INSUFFICIENT_POINTS") {
        return { ok: false as const, error: "Saldo Nata Poin Anda belum mencukupi untuk hadiah ini." };
      }
      if (code === "OUT_OF_STOCK") {
        return { ok: false as const, error: "Stok hadiah ini sedang habis." };
      }
      if (code === "ITEM_UNAVAILABLE") {
        return { ok: false as const, error: "Hadiah ini sudah tidak tersedia." };
      }
      return { ok: false as const, error: "Gagal memproses penukaran poin. Coba lagi." };
    }

    return {
      ok: true as const,
      redemptionId: String(res.redemption_id ?? ""),
      remainingPoints: Number(res.remaining_points ?? 0),
    };
  });

function mapArticleRow(a: any): NataArticleItem {
  return {
    id: String(a.id),
    slug: String(a.slug),
    title: String(a.title),
    excerpt: String(a.excerpt ?? ""),
    content: String(a.content ?? ""),
    category: String(a.category || "Panduan"),
    game_name: String(a.game_name || "Gaming"),
    cover_url: String(a.cover_url ?? ""),
    accent_hex: String(a.accent_hex || "#E11D48"),
    published_at: String(a.published_at ?? a.created_at ?? new Date().toISOString()),
  };
}

function mapTournamentRow(t: any): NataTournamentItem {
  return {
    id: String(t.id),
    slug: String(t.slug),
    title: String(t.title),
    game_name: String(t.game_name),
    game_slug: String(t.game_slug || "mlbb"),
    prize_pool: String(t.prize_pool ?? ""),
    max_teams: Number(t.max_teams ?? 16),
    registered_teams: Number(t.registered_teams ?? 0),
    schedule_label: String(t.schedule_label ?? ""),
    cover_url: String(t.cover_url ?? ""),
    accent_hex: String(t.accent_hex || "#E11D48"),
    status: (t.status === "ongoing" || t.status === "closed" ? t.status : "open") as
      | "open"
      | "ongoing"
      | "closed",
  };
}

/** Daftar seluruh artikel aktif NataGamestore untuk halaman penuh `/artikel`. */
export const listNataArticlesPublic = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { loadNataBrandSettingsServer }] = await Promise.all([
    import("@/integrations/supabase/client.server"),
    import("./brand.server"),
  ]);
  const sb = supabaseAdmin as any;
  const [brand, articlesRes] = await Promise.all([
    loadNataBrandSettingsServer(),
    sb
      .from("nata_articles")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("published_at", { ascending: false })
      .limit(50),
  ]);
  return {
    brand,
    articles: (articlesRes.data ?? []).map(mapArticleRow) as NataArticleItem[],
  };
});

/** Detail 1 artikel + artikel terkait + game rekomendasi untuk halaman penuh `/artikel/$slug`. */
export const getNataArticleBySlug = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9-]+$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { loadNataBrandSettingsServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./brand.server"),
    ]);
    const sb = supabaseAdmin as any;
    const [brand, artRes, relRes, gamesRes] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb
        .from("nata_articles")
        .select("*")
        .eq("slug", data.slug)
        .eq("is_active", true)
        .maybeSingle(),
      sb
        .from("nata_articles")
        .select("*")
        .eq("is_active", true)
        .neq("slug", data.slug)
        .order("sort_order", { ascending: true })
        .order("published_at", { ascending: false })
        .limit(4),
      sb
        .from("nata_games")
        .select("id, slug, name, category, cover_url, accent_hex")
        .eq("is_active", true)
        .eq("is_popular", true)
        .order("sort_order", { ascending: true })
        .limit(4),
    ]);

    if (!artRes.data) {
      return { found: false as const, brand };
    }

    return {
      found: true as const,
      brand,
      article: mapArticleRow(artRes.data),
      related: (relRes.data ?? []).map(mapArticleRow) as NataArticleItem[],
      quickGames: (gamesRes.data ?? []).map((g: any) => ({
        slug: String(g.slug),
        name: String(g.name),
        category: g.category as NataGameItem["category"],
        cover_url: String(g.cover_url ?? ""),
        accent_hex: String(g.accent_hex || "#E11D48"),
      })) as Array<{
        slug: string;
        name: string;
        category: NataGameItem["category"];
        cover_url: string;
        accent_hex: string;
      }>,
    };
  });

/** Detail 1 turnamen komunitas untuk halaman penuh `/turnamen/$slug` (non-popup). */
export const getNataTournamentBySlug = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9-]+$/),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const [{ supabaseAdmin }, { loadNataBrandSettingsServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./brand.server"),
    ]);
    const sb = supabaseAdmin as any;
    const [brand, trnRes, othersRes] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb
        .from("nata_tournaments")
        .select("*")
        .eq("slug", data.slug)
        .eq("is_active", true)
        .maybeSingle(),
      sb
        .from("nata_tournaments")
        .select("*")
        .eq("is_active", true)
        .neq("slug", data.slug)
        .order("sort_order", { ascending: true })
        .limit(4),
    ]);

    if (!trnRes.data) {
      return { found: false as const, brand };
    }

    return {
      found: true as const,
      brand,
      tournament: mapTournamentRow(trnRes.data),
      others: (othersRes.data ?? []).map(mapTournamentRow) as NataTournamentItem[],
    };
  });
