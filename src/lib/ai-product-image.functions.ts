import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";
import { enforceRateLimit } from "./rate-limit.server";

type Ctx = AuthzContext & { supabase: any };

async function hasPerm(ctx: Ctx, permission: string): Promise<boolean> {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(ctx, permission, {
      endpoint: `serverFn:ai-product-image:${permission}`,
    });
    return true;
  } catch {
    return false;
  }
}

async function hasAnyProductAiPerm(ctx: Ctx): Promise<boolean> {
  if (await hasPerm(ctx, "settings.manage")) return true;
  if (await hasPerm(ctx, "products.update")) return true;
  if (await hasPerm(ctx, "products.create")) return true;
  return false;
}

/**
 * Status konfigurasi penuh Generator Gambar Produk AI (9Router) untuk Pengaturan Admin.
 * TIDAK pernah mengembalikan nilai mentah API key.
 */
export const getAiImageAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await hasPerm(ctx, "settings.view"))) {
      return { forbidden: true as const };
    }

    const ai = await import("./ai-product-image.server");
    const cfg = await ai.loadAiImageConfig();
    const envCfg = ai.aiImageConfigFromEnv();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: dbRows } = await supabaseAdmin
      .from("system_settings")
      .select("key, value")
      .in("key", [...ai.AI_IMAGE_SETTING_KEYS]);

    const dbMap = new Map<string, unknown>(
      ((dbRows ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const hasDbApiKey =
      typeof dbMap.get("ai_image_api_key_enc") === "string" &&
      String(dbMap.get("ai_image_api_key_enc")).length > 0;

    return {
      forbidden: false as const,
      ready: Boolean(cfg && cfg.apiKey),
      enabled: cfg ? cfg.enabled : dbMap.get("ai_image_enabled") !== false,
      source: cfg ? cfg.source : ("none" as const),
      hasDbConfig: hasDbApiKey || dbMap.size > 0,
      hasEnvFallback: Boolean(envCfg?.apiKey),
      hasApiKey: Boolean(cfg?.apiKey),
      apiKeyPreview: cfg ? ai.maskAiImageKey(cfg.apiKey) : null,
      baseUrl: cfg?.baseUrl ?? ai.AI_IMAGE_DEFAULT_BASE_URL,
      models: cfg?.models ?? [...ai.AI_IMAGE_DEFAULT_MODELS],
      size: cfg?.size ?? ("1536x1024" as const),
      customInstructions: cfg?.customInstructions ?? "",
    };
  });

/**
 * Pengecekan ringan ketersediaan Generator Gambar AI untuk halaman Produk/Supplier/Reseller.
 */
export const getAiImageAvailability = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await hasAnyProductAiPerm(ctx))) {
      return { allowed: false as const, ready: false, enabled: false, modelsCount: 0 };
    }
    const ai = await import("./ai-product-image.server");
    const cfg = await ai.loadAiImageConfig();
    return {
      allowed: true as const,
      ready: Boolean(cfg && cfg.apiKey && cfg.enabled),
      enabled: Boolean(cfg?.enabled),
      modelsCount: cfg?.models.length ?? 0,
    };
  });

const saveAiImageSchema = z
  .object({
    enabled: z.boolean(),
    baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
    apiKey: z.string().trim().max(300).optional().or(z.literal("")),
    models: z.array(z.string().trim().min(2).max(100)).min(1).max(6),
    size: z.enum(["1536x1024", "1024x1024"]).default("1536x1024"),
    customInstructions: z.string().trim().max(600).optional().or(z.literal("")),
  })
  .strict();

/**
 * Simpan konfigurasi 9Router AI Image Generator (API Key dienkripsi AES-256-GCM).
 */
