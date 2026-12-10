/**
 * Server-only: katalog live, pratinjau produk/jasa, guest checkout WhatsApp,
 * penerbitan QRIS dinamis (DigitalPedia / ShopeePay / SennPayy / SumoPod),
 * dan pengecekan status pesanan anti-IDOR untuk Zone B WA Commerce.
 */
import { SITE_ORIGIN } from "./seo-url";
import {
  DEFAULT_WA_COMMERCE_CONFIG,
  type WaCommerceConfigDTO,
} from "./wa-commerce-copy";
import {
  deriveWaGuestUserId,
  renderQrisToWaPngBase64,
} from "./wa-commerce-media.server";
import { normalizeWhatsAppDigits } from "./whatsapp-openwa.shared";
import { safeExternalHref } from "./utils";

function sanitizePayUrl(raw: string | null | undefined): string {
  const safe = safeExternalHref(raw);
  if (!safe) return "";
  if (process.env.NODE_ENV === "production" && !safe.startsWith("https://")) return "";
  return safe;
}

/** Baca konfigurasi privat WA Commerce dari `wa_private.commerce_config`. */
export async function loadWaCommerceConfig(): Promise<WaCommerceConfigDTO> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabaseAdmin as any).rpc("wa_read_commerce_config");
    if (error || !data) return { ...DEFAULT_WA_COMMERCE_CONFIG };
    const row = data as Partial<WaCommerceConfigDTO>;
    return {
      ...DEFAULT_WA_COMMERCE_CONFIG,
      ...row,
      enabled: Boolean(row.enabled),
      send_product_preview_images: row.send_product_preview_images ?? true,
      allow_wa_digital_checkout: row.allow_wa_digital_checkout ?? true,
      allow_wa_service_guidance: row.allow_wa_service_guidance ?? true,
      ai_model: typeof row.ai_model === "string" && row.ai_model.trim() ? row.ai_model.trim() : null,
      bot_mode:
        row.bot_mode === "hybrid" || row.bot_mode === "ai_only" || row.bot_mode === "menu_only"
          ? row.bot_mode
          : "menu_only",
      menu_welcome_text: typeof row.menu_welcome_text === "string" ? row.menu_welcome_text : "",
      social_receipt_enabled: Boolean(row.social_receipt_enabled),
      social_receipt_exclude_academic: row.social_receipt_exclude_academic ?? true,
      social_receipt_also_save_testimonial: Boolean(row.social_receipt_also_save_testimonial),
    };
  } catch {
    return { ...DEFAULT_WA_COMMERCE_CONFIG };
  }
}

export type WaCatalogSearchItem = {
  kind: "product" | "marketplace_service" | "academic_service";
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  shortDescription: string | null;
  storeName: string;
  thumbnailUrl: string | null;
  publicUrl: string;
};

