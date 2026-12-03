import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";

const id = z.string().uuid();
const amount = z.string().regex(/^[1-9][0-9]{0,15}$/);
const skuSchema = z.string().regex(/^[1-9][0-9]{0,39}$/);
const thumbnailInput = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https?:\/\//.test(v) || v.startsWith("/api/public/catalog-image/"), {
    message: "URL gambar produk tidak valid.",
  });

const commands = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connection") }),
  z.object({ action: z.literal("availability"), productId: id.optional() }),
  z.object({ action: z.literal("fetch_catalog") }),
  z.object({ action: z.literal("pause"), paused: z.boolean() }),
  z.object({
    action: z.literal("set_auto_approve"),
    autoApprove: z.boolean(),
    maxIdr: z.number().int().positive().max(1_000_000_000).nullable().optional(),
    clearMax: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("save_key"),
    apiKey: z
      .string()
      .trim()
      .min(8, "API key minimal 8 karakter.")
      .max(512, "API key terlalu panjang.")
      .refine((v) => !/\s/.test(v), "API key tidak boleh mengandung spasi."),
    enabled: z.boolean().optional(),
  }),
  z.object({ action: z.literal("toggle_connection"), enabled: z.boolean() }),
  z.object({ action: z.literal("clear_key") }),
  z.object({
    action: z.literal("publish_product"),
    lhieProductId: skuSchema,
    name: z
      .string()
      .trim()
      .min(3, "Nama produk minimal 3 karakter.")
      .max(120, "Nama produk maksimal 120 karakter."),
    sellingPrice: z.number().int().positive().max(1_000_000_000),
    maxCostIdr: z.number().int().positive().max(1_000_000_000),
    marginMode: z.enum(["percent", "fixed", "custom"]),
    marginValue: z.number().int().min(0).max(1_000_000_000),
    categoryId: id.nullable().optional(),
    existingProductId: id.nullable().optional(),
    publishNow: z.boolean().optional(),
    shortDescription: z.string().trim().max(240).optional(),
    thumbnailUrl: thumbnailInput.optional(),
    alsoOpenReseller: z.boolean().optional(),
    resellerCostIdr: z.number().int().positive().max(1_000_000_000).optional(),
    resellerMinPriceIdr: z.number().int().positive().max(1_000_000_000).nullable().optional(),
  }),
  z.object({
    action: z.literal("toggle_mapping"),
    productId: id,
    active: z.boolean().optional(),
    remove: z.boolean().optional(),
  }),
  z.object({ action: z.literal("quote"), orderId: id }),
  z.object({ action: z.literal("approve"), orderId: id, total: amount }),
]);
export type LhieAdminCommand = z.infer<typeof commands>;

const marginModeSchema = z.enum(["percent", "fixed", "custom"]);

const mappingItemSchema = z.object({
  product_id: id,
  lhie_product_id: z.string(),
  max_cost_idr: z.string(),
  active: z.boolean().optional(),
  margin_mode: marginModeSchema.optional(),
  margin_value: z.string().optional(),
  auto_created: z.boolean().optional(),
  name: z.string(),
  slug: z.string(),
  product_status: z.string().optional(),
  category_id: id.nullable().optional(),
  thumbnail_url: z.string().nullable().optional(),
  selling_price: z.string().optional(),
  current_cost_idr: z.string().nullable().optional(),
  supplier_stock: z.number().int().nullable().optional(),
  available: z.boolean(),
  checked_at: z.string().nullable(),
  active_jobs: z.number().int().optional(),
});

const catalogItemSchema = z.object({
  lhie_product_id: z.string(),
  name: z.string(),
  plan_label: z.string().nullable(),
  stock_available: z.number().int().nullable(),
  is_available: z.boolean(),
  quantity_available: z.boolean(),
  idr_eligible: z.boolean(),
  idr_total: z.string().nullable(),
  usd_total: z.string().nullable(),
  fetched_at: z.string(),
  mapped_product_id: id.nullable(),
  mapped_slug: z.string().nullable(),
  mapped_name: z.string().nullable(),
  mapped_status: z.string().nullable(),
  mapped_thumbnail_url: z.string().nullable().optional(),
  mapped_selling_price: z.string().nullable(),
  mapped_max_cost_idr: z.string().nullable(),
  mapped_active: z.boolean().nullable(),
  mapped_margin_mode: marginModeSchema.nullable(),
  mapped_margin_value: z.string().nullable(),
});