export const saveAiImageConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveAiImageSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await hasPerm(ctx, "settings.manage"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin mengubah pengaturan AI." };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.ai.config_write");
    if (limited) return { ok: false as const, error: limited.error };

    const ai = await import("./ai-product-image.server");
    const baseUrl = ai.normalizeAiImageBaseUrl(data.baseUrl);
    if (!baseUrl) {
      return {
        ok: false as const,
        error: "Base URL 9Router harus berupa alamat HTTPS publik yang valid.",
      };
    }

    const cleanModels = ai.normalizeAiImageModels(data.models);
    if (cleanModels.length === 0) {
      return { ok: false as const, error: "Isi minimal 1 ID model gambar yang valid." };
    }

    if (data.apiKey && data.apiKey.length < 8) {
      return { ok: false as const, error: "API Key 9Router terlalu pendek." };
    }

    const { encryptSecret, encryptionReady } = await import("./crypto.server");
    if (data.apiKey && !encryptionReady()) {
      return {
        ok: false as const,
        error: "Kunci enkripsi server belum tersedia; API Key tidak dapat disimpan dengan aman.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingRow } = await supabaseAdmin
      .from("system_settings")
      .select("value")
      .eq("key", "ai_image_api_key_enc")
      .maybeSingle();
    const envCfg = ai.aiImageConfigFromEnv();

    let apiKeyEnc = typeof existingRow?.value === "string" ? String(existingRow.value) : "";
    if (data.apiKey) {
      const enc = encryptSecret(data.apiKey);
      if (!enc) return { ok: false as const, error: "API Key gagal dienkripsi. Coba lagi." };
      apiKeyEnc = enc;
    }

    if (data.enabled && !apiKeyEnc && !envCfg?.apiKey) {
      return {
        ok: false as const,
        error: "API Key 9Router wajib diisi sebelum mengaktifkan Generator Gambar AI.",
      };
    }

    const rows: { key: string; value: unknown; description: string; is_public: boolean }[] = [
      {
        key: "ai_image_enabled",
        value: data.enabled,
        description: "Aktifkan generator gambar produk AI (9Router)",
        is_public: false,
      },
      {
        key: "ai_image_base_url",
        value: baseUrl,
        description: "Base URL OpenAI-compatible 9Router untuk gambar produk AI",
        is_public: false,
      },
      {
        key: "ai_image_models",
        value: cleanModels,
        description: "Urutan prioritas fallback model gambar AI",
        is_public: false,
      },
      {
        key: "ai_image_size",
        value: data.size,
        description: "Ukuran gambar promo AI (1536x1024 atau 1024x1024)",
        is_public: false,
      },
      {
        key: "ai_image_custom_instructions",
        value: data.customInstructions ?? "",
        description: "Catatan gaya tambahan untuk prompt template gambar produk AI",
        is_public: false,
      },
    ];
    if (apiKeyEnc) {
      rows.push({
        key: "ai_image_api_key_enc",
        value: apiKeyEnc,
        description: "API Key 9Router terenkripsi AES-256-GCM",
        is_public: false,
      });
    }

    const { error } = await supabaseAdmin
      .from("system_settings")
      .upsert(rows as any, { onConflict: "key" });
    if (error) {
      console.error("[ai-image] simpan pengaturan gagal:", error.message);
      return { ok: false as const, error: "Pengaturan AI gagal disimpan." };
    }

    ai.clearAiImageConfigCache();

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: ctx.userId,
      action: "admin.ai_image.config_update",
      entity_type: "system_settings",
      after_json: {
        enabled: data.enabled,
        baseUrl,
        models: cleanModels,
        size: data.size,
        apiKeyRotated: Boolean(data.apiKey),
      },
    } as any);

    return { ok: true as const, models: cleanModels, baseUrl };
  });

/**
 * Uji koneksi read-only ke 9Router (`GET /models`) tanpa memakai kuota generate gambar.
 */
export const testAiImageConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
        apiKey: z.string().trim().max(300).optional().or(z.literal("")),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await hasPerm(ctx, "settings.manage"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin menguji koneksi AI." };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.ai.test");
    if (limited) return { ok: false as const, error: limited.error };

    const ai = await import("./ai-product-image.server");
    return ai.testAiRouterConnection({
      baseUrl: data.baseUrl || undefined,
      apiKey: data.apiKey || undefined,
    });
  });

const generateDraftSchema = z
  .object({
    name: z.string().trim().min(2, "Isi nama produk minimal 2 karakter dulu.").max(140),
    categoryName: z.string().trim().max(80).nullable().optional(),
    shortDescription: z.string().trim().max(300).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    planLabel: z.string().trim().max(80).nullable().optional(),
    sellingPriceIdr: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    originalPriceIdr: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    mode: z.enum(["platform", "reseller"]).default("platform"),
    extraInstructions: z.string().trim().max(400).optional(),
  })
  .strict();

/**
 * Generate gambar promo AI untuk draft produk di form `/admin/produk`,
 * `/admin/settings/supplier`, atau modal `/admin/reseller`.
 * Gambar otomatis diunggah ke `catalog-images` -> mengembalikan URL publik siap simpan.
 */
export const generateProductImageDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => generateDraftSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await hasAnyProductAiPerm(ctx))) {
      return { ok: false as const, error: "Anda tidak memiliki izin membuat gambar produk AI." };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.ai.image_generate");
    if (limited) return { ok: false as const, error: limited.error };

    const ai = await import("./ai-product-image.server");
    return ai.generateEbrystoreProductImage(data);
  });