/** Cari produk digital dan jasa publik secara live (kolom publik aman saja). */
export async function searchWaCatalog(input: {
  query: string;
  type?: "all" | "product" | "service";
  limit?: number;
}): Promise<{ items: WaCatalogSearchItem[] }> {
  const q = input.query.trim().slice(0, 80);
  const type = input.type ?? "all";
  const limit = Math.max(1, Math.min(8, Math.trunc(input.limit ?? 5)));
  const items: WaCatalogSearchItem[] = [];

  if (type === "all" || type === "product") {
    const { readCatalogProducts } = await import("./public-catalog.server");
    const prodRes = await readCatalogProducts({ q, page: 0, pageSize: limit });
    for (const p of prodRes.items.slice(0, limit)) {
      items.push({
        kind: "product",
        id: p.id,
        slug: p.slug,
        name: p.name,
        price: Number(p.price),
        discountPrice: p.discount_price !== null ? Number(p.discount_price) : null,
        shortDescription: p.short_description,
        storeName: p.store_name || "Ebrystore",
        thumbnailUrl: p.thumbnail_url,
        publicUrl: `${SITE_ORIGIN}/produk/${p.slug}`,
      });
    }
  }

  if (type === "all" || type === "service") {
    const { createPublicClient } = await import("./supabase-public.server");
    const pub = createPublicClient();
    const safeLike = q.replace(/[%_,]/g, " ").trim();

    let msQuery = pub
      .from("marketplace_services")
      .select("id, name, price, agreement, media, stores(name)")
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (safeLike) {
      msQuery = msQuery.ilike("name", `%${safeLike}%`);
    }
    const { data: msRows } = await msQuery;
    for (const r of (msRows ?? []) as Array<Record<string, unknown>>) {
      const media = Array.isArray(r.media) ? (r.media as Array<{ path?: string; type?: string }>) : [];
      const firstImg = media.find((m) => m && m.type !== "video" && typeof m.path === "string")?.path ?? null;
      const storeObj = r.stores as { name?: string } | null;
      items.push({
        kind: "marketplace_service",
        id: String(r.id),
        slug: String(r.id),
        name: String(r.name ?? ""),
        price: Number(r.price ?? 0),
        discountPrice: null,
        shortDescription: typeof r.agreement === "string" ? r.agreement.slice(0, 160) : null,
        storeName: storeObj?.name || "Seller Ebrystore",
        thumbnailUrl: firstImg ? `service-media:${firstImg}` : null,
        publicUrl: `${SITE_ORIGIN}/jasa/${r.id}`,
      });
    }

    let acQuery = pub
      .from("services")
      .select("id, slug, name, short_description, thumbnail_url, service_packages(price, is_active)")
      .eq("status", "published")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (safeLike) {
      acQuery = acQuery.ilike("name", `%${safeLike}%`);
    }
    const { data: acRows } = await acQuery;
    for (const r of (acRows ?? []) as Array<{
      id: string;
      slug: string | null;
      name: string | null;
      short_description: string | null;
      thumbnail_url: string | null;
      service_packages: Array<{ price: number | null; is_active: boolean | null }> | null;
    }>) {
      const activePrices = (r.service_packages ?? [])
        .filter((pkg) => pkg.is_active !== false && Number.isFinite(Number(pkg.price)))
        .map((pkg) => Number(pkg.price));
      const minPrice = activePrices.length > 0 ? Math.min(...activePrices) : 0;
      items.push({
        kind: "academic_service",
        id: String(r.id),
        slug: String(r.slug ?? r.id),
        name: String(r.name ?? ""),
        price: minPrice,
        discountPrice: null,
        shortDescription: typeof r.short_description === "string" ? r.short_description : null,
        storeName: "Ebrystore",
        thumbnailUrl: typeof r.thumbnail_url === "string" ? r.thumbnail_url : null,
        publicUrl: `${SITE_ORIGIN}/layanan/${r.slug ?? r.id}`,
      });
    }
  }

  return { items: items.slice(0, limit * 2) };
}

export type WaProductPreviewDTO = {
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  shortDescription: string | null;
  description: string | null;
  usageNotes: string | null;
  deliveryMode: string;
  availableStock: number | null;
  isReady: boolean;
  stockLabel: string;
  thumbnailUrl: string | null;
  storeName: string;
  publicUrl: string;
  variants: Array<{
    id: string;
    name: string;
    price: number;
    discountPrice: number | null;
  }>;
};

export type WaHelpArticleDTO = {
  title: string;
  slug: string;
  excerpt: string | null;
  summary: string;
  url: string;
};

