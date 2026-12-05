import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";
import { enforceRateLimit } from "./rate-limit.server";

/**
 * Reseller otomatis (white-label supplier Lhie Store).
 *
 * - Admin mengatur katalog reseller (modal reseller, batas modal supplier,
 *   harga jual minimum) lewat RPC service_role dengan pemeriksaan izin ganda.
 * - Seller hanya melihat id katalog (uuid), nama, deskripsi, gambar, dan modal
 *   reseller. SKU dan harga beli supplier tidak pernah dikirim ke klien seller.
 */

const uuid = z.string().uuid();
const idrString = z.string().regex(/^[0-9]{1,19}$/);
const thumbnailInput = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https?:\/\//.test(v) || v.startsWith("/api/public/catalog-image/"), {
    message: "URL gambar tidak valid.",
  });

const RESELLER_ERRORS: Record<string, string> = {
  FORBIDDEN: "Anda tidak memiliki izin untuk aksi ini.",
  UNAUTHENTICATED: "Sesi berakhir. Masuk ulang.",
  NO_STORE: "Anda belum memiliki toko.",
  STORE_INACTIVE: "Toko belum aktif atau sedang ditangguhkan.",
  RESELLER_NOT_ENABLED: "Toko Anda belum diizinkan menjual produk reseller otomatis.",
  RESELLER_ITEM_UNAVAILABLE: "Produk ini sedang tidak tersedia untuk reseller.",
  RESELLER_PRODUCT_EXISTS: "Produk ini sudah ada di toko Anda.",
  RESELLER_PRICE_BELOW_COST: "Harga jual tidak boleh di bawah modal reseller.",
  RESELLER_PRICE_BELOW_MINIMUM: "Harga jual di bawah harga minimum yang ditetapkan admin.",
  INVALID_PRODUCT_NAME: "Nama produk harus 3 sampai 160 karakter.",
  INVALID_PRODUCT_TEXT: "Deskripsi terlalu panjang.",
  INVALID_THUMBNAIL: "URL gambar tidak valid.",
  SLUG_TAKEN: "Gagal membuat alamat produk. Coba lagi.",
  INVALID_RESELLER_CONFIG:
    "Periksa angka: modal reseller minimal sama dengan batas modal supplier, dan harga minimum tidak di bawah modal reseller.",
  RESELLER_TEXT_EXPOSES_SUPPLIER:
    "Nama dan deskripsi untuk reseller tidak boleh menyebut nama supplier.",
  REASON_REQUIRED: "Alasan minimal 5 karakter.",
  NOT_FOUND: "Data tidak ditemukan.",
  INVALID_STATE: "Toko platform tidak memakai izin reseller.",
  INVALID_DECISION: "Keputusan tidak valid.",
  SELF_APPROVAL_FORBIDDEN: "Anda tidak boleh mengubah izin reseller toko milik sendiri.",
};

function isMissingSchema(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42703" ||
    error.code === "42883" ||
    /could not find the function|does not exist/i.test(error.message ?? "")
  );
}

function resellerError(error: { code?: string; message?: string } | null, fallback: string) {
  if (!error) return fallback;
  if (isMissingSchema(error)) {
    return "Fitur reseller belum aktif di database. Terapkan migrasi 20261203120000 terlebih dahulu.";
  }
  const clean = (error.message ?? "").replace(/^.*?:\s*/, "").trim();
  if (RESELLER_ERRORS[clean]) return RESELLER_ERRORS[clean];
  console.error("[reseller] rpc error:", { code: error.code, message: error.message });
  return fallback;
}

async function canManageSupplier(context: AuthzContext) {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(context, "settings.manage");
    await assertPermission(context, "payments.verify");
    return true;
  } catch {
    return false;
  }
}

/* ============================== Admin ============================== */