export type MissingProductImageItem = {
  id: string;
  target: "platform_product" | "reseller_catalog";
  name: string;
  subtitle: string;
  priceIdr: number | null;
};

/**
 * Daftar produk Platform Store atau Katalog Reseller yang belum memiliki thumbnail,
 * untuk dipilih dan dijalankan lewat Auto-Generate Massal.
 */
export const listMissingProductImages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        scope: z.enum(["platform", "reseller"]),
        limit: z.number().int().min(1).max(100).default(50),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.scope === "platform") {
      if (!(await hasPerm(ctx, "products.update"))) {
        return { ok: false as const, error: "Anda tidak memiliki izin mengubah produk.", items: [] as MissingProductImageItem[] };
      }
      const limited = await enforceRateLimit(ctx.userId, "admin.ai.list_missing");
      if (limited) return { ok: false as const, error: limited.error, items: [] as MissingProductImageItem[] };
      const { data: rows, error } = await (supabaseAdmin as any)
        .from("digital_products")
        .select("id, name, slug, price, discount_price, status, thumbnail_url, categories(name)")
        .is("store_id", null)
        .is("deleted_at", null)
        .or("thumbnail_url.is.null,thumbnail_url.eq.")
        .order("updated_at", { ascending: false })
        .limit(data.limit);
      if (error) {
        return { ok: false as const, error: "Daftar produk tanpa gambar gagal dimuat.", items: [] as MissingProductImageItem[] };
      }
      const items: MissingProductImageItem[] = (rows ?? []).map((r: any) => ({
        id: r.id,
        target: "platform_product" as const,
        name: r.name,
        subtitle: `${r.categories?.name ?? "Tanpa kategori"} · ${r.status === "published" ? "Terbit" : r.status}`,
        priceIdr: Number(r.discount_price ?? r.price ?? 0) || null,
      }));
      return { ok: true as const, items };
    }

    if (!(await hasPerm(ctx, "settings.manage")) || !(await hasPerm(ctx, "payments.verify"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin mengelola katalog reseller.", items: [] as MissingProductImageItem[] };
    }
    const limitedReseller = await enforceRateLimit(ctx.userId, "admin.ai.list_missing");
    if (limitedReseller) return { ok: false as const, error: limitedReseller.error, items: [] as MissingProductImageItem[] };
    const { data: rawState, error: stateErr } = await supabaseAdmin.rpc("lhie_reseller_admin_state", {
      _actor_id: ctx.userId,
    });
    if (stateErr || !rawState || typeof rawState !== "object") {
      return { ok: false as const, error: "Katalog reseller gagal dimuat.", items: [] as MissingProductImageItem[] };
    }
    const rawItems = Array.isArray((rawState as any).items) ? ((rawState as any).items as any[]) : [];
    const items: MissingProductImageItem[] = rawItems
      .filter((i) => i.configured && (!i.default_thumbnail_url || String(i.default_thumbnail_url).trim() === ""))
      .slice(0, data.limit)
      .map((i) => ({
        id: String(i.lhie_product_id),
        target: "reseller_catalog" as const,
        name: String(i.default_name ?? i.supplier_name ?? `SKU #${i.lhie_product_id}`),
        subtitle: i.enabled ? "Katalog reseller aktif (white-label)" : "Katalog reseller ditutup",
        priceIdr: null,
      }));
    return { ok: true as const, items };
  });

const generateAndApplySchema = z.discriminatedUnion("target", [
  z
    .object({
      target: z.literal("platform_product"),
      productId: z.string().uuid(),
      extraInstructions: z.string().trim().max(400).optional(),
    })
    .strict(),
  z
    .object({
      target: z.literal("reseller_catalog"),
      lhieProductId: z.string().regex(/^[1-9][0-9]{0,39}$/),
      extraInstructions: z.string().trim().max(400).optional(),
    })
    .strict(),
]);

/**
 * Generate gambar promo AI DAN langsung terapkan ke database produk / katalog reseller
 * dalam satu langkah atomik server-side (digunakan oleh tombol massal & tombol cepat).
 */