/** Cari artikel bantuan, FAQ, panduan rekber, atau syarat layanan publik Ebrystore. */
export async function searchWaHelpArticles(query: string, limit = 3): Promise<{ items: WaHelpArticleDTO[] }> {
  const clean = query.replace(/[%_,]/g, " ").trim().slice(0, 80);
  const take = Math.max(1, Math.min(5, Math.trunc(limit)));
  const { createPublicClient } = await import("./supabase-public.server");
  const pub = createPublicClient();

  let q = pub
    .from("articles")
    .select("title, slug, excerpt, content")
    .eq("status", "published")
    .is("deleted_at", null)
    .order("published_at", { ascending: false })
    .limit(take);

  if (clean) {
    q = q.or(`title.ilike.%${clean}%,excerpt.ilike.%${clean}%`);
  }

  const { data: rows } = await q;
  const items: WaHelpArticleDTO[] = ((rows ?? []) as Array<{
    title?: string | null;
    slug?: string | null;
    excerpt?: string | null;
    content?: string | null;
  }>).map((r) => {
    const plainContent = String(r.content ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/[#*_`>]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const slug = String(r.slug ?? "");
    return {
      title: String(r.title ?? "Panduan Ebrystore"),
      slug,
      excerpt: r.excerpt ? String(r.excerpt).slice(0, 180) : null,
      summary: (r.excerpt || plainContent).slice(0, 420),
      url: `${SITE_ORIGIN}/artikel/${slug}`,
    };
  });

  return { items };
}

export type WaBuyerOrderSummaryDTO = {
  orderId: string;
  orderNumber: string;
  status: string;
  total: number;
  itemSummary: string;
  expiredAt: string | null;
  orderUrl: string;
};

/** Daftar hingga 5 pesanan terbaru milik nomor WA pengirim (anti-IDOR berbasis `phone_digits`). */
export async function listWaBuyerOrders(
  phoneDigits: string,
  limit = 5,
): Promise<WaBuyerOrderSummaryDTO[]> {
  const cleanPhone = normalizeWhatsAppDigits(phoneDigits);
  if (!cleanPhone) return [];
  const take = Math.max(1, Math.min(8, Math.trunc(limit)));

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const { data: rows } = await sb
    .from("wa_cs_orders")
    .select(
      "order_id, orders(id, order_number, status, total, expired_at, order_items(name_snapshot))",
    )
    .eq("phone_digits", cleanPhone)
    .order("created_at", { ascending: false })
    .limit(take);

  const out: WaBuyerOrderSummaryDTO[] = [];
  for (const r of (rows ?? []) as Array<{
    order_id?: string;
    orders?: {
      id: string;
      order_number: string;
      status: string;
      total: number | string;
      expired_at: string | null;
      order_items?: Array<{ name_snapshot?: string }>;
    } | null;
  }>) {
    const o = r.orders;
    if (!o?.id) continue;
    const itemNames = (o.order_items ?? [])
      .map((i) => i.name_snapshot?.trim())
      .filter((v): v is string => Boolean(v));
    out.push({
      orderId: o.id,
      orderNumber: o.order_number,
      status: o.status,
      total: Number(o.total ?? 0),
      itemSummary:
        itemNames.length > 1
          ? `${itemNames[0]} (+${itemNames.length - 1} item)`
          : itemNames[0] || "Produk Digital Ebrystore",
      expiredAt: o.expired_at,
      orderUrl: `${SITE_ORIGIN}/orders/${o.id}`,
    });
  }
  return out;
}

/**
 * Batalkan pesanan tamu WA yang masih berstatus `awaiting_payment`.
 * Memverifikasi kepemilikan nomor WA di PostgreSQL (`cancel_wa_guest_unpaid_order`).
 */
export async function cancelWaGuestUnpaidOrder(input: {
  orderId: string;
  phoneDigits: string;
  reason?: string;
}): Promise<
  | { ok: true; orderNumber: string; alreadyCancelled: boolean }
  | { ok: false; error: string }
> {
  const cleanPhone = normalizeWhatsAppDigits(input.phoneDigits);
  if (!cleanPhone) return { ok: false, error: "Nomor WhatsApp tidak valid." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.orderId)) {
    return { ok: false, error: "ID pesanan tidak valid." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabaseAdmin as any).rpc("cancel_wa_guest_unpaid_order", {
    _order_id: input.orderId,
    _phone_digits: cleanPhone,
    _reason: input.reason ?? "Dibatalkan pembeli lewat menu WhatsApp",
  });

  if (error) {
    const raw = String(error.message ?? "");
    if (raw.includes("ORDER_NOT_CANCELLABLE")) {
      return {
        ok: false,
        error: "Pesanan ini tidak bisa dibatalkan otomatis karena sudah diproses atau dibayar. Ketik 6 untuk dibantu admin.",
      };
    }
    if (raw.includes("ORDER_NOT_FOUND")) {
      return { ok: false, error: "Pesanan tidak ditemukan untuk nomor WhatsApp ini." };
    }
    return { ok: false, error: "Gagal membatalkan pesanan saat ini. Coba lagi sebentar ya kak." };
  }

  const res = (data ?? {}) as { order_number?: string; already_cancelled?: boolean };
  return {
    ok: true,
    orderNumber: String(res.order_number ?? ""),
    alreadyCancelled: Boolean(res.already_cancelled),
  };
}

export type WaMenuProductListItem = {
  id: string;
  slug: string;
  name: string;
  price: number;
  discountPrice: number | null;
  deliveryMode: string;
  isReady: boolean;
  stockLabel: string;
};

/**
 * Muat daftar produk digital bernomor untuk menu bot (dengan status stok real-time
 * termasuk kesegaran supplier Lhie untuk produk mode `code`).
 */
export async function listWaMenuProducts(input: {
  page?: number;
  pageSize?: number;
  onlyReadyOrPromo?: boolean;
}): Promise<{ items: WaMenuProductListItem[]; hasMore: boolean }> {
  const page = Math.max(0, Math.trunc(input.page ?? 0));
  const pageSize = Math.max(1, Math.min(10, Math.trunc(input.pageSize ?? 8)));
  const fetchSize = input.onlyReadyOrPromo ? 24 : pageSize + 1;

  const { readCatalogProducts } = await import("./public-catalog.server");
  const res = await readCatalogProducts({
    q: "",
    page: input.onlyReadyOrPromo ? 0 : page,
    pageSize: fetchSize,
  });

  const rawItems = res.items;
  if (rawItems.length === 0) return { items: [], hasMore: false };

  const { createPublicClient } = await import("./supabase-public.server");
  const pub = createPublicClient();
  const ids = rawItems.map((p) => p.id);
  const { data: metaRows } = await pub
    .from("digital_products")
    .select("id, delivery_mode, available_stock")
    .in("id", ids);

  const metaMap = new Map<string, { deliveryMode: string; availableStock: number }>();
  for (const r of (metaRows ?? []) as Array<{
    id: string;
    delivery_mode: string | null;
    available_stock: number | null;
  }>) {
    metaMap.set(r.id, {
      deliveryMode: r.delivery_mode ?? "shared",
      availableStock: Math.max(0, Number(r.available_stock ?? 0)),
    });
  }

  // Untuk produk mode `code` yang stok lokal 0, cek ketersediaan supplier secara paralel
  const codeIdsNeedingCheck = rawItems
    .filter((p) => {
      const m = metaMap.get(p.id);
      return m && m.deliveryMode === "code" && m.availableStock <= 0;
    })
    .map((p) => p.id);

  const supplierAvailMap = new Map<string, boolean>();
  if (codeIdsNeedingCheck.length > 0) {
    await Promise.all(
      codeIdsNeedingCheck.map(async (pid) => {
        try {
          const { data: ok } = await pub.rpc("lhie_product_available", { _product_id: pid });
          supplierAvailMap.set(pid, Boolean(ok));
        } catch {
          supplierAvailMap.set(pid, false);
        }
      }),
    );
  }

  const enriched: WaMenuProductListItem[] = rawItems.map((p) => {
    const m = metaMap.get(p.id) ?? { deliveryMode: "shared", availableStock: 0 };
    let isReady = true;
    let stockLabel = "Ready";
    if (m.deliveryMode === "unique") {
      isReady = m.availableStock > 0;
      stockLabel = isReady ? `Ready (${m.availableStock})` : "Kosong";
    } else if (m.deliveryMode === "code") {
      if (m.availableStock > 0) {
        isReady = true;
        stockLabel = `Ready (${m.availableStock})`;
      } else {
        const supOk = supplierAvailMap.get(p.id) ?? false;
        isReady = supOk;
        stockLabel = supOk ? "Ready" : "Kosong";
      }
    }
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      price: Number(p.price),
      discountPrice: p.discount_price !== null ? Number(p.discount_price) : null,
      deliveryMode: m.deliveryMode,
      isReady,
      stockLabel,
    };
  });

  if (input.onlyReadyOrPromo) {
    const readyOnly = enriched.filter((item) => item.isReady);
    readyOnly.sort((a, b) => {
      const aPromo = a.discountPrice !== null && a.discountPrice < a.price ? 1 : 0;
      const bPromo = b.discountPrice !== null && b.discountPrice < b.price ? 1 : 0;
      return bPromo - aPromo;
    });
    return {
      items: readyOnly.slice(0, pageSize),
      hasMore: readyOnly.length > pageSize,
    };
  }

  return {
    items: enriched.slice(0, pageSize),
    hasMore: enriched.length > pageSize,
  };
}

/** Baca detail produk + stok real-time (termasuk kesegaran supplier Lhie bila mode code). */
export async function getWaProductPreview(slugOrId: string): Promise<WaProductPreviewDTO | null> {
  const clean = slugOrId.trim();
  if (!clean) return null;

  let slug = clean;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    const { createPublicClient } = await import("./supabase-public.server");
    const pub = createPublicClient();
    const { data: found } = await pub
      .from("digital_products")
      .select("slug")
      .eq("id", clean)
      .eq("status", "published")
      .is("deleted_at", null)
      .maybeSingle();
    if (!found?.slug) return null;
    slug = String(found.slug);
  }

  const { readCatalogProduct } = await import("./public-catalog.server");
  const res = await readCatalogProduct({ slug });
  const p = res.product;
  if (!p) return null;

  const mode = p.delivery_mode ?? "shared";
  let effectiveStock: number | null = null;
  let isReady = true;
  let stockLabel = "Stok ready (kirim otomatis)";

  if (mode === "code") {
    if (p.supplierAvailable === false) {
      effectiveStock = 0;
      isReady = false;
      stockLabel = "Stok sedang kosong";
    } else if (typeof p.supplierStock === "number") {
      effectiveStock = Math.max(0, p.supplierStock);
      isReady = effectiveStock > 0;
      stockLabel = isReady ? `Stok ready: ${effectiveStock}` : "Stok sedang kosong";
    } else {
      effectiveStock = Math.max(0, Number(p.available_stock ?? 0));
      isReady = effectiveStock > 0;
      stockLabel = isReady ? `Stok ready: ${effectiveStock}` : "Stok sedang kosong";
    }
  } else if (mode === "unique") {
    effectiveStock = Math.max(0, Number(p.available_stock ?? 0));
    isReady = effectiveStock > 0;
    stockLabel = isReady ? `Stok ready: ${effectiveStock}` : "Stok sedang kosong";
  }

  const storeObj = p.stores as { name?: string } | null;

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    price: Number(p.price),
    discountPrice: p.discount_price !== null ? Number(p.discount_price) : null,
    shortDescription: p.short_description ?? null,
    description: p.description ? String(p.description).slice(0, 600) : null,
    usageNotes: p.usage_notes ? String(p.usage_notes).slice(0, 300) : null,
    deliveryMode: mode,
    availableStock: effectiveStock,
    isReady,
    stockLabel,
    thumbnailUrl: p.thumbnail_url ?? null,
    storeName: storeObj?.name || p.seller?.name || "Ebrystore",
    publicUrl: `${SITE_ORIGIN}/produk/${p.slug}`,
    variants: (p.variants ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      price: Number(v.price),
      discountPrice: v.discount_price !== null ? Number(v.discount_price) : null,
    })),
  };
}