const adminItemSchema = z.object({
  lhie_product_id: z.string(),
  supplier_name: z.string().nullable(),
  plan_label: z.string().nullable(),
  stock_available: z.number().int().nullable(),
  supplier_cost_idr: z.string().nullable(),
  supplier_available: z.boolean(),
  in_supplier_catalog: z.boolean(),
  configured: z.boolean(),
  catalog_id: uuid.nullable(),
  enabled: z.boolean(),
  default_name: z.string().nullable(),
  default_short_description: z.string().nullable(),
  default_description: z.string().nullable(),
  default_category_id: uuid.nullable(),
  default_thumbnail_url: z.string().nullable(),
  max_supplier_cost_idr: z.string().nullable(),
  reseller_cost_idr: z.string().nullable(),
  min_selling_price_idr: z.string().nullable(),
  updated_at: z.string().nullable(),
  reseller_products: z.number().int(),
});

const autoSyncSchema = z.object({
  enabled: z.boolean(),
  buffer_bps: z.number().int().min(0).max(10000),
  markup_bps: z.number().int().min(0).max(50000),
  min_margin_bps: z.number().int().min(0).max(50000).nullable(),
  default_category_id: uuid.nullable(),
});

const adminStateSchema = z.object({
  items: z.array(adminItemSchema),
  stores: z.array(
    z.object({
      id: uuid,
      name: z.string(),
      slug: z.string(),
      status: z.string(),
      reseller_enabled_at: z.string().nullable(),
      reseller_products: z.number().int(),
    }),
  ),
  metrics: z.object({
    orders: z.number().int(),
    gross_sales_idr: z.string(),
    platform_revenue_idr: z.string(),
    supplier_cost_idr: z.string(),
    seller_profit_idr: z.string(),
  }),
  categories: z.array(z.object({ id: uuid, name: z.string(), slug: z.string() })),
  auto_sync: autoSyncSchema.optional(),
});

export type ResellerAutoSyncConfig = z.infer<typeof autoSyncSchema>;
export type ResellerAdminItem = z.infer<typeof adminItemSchema>;
export type ResellerAdminState = z.infer<typeof adminStateSchema>;

export const loadResellerAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("lhie_reseller_admin_state", {
      _actor_id: ctx.userId,
    });
    if (error)
      return {
        ok: false as const,
        error: resellerError(error, "Katalog reseller tidak dapat dimuat."),
      };
    const parsed = adminStateSchema.safeParse(data);
    if (!parsed.success)
      return { ok: false as const, error: "Format data katalog reseller tidak valid." };
    return { ok: true as const, state: parsed.data };
  });

export const saveResellerCatalogItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        lhieProductId: z.string().regex(/^[1-9][0-9]{0,39}$/),
        enabled: z.boolean(),
        defaultName: z.string().trim().min(3, "Nama minimal 3 karakter.").max(120),
        defaultShortDescription: z.string().trim().max(300).optional(),
        defaultDescription: z.string().trim().max(5000).optional(),
        defaultCategoryId: uuid.nullable().optional(),
        defaultThumbnailUrl: thumbnailInput.optional(),
        maxSupplierCostIdr: z.number().int().positive().max(1_000_000_000),
        resellerCostIdr: z.number().int().positive().max(1_000_000_000),
        minSellingPriceIdr: z.number().int().positive().max(1_000_000_000).nullable().optional(),
      })
      .refine((v) => v.resellerCostIdr >= v.maxSupplierCostIdr, {
        message: "Modal reseller harus sama atau lebih besar dari batas modal supplier.",
        path: ["resellerCostIdr"],
      })
      .refine((v) => v.minSellingPriceIdr == null || v.minSellingPriceIdr >= v.resellerCostIdr, {
        message: "Harga jual minimum tidak boleh di bawah modal reseller.",
        path: ["minSellingPriceIdr"],
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("lhie_reseller_upsert", {
      _actor_id: ctx.userId,
      _lhie_product_id: data.lhieProductId,
      _enabled: data.enabled,
      _default_name: data.defaultName,
      _reseller_cost_idr: data.resellerCostIdr,
      _max_supplier_cost_idr: data.maxSupplierCostIdr,
      _min_selling_price_idr: data.minSellingPriceIdr ?? null,
      _default_short_description: data.defaultShortDescription || null,
      _default_description: data.defaultDescription || null,
      _default_category_id: data.defaultCategoryId ?? null,
      _default_thumbnail_url: data.defaultThumbnailUrl || null,
    });
    if (error)
      return {
        ok: false as const,
        error: resellerError(error, "Katalog reseller gagal disimpan."),
      };
    const parsed = z.object({ catalog_id: uuid, enabled: z.boolean() }).safeParse(result);
    if (!parsed.success) {
      return {
        ok: false as const,
        error: "Katalog reseller disimpan, tetapi respons tidak valid.",
      };
    }
    return { ok: true as const, result: parsed.data };
  });

