/**
 * Server Functions Publik & Guest Checkout untuk NataGamestore.
 * Seluruh modul `.server` & `node:crypto` dimuat dinamis di dalam `handler()`
 * agar aman dari kebocoran ke client bundle Vite/TanStack Start.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  combineGameTarget,
  isValidIndonesianWhatsapp,
  maskWhatsappNumber,
  normalizeWhatsappNumber,
  type NataArticleItem,
  type NataBannerItem,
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
    provider_message: typeof row.provider_message === "string" ? row.provider_message : null,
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
    const minPrice =
      matched.length > 0
        ? Math.min(
            ...matched.map((s) => (s.flash_sale ? s.flash_sale.promo_price_idr : s.selling_price_idr)),
          )
        : null;
    const hydrated: NataGameItem = { ...game, sku_count: matched.length, min_price_idr: minPrice };
    gameBySlug.set(game.slug, hydrated);
    return hydrated;
  });

  // Widget TOP UP KILAT: prioritaskan 6 game/layanan unggulan beserta daftar nominal nyata
  const quickTopupPriority = [
    "roblox",
    "free-fire",
    "mlbb",
    "magic-chess-gogo",
    "garena-shell",
    "pubg-mobile",
    "pulsa",
    "token-pln",
  ];
  const orderedForQuick = [
    ...quickTopupPriority
      .map((slug) => gameBySlug.get(slug))
      .filter((g): g is NataGameItem => Boolean(g)),
    ...games.filter((g) => !quickTopupPriority.includes(g.slug)),
  ];
  const quickTopupGames: NataQuickTopupGame[] = orderedForQuick.slice(0, 6).map((game) => {
    const skus = (matchedBySlug.get(game.slug) ?? []).slice(0, 10).map((s) => ({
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

  // Kumpulan Promo Fest (berlangsung & akan datang) + fallback paket hemat nyata dari katalog
  const promoDeals: NataPromoDealItem[] = (flashRes.data ?? []).map((f: any) => {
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
    // Tampilkan paket pilihan nyata dari katalog aktif bila admin belum menjadwalkan flash sale
    for (const g of games.filter((x) => x.is_popular)) {
      const skus = (matchedBySlug.get(g.slug) ?? []).filter((s) => s.availability === "ready").slice(0, 2);
      for (const s of skus) {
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

    const [brand, gameRes, catalog, qrisCfg] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb.from("nata_games").select("*").eq("slug", data.slug).eq("is_active", true).maybeSingle(),
      loadNataResolvedCatalog(),
      loadNataQrisConfig(),
    ]);

    if (!gameRes.data) {
      return { found: false as const, brand };
    }

    const game = mapGameRow(gameRes.data);
    const matched = matchSkusForGame(game, catalog.items).map(toPublicSku);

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
    const [{ checkNataRateLimit, getNataClientIp }, { resolveNataDigiflazzClient }] = await Promise.all([
      import("./auth.server"),
      import("./digiflazz.server"),
    ]);
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("pln.inquiry", ip, 8, 60))) {
      return { ok: false as const, error: "Terlalu banyak cek ID PLN. Tunggu 1 menit." };
    }
    const conn = await resolveNataDigiflazzClient();
    if (!conn) {
      return { ok: false as const, error: "Layanan cek ID PLN sedang tidak tersedia." };
    }
    try {
      const pln = await conn.client.inquiryPln(data.customerNo);
      if (!pln.name || !pln.name.trim()) {
        return { ok: false as const, error: "ID Pelanggan PLN tidak ditemukan." };
      }
      return {
        ok: true as const,
        name: pln.name.trim(),
        segmentPower: pln.segment_power?.trim() || "",
      };
    } catch {
      return {
        ok: false as const,
        error: "Gagal cek ID PLN saat ini. Anda tetap bisa lanjut bila nomor sudah benar.",
      };
    }
  });

const createGuestOrderSchema = z
  .object({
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

    if (data.turnstileToken) {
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

    const [brand, gameRes, catalog, qrisCfg] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb.from("nata_games").select("*").eq("slug", data.gameSlug).eq("is_active", true).maybeSingle(),
      loadNataResolvedCatalog(),
      loadNataQrisConfig(),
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
    if (sku.availability === "cutoff") {
      return {
        ok: false as const,
        error: `Produk sedang dalam jam cut-off harian (${sku.start_cut_off} - ${sku.end_cut_off} WIB).`,
      };
    }
    if (sku.availability !== "ready") {
      return {
        ok: false as const,
        error: "Nominal ini sedang tidak tersedia dari server penyedia. Pilih nominal lain.",
      };
    }

    if (!payWithBalance && !isNataQrisReady(qrisCfg)) {
      return {
        ok: false as const,
        error: "Metode pembayaran QRIS NataGamestore belum aktif. Hubungi CS WhatsApp.",
      };
    }

    // Cek cepat saldo sebelum mengklaim kuota flash sale / voucher agar kuota tidak terbuang sia-sia
    const estimatedInitialPrice =
      sku.flash_sale && sku.flash_sale.remaining > 0
        ? sku.flash_sale.promo_price_idr
        : sku.selling_price_idr;
    if (payWithBalance && currentMember && currentMember.balanceIdr <= 0) {
      return {
        ok: false as const,
        error: `Saldo Anda Rp0. Isi saldo terlebih dahulu minimal Rp${estimatedInitialPrice.toLocaleString("id-ID")} atau pilih bayar QRIS.`,
      };
    }

    let basePriceIdr = sku.selling_price_idr;
    let flashSaleId: string | null = null;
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

    let discountIdr = 0;
    let appliedVoucher: string | null = null;
    const rawVoucher = (data.voucherCode ?? "").trim().toUpperCase();
    if (rawVoucher) {
      const { data: vRes } = await sb.rpc("nata_redeem_voucher_atomic", {
        _voucher_code: rawVoucher,
        _game_slug: game.slug,
        _order_amount: basePriceIdr,
      });
      if (!vRes?.ok) {
        return {
          ok: false as const,
          error: String(vRes?.error || "Kode voucher tidak dapat digunakan."),
        };
      }
      discountIdr = Math.min(Math.max(0, Number(vRes.discount_idr ?? 0)), Math.max(0, basePriceIdr - 1000));
      appliedVoucher = String(vRes.code);
    }

    const subtotalAfterDiscount = Math.max(1000, basePriceIdr - discountIdr);
    const adminFeeIdr = payWithBalance || !qrisCfg ? 0 : computeNataAdminFee(qrisCfg, subtotalAfterDiscount);
    const baseTagihan = subtotalAfterDiscount + adminFeeIdr;

    if (payWithBalance && currentMember && currentMember.balanceIdr < baseTagihan) {
      return {
        ok: false as const,
        error: `Saldo Anda Rp${currentMember.balanceIdr.toLocaleString("id-ID")} belum mencukupi total Rp${baseTagihan.toLocaleString("id-ID")}. Silakan isi saldo terlebih dahulu.`,
      };
    }

    if (!payWithBalance && qrisCfg && (baseTagihan < qrisCfg.minAmountIdr || baseTagihan > qrisCfg.maxAmountIdr)) {
      return {
        ok: false as const,
        error: `Total pembayaran harus antara Rp${qrisCfg.minAmountIdr.toLocaleString("id-ID")} dan Rp${qrisCfg.maxAmountIdr.toLocaleString("id-ID")}.`,
      };
    }

    const now = new Date();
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
      target_nickname: data.nickname?.trim() || null,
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

      // Saldo terpotong atomik -> langsung kirim ke Digiflazz!
      await dispatchNataOrderToDigiflazz(String(inserted.id));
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
      const { readCurrentNataMember } = await import("./member.server");
      const currentMember = await readCurrentNataMember();
      if (
        currentMember &&
        ((row.member_id && String(row.member_id) === currentMember.id) ||
          (row.guest_whatsapp && String(row.guest_whatsapp) === currentMember.whatsapp))
      ) {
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
      });

      if (checkRes.paid) {
        await dispatchNataOrderToDigiflazz(String(currentRow.id));
      } else if (expired) {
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
      (currentRow.fulfillment_status === "queued" || currentRow.fulfillment_status === "pending")
    ) {
      await pollNataPendingDigiflazzOrder(String(currentRow.id));
      const { data: refreshed } = await sb.from("nata_orders").select("*").eq("id", currentRow.id).maybeSingle();
      if (refreshed) currentRow = refreshed;
    }

    const brand = await loadNataBrandSettingsServer();
    return {
      ok: true as const,
      brand,
      order: toGuestOrderView(currentRow),
    };
  });

/** Lacak pesanan tanpa login (Nomor Invoice + 4 digit akhir WhatsApp). */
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
    const [{ supabaseAdmin }, { checkNataRateLimit, getNataClientIp }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./auth.server"),
    ]);
    const sb = supabaseAdmin as any;
    const ip = getNataClientIp() ?? "anon";
    if (!(await checkNataRateLimit("guest.order.track", ip, 15, 300))) {
      return { ok: false as const, error: "Terlalu banyak pencarian. Tunggu beberapa menit." };
    }

    const inv = data.invoiceNumber.trim().toUpperCase();
    const { data: row } = await sb.from("nata_orders").select("*").eq("invoice_number", inv).maybeSingle();

    if (!row) {
      return { ok: false as const, error: "Pesanan tidak ditemukan. Periksa kembali nomor invoice." };
    }

    const wa = String(row.guest_whatsapp ?? "");
    if (wa.length < 4 || wa.slice(-4) !== data.whatsappLast4) {
      return {
        ok: false as const,
        error: "Kombinasi nomor invoice dan 4 digit akhir WhatsApp tidak cocok.",
      };
    }

    return { ok: true as const, order: toGuestOrderView(row) };
  });