export type WaServicePreviewDTO = {
  kind: "marketplace_service" | "academic_service";
  id: string;
  slug: string;
  name: string;
  price: number;
  summary: string | null;
  storeName: string;
  mediaRefs: string[];
  checkoutUrl: string;
  packages: Array<{ id: string; name: string; price: number; estimatedDays: number | null }>;
};

/** Baca pratinjau jasa marketplace atau layanan akademik publik beserta tautan checkout rekber. */
export async function getWaServicePreview(idOrSlug: string): Promise<WaServicePreviewDTO | null> {
  const clean = idOrSlug.trim();
  if (!clean) return null;
  const { createPublicClient } = await import("./supabase-public.server");
  const pub = createPublicClient();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);

  if (isUuid) {
    const { data: ms } = await pub
      .from("marketplace_services")
      .select("id, name, price, agreement, media, stores(name)")
      .eq("id", clean)
      .eq("status", "published")
      .maybeSingle();
    if (ms) {
      const media = Array.isArray(ms.media)
        ? (ms.media as Array<{ path?: string; type?: string }>)
            .filter((m) => m && m.type !== "video" && typeof m.path === "string")
            .slice(0, 3)
            .map((m) => `service-media:${m.path}`)
        : [];
      const storeObj = ms.stores as { name?: string } | null;
      return {
        kind: "marketplace_service",
        id: String(ms.id),
        slug: String(ms.id),
        name: String(ms.name ?? ""),
        price: Number(ms.price ?? 0),
        summary: typeof ms.agreement === "string" ? ms.agreement.slice(0, 400) : null,
        storeName: storeObj?.name || "Seller Ebrystore",
        mediaRefs: media,
        checkoutUrl: `${SITE_ORIGIN}/checkout/jasa/${ms.id}`,
        packages: [],
      };
    }
  }

  let acQuery = pub
    .from("services")
    .select(
      "id, slug, name, short_description, description, thumbnail_url, service_packages(id, name, price, estimated_days, is_active)",
    )
    .eq("status", "published")
    .is("deleted_at", null);
  acQuery = isUuid ? acQuery.eq("id", clean) : acQuery.eq("slug", clean);
  const { data: ac } = await acQuery.maybeSingle();
  if (!ac) return null;

  const rawPkgs = Array.isArray(ac.service_packages)
    ? (ac.service_packages as Array<Record<string, unknown>>).filter((p) => p.is_active !== false)
    : [];
  const mediaRefs = typeof ac.thumbnail_url === "string" && ac.thumbnail_url ? [ac.thumbnail_url] : [];
  const pkgPrices = rawPkgs.map((p) => Number(p.price ?? 0)).filter((n) => n > 0);
  const minPrice = pkgPrices.length > 0 ? Math.min(...pkgPrices) : 0;

  return {
    kind: "academic_service",
    id: String(ac.id),
    slug: String(ac.slug ?? ac.id),
    name: String(ac.name ?? ""),
    price: minPrice,
    summary:
      typeof ac.short_description === "string"
        ? ac.short_description
        : typeof ac.description === "string"
          ? ac.description.slice(0, 400)
          : null,
    storeName: "Ebrystore",
    mediaRefs,
    checkoutUrl: `${SITE_ORIGIN}/checkout/layanan/${ac.slug ?? ac.id}`,
    packages: rawPkgs.map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ""),
      price: Number(p.price ?? 0),
      estimatedDays: typeof p.estimated_days === "number" ? p.estimated_days : null,
    })),
  };
}