const categoryOptionSchema = z.object({
  id,
  name: z.string(),
  slug: z.string(),
});

const platformProductOptionSchema = z.object({
  id,
  name: z.string(),
  slug: z.string(),
  selling_price: z.string(),
  status: z.string(),
  category_id: id.nullable(),
  thumbnail_url: z.string().nullable().optional(),
});

const metricsSchema = z.object({
  total_orders: z.number().int().nonnegative(),
  ready_orders: z.number().int().nonnegative(),
  pending_orders: z.number().int().nonnegative(),
  review_orders: z.number().int().nonnegative(),
  gross_revenue_idr: z.string(),
  approved_cost_idr: z.string(),
  realized_profit_idr: z.string(),
  projected_profit_idr: z.string(),
});

const jobItemSchema = z.object({
  order_id: id,
  order_number: z.string(),
  name: z.string(),
  state: z.enum(["awaiting_approval", "approved", "processing", "review"]),
  lhie_product_id: z.string(),
  max_cost_idr: z.string(),
  item_total: z.string().nullable().optional(),
  order_subtotal: z.string().nullable().optional(),
  approved_amount: z.string().nullable(),
  auto_approved: z.boolean().optional(),
  reseller_cost_idr: z.string().nullable().optional(),
  supplier_invoice: z.string().nullable(),
  dispatched_at: z.string().nullable(),
  reason: z.string().nullable(),
});

const stateSchema = z.object({
  paused: z.boolean(),
  enabled: z.boolean().optional(),
  auto_approve: z.boolean().optional(),
  auto_approve_max_idr: z.string().nullable().optional(),
  has_key: z.boolean().optional(),
  key_updated_at: z.string().nullable().optional(),
  admin_fee: z.number().int().nonnegative().optional(),
  generation: id,
  mapping: z
    .object({
      product_id: id,
      lhie_product_id: z.string(),
      max_cost_idr: z.string(),
      name: z.string(),
      slug: z.string(),
      available: z.boolean(),
      checked_at: z.string().nullable(),
    })
    .nullable(),
  mappings: z.array(mappingItemSchema).optional(),
  catalog: z.array(catalogItemSchema).optional(),
  categories: z.array(categoryOptionSchema).optional(),
  platform_products: z.array(platformProductOptionSchema).optional(),
  metrics: metricsSchema.nullable().optional(),
  jobs: z.array(jobItemSchema),
});

export type LhieMappingItem = z.infer<typeof mappingItemSchema>;
export type LhieCatalogItem = z.infer<typeof catalogItemSchema>;
export type LhieCategoryOption = z.infer<typeof categoryOptionSchema>;
export type LhiePlatformProductOption = z.infer<typeof platformProductOptionSchema>;
export type LhieMetricsSummary = z.infer<typeof metricsSchema>;
export type LhieJobItem = z.infer<typeof jobItemSchema>;

const emptyMetrics: LhieMetricsSummary = {
  total_orders: 0,
  ready_orders: 0,
  pending_orders: 0,
  review_orders: 0,
  gross_revenue_idr: "0",
  approved_cost_idr: "0",
  realized_profit_idr: "0",
  projected_profit_idr: "0",
};

async function permitted(context: AuthzContext) {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(context, "settings.manage");
    await assertPermission(context, "payments.verify");
    return true;
  } catch {
    return false;
  }
}

const fail = (error: string) => ({ ok: false as const, error });
const forbidden = () =>
  fail("Anda memerlukan izin mengelola pengaturan dan memverifikasi pembayaran.");