export const bulkOpenResellerCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        bufferBps: z.number().int().min(0).max(10000).default(500),
        markupBps: z.number().int().min(0).max(50000).default(1500),
        minMarginBps: z.number().int().min(0).max(50000).nullable().optional(),
        defaultCategoryId: uuid.nullable().optional(),
        onlyAvailable: z.boolean().default(true),
        updateExistingPrices: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("lhie_reseller_bulk_open", {
      _actor_id: ctx.userId,
      _buffer_bps: data.bufferBps,
      _markup_bps: data.markupBps,
      _min_margin_bps: data.minMarginBps ?? null,
      _default_category_id: data.defaultCategoryId ?? null,
      _only_available: data.onlyAvailable,
      _update_existing_prices: data.updateExistingPrices,
    });
    if (error) {
      return {
        ok: false as const,
        error: resellerError(error, "Gagal membuka produk massal ke katalog reseller."),
      };
    }
    const parsed = z
      .object({
        inserted: z.number().int(),
        updated: z.number().int(),
        eligible: z.number().int(),
      })
      .safeParse(result);
    if (!parsed.success) {
      return { ok: false as const, error: "Produk diproses, tetapi respons tidak valid." };
    }
    return { ok: true as const, result: parsed.data };
  });

export const saveResellerAutoSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        bufferBps: z.number().int().min(0).max(10000).default(500),
        markupBps: z.number().int().min(0).max(50000).default(1500),
        minMarginBps: z.number().int().min(0).max(50000).nullable().optional(),
        defaultCategoryId: uuid.nullable().optional(),
        syncNow: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("lhie_reseller_set_auto_sync", {
      _actor_id: ctx.userId,
      _enabled: data.enabled,
      _buffer_bps: data.bufferBps,
      _markup_bps: data.markupBps,
      _min_margin_bps: data.minMarginBps ?? null,
      _default_category_id: data.defaultCategoryId ?? null,
      _sync_now: data.syncNow,
    });
    if (error) {
      return {
        ok: false as const,
        error: resellerError(error, "Pengaturan auto-masuk reseller gagal disimpan."),
      };
    }
    const parsed = z
      .object({
        enabled: z.boolean(),
        buffer_bps: z.number().int(),
        markup_bps: z.number().int(),
        min_margin_bps: z.number().int().nullable(),
        default_category_id: uuid.nullable(),
        inserted: z.number().int(),
      })
      .safeParse(result);
    if (!parsed.success) {
      return { ok: false as const, error: "Pengaturan tersimpan, tetapi respons tidak valid." };
    }
    return { ok: true as const, result: parsed.data };
  });

export type AdminResellerStoreRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  reseller_enabled: boolean;
  reseller_enabled_at: string | null;
  reseller_products: number;
};

/**
 * Daftar seluruh toko seller (non-platform) beserta status izin reseller & jumlah produk resellernya
 * untuk halaman terpisah Admin Program Reseller.
 */