export const generateAndApplyProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => generateAndApplySchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ai = await import("./ai-product-image.server");

    if (data.target === "platform_product") {
      if (!(await hasPerm(ctx, "products.update"))) {
        return { ok: false as const, error: "Anda tidak memiliki izin mengubah produk." };
      }
      const limited = await enforceRateLimit(ctx.userId, "admin.ai.image_generate");
      if (limited) return { ok: false as const, error: limited.error };
      const { data: prod, error: prodErr } = await (supabaseAdmin as any)
        .from("digital_products")
        .select("id, name, slug, short_description, description, price, discount_price, categories(name)")
        .eq("id", data.productId)
        .is("store_id", null)
        .is("deleted_at", null)
        .maybeSingle();
      if (prodErr || !prod) {
        return { ok: false as const, error: "Produk Platform Store tidak ditemukan." };
      }

      const effectivePrice = Number(prod.discount_price ?? prod.price ?? 0);
      const originalPrice = prod.discount_price ? Number(prod.price ?? 0) : null;
      const gen = await ai.generateEbrystoreProductImage({
        mode: "platform",
        name: prod.name,
        categoryName: prod.categories?.name ?? null,
        shortDescription: prod.short_description,
        description: prod.description,
        sellingPriceIdr: effectivePrice > 0 ? effectivePrice : null,
        originalPriceIdr: originalPrice && originalPrice > effectivePrice ? originalPrice : null,
        extraInstructions: data.extraInstructions,
      });
      if (!gen.ok) return gen;

      const { error: updErr } = await (supabaseAdmin as any)
        .from("digital_products")
        .update({ thumbnail_url: gen.url, updated_at: new Date().toISOString() })
        .eq("id", prod.id)
        .is("store_id", null);
      if (updErr) {
        return { ok: false as const, error: "Gambar dibuat tetapi gagal disimpan ke produk." };
      }

      const { clearServerCache } = await import("./server-cache.server");
      clearServerCache("catalog:product");
      clearServerCache("catalog:home");

      await supabaseAdmin.from("audit_logs").insert({
        actor_id: ctx.userId,
        action: "admin.ai_image.apply_platform_product",
        entity_type: "digital_product",
        entity_id: prod.id,
        after_json: {
          thumbnail_url: gen.url,
          model_used: gen.modelUsed,
          duration_ms: gen.durationMs,
        },
      } as any);

      return {
        ok: true as const,
        url: gen.url,
        modelUsed: gen.modelUsed,
        durationMs: gen.durationMs,
        name: String(prod.name),
      };
    }

    // Target: reseller_catalog (white-label, tanpa nominal harga tetap)
    if (!(await hasPerm(ctx, "settings.manage")) || !(await hasPerm(ctx, "payments.verify"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin mengelola katalog reseller." };
    }
    const limitedReseller = await enforceRateLimit(ctx.userId, "admin.ai.image_generate");
    if (limitedReseller) return { ok: false as const, error: limitedReseller.error };
    const { data: rawState, error: stateErr } = await supabaseAdmin.rpc("lhie_reseller_admin_state", {
      _actor_id: ctx.userId,
    });
    if (stateErr || !rawState || typeof rawState !== "object") {
      return { ok: false as const, error: "Katalog reseller tidak dapat dimuat." };
    }
    const rawItems = Array.isArray((rawState as any).items) ? ((rawState as any).items as any[]) : [];
    const rawCats = Array.isArray((rawState as any).categories)
      ? ((rawState as any).categories as { id: string; name: string }[])
      : [];
    const item = rawItems.find((i) => String(i.lhie_product_id) === data.lhieProductId);
    if (!item || !item.configured) {
      return { ok: false as const, error: "Item katalog reseller tidak ditemukan atau belum dibuka." };
    }

    const categoryName =
      rawCats.find((c) => c.id === item.default_category_id)?.name ?? null;
    const productName = String(item.default_name ?? item.supplier_name ?? `Produk Digital`);

    const gen = await ai.generateEbrystoreProductImage({
      mode: "reseller",
      name: productName,
      categoryName,
      shortDescription: item.default_short_description,
      description: item.default_description,
      planLabel: item.plan_label,
      sellingPriceIdr: null,
      originalPriceIdr: null,
      extraInstructions: data.extraInstructions,
    });
    if (!gen.ok) return gen;

    const { error: upsertErr } = await supabaseAdmin.rpc("lhie_reseller_upsert", {
      _actor_id: ctx.userId,
      _lhie_product_id: data.lhieProductId,
      _enabled: Boolean(item.enabled),
      _default_name: productName,
      _reseller_cost_idr: Number(item.reseller_cost_idr),
      _max_supplier_cost_idr: Number(item.max_supplier_cost_idr),
      _min_selling_price_idr: item.min_selling_price_idr ? Number(item.min_selling_price_idr) : null,
      _default_short_description: item.default_short_description || null,
      _default_description: item.default_description || null,
      _default_category_id: item.default_category_id || null,
      _default_thumbnail_url: gen.url,
    });
    if (upsertErr) {
      return { ok: false as const, error: "Gambar dibuat tetapi gagal disimpan ke katalog reseller." };
    }

    return {
      ok: true as const,
      url: gen.url,
      modelUsed: gen.modelUsed,
      durationMs: gen.durationMs,
      name: productName,
    };
  });