const messages: Record<string, string> = {
  SUPPLIER_UNAVAILABLE:
    "Belum ada SKU aktif yang terverifikasi tersedia dalam 5 menit terakhir. Ambil katalog terbaru terlebih dahulu.",
  SUPPLIER_PAUSED: "Pembelian sedang dijeda. Lanjutkan pembelian sebelum menyetujui debit.",
  SUPPLIER_PAUSE_REQUIRED: "Jeda pembelian sebelum mengubah kredensial atau API key.",
  SUPPLIER_KEY_REQUIRED: "Simpan dan aktifkan API key Lhie Store terlebih dahulu.",
  INVALID_SUPPLIER_CREDENTIALS: "Format API key terenkripsi tidak valid.",
  SUPPLIER_SKU_ALREADY_MAPPED: "SKU Lhie ini sudah terhubung ke produk Ebrystore lain.",
  SUPPLIER_ACTIVE_JOBS_EXIST:
    "Mapping tidak dapat dihapus karena masih ada antrean pesanan yang belum selesai.",
  INVALID_PRODUCT_NAME: "Nama produk harus terdiri dari 3 sampai 120 karakter.",
  INVALID_CATALOG_PAYLOAD: "Data katalog dari Lhie Store tidak valid.",
  INVALID_SUPPLIER_MAPPING:
    "Pilih produk kode milik platform. Batas modal tidak boleh melebihi harga jual.",
  SUPPLIER_QUOTE_REQUIRED: "Kutipan berubah atau kedaluwarsa. Cek nominal lagi sebelum menyetujui.",
  SUPPLIER_COST_LIMIT: "Nominal melewati batas modal pesanan.",
  INVALID_STATE: "Pesanan ini tidak bisa disetujui lagi. Muat ulang antrean.",
  FORBIDDEN: "Anda tidak memiliki izin lengkap untuk tindakan ini.",
};

export const loadLhieAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await permitted(context))) return forbidden();
    const { encryptionReady } = await import("./crypto.server");
    const { configuredLhieClient } = await import("./lhie-runtime.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("lhie_admin_state", {
      _actor_id: context.userId,
    });
    const state = stateSchema.safeParse(data);
    if (error || !state.success) return fail("Pengaturan supplier tidak dapat dimuat.");
    const { paused, mapping, jobs } = state.data;
    const schemaReady =
      typeof state.data.enabled === "boolean" && typeof state.data.has_key === "boolean";
    const multiProductReady =
      Array.isArray(state.data.mappings) &&
      Array.isArray(state.data.catalog) &&
      Boolean(state.data.metrics);
    const autoApproveReady = typeof state.data.auto_approve === "boolean";
    const enabled = state.data.enabled ?? false;
    const autoApprove = state.data.auto_approve ?? false;
    const autoApproveMaxIdr = state.data.auto_approve_max_idr ?? null;
    const has_key = state.data.has_key ?? false;
    const key_updated_at = state.data.key_updated_at ?? null;
    const ready = encryptionReady();
    let connection: Awaited<ReturnType<typeof configuredLhieClient>> = null;
    if (schemaReady) {
      try {
        connection = await configuredLhieClient();
      } catch {
        connection = null;
      }
    }
    return {
      ok: true as const,
      state: {
        paused,
        enabled,
        autoApprove,
        autoApproveMaxIdr,
        hasKey: has_key,
        keyUpdatedAt: key_updated_at,
        adminFee: state.data.admin_fee ?? 0,
        mapping,
        mappings: state.data.mappings ?? [],
        catalog: state.data.catalog ?? [],
        categories: state.data.categories ?? [],
        platformProducts: state.data.platform_products ?? [],
        metrics: state.data.metrics ?? emptyMetrics,
        jobs,
      },
      schemaReady,
      multiProductReady,
      autoApproveReady,
      configured: Boolean(connection),
      encryptionReady: ready,
      keyUnreadable: has_key && enabled && ready && !connection,
    };
  });

export type LoadLhieAdminResult = Extract<Awaited<ReturnType<typeof loadLhieAdmin>>, { ok: true }>;