export const listResellerAdminStores = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as AuthzContext;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "sellers.view");
      await assertPermission(ctx, "settings.manage");
    } catch {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN, stores: [] as AdminResellerStoreRow[] };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const [storesRes, productsRes] = await Promise.all([
      sb
        .from("stores")
        .select("id, name, slug, status, reseller_enabled, reseller_enabled_at, is_platform")
        .eq("is_platform", false)
        .in("status", ["active", "suspended"])
        .order("reseller_enabled", { ascending: false })
        .order("name", { ascending: true })
        .limit(200),
      sb
        .from("digital_products")
        .select("store_id")
        .not("reseller_catalog_id", "is", null)
        .is("deleted_at", null),
    ]);

    if (storesRes.error) {
      return {
        ok: false as const,
        error: resellerError(storesRes.error, "Daftar toko seller tidak dapat dimuat."),
        stores: [] as AdminResellerStoreRow[],
      };
    }

    const countByStore = new Map<string, number>();
    for (const row of (productsRes.data ?? []) as Array<{ store_id: string | null }>) {
      if (row.store_id) {
        countByStore.set(row.store_id, (countByStore.get(row.store_id) ?? 0) + 1);
      }
    }

    const stores: AdminResellerStoreRow[] = ((storesRes.data ?? []) as Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
      reseller_enabled: boolean | null;
      reseller_enabled_at: string | null;
    }>).map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      status: s.status,
      reseller_enabled: Boolean(s.reseller_enabled),
      reseller_enabled_at: s.reseller_enabled_at ?? null,
      reseller_products: countByStore.get(s.id) ?? 0,
    }));

    return { ok: true as const, stores };
  });

const marketplaceListingSchema = z.object({
  product_id: uuid,
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  moderation_status: z.string(),
  price_idr: idrString,
  discount_price_idr: idrString.nullable(),
  effective_price_idr: idrString,
  sold_count: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  store_id: uuid,
  store_name: z.string(),
  store_slug: z.string(),
  store_status: z.string(),
  store_reseller_enabled: z.boolean(),
  catalog_id: uuid,
  catalog_name: z.string(),
  catalog_enabled: z.boolean(),
  reseller_cost_idr: idrString,
  min_selling_price_idr: idrString.nullable(),
  max_supplier_cost_idr: idrString,
  supplier_cost_idr: idrString.nullable(),
  stock_available: z.number().int().nullable(),
  below_cost: z.boolean(),
  below_minimum: z.boolean(),
  checkout_ready: z.boolean(),
  seller_profit_idr: z.string(),
});

const marketplaceOrderSchema = z.object({
  order_id: uuid,
  order_number: z.string(),
  order_status: z.string(),
  created_at: z.string(),
  paid_at: z.string().nullable(),
  store_id: uuid.nullable(),
  store_name: z.string().nullable(),
  store_slug: z.string().nullable(),
  product_name: z.string(),
  quantity: z.number().int(),
  buyer_total_idr: z.string(),
  reseller_cost_idr: z.string(),
  supplier_cost_idr: z.string().nullable(),
  seller_profit_idr: z.string(),
  platform_margin_idr: z.string().nullable(),
  job_state: z.string(),
  job_reason: z.string().nullable(),
  dispatched_at: z.string().nullable(),
  receipt_status: z.string().nullable(),
  settled: z.boolean(),
  settled_amount_idr: z.string().nullable(),
});

const marketplaceOverviewSchema = z.object({
  listings: z.array(marketplaceListingSchema),
  orders: z.array(marketplaceOrderSchema),
});

export type ResellerMarketplaceListing = z.infer<typeof marketplaceListingSchema>;
export type ResellerMarketplaceOrder = z.infer<typeof marketplaceOrderSchema>;

/**
 * Memuat monitoring listing produk reseller yang tayang/draf di marketplace
 * serta riwayat transaksi pesanan reseller (tanpa PII pembeli).
 */