export type WaCheckoutQrisResult =
  | {
      ok: true;
      orderId: string;
      paymentId: string;
      orderNumber: string;
      itemName: string;
      quantity: number;
      provider: "digitalpedia" | "shopeepay" | "sennpayy" | "sumopod";
      subtotal: number;
      gatewayExtraFee: number;
      totalPayment: number;
      hasUniqueCodeOrFee: boolean;
      expiredAt: string | null;
      orderUrl: string;
      qrPngBase64: string | null;
    }
  | {
      ok: false;
      error: string;
      fallbackCheckoutUrl?: string;
    };

/**
 * Buat pesanan produk digital mode Guest Checkout (tanpa daftar akun) + terbitkan QRIS
 * otomatis melalui gateway aktif (`loadPaymentMethods()` -> DigitalPedia / ShopeePay / SennPayy / SumoPod).
 */
export async function createWaGuestDigitalCheckoutAndQris(input: {
  sessionId: string;
  chatId: string;
  phoneDigits: string;
  guestName?: string | null;
  csSessionName: string;
  productId: string;
  variantId?: string | null;
  quantity?: number;
  note?: string | null;
  idempotencyKey: string;
}): Promise<WaCheckoutQrisResult> {
  const digits = normalizeWhatsAppDigits(input.phoneDigits);
  if (!digits) {
    return { ok: false, error: "Nomor WhatsApp pembeli tidak valid." };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { loadPaymentMethods, rpcErrorMessage } = await import("./transaction.server");
  const methods = await loadPaymentMethods();

  // Pastikan minimal 1 gateway QRIS aktif di produksi
  if (!methods.digitalpedia && !methods.shopeepay && !methods.sennpayy && !methods.qris) {
    return {
      ok: false,
      error: "Pembayaran QRIS otomatis sedang tidak aktif. Silakan checkout lewat website.",
      fallbackCheckoutUrl: `${SITE_ORIGIN}/produk`,
    };
  }

  // Kesegaran supplier Lhie sebelum RPC checkout
  if (!process.env.VITEST) {
    const { ensureLhieProductFreshness } = await import("./lhie-runtime.server");
    await ensureLhieProductFreshness(input.productId).catch(() => {});
  }

  // Guest checkout: tetap gunakan deterministic guest UUID (zero junk di auth.users).
  const buyerUserId = deriveWaGuestUserId(digits);
  const qty = Math.max(1, Math.min(10, Math.trunc(input.quantity ?? 1)));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;
  const { data: created, error: rpcErr } = await sb.rpc("create_wa_guest_digital_order", {
    _buyer_user_id: buyerUserId,
    _is_guest: true,
    _session_id: input.sessionId,
    _chat_id: input.chatId,
    _guest_phone: digits,
    _guest_name: input.guestName?.trim() || "Pembeli WhatsApp",
    _cs_session_name: input.csSessionName || "ebrystore-cs",
    _product_id: input.productId,
    _quantity: qty,
    _idempotency_key: input.idempotencyKey,
    _customer_note: input.note?.trim() || null,
    _variant_id: input.variantId ?? null,
  });

  if (rpcErr || !created) {
    return { ok: false, error: rpcErrorMessage(rpcErr?.message) };
  }

  const orderId = String(created.order_id);
  const paymentId = String(created.payment_id);
  const orderNumber = String(created.order_number);
  const itemName = String(created.item_name ?? "Produk Digital");
  const orderUrl = `${SITE_ORIGIN}/dashboard/pesanan/${orderId}`;

  const { data: payment } = await sb
    .from("payments")
    .select(
      "id, payment_number, status, provider, method, expected_amount, expired_at, qr_reference, external_transaction_id",
    )
    .eq("id", paymentId)
    .maybeSingle();

  if (!payment) {
    return { ok: false, error: "Data tagihan pembayaran tidak ditemukan." };
  }

  const amount = Math.trunc(Number(payment.expected_amount));
  if (!Number.isSafeInteger(amount) || amount < 1) {
    return { ok: false, error: "Nominal tagihan tidak valid." };
  }

  // 1) Prioritas DigitalPedia (aktif di produksi saat ini)
  if (methods.digitalpedia) {
    const dp = await import("./digitalpedia.server");
    const cfg = await dp.loadDigitalpediaConfig();
    if (cfg && amount >= dp.DIGITALPEDIA_MIN_AMOUNT && amount <= dp.DIGITALPEDIA_MAX_AMOUNT) {
      const existing = dp.parseStoredDigitalpedia(payment.qr_reference ?? null);
      if (
        existing?.qrImageUrl &&
        existing.amount === amount &&
        Date.parse(existing.expiredAt) > Date.now() + 60_000
      ) {
        const png = await renderQrisToWaPngBase64({ qrImageUrl: existing.qrImageUrl });
        return {
          ok: true,
          orderId,
          paymentId,
          orderNumber,
          itemName,
          quantity: qty,
          provider: "digitalpedia",
          subtotal: amount,
          gatewayExtraFee: Math.max(0, existing.totalPayment - amount),
          totalPayment: existing.totalPayment,
          hasUniqueCodeOrFee: existing.fee > 0 || existing.uniqueCode > 0,
          expiredAt: existing.expiredAt,
          orderUrl,
          qrPngBase64: png?.base64 ?? null,
        };
      }

      const depRes = await dp.createDigitalpediaDeposit(cfg, amount);
      if (depRes.ok) {
        const dep = depRes.deposit;
        const stored = {
          provider: "digitalpedia" as const,
          depositId: dep.id,
          references: Array.from(new Set([...(existing?.references ?? []), dep.id])),
          amount: dep.amount,
          fee: dep.fee,
          uniqueCode: dep.uniqueCode,
          totalPayment: dep.totalPayment,
          total: dep.totalPayment,
          payUrl: "",
          qrImageUrl: sanitizePayUrl(dep.qrImageUrl),
          expiredAt: dep.expiredAt,
        };
        const { data: upd } = await sb
          .from("payments")
          .update({
            provider: "digitalpedia",
            method: "qris",
            qr_reference: JSON.stringify(stored),
            payment_url: "",
            external_transaction_id: dep.id,
          })
          .eq("id", payment.id)
          .eq("status", payment.status)
          .select("id")
          .maybeSingle();

        if (!upd) {
          await dp.cancelDigitalpediaDeposit(cfg, dep.id).catch(() => {});
          return { ok: false, error: "Status pembayaran berubah. Silakan ulangi sebentar lagi." };
        }

        await dp.recordDigitalpediaEvent({
          eventId: dp.digitalpediaIssuedEventId(dep.id),
          paymentId: payment.id,
          eventType: "deposit.issued",
          status: "processed",
          details: {
            amount: dep.amount,
            currency: "IDR",
            providerTransactionId: dep.id,
            paymentStatus: dep.status,
            metadata: {
              depositId: dep.id,
              fee: dep.fee,
              uniqueCode: dep.uniqueCode,
              totalPayment: dep.totalPayment,
              channel: "wa_commerce",
            },
          },
        });

        const png = await renderQrisToWaPngBase64({ qrImageUrl: stored.qrImageUrl });
        return {
          ok: true,
          orderId,
          paymentId,
          orderNumber,
          itemName,
          quantity: qty,
          provider: "digitalpedia",
          subtotal: amount,
          gatewayExtraFee: Math.max(0, stored.totalPayment - amount),
          totalPayment: stored.totalPayment,
          hasUniqueCodeOrFee: stored.fee > 0 || stored.uniqueCode > 0,
          expiredAt: stored.expiredAt,
          orderUrl,
          qrPngBase64: png?.base64 ?? null,
        };
      }
    }
  }

  // 2) Fallback SumoPod QRIS (jika aktif)
  if (methods.qris) {
    const sumopod = await import("./sumopod.server");
    const cfg = sumopod.sumopodConfig();
    if (cfg) {
      const createdQr = await sumopod.createQrisPayment(cfg, String(payment.payment_number), amount);
      if (createdQr) {
        const safePayUrl = sanitizePayUrl(createdQr.paymentLinkUrl);
        const qr = safePayUrl ? await sumopod.fetchQrPayload(safePayUrl) : null;
        const stored = {
          providerPaymentId: createdQr.paymentId,
          payUrl: safePayUrl,
          amount: createdQr.netAmount || amount,
          fee: createdQr.fee,
          total: createdQr.amount || amount,
          expectedAmount: amount,
          expiredAt: qr?.expiresAt ?? createdQr.expiresAt ?? new Date(Date.now() + 15 * 60_000).toISOString(),
          ...(qr?.qrString ? { qrString: qr.qrString } : {}),
        };
        await sb
          .from("payments")
          .update({
            provider: "sumopod",
            method: "qris",
            qr_reference: JSON.stringify(stored),
            payment_url: stored.payUrl,
            external_transaction_id: createdQr.paymentId,
          })
          .eq("id", payment.id)
          .eq("status", payment.status);
        const png = await renderQrisToWaPngBase64({ qrString: stored.qrString });
        return {
          ok: true,
          orderId,
          paymentId,
          orderNumber,
          itemName,
          quantity: qty,
          provider: "sumopod",
          subtotal: amount,
          gatewayExtraFee: Math.max(0, stored.total - amount),
          totalPayment: stored.total,
          hasUniqueCodeOrFee: stored.fee > 0,
          expiredAt: stored.expiredAt,
          orderUrl: stored.payUrl || orderUrl,
          qrPngBase64: png?.base64 ?? null,
        };
      }
    }
  }

  return {
    ok: false,
    error:
      amount > 1_000_000
        ? "Nominal pesanan di atas Rp1.000.000 belum mendukung QRIS WA otomatis. Silakan lanjut lewat tautan pesanan."
        : "QRIS belum bisa dibuat saat ini. Coba lagi beberapa saat lagi.",
    fallbackCheckoutUrl: orderUrl,
  };
}

/**
 * Cek status pesanan milik pengirim WA itu sendiri (anti-IDOR ketat berdasarkan `phone_digits`).
 * Menghormati cooldown 30 detik DigitalPedia dan TIDAK PERNAH melunasi tanpa verifikasi gateway.
 */
export async function checkWaBuyerOrderStatus(input: {
  phoneDigits: string;
  orderNumber?: string | null;
}): Promise<{
  found: boolean;
  orderNumber?: string;
  orderStatus?: string;
  paymentStatus?: string;
  provider?: string;
  total?: number;
  cooldownSecondsLeft?: number;
  note?: string;
}> {
  const digits = normalizeWhatsAppDigits(input.phoneDigits);
  if (!digits) return { found: false };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  let query = sb
    .from("wa_cs_orders")
    .select(
      "order_id, phone_digits, orders(id, order_number, status, total, expired_at), created_at",
    )
    .eq("phone_digits", digits)
    .order("created_at", { ascending: false })
    .limit(5);

  const { data: rows } = await query;
  const list = (rows ?? []) as Array<{
    order_id: string;
    orders: { id: string; order_number: string; status: string; total: number; expired_at: string | null } | null;
  }>;

  const cleanOrderNum = (input.orderNumber ?? "").trim().replace(/^#/, "").toUpperCase();
  const matched = cleanOrderNum
    ? list.find((r) => r.orders?.order_number?.toUpperCase() === cleanOrderNum)
    : list[0];

  if (!matched?.orders) return { found: false };

  const order = matched.orders;
  const { data: payment } = await sb
    .from("payments")
    .select("id, payment_number, status, provider, expected_amount, qr_reference, external_transaction_id")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let paymentStatus = String(payment?.status ?? "unknown");
  let orderStatus = order.status;
  let cooldownSecondsLeft: number | undefined;

  // Jika masih pending di DigitalPedia, lakukan cek server-to-server aman (patuh cooldown 30 detik)
  if (payment && payment.provider === "digitalpedia" && payment.status !== "paid" && order.status === "awaiting_payment") {
    const dp = await import("./digitalpedia.server");
    const cfg = await dp.loadDigitalpediaConfig();
    if (cfg) {
      const outcome = await dp.verifyAndSettleDigitalpediaOrder(cfg, payment);
      if (outcome.status === "paid") {
        paymentStatus = "paid";
        orderStatus = "paid";
      } else if (outcome.cooldownSecondsLeft) {
        cooldownSecondsLeft = outcome.cooldownSecondsLeft;
      }
    }
  }

  return {
    found: true,
    orderNumber: order.order_number,
    orderStatus,
    paymentStatus,
    provider: payment?.provider ?? undefined,
    total: Number(order.total ?? 0),
    cooldownSecondsLeft,
  };
}