/** Daftar harga publik real-time untuk halaman `/daftar-harga`. */
export const listNataPublicPriceList = createServerFn({ method: "GET" }).handler(async () => {
  const [{ supabaseAdmin }, { loadNataBrandSettingsServer }, { loadNataResolvedCatalog }] =
    await Promise.all([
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

  const games = (gamesRes.data ?? []).map(mapGameRow);
  const rows = catalog.items.map((sku) => ({
    buyer_sku_code: sku.buyer_sku_code,
    display_name: sku.display_name,
    brand: sku.brand,
    category: sku.category,
    sub_group: sku.sub_group,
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

/** Status login Member NataGamestore + riwayat transaksi berdasarkan nomor WA terverifikasi. */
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
    .eq("guest_whatsapp", member.whatsapp)
    .order("created_at", { ascending: false })
    .limit(10);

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
    if (!(await auth.checkNataRateLimit("member.register", ip, 6, 300))) {
      return { ok: false as const, error: "Terlalu banyak percobaan pendaftaran. Tunggu 5 menit." };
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
      return { ok: false as const, error: "Nomor WhatsApp atau email sudah terdaftar. Silakan masuk." };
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
    if (!(await auth.checkNataRateLimit("member.login", `${ip}:${idClean.toLowerCase()}`, 8, 300))) {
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

    if (!row || !row.is_active || !memberMod.verifyNataPassword(data.password, String(row.password_hash))) {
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
      });

      if (checkRes.paid) {
        paid = true;
        status = "paid";
        if (typeof checkRes.balanceAfterIdr === "number") {
          balanceIdr = checkRes.balanceAfterIdr;
        }
      } else if (expired) {
        await sb
          .from("nata_member_topups")
          .update({ status: "expired", updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "pending");
        status = "expired";
      }
    }

    return {
      ok: true as const,
      paid,
      status,
      balanceIdr,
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