export const loadResellerMarketplaceOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        ordersLimit: z.number().int().min(1).max(200).default(80),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return {
        ok: false as const,
        error: RESELLER_ERRORS.FORBIDDEN,
        migrationReady: true,
        listings: [] as ResellerMarketplaceListing[],
        orders: [] as ResellerMarketplaceOrder[],
      };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: raw, error } = await (supabaseAdmin as any).rpc(
      "admin_reseller_marketplace_overview",
      {
        _actor_id: ctx.userId,
        _orders_limit: data.ordersLimit,
      },
    );
    if (error) {
      if (isMissingSchema(error)) {
        return {
          ok: true as const,
          migrationReady: false,
          listings: [] as ResellerMarketplaceListing[],
          orders: [] as ResellerMarketplaceOrder[],
        };
      }
      return {
        ok: false as const,
        error: resellerError(error, "Monitoring marketplace reseller tidak dapat dimuat."),
        migrationReady: true,
        listings: [] as ResellerMarketplaceListing[],
        orders: [] as ResellerMarketplaceOrder[],
      };
    }
    const parsed = marketplaceOverviewSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false as const,
        error: "Format data monitoring marketplace reseller tidak valid.",
        migrationReady: true,
        listings: [] as ResellerMarketplaceListing[],
        orders: [] as ResellerMarketplaceOrder[],
      };
    }
    return {
      ok: true as const,
      migrationReady: true,
      listings: parsed.data.listings,
      orders: parsed.data.orders,
    };
  });

/**
 * Admin menambahkan produk katalog reseller langsung ke 1 atau beberapa toko mitra reseller
 * di marketplace (baik langsung tayang maupun draf). Seluruh modal dan batas harga dibaca ulang
 * secara otoritatif di server.
 */
export const adminPushResellerProductsToStores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        storeIds: z.array(uuid).min(1, "Pilih minimal 1 toko reseller.").max(20),
        catalogIds: z.array(uuid).min(1, "Pilih minimal 1 produk katalog.").max(25),
        pricingMode: z.enum(["percent", "fixed", "custom"]),
        markupValue: z.number().min(0).max(1_000_000_000),
        roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]).default(500),
        publish: z.boolean().default(true),
        customName: z.string().trim().max(160).optional(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage");
      await assertPermission(ctx, "payments.verify");
      await assertPermission(ctx, "sellers.manage");
    } catch {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }

    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };

    const uniqueStoreIds = Array.from(new Set(data.storeIds));
    const uniqueCatalogIds = Array.from(new Set(data.catalogIds));
    if (uniqueStoreIds.length * uniqueCatalogIds.length > 50) {
      return {
        ok: false as const,
        error: "Maksimal 50 kombinasi toko x produk dalam sekali proses agar tetap stabil.",
      };
    }
    if (data.pricingMode === "custom" && uniqueCatalogIds.length > 1) {
      return {
        ok: false as const,
        error: "Harga custom hanya berlaku untuk 1 produk. Gunakan markup persen atau nominal tetap untuk massal.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: stateRaw, error: stateError } = await sb.rpc("lhie_reseller_admin_state", {
      _actor_id: ctx.userId,
    });
    if (stateError) {
      return {
        ok: false as const,
        error: resellerError(stateError, "Katalog reseller tidak dapat dimuat."),
      };
    }
    const parsedState = adminStateSchema.safeParse(stateRaw);
    if (!parsedState.success) {
      return { ok: false as const, error: "Format katalog reseller tidak valid." };
    }

    const { computeSellerAutoPrice, parseIdr, RESELLER_MAX_PRICE } = await import("./reseller-pricing");
    const byCatalogId = new Map<string, ResellerAdminItem>();
    for (const item of parsedState.data.items) {
      if (item.catalog_id && item.configured && item.enabled) {
        byCatalogId.set(item.catalog_id, item);
      }
    }

    let created = 0;
    let skipped = 0;
    let failed = 0;
    let lastError: string | null = null;

    for (const storeId of uniqueStoreIds) {
      for (const catalogId of uniqueCatalogIds) {
        const item = byCatalogId.get(catalogId);
        if (!item) {
          skipped += 1;
          continue;
        }
        const cost = parseIdr(item.reseller_cost_idr) ?? 0;
        const minimum = parseIdr(item.min_selling_price_idr);
        if (cost <= 0) {
          skipped += 1;
          continue;
        }

        let finalPrice: number;
        if (data.pricingMode === "custom") {
          const customPrice = Math.trunc(data.markupValue);
          const floor = Math.max(cost, minimum ?? 0);
          if (customPrice < floor || customPrice > RESELLER_MAX_PRICE) {
            failed += 1;
            lastError =
              minimum !== null && customPrice < minimum
                ? RESELLER_ERRORS.RESELLER_PRICE_BELOW_MINIMUM
                : RESELLER_ERRORS.RESELLER_PRICE_BELOW_COST;
            continue;
          }
          finalPrice = customPrice;
        } else {
          finalPrice = computeSellerAutoPrice(cost, minimum, {
            mode: data.pricingMode,
            value: data.markupValue,
            roundTo: data.roundTo,
          }).price;
        }

        const customNameForPush =
          uniqueCatalogIds.length === 1 && data.customName && data.customName.length >= 3
            ? data.customName
            : null;

        const { error } = await sb.rpc("admin_push_reseller_product_to_store", {
          _actor_id: ctx.userId,
          _store_id: storeId,
          _catalog_id: catalogId,
          _price: finalPrice,
          _publish: data.publish,
          _name: customNameForPush,
          _short_description: null,
          _description: null,
          _thumbnail_url: null,
          _category_id: null,
          _reason: data.reason || null,
        });

        if (error) {
          if (isMissingSchema(error)) {
            return {
              ok: false as const,
              error:
                "Migrasi SQL 20261206053000 belum diterapkan di database produksi untuk fitur push ke toko reseller.",
            };
          }
          const clean = (error.message ?? "").replace(/^.*?:\s*/, "").trim();
          if (clean === "RESELLER_PRODUCT_EXISTS") {
            skipped += 1;
          } else {
            failed += 1;
            lastError = resellerError(error, "Sebagian produk gagal ditambahkan ke toko.");
          }
        } else {
          created += 1;
        }
      }
    }

    return {
      ok: true as const,
      created,
      skipped,
      failed,
      lastError,
    };
  });