export const updateLhieAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => commands.parse(input))
  .handler(async ({ data, context }) => {
    if (!(await permitted(context))) return forbidden();
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    const _actor_id = context.userId;
    const {
      configuredLhieClient,
      allowLhieRequest,
      purchasableIdr,
      checkAndRecordLhieAvailability,
      fetchAllLhieCatalog,
    } = await import("./lhie-runtime.server");
    const ok = { ok: true as const, action: "saved" as const };
    const write = (error: { message: string; code?: string } | null) => {
      if (!error) return ok;
      if (error.code === "PGRST202" || error.message.includes("lhie_save_credentials")) {
        if (error.message.includes("lhie_set_auto_approve")) {
          return fail(
            "Migrasi auto-fulfillment supplier (20261201080000) belum diterapkan di database aktif.",
          );
        }
        if (
          error.message.includes("lhie_save_catalog_snapshot") ||
          error.message.includes("lhie_publish_product") ||
          error.message.includes("lhie_toggle_mapping")
        ) {
          return fail(
            "Migrasi multi-produk supplier (20261201070000) belum diterapkan di database aktif.",
          );
        }
        return fail(
          "Migrasi kredensial supplier (20261201060000) belum diterapkan di database aktif.",
        );
      }
      if (error.code === "23505" && !messages[error.message]) {
        console.error("[lhie-admin] RPC unique conflict:", {
          action: data.action,
          code: error.code,
          message: error.message,
        });
        return fail("Produk atau SKU ini sudah terhubung. Muat ulang data dan coba lagi.");
      }
      if (!messages[error.message]) {
        console.error("[lhie-admin] RPC error:", {
          action: data.action,
          code: error.code,
          message: error.message,
        });
      }
      return fail(
        messages[error.message] ?? "Perubahan tidak dapat disimpan. Muat ulang dan coba lagi.",
      );
    };
    const clearCatalogCache = async () => {
      const { clearServerCache } = await import("./server-cache.server");
      clearServerCache("catalog:products");
      clearServerCache("catalog:product");
    };
    try {
      if (data.action === "save_key") {
        const { encryptSecret, encryptionReady } = await import("./crypto.server");
        if (!encryptionReady()) {
          return fail("Kunci enkripsi server belum tersedia. Periksa konfigurasi server.");
        }
        const encrypted = encryptSecret(data.apiKey);
        if (!encrypted) return fail("API key gagal dienkripsi. Coba lagi.");
        return write(
          (
            await sb.rpc("lhie_save_credentials", {
              _actor_id,
              _api_key_enc: encrypted,
              _enabled: data.enabled ?? true,
            })
          ).error,
        );
      }
      if (data.action === "toggle_connection") {
        return write(
          (
            await sb.rpc("lhie_save_credentials", {
              _actor_id,
              _enabled: data.enabled,
            })
          ).error,
        );
      }
      if (data.action === "clear_key") {
        return write(
          (
            await sb.rpc("lhie_save_credentials", {
              _actor_id,
              _clear_key: true,
            })
          ).error,
        );
      }
      if (data.action === "publish_product") {
        if (data.maxCostIdr > data.sellingPrice) {
          return fail("Batas modal per unit tidak boleh melebihi harga jual.");
        }
        if (data.alsoOpenReseller) {
          const resellerCost = data.resellerCostIdr ?? 0;
          if (resellerCost < data.maxCostIdr) {
            return fail("Modal reseller harus sama atau lebih besar dari batas modal supplier.");
          }
          if (
            data.resellerMinPriceIdr !== null &&
            data.resellerMinPriceIdr !== undefined &&
            data.resellerMinPriceIdr < resellerCost
          ) {
            return fail("Harga jual minimum reseller tidak boleh di bawah modal reseller.");
          }
        }
        const { assertPermission } = await import("./authz.server");
        try {
          await assertPermission(
            context,
            data.existingProductId ? "products.update" : "products.create",
          );
        } catch {
          return fail("Anda memerlukan izin mengelola produk untuk menerbitkan SKU Lhie.");
        }
        const { data: published, error: pubError } = await sb.rpc("lhie_publish_product", {
          _actor_id,
          _lhie_product_id: data.lhieProductId,
          _name: data.name,
          _selling_price: data.sellingPrice,
          _max_cost_idr: data.maxCostIdr,
          _margin_mode: data.marginMode,
          _margin_value: data.marginValue,
          _category_id: data.categoryId ?? undefined,
          _existing_product_id: data.existingProductId ?? undefined,
          _publish_now: data.publishNow ?? true,
          _short_description: data.shortDescription?.trim() || undefined,
          _thumbnail_url: data.thumbnailUrl !== undefined ? data.thumbnailUrl : undefined,
        });
        if (pubError) return write(pubError);
        let resellerOpened = false;
        let resellerWarning: string | undefined;
        if (data.alsoOpenReseller && data.resellerCostIdr) {
          const { sanitizeResellerName } = await import("./reseller-pricing");
          const cleanName = sanitizeResellerName(data.name, null, data.lhieProductId);
          const cleanShort = data.shortDescription
            ?.replace(/lhie\s*(store)?/gi, "")
            .replace(/\s+/g, " ")
            .trim();
          const { error: resError } = await sb.rpc("lhie_reseller_upsert", {
            _actor_id,
            _lhie_product_id: data.lhieProductId,
            _enabled: true,
            _default_name: cleanName,
            _reseller_cost_idr: data.resellerCostIdr,
            _max_supplier_cost_idr: data.maxCostIdr,
            _min_selling_price_idr: data.resellerMinPriceIdr ?? null,
            _default_short_description: cleanShort || null,
            _default_description: null,
            _default_category_id: data.categoryId ?? null,
            _default_thumbnail_url: data.thumbnailUrl?.trim() || null,
          });
          if (resError) {
            resellerWarning =
              "Produk utama berhasil diterbitkan, tetapi gagal membuka ke Katalog Reseller.";
          } else {
            resellerOpened = true;
          }
        }
        await clearCatalogCache();
        return {
          ok: true as const,
          action: "publish_product" as const,
          product: published,
          resellerOpened,
          resellerWarning,
        };
      }
      if (data.action === "set_auto_approve") {
        const { error: autoError } = await sb.rpc("lhie_set_auto_approve", {
          _actor_id,
          _auto_approve: data.autoApprove,
          _max_idr: data.maxIdr ?? undefined,
          _clear_max: data.clearMax ?? false,
        });
        if (autoError) return write(autoError);
        return {
          ok: true as const,
          action: "set_auto_approve" as const,
          autoApprove: data.autoApprove,
          maxIdr: data.clearMax ? null : (data.maxIdr ?? null),
        };
      }
      if (data.action === "toggle_mapping") {
        if (typeof data.active !== "boolean" && !data.remove) {
          return fail("Pilih aktifkan, nonaktifkan, atau hapus mapping produk.");
        }
        const { error: toggleError } = await sb.rpc("lhie_toggle_mapping", {
          _actor_id,
          _product_id: data.productId,
          _active: typeof data.active === "boolean" ? data.active : undefined,
          _remove: data.remove ?? false,
        });
        if (toggleError) return write(toggleError);
        await clearCatalogCache();
        return {
          ok: true as const,
          action: "toggle_mapping" as const,
          productId: data.productId,
          removed: Boolean(data.remove),
          active: typeof data.active === "boolean" ? data.active : null,
        };
      }
      const connection = await configuredLhieClient();
      if (data.action === "pause") {
        if (!data.paused && !connection)
          return fail("Simpan dan aktifkan API key Lhie Store terlebih dahulu.");
        let pauseRes = await sb.rpc("lhie_admin_config", { _actor_id, _paused: data.paused });
        if (pauseRes.error?.message === "SUPPLIER_UNAVAILABLE" && !data.paused && connection) {
          if (!(await allowLhieRequest("admin"))) {
            return fail("Batas pengecekan Lhie tercapai. Coba lagi dalam satu menit.");
          }
          const items = await fetchAllLhieCatalog(connection.client);
          const snapRes = await sb.rpc("lhie_save_catalog_snapshot", {
            _actor_id,
            _items: items,
            _replace: true,
          });
          if (snapRes.error) return write(snapRes.error);
          pauseRes = await sb.rpc("lhie_admin_config", { _actor_id, _paused: data.paused });
        }
        if (pauseRes.error) return write(pauseRes.error);
        await clearCatalogCache();
        return ok;
      }
      if (!connection)
        return fail("API key Lhie Store belum disimpan atau koneksi sedang nonaktif.");
      const { client, fingerprint: _credential } = connection;
      if (data.action === "approve") {
        const approveRes = await sb.rpc("approve_lhie_purchase", {
          _actor_id,
          _order_id: data.orderId,
          _amount_idr: data.total,
          _credential,
        });
        if (approveRes.error) return write(approveRes.error);
        const { triggerLhieAutoFulfillment } = await import("./lhie-runtime.server");
        await triggerLhieAutoFulfillment({ orderId: data.orderId });
        return ok;
      }
      if (!(await allowLhieRequest("admin")))
        return fail("Batas pengecekan Lhie tercapai. Coba lagi dalam satu menit.");
      if (data.action === "connection") {
        const wallet = await client.balance();
        return { ok: true as const, action: "connection" as const, wallet };
      }
      if (data.action === "fetch_catalog") {
        const items = await fetchAllLhieCatalog(client);
        const { data: savedCount, error: saveError } = await sb.rpc("lhie_save_catalog_snapshot", {
          _actor_id,
          _items: items,
          _replace: true,
        });
        if (saveError) return write(saveError);
        await clearCatalogCache();
        return {
          ok: true as const,
          action: "fetch_catalog" as const,
          count: typeof savedCount === "number" ? savedCount : items.length,
          fetchedAt: new Date().toISOString(),
        };
      }
      const { data: detail, error } = await sb.rpc("lhie_admin_state", {
        _actor_id,
        _order_id: data.action === "quote" ? data.orderId : undefined,
      });
      const state = stateSchema.safeParse(detail);
      if (error || !state.success) return fail("Status supplier tidak dapat diperiksa.");
      if (data.action === "availability") {
        const mapped = data.productId
          ? (state.data.mappings?.find((m) => m.product_id === data.productId) ??
            (state.data.mapping?.product_id === data.productId ? state.data.mapping : null))
          : (state.data.mappings?.[0] ?? state.data.mapping);
        if (!mapped) return fail("Ambil katalog lalu terbitkan produk Lhie terlebih dahulu.");
        const check = await checkAndRecordLhieAvailability(client, mapped);
        return {
          ok: true as const,
          action: "availability" as const,
          available: check.available,
          total: check.total,
          upstreamFailed: check.upstreamFailed,
        };
      }
      const job = state.data.jobs[0];
      if (state.data.paused || job?.state !== "awaiting_approval")
        return fail("Pesanan tidak sedang menunggu persetujuan, atau pembelian sedang dijeda.");
      const total = purchasableIdr(await client.product(job.lhie_product_id));
      if (!total) return fail("SKU Lhie tidak bisa dibeli dengan saldo IDR saat ini.");
      if (BigInt(total) > BigInt(job.max_cost_idr))
        return fail(
          `Kutipan Lhie Rp${BigInt(total).toLocaleString("id-ID")} melewati batas modal pesanan.`,
        );
      const recorded = await sb.rpc("lhie_record_quote", {
        _order_id: data.orderId,
        _amount_idr: total,
        _credential,
        _generation: state.data.generation,
      });
      if (recorded.error || !recorded.data)
        return fail("Kutipan tidak tersimpan. Muat ulang status pesanan.");
      return { ok: true as const, action: "quote" as const, orderId: data.orderId, total };
    } catch (err) {
      const { LhieStoreError } = await import("./lhie-store.server");
      if (err instanceof LhieStoreError) {
        if (err.status === 401 || err.status === 403) {
          return fail("API key Lhie Store ditolak supplier. Periksa atau perbarui API key.");
        }
        if (err.status === 429) {
          return fail("Permintaan ke Lhie Store sedang dibatasi (429). Tunggu sekitar satu menit.");
        }
      }
      return fail("Lhie tidak dapat diperiksa saat ini. Tidak ada debit dari pengecekan ini.");
    }
  });
