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
        .select("id, name, slug, status, reseller_enabled, reseller_enabled_at, is_platform_store")
        .eq("is_platform_store", false)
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