/**
 * Admin menjeda (draft) atau menayangkan kembali (published) 1 listing reseller di marketplace.
 */
export const adminSetResellerListingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        productId: uuid,
        status: z.enum(["published", "draft"]),
        reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(500),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage");
      await assertPermission(ctx, "sellers.manage");
    } catch {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc(
      "admin_set_reseller_listing_status",
      {
        _actor_id: ctx.userId,
        _product_id: data.productId,
        _status: data.status,
        _reason: data.reason,
      },
    );
    if (error) {
      if (isMissingSchema(error)) {
        return {
          ok: false as const,
          error: "Migrasi SQL 20261206053000 belum diterapkan di database.",
        };
      }
      return {
        ok: false as const,
        error: resellerError(error, "Status listing reseller gagal diperbarui."),
      };
    }
    const parsed = z.object({ product_id: uuid, status: z.string() }).safeParse(result);
    if (!parsed.success) {
      return { ok: false as const, error: "Status listing diubah, tetapi respons tidak valid." };
    }
    return { ok: true as const, result: parsed.data };
  });

/**
 * Kirim notifikasi penyesuaian harga white-label ke seluruh pemilik toko reseller yang terdampak
 * perubahan modal/harga minimum pada 1 item katalog.
 */
export const adminNotifyResellerPriceImpact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        catalogId: uuid,
        reason: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    if (!(await canManageSupplier(ctx))) {
      return { ok: false as const, error: RESELLER_ERRORS.FORBIDDEN };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.seller.decision");
    if (limited) return { ok: false as const, error: limited.error };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await (supabaseAdmin as any).rpc(
      "admin_notify_reseller_price_impact",
      {
        _actor_id: ctx.userId,
        _catalog_id: data.catalogId,
        _reason: data.reason || null,
      },
    );
    if (error) {
      if (isMissingSchema(error)) {
        return {
          ok: false as const,
          error: "Migrasi SQL 20261206053000 belum diterapkan di database.",
        };
      }
      return {
        ok: false as const,
        error: resellerError(error, "Notifikasi dampak harga gagal dikirim."),
      };
    }
    const parsed = z
      .object({ notified: z.number().int(), floor_price_idr: z.number().int() })
      .safeParse(result);
    if (!parsed.success) {
      return { ok: false as const, error: "Notifikasi diproses, tetapi respons tidak valid." };
    }
    return { ok: true as const, result: parsed.data };
  });

/* ============================== Seller ============================== */

const sellerItemSchema = z.object({
  id: uuid,
  name: z.string(),
  short_description: z.string().nullable(),
  description: z.string().nullable(),
  category_id: uuid.nullable(),
  category_name: z.string().nullable(),
  thumbnail_url: z.string().nullable(),
  reseller_cost_idr: idrString,
  min_selling_price_idr: idrString.nullable(),
  available: z.boolean(),
  stock: z.number().int().nullable(),
  my_product_id: uuid.nullable(),
  my_product_slug: z.string().nullable(),
  my_product_status: z.string().nullable(),
  platform_product_slug: z.string().nullable().optional(),
});

const sellerCatalogSchema = z.object({
  enabled: z.boolean(),
  store_active: z.boolean(),
  supplier_ready: z.boolean(),
  items: z.array(sellerItemSchema),
});

export type ResellerCatalogItem = z.infer<typeof sellerItemSchema>;
export type ResellerCatalog = z.infer<typeof sellerCatalogSchema>;

const EMPTY_CATALOG: ResellerCatalog = {
  enabled: false,
  store_active: false,
  supplier_ready: false,
  items: [],
};

export const getResellerCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as AuthzContext;
    const { data, error } = await ctx.supabase.rpc("seller_reseller_catalog");
    if (error) {
      // Migrasi belum diterapkan: sembunyikan fitur tanpa memutus halaman produk.
      if (isMissingSchema(error)) return { catalog: EMPTY_CATALOG, error: null };
      return {
        catalog: EMPTY_CATALOG,
        error: resellerError(error, "Katalog reseller tidak dapat dimuat."),
      };
    }
    const parsed = sellerCatalogSchema.safeParse(data);
    if (!parsed.success)
      return { catalog: EMPTY_CATALOG, error: "Format katalog reseller tidak valid." };
    return { catalog: parsed.data, error: null };
  });

export const createResellerProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        catalogId: uuid,
        name: z.string().trim().min(3, "Nama produk minimal 3 karakter.").max(160),
        price: z.number().int().positive().max(1_000_000_000),
        shortDescription: z.string().trim().max(300).optional(),
        description: z.string().trim().max(5000).optional(),
        thumbnailUrl: thumbnailInput.optional(),
        categoryId: uuid.nullable().optional(),
        publish: z.boolean().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const limited = await enforceRateLimit(ctx.userId, "seller.product");
    if (limited) return { ok: false as const, error: limited.error };
    const { data: result, error } = await ctx.supabase.rpc("seller_create_reseller_product", {
      _catalog_id: data.catalogId,
      _name: data.name,
      _price: data.price,
      _short_description: data.shortDescription || null,
      _description: data.description || null,
      _thumbnail_url: data.thumbnailUrl || null,
      _category_id: data.categoryId ?? null,
      _publish: data.publish,
    });
    if (error)
      return { ok: false as const, error: resellerError(error, "Produk reseller gagal dibuat.") };
    const parsed = z
      .object({ product_id: uuid, slug: z.string(), status: z.string() })
      .safeParse(result);
    if (!parsed.success)
      return {
        ok: false as const,
        error: "Produk dibuat, tetapi respons tidak valid. Muat ulang halaman.",
      };
    return { ok: true as const, ...parsed.data };
  });

/**
 * Tambah banyak produk reseller sekaligus secara otomatis ke toko seller
 * memakai strategi markup pilihan seller (persen atau nominal tetap).
 * Seluruh modal & harga minimum dibaca ulang secara otoritatif di server dari katalog reseller.
 */
export const bulkCreateResellerProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        catalogIds: z.array(uuid).min(1, "Pilih minimal 1 produk.").max(25, "Maksimal 25 produk sekaligus."),
        markupMode: z.enum(["percent", "fixed"]),
        markupValue: z.number().min(0).max(1_000_000_000),
        roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]).default(500),
        publish: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const limited = await enforceRateLimit(ctx.userId, "seller.product");
    if (limited) return { ok: false as const, error: limited.error };

    const { data: rawCatalog, error: catalogError } = await ctx.supabase.rpc("seller_reseller_catalog");
    if (catalogError) {
      return {
        ok: false as const,
        error: resellerError(catalogError, "Katalog reseller tidak dapat dimuat."),
      };
    }
    const parsedCatalog = sellerCatalogSchema.safeParse(rawCatalog);
    if (!parsedCatalog.success || !parsedCatalog.data.enabled) {
      return { ok: false as const, error: RESELLER_ERRORS.RESELLER_NOT_ENABLED };
    }

    const { computeSellerAutoPrice, parseIdr } = await import("./reseller-pricing");
    const byId = new Map(parsedCatalog.data.items.map((item) => [item.id, item]));
    const uniqueIds = Array.from(new Set(data.catalogIds));

    let created = 0;
    let skipped = 0;
    let failed = 0;
    let lastError: string | null = null;

    for (const catalogId of uniqueIds) {
      const item = byId.get(catalogId);
      if (!item || item.my_product_id) {
        skipped += 1;
        continue;
      }
      const cost = parseIdr(item.reseller_cost_idr) ?? 0;
      const minimum = parseIdr(item.min_selling_price_idr);
      if (cost <= 0) {
        skipped += 1;
        continue;
      }

      const computed = computeSellerAutoPrice(cost, minimum, {
        mode: data.markupMode,
        value: data.markupValue,
        roundTo: data.roundTo,
      });

      const { error } = await ctx.supabase.rpc("seller_create_reseller_product", {
        _catalog_id: item.id,
        _name: item.name,
        _price: computed.price,
        _short_description: item.short_description || null,
        _description: item.description || null,
        _thumbnail_url: item.thumbnail_url || null,
        _category_id: item.category_id ?? null,
        _publish: data.publish,
      });

      if (error) {
        const clean = (error.message ?? "").replace(/^.*?:\s*/, "").trim();
        if (clean === "RESELLER_PRODUCT_EXISTS") {
          skipped += 1;
        } else {
          failed += 1;
          lastError = resellerError(error, "Sebagian produk gagal ditambahkan.");
        }
      } else {
        created += 1;
      }
    }

    return {
      ok: true as const,
      created,
      skipped,
      failed,
      lastError,
    };
  });

const productInfoSchema = z.object({
  reseller_cost_idr: idrString,
  min_selling_price_idr: idrString.nullable(),
  catalog_enabled: z.boolean(),
  store_enabled: z.boolean(),
  available: z.boolean(),
  stock: z.number().int().nullable(),
});

export type ResellerProductInfo = z.infer<typeof productInfoSchema>;

export const getResellerProductInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ productId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { data: info, error } = await ctx.supabase.rpc("seller_reseller_product_info", {
      _product_id: data.productId,
    });
    if (error || !info) return { info: null };
    const parsed = productInfoSchema.safeParse(info);
    return { info: parsed.success ? parsed.data : null };
  });

const directPriceSchema = z.object({
  eligible: z.literal(true),
  reseller_price: idrString,
  retail_price: idrString,
  savings: idrString,
  min_selling_price: idrString.nullable(),
});

export type ResellerDirectPrice = z.infer<typeof directPriceSchema>;

/**
 * Harga khusus reseller (Jalur 2) untuk produk resmi platform.
 * Mengembalikan null bila pemanggil bukan toko reseller aktif atau harga retail
 * sudah lebih rendah/sama dengan modal reseller.
 */
export const getMyResellerDirectPrice = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ productId: uuid }).parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as AuthzContext;
    const { data: result, error } = await ctx.supabase.rpc("my_reseller_direct_price", {
      _product_id: data.productId,
    });
    if (error || !result) return { pricing: null };
    const parsed = directPriceSchema.safeParse(result);
    return { pricing: parsed.success ? parsed.data : null };
  });
