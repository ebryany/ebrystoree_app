import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuthzContext } from "./authz.server";
import {
  buildDigiflazzRefId,
  classifyDigiflazzRc,
  DIGIFLAZZ_RESELLER_DISCOUNT_MODES,
  DIGIFLAZZ_RESELLER_TIERS,
  getStatusPollCooldownRemainingSeconds,
  isWithinDigiflazzStatusWindow,
} from "./digiflazz";

const uuidSchema = z.string().uuid();
const secretKeyInput = z
  .string()
  .trim()
  .min(6, "Kunci minimal 6 karakter.")
  .max(256, "Kunci terlalu panjang.")
  .refine((v) => !/\s/.test(v), "Kunci tidak boleh mengandung spasi.");

const tieredMarginRuleSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(2).max(100),
    group: z.enum(["pulsa", "data", "pln", "ewallet", "games", "lainnya", "all"]),
    min_cost: z.number().int().min(0).max(100_000_000),
    max_cost: z.number().int().min(0).max(100_000_000),
    margin_mode: z.enum(["fixed", "percent"]),
    margin_value: z.number().min(0).max(10_000_000),
    round_to: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
  })
  .strict();

export type DigiflazzTieredMarginRule = z.infer<typeof tieredMarginRuleSchema>;

const digiflazzCommandSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("save_credentials"),
      mode: z.enum(["sandbox", "production"]),
      username: z
        .string()
        .trim()
        .min(3, "Username Digiflazz minimal 3 karakter.")
        .max(120, "Username Digiflazz terlalu panjang.")
        .refine((v) => !/\s/.test(v), "Username tidak boleh mengandung spasi."),
      devKey: z.string().trim().max(256).optional(),
      prodKey: z.string().trim().max(256).optional(),
      webhookSecret: z.string().trim().max(256).optional(),
      enabled: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("toggle_connection"),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("clear_keys"),
    })
    .strict(),
  z
    .object({
      action: z.literal("pause"),
      paused: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("save_policy"),
      autoRefundOnPermanentFail: z.boolean(),
      autoRepriceOnSync: z.boolean(),
      defaultMarginMode: z.enum(["fixed", "percent"]),
      defaultMarginValue: z.number().min(0).max(10_000_000),
      defaultRoundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
      costBufferPercent: z.number().min(0).max(50),
    })
    .strict(),
  z
    .object({
      action: z.literal("check_balance"),
    })
    .strict(),
  z
    .object({
      action: z.literal("sync_catalog"),
    })
    .strict(),
  z
    .object({
      action: z.literal("upsert_offering"),
      buyerSkuCode: z.string().trim().min(1).max(80),
      displayName: z.string().trim().min(2).max(140),
      active: z.boolean(),
      marginMode: z.enum(["fixed", "percent", "custom"]),
      marginValue: z.number().min(0).max(10_000_000),
      roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
      sellingPriceIdr: z.number().int().positive().max(1_000_000_000),
      maxCostIdr: z.number().int().positive().max(1_000_000_000),
      sortOrder: z.number().int().min(0).max(9999).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("bulk_apply_pricing"),
      skuCodes: z.array(z.string().trim().min(1).max(80)).min(1).max(1500),
      marginMode: z.enum(["fixed", "percent"]),
      marginValue: z.number().min(0).max(10_000_000),
      roundTo: z.union([z.literal(1), z.literal(100), z.literal(500), z.literal(1000)]),
      costBufferPercent: z.number().min(0).max(50),
      activate: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("sandbox_test"),
      buyerSkuCode: z
        .string()
        .trim()
        .min(1, "Kode SKU wajib diisi.")
        .max(80)
        .refine((v) => !/\s/.test(v), "Kode SKU tidak boleh mengandung spasi."),
      customerNo: z
        .string()
        .trim()
        .min(5, "Nomor tujuan minimal 5 karakter.")
        .max(64)
        .refine((v) => !/\s/.test(v), "Nomor tujuan tidak boleh mengandung spasi."),
      maxPriceIdr: z.number().int().positive().max(1_000_000_000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("inquiry_pln_test"),
      customerNo: z
        .string()
        .trim()
        .regex(/^[0-9]{11,13}$/, "Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka."),
    })
    .strict(),
  z
    .object({
      action: z.literal("reconcile_job"),
      jobId: uuidSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("job_action"),
      jobId: uuidSchema,
      jobAction: z.enum(["refund_to_balance", "mark_succeeded"]),
      note: z.string().trim().min(5, "Catatan alasan minimal 5 karakter.").max(300),
      manualSn: z.string().trim().max(160).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("save_anti_boncos_policy"),
      minProfitIdr: z.number().int().min(0).max(10_000_000),
      maxAutoSkuCostIdr: z.number().int().min(0).max(100_000_000),
      depositAlertThresholdIdr: z.number().int().min(0).max(1_000_000_000),
      depositCriticalFloorIdr: z.number().int().min(0).max(1_000_000_000),
      enforcePrecheckoutDepositGuard: z.boolean(),
      priceSpikeThresholdPercent: z.number().min(0).max(200),
      enforceNonMultiGuard: z.boolean(),
      fallbackMdrCustomerBearer: z.boolean(),
      autoSyncEnabled: z.boolean(),
      autoRepriceOnSync: z.boolean(),
      costBufferPercent: z.number().min(0).max(50),
      tieredMarginRules: z.array(tieredMarginRuleSchema).min(1).max(25),
    })
    .strict(),
  z
    .object({
      action: z.literal("apply_tiered_pricing"),
      includeUnpublished: z.boolean(),
      deactivateOverCap: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("release_price_spike"),
      buyerSkuCode: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),
]);

export type DigiflazzAdminCommand = z.infer<typeof digiflazzCommandSchema>;

const controlSchema = z.object({
  enabled: z.boolean(),
  paused: z.boolean(),
  mode: z.enum(["sandbox", "production"]),
  username: z.string().nullable(),
  has_dev_key: z.boolean(),
  has_prod_key: z.boolean(),
  has_webhook_secret: z.boolean(),
  key_updated_at: z.string().nullable(),
  generation: uuidSchema,
  storefront_path: z.string(),
  auto_refund_on_permanent_fail: z.boolean(),
  auto_reprice_on_sync: z.boolean(),
  default_margin_mode: z.enum(["fixed", "percent"]),
  default_margin_value: z.string(),
  default_round_to: z.number().int(),
  cost_buffer_percent: z.string(),
  min_profit_idr: z.string().optional().default("200"),
  max_auto_sku_cost_idr: z.string().optional().default("500000"),
  deposit_alert_threshold_idr: z.string().optional().default("300000"),
  deposit_critical_floor_idr: z.string().optional().default("50000"),
  enforce_precheckout_deposit_guard: z.boolean().optional().default(true),
  price_spike_threshold_percent: z.string().optional().default("10"),
  enforce_non_multi_guard: z.boolean().optional().default(true),
  fallback_mdr_customer_bearer: z.boolean().optional().default(true),
  auto_sync_enabled: z.boolean().optional().default(true),
  last_deposit_alert_at: z.string().nullable().optional().default(null),
  tiered_margin_rules: z.array(tieredMarginRuleSchema).optional().default([]),
  last_deposit_idr: z.string().nullable(),
  last_deposit_checked_at: z.string().nullable(),
  last_catalog_synced_at: z.string().nullable(),
  updated_at: z.string(),
});

const metricsSchema = z.object({
  catalog_total: z.number().int().nonnegative(),
  catalog_available: z.number().int().nonnegative(),
  offerings_total: z.number().int().nonnegative(),
  offerings_active: z.number().int().nonnegative(),
  skus_below_min_profit: z.number().int().nonnegative().optional().default(0),
  skus_price_spike_held: z.number().int().nonnegative().optional().default(0),
  skus_over_max_cost_cap: z.number().int().nonnegative().optional().default(0),
  jobs_total: z.number().int().nonnegative(),
  jobs_succeeded: z.number().int().nonnegative(),
  jobs_pending: z.number().int().nonnegative(),
  jobs_review: z.number().int().nonnegative(),
  jobs_refunded: z.number().int().nonnegative(),
  gross_revenue_idr: z.string(),
  actual_cost_idr: z.string(),
  realized_profit_idr: z.string(),
  webhooks_24h: z.number().int().nonnegative(),
  webhooks_invalid_24h: z.number().int().nonnegative(),
});

const catalogRowSchema = z.object({
  buyer_sku_code: z.string(),
  product_name: z.string(),
  category: z.string(),
  brand: z.string(),
  type: z.string(),
  seller_name: z.string().nullable(),
  price_idr: z.string(),
  previous_price_idr: z.string().nullable().optional().default(null),
  price_spike_held_at: z.string().nullable().optional().default(null),
  price_spike_pct: z.string().nullable().optional().default(null),
  buyer_product_status: z.boolean(),
  seller_product_status: z.boolean(),
  unlimited_stock: z.boolean(),
  stock: z.number().int().nonnegative(),
  multi: z.boolean(),
  start_cut_off: z.string(),
  end_cut_off: z.string(),
  description: z.string(),
  fetched_at: z.string(),
  offering_active: z.boolean().nullable(),
  offering_display_name: z.string().nullable(),
  offering_margin_mode: z.enum(["fixed", "percent", "custom"]).nullable(),
  offering_margin_value: z.string().nullable(),
  offering_round_to: z.number().int().nullable(),
  offering_selling_price_idr: z.string().nullable(),
  offering_max_cost_idr: z.string().nullable(),
  offering_sort_order: z.number().int().nullable(),
});

const jobRowSchema = z.object({
  id: uuidSchema,
  order_id: uuidSchema,
  order_number: z.string().nullable(),
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  customer_no: z.string(),
  max_cost_idr: z.string(),
  selling_price_idr: z.string(),
  actual_cost_idr: z.string().nullable(),
  state: z.enum(["queued", "dispatching", "pending", "succeeded", "failed_refunded", "review"]),
  provider_status: z.string().nullable(),
  provider_rc: z.string().nullable(),
  provider_message: z.string().nullable(),
  provider_sn: z.string().nullable(),
  buyer_last_saldo: z.string().nullable(),
  retry_count: z.number().int().nonnegative(),
  dispatched_at: z.string().nullable(),
  last_polled_at: z.string().nullable(),
  next_attempt_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  reason: z.string().nullable(),
  created_at: z.string(),
});

const jsonPrimitiveSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const webhookRowSchema = z.object({
  id: uuidSchema,
  event_type: z.string(),
  ref_id: z.string().nullable(),
  provider_rc: z.string().nullable(),
  provider_status: z.string().nullable(),
  signature_valid: z.boolean(),
  processing_status: z.enum(["received", "processed", "ignored", "error"]),
  error_message: z.string().nullable(),
  payload_summary: z.record(z.string(), jsonPrimitiveSchema).catch({}),
  received_at: z.string(),
});

const sandboxRowSchema = z.object({
  id: uuidSchema,
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  customer_no: z.string(),
  max_price_idr: z.string().nullable(),
  status: z.string(),
  rc: z.string().nullable(),
  message: z.string().nullable(),
  sn: z.string().nullable(),
  price_idr: z.string().nullable(),
  buyer_last_saldo: z.string().nullable(),
  webhook_received_at: z.string().nullable(),
  created_at: z.string(),
});

const adminStateSchema = z.object({
  control: controlSchema,
  metrics: metricsSchema,
  catalog: z.array(catalogRowSchema),
  jobs: z.array(jobRowSchema),
  webhooks: z.array(webhookRowSchema),
  sandbox_runs: z.array(sandboxRowSchema),
});

export type DigiflazzControlState = z.infer<typeof controlSchema>;
export type DigiflazzMetricsState = z.infer<typeof metricsSchema>;
export type DigiflazzCatalogRow = z.infer<typeof catalogRowSchema>;
export type DigiflazzJobRow = z.infer<typeof jobRowSchema>;
export type DigiflazzWebhookRow = z.infer<typeof webhookRowSchema>;
export type DigiflazzSandboxRunRow = z.infer<typeof sandboxRowSchema>;

const resellerSampleSkuSchema = z
  .object({
    buyer_sku_code: z.string(),
    display_name: z.string(),
    cost_idr: z.string(),
    selling_price_idr: z.string(),
  })
  .nullable();

const resellerOverviewSummarySchema = z.object({
  total_resellers: z.number().int().nonnegative(),
  active_resellers: z.number().int().nonnegative(),
  inactive_resellers: z.number().int().nonnegative(),
  total_balance_idr: z.string(),
  total_orders: z.number().int().nonnegative(),
  succeeded_orders: z.number().int().nonnegative(),
  today_orders: z.number().int().nonnegative(),
  today_spend_idr: z.string(),
  total_spend_idr: z.string(),
  total_savings_idr: z.string(),
  sample_sku: resellerSampleSkuSchema,
});

const digiflazzResellerItemSchema = z.object({
  user_id: uuidSchema,
  full_name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  roles: z.array(z.string()),
  store_id: uuidSchema.nullable(),
  store_name: z.string().nullable(),
  store_status: z.string().nullable(),
  digital_reseller_enabled: z.boolean(),
  enabled: z.boolean(),
  tier: z.enum(DIGIFLAZZ_RESELLER_TIERS),
  discount_mode: z.enum(DIGIFLAZZ_RESELLER_DISCOUNT_MODES),
  discount_value: z.string(),
  daily_limit_idr: z.string(),
  note: z.string(),
  balance_idr: z.string(),
  total_orders: z.number().int().nonnegative(),
  succeeded_orders: z.number().int().nonnegative(),
  pending_orders: z.number().int().nonnegative(),
  failed_orders: z.number().int().nonnegative(),
  today_orders: z.number().int().nonnegative(),
  today_spend_idr: z.string(),
  total_spend_idr: z.string(),
  total_savings_idr: z.string(),
  last_order_at: z.string().nullable(),
  enabled_at: z.string().nullable(),
  updated_at: z.string(),
  user_created_at: z.string(),
});

const digiflazzResellersOverviewSchema = z.object({
  summary: resellerOverviewSummarySchema,
  items: z.array(digiflazzResellerItemSchema),
});

const resellerDetailJobSchema = z.object({
  id: uuidSchema,
  order_id: uuidSchema,
  order_number: z.string().nullable(),
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  display_name: z.string(),
  customer_no: z.string(),
  state: z.enum(["queued", "dispatching", "pending", "succeeded", "failed_refunded", "review"]),
  provider_status: z.string().nullable(),
  provider_rc: z.string().nullable(),
  provider_sn: z.string().nullable(),
  selling_price_idr: z.string(),
  actual_cost_idr: z.string().nullable(),
  retail_price_idr: z.string().nullable(),
  reseller_discount_idr: z.string().nullable(),
  created_at: z.string(),
});

const resellerDetailLedgerSchema = z.object({
  id: uuidSchema,
  direction: z.enum(["credit", "debit"]),
  amount: z.string(),
  source_type: z.string(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  created_at: z.string(),
});

const resellerDetailSchema = z.object({
  jobs: z.array(resellerDetailJobSchema),
  ledger: z.array(resellerDetailLedgerSchema),
});

export type DigiflazzResellerSummary = z.infer<typeof resellerOverviewSummarySchema>;
export type DigiflazzResellerItem = z.infer<typeof digiflazzResellerItemSchema>;
export type DigiflazzResellerDetail = z.infer<typeof resellerDetailSchema>;

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Anda memerlukan izin mengelola pengaturan dan memverifikasi pembayaran.",
  SUPPLIER_PAUSE_REQUIRED: "Jeda transaksi Digiflazz terlebih dahulu sebelum mengubah kredensial atau mode.",
  SUPPLIER_KEY_REQUIRED: "Lengkapi username dan API key sesuai mode aktif sebelum mengaktifkan koneksi.",
  INVALID_SUPPLIER_CREDENTIALS: "Format kunci terenkripsi tidak valid.",
  INVALID_MODE: "Mode harus Sandbox atau Production.",
  INVALID_POLICY: "Konfigurasi margin atau pembulatan tidak valid.",
  SKU_NOT_FOUND: "Kode SKU tidak ditemukan di cache katalog. Lakukan sinkronisasi terlebih dahulu.",
  INVALID_OFFERING_PRICE: "Batas modal tidak boleh melebihi harga jual, dan nominal harus lebih dari Rp0.",
  BELOW_MIN_PROFIT: "Harga jual menghasilkan laba di bawah Hard Profit Floor (min profit). Naikkan margin atau sesuaikan kebijakan di Tab Proteksi Anti-Boncos.",
  NOT_FOUND: "Data antrean tidak ditemukan.",
  INVALID_STATE: "Status antrean saat ini tidak mengizinkan tindakan tersebut.",
  SN_REQUIRED: "Nomor seri (SN) minimal 3 karakter wajib diisi untuk menandai transaksi sukses manual.",
  INVALID_ACTION: "Tindakan tidak dikenal.",
};

async function isDigiflazzAdminPermitted(context: AuthzContext): Promise<boolean> {
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(context, "settings.manage");
    await assertPermission(context, "payments.verify");
    return true;
  } catch {
    return false;
  }
}

function fail(error: string) {
  return { ok: false as const, error };
}

function mapRpcError(
  error: { message?: string; code?: string } | null,
  fallback = "Perubahan gagal disimpan. Muat ulang halaman lalu coba lagi.",
): string {
  if (!error) return "Permintaan gagal diproses.";
  if (error.code === "PGRST202" || (error.message ?? "").includes("digiflazz_")) {
    return "Migrasi database Digiflazz (20261210150000_digiflazz_supplier_pulsa_foundation.sql) belum diterapkan di Supabase aktif.";
  }
  const clean = (error.message ?? "").replace(/^.*?:\s*/, "").trim();
  if (ERROR_MESSAGES[clean]) return ERROR_MESSAGES[clean];
  console.error("[digiflazz-admin] RPC error:", { code: error.code, message: error.message });
  return fallback;
}

export const loadDigiflazzAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isDigiflazzAdminPermitted(context))) {
      return fail(ERROR_MESSAGES.FORBIDDEN);
    }
    const { encryptionReady } = await import("./crypto.server");
    const { configuredDigiflazzClient } = await import("./digiflazz-runtime.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const sb = supabaseAdmin as any;
    const { data, error } = await sb.rpc("digiflazz_admin_state", {
      _actor_id: context.userId,
    });

    if (error) {
      if (error.code === "PGRST202" || (error.message ?? "").includes("digiflazz_admin_state")) {
        return {
          ok: true as const,
          schemaReady: false,
          encryptionReady: encryptionReady(),
          configured: false,
          sandboxKeyReady: false,
          keyUnreadable: false,
          state: null,
        };
      }
      return fail(
        mapRpcError(error, "Gagal memuat data pengaturan Digiflazz. Muat ulang halaman lalu coba lagi."),
      );
    }

    const parsed = adminStateSchema.safeParse(data);
    if (!parsed.success) {
      return fail("Format data pengaturan Digiflazz tidak sesuai. Periksa versi migrasi database.");
    }

    const ready = encryptionReady();
    let activeConn: Awaited<ReturnType<typeof configuredDigiflazzClient>> = null;
    let sandboxConn: Awaited<ReturnType<typeof configuredDigiflazzClient>> = null;
    try {
      activeConn = await configuredDigiflazzClient();
    } catch {
      activeConn = null;
    }
    try {
      sandboxConn = await configuredDigiflazzClient({
        forceSandboxKey: true,
        allowWhileDisabled: true,
      });
    } catch {
      sandboxConn = null;
    }

    const ctl = parsed.data.control;
    const activeHasKey = ctl.mode === "sandbox" ? ctl.has_dev_key : ctl.has_prod_key;

    return {
      ok: true as const,
      schemaReady: true,
      encryptionReady: ready,
      configured: Boolean(activeConn),
      sandboxKeyReady: Boolean(sandboxConn),
      keyUnreadable: activeHasKey && ctl.enabled && ready && !activeConn,
      state: parsed.data,
    };
  });

export type LoadDigiflazzAdminResult = Extract<
  Awaited<ReturnType<typeof loadDigiflazzAdmin>>,
  { ok: true }
>;

export const updateDigiflazzAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => digiflazzCommandSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!(await isDigiflazzAdminPermitted(context))) {
      return fail(ERROR_MESSAGES.FORBIDDEN);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const actorId = context.userId;

    try {
      if (data.action === "save_credentials") {
        const { encryptSecret, encryptionReady } = await import("./crypto.server");
        if (!encryptionReady()) {
          return fail("Kunci enkripsi server belum siap. Periksa konfigurasi enkripsi di server.");
        }

        const encryptOptional = (raw: string | undefined, label: string) => {
          const clean = raw?.trim() ?? "";
          if (!clean) return { ok: true as const, value: null as string | null };
          const valid = secretKeyInput.safeParse(clean);
          if (!valid.success) {
            return {
              ok: false as const,
              error: `${label}: ${valid.error.issues[0]?.message ?? "format tidak valid."}`,
            };
          }
          const enc = encryptSecret(clean);
          if (!enc) return { ok: false as const, error: `${label} gagal dienkripsi.` };
          return { ok: true as const, value: enc };
        };

        const devEnc = encryptOptional(data.devKey, "Development Key");
        if (!devEnc.ok) return fail(devEnc.error);
        const prodEnc = encryptOptional(data.prodKey, "Production Key");
        if (!prodEnc.ok) return fail(prodEnc.error);
        const whEnc = encryptOptional(data.webhookSecret, "Webhook Secret");
        if (!whEnc.ok) return fail(whEnc.error);

        const { error } = await sb.rpc("digiflazz_save_control", {
          _actor_id: actorId,
          _mode: data.mode,
          _username: data.username,
          _dev_key_enc: devEnc.value,
          _prod_key_enc: prodEnc.value,
          _webhook_secret_enc: whEnc.value,
          _enabled: data.enabled ?? null,
        });
        if (error) return fail(mapRpcError(error));
        return { ok: true as const, message: "Kredensial Digiflazz berhasil disimpan terenkripsi." };
      }

      if (data.action === "toggle_connection") {
        const { clearServerCache } = await import("./server-cache.server");
        const { error } = await sb.rpc("digiflazz_save_control", {
          _actor_id: actorId,
          _enabled: data.enabled,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return {
          ok: true as const,
          message: data.enabled ? "Koneksi Digiflazz diaktifkan." : "Koneksi Digiflazz dinonaktifkan.",
        };
      }

      if (data.action === "clear_keys") {
        const { clearServerCache } = await import("./server-cache.server");
        const { error } = await sb.rpc("digiflazz_save_control", {
          _actor_id: actorId,
          _clear_keys: true,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return { ok: true as const, message: "Seluruh kredensial Digiflazz telah dihapus." };
      }

      if (data.action === "pause") {
        const { clearServerCache } = await import("./server-cache.server");
        const { error } = await sb.rpc("digiflazz_set_paused", {
          _actor_id: actorId,
          _paused: data.paused,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return {
          ok: true as const,
          message: data.paused
            ? "Transaksi Digiflazz dijeda sementara."
            : "Transaksi Digiflazz diaktifkan kembali.",
        };
      }

      if (data.action === "save_policy") {
        const { clearServerCache } = await import("./server-cache.server");
        const { error } = await sb.rpc("digiflazz_save_control", {
          _actor_id: actorId,
          _auto_refund_on_permanent_fail: data.autoRefundOnPermanentFail,
          _auto_reprice_on_sync: data.autoRepriceOnSync,
          _default_margin_mode: data.defaultMarginMode,
          _default_margin_value: data.defaultMarginValue,
          _default_round_to: data.defaultRoundTo,
          _cost_buffer_percent: data.costBufferPercent,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return { ok: true as const, message: "Kebijakan margin & auto-refund berhasil diperbarui." };
      }

      if (data.action === "check_balance") {
        const { allowDigiflazzRateLimit, configuredDigiflazzClient, maybeNotifyDigiflazzLowDeposit } =
          await import("./digiflazz-runtime.server");
        const { clearServerCache } = await import("./server-cache.server");
        const { DigiflazzApiError } = await import("./digiflazz.server");
        const conn = await configuredDigiflazzClient();
        if (!conn) {
          return fail("Koneksi Digiflazz belum aktif atau API key untuk mode saat ini belum tersimpan.");
        }
        if (!(await allowDigiflazzRateLimit("balance", actorId))) {
          return fail("Terlalu sering mengecek saldo. Tunggu sebentar lalu coba lagi.");
        }
        try {
          const { depositIdr } = await conn.client.checkBalance();
          await sb.rpc("digiflazz_record_deposit", {
            _actor_id: actorId,
            _deposit_idr: depositIdr,
          });
          clearServerCache("terasppob");
          void maybeNotifyDigiflazzLowDeposit();
          return {
            ok: true as const,
            message: `Saldo Digiflazz terverifikasi (${conn.mode}): Rp${depositIdr.toLocaleString("id-ID")}.`,
            depositIdr,
          };
        } catch (err) {
          if (err instanceof DigiflazzApiError) {
            if (err.rc === "45") return fail("IP server (43.156.83.235) belum di-whitelist di Digiflazz (rc 45).");
            if (err.rc === "41" || err.rc === "42") return fail("Username atau API key Digiflazz ditolak (rc 41/42).");
          }
          return fail("Gagal mengecek saldo ke server Digiflazz.");
        }
      }

      if (data.action === "sync_catalog") {
        const { syncDigiflazzPrepaidCatalog } = await import("./digiflazz-runtime.server");
        const res = await syncDigiflazzPrepaidCatalog(actorId, { source: "manual" });
        if (!res.ok) return fail(res.error);
        const notes: string[] = [];
        if (res.prunedCount > 0) notes.push(`${res.prunedCount} SKU lama dibersihkan`);
        if (res.deactivatedCount > 0) notes.push(`${res.deactivatedCount} SKU nonaktif Digiflazz dimatikan`);
        if (res.repricedCount > 0) notes.push(`${res.repricedCount} SKU diperbarui harganya`);
        if (res.spikeHeldCount > 0) notes.push(`${res.spikeHeldCount} SKU ditahan Price Spike Guard`);
        const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
        return {
          ok: true as const,
          message: `Sinkronisasi selesai: ${res.syncedCount} SKU Prabayar aktif dari Digiflazz${suffix}. Cache /terasppob disegarkan.`,
          syncedCount: res.syncedCount,
        };
      }

      if (data.action === "save_anti_boncos_policy") {
        const { clearServerCache } = await import("./server-cache.server");
        const { error } = await sb.rpc("digiflazz_save_anti_boncos_policy", {
          _actor_id: actorId,
          _min_profit_idr: data.minProfitIdr,
          _max_auto_sku_cost_idr: data.maxAutoSkuCostIdr,
          _deposit_alert_threshold_idr: data.depositAlertThresholdIdr,
          _deposit_critical_floor_idr: data.depositCriticalFloorIdr,
          _enforce_precheckout_deposit_guard: data.enforcePrecheckoutDepositGuard,
          _price_spike_threshold_percent: data.priceSpikeThresholdPercent,
          _enforce_non_multi_guard: data.enforceNonMultiGuard,
          _fallback_mdr_customer_bearer: data.fallbackMdrCustomerBearer,
          _auto_sync_enabled: data.autoSyncEnabled,
          _auto_reprice_on_sync: data.autoRepriceOnSync,
          _cost_buffer_percent: data.costBufferPercent,
          _tiered_margin_rules: data.tieredMarginRules,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return {
          ok: true as const,
          message: "Kebijakan Anti-Boncos & Aturan Margin Bertingkat berhasil disimpan.",
        };
      }

      if (data.action === "apply_tiered_pricing") {
        const { clearServerCache } = await import("./server-cache.server");
        const { data: resData, error } = await sb.rpc("digiflazz_apply_tiered_pricing", {
          _actor_id: actorId,
          _include_unpublished: data.includeUnpublished,
          _deactivate_over_cap: data.deactivateOverCap,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        const parsedRes = z
          .object({
            updated_count: z.number().int().nonnegative(),
            over_cap_inactive: z.number().int().nonnegative().optional(),
          })
          .safeParse(resData);
        const updatedCount = parsedRes.data?.updated_count ?? 0;
        const overCap = parsedRes.data?.over_cap_inactive ?? 0;
        const capNote = overCap > 0 ? ` (${overCap} SKU di atas batas modal dinonaktifkan otomatis)` : "";
        return {
          ok: true as const,
          message: `Rule Anti-Boncos diterapkan pada ${updatedCount} SKU${capNote}. Cache /terasppob disegarkan.`,
        };
      }

      if (data.action === "release_price_spike") {
        const { clearServerCache } = await import("./server-cache.server");
        const { data: releasedCount, error } = await sb.rpc("digiflazz_release_price_spike", {
          _actor_id: actorId,
          _buyer_sku_code: data.buyerSkuCode ?? null,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        const n = typeof releasedCount === "number" ? releasedCount : 0;
        return {
          ok: true as const,
          message: `${n} SKU dilepas dari tahanan Price Spike dan siap ditransaksikan kembali.`,
        };
      }

      if (data.action === "upsert_offering") {
        const { clearServerCache } = await import("./server-cache.server");
        if (data.maxCostIdr > data.sellingPriceIdr) {
          return fail("Batas modal maksimum tidak boleh melebihi harga jual.");
        }
        const { error } = await sb.rpc("digiflazz_upsert_offering", {
          _actor_id: actorId,
          _buyer_sku_code: data.buyerSkuCode,
          _display_name: data.displayName,
          _active: data.active,
          _margin_mode: data.marginMode,
          _margin_value: data.marginValue,
          _round_to: data.roundTo,
          _selling_price_idr: data.sellingPriceIdr,
          _max_cost_idr: data.maxCostIdr,
          _sort_order: data.sortOrder ?? 0,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        return {
          ok: true as const,
          message: `SKU ${data.buyerSkuCode} berhasil diperbarui dan cache /terasppob disegarkan.`,
        };
      }

      if (data.action === "bulk_apply_pricing") {
        const { clearServerCache } = await import("./server-cache.server");
        const { data: affected, error } = await sb.rpc("digiflazz_bulk_apply_pricing", {
          _actor_id: actorId,
          _sku_codes: data.skuCodes,
          _margin_mode: data.marginMode,
          _margin_value: data.marginValue,
          _round_to: data.roundTo,
          _cost_buffer_percent: data.costBufferPercent,
          _activate: data.activate,
        });
        if (error) return fail(mapRpcError(error));
        clearServerCache("terasppob");
        const count = typeof affected === "number" ? affected : data.skuCodes.length;
        return {
          ok: true as const,
          message: `${count} SKU berhasil diterapkan skema harga & kurasi untuk /terasppob (cache disegarkan).`,
        };
      }

      if (data.action === "sandbox_test") {
        const { allowDigiflazzRateLimit, configuredDigiflazzClient } =
          await import("./digiflazz-runtime.server");
        const { DigiflazzApiError } = await import("./digiflazz.server");
        // Selalu paksa kunci Sandbox (`development_key`) + `testing: true` agar 0 risiko saldo nyata!
        const conn = await configuredDigiflazzClient({
          forceSandboxKey: true,
          allowWhileDisabled: true,
        });
        if (!conn) {
          return fail("Simpan Username dan Development Key (Sandbox) terlebih dahulu di Tab Koneksi.");
        }
        if (!(await allowDigiflazzRateLimit("sandbox", actorId))) {
          return fail("Batas uji coba Sandbox tercapai. Tunggu 1 menit lalu coba lagi.");
        }
        const refId = buildDigiflazzRefId("SBX", crypto.randomUUID().slice(0, 10));
        try {
          const tx = await conn.client.createPrepaidTransaction({
            buyerSkuCode: data.buyerSkuCode,
            customerNo: data.customerNo,
            refId,
            maxPrice: data.maxPriceIdr,
            testing: true,
          });
          await sb.rpc("digiflazz_record_sandbox_run", {
            _actor_id: actorId,
            _ref_id: refId,
            _buyer_sku_code: data.buyerSkuCode,
            _customer_no: data.customerNo,
            _max_price_idr: data.maxPriceIdr ?? null,
            _status: tx.status || "Pending",
            _rc: tx.rc || null,
            _message: tx.message || null,
            _sn: tx.sn || null,
            _price_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
            _buyer_last_saldo:
              typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
          });
          return {
            ok: true as const,
            message: `Uji Sandbox dikirim (${refId}): ${tx.status || "Pending"} (rc ${tx.rc || "-"}).`,
            sandboxResult: {
              refId,
              status: tx.status,
              rc: tx.rc,
              message: tx.message,
              sn: tx.sn ?? "",
            },
          };
        } catch (err) {
          if (err instanceof DigiflazzApiError) {
            if (err.rc === "45") return fail("IP server belum terdaftar di Whitelist Digiflazz (rc 45).");
            if (err.rc === "41" || err.rc === "42") return fail("Development Key atau Username Sandbox tidak valid (rc 41/42).");
          }
          return fail("Permintaan uji Sandbox ke Digiflazz gagal diproses.");
        }
      }

      if (data.action === "inquiry_pln_test") {
        const { allowDigiflazzRateLimit, configuredDigiflazzClient } =
          await import("./digiflazz-runtime.server");
        const { DigiflazzApiError } = await import("./digiflazz.server");
        const conn = await configuredDigiflazzClient();
        if (!conn) {
          return fail("Aktifkan koneksi Digiflazz terlebih dahulu sebelum menguji Inquiry PLN.");
        }
        if (!(await allowDigiflazzRateLimit("pln_inquiry", actorId))) {
          return fail("Batas uji Inquiry PLN tercapai (maks 6x/menit) untuk menghindari blokir rc 86.");
        }
        try {
          const pln = await conn.client.inquiryPln(data.customerNo);
          return {
            ok: true as const,
            message: pln.name
              ? `Pelanggan PLN ditemukan: ${pln.name} (${pln.segment_power ?? "-"}).`
              : `Respons PLN (rc ${pln.rc || "-"}): ${pln.message || "Data pelanggan tidak ditemukan."}`,
            plnResult: pln,
          };
        } catch (err) {
          if (err instanceof DigiflazzApiError && err.code === "rate_limited") {
            return fail("Terkena batas rate-limit Inquiry PLN dari Digiflazz (rc 86).");
          }
          return fail("Gagal melakukan Inquiry PLN ke Digiflazz.");
        }
      }

      if (data.action === "reconcile_job") {
        const { configuredDigiflazzClient } = await import("./digiflazz-runtime.server");
        const conn = await configuredDigiflazzClient();
        if (!conn) return fail("Koneksi Digiflazz belum aktif.");

        const { data: stateRaw, error: stateErr } = await sb.rpc("digiflazz_admin_state", {
          _actor_id: actorId,
        });
        const parsed = adminStateSchema.safeParse(stateRaw);
        if (stateErr || !parsed.success) return fail("Data antrean tidak dapat dibaca.");
        const job = parsed.data.jobs.find((item) => item.id === data.jobId);
        if (!job) return fail("Antrean transaksi tidak ditemukan.");
        if (job.state !== "pending" && job.state !== "review") {
          return fail("Cek status hanya tersedia untuk transaksi berstatus Pending atau Review.");
        }

        const ageGuard = isWithinDigiflazzStatusWindow(job.dispatched_at);
        if (!ageGuard.safe) {
          return fail(
            "Cek status diblokir otomatis: transaksi mendekati atau melampaui batas 85 hari Digiflazz (risiko transaksi ganda).",
          );
        }
        const pollWait = getStatusPollCooldownRemainingSeconds(job.last_polled_at);
        if (pollWait > 0) {
          return fail(`Jeda minimum cek status Digiflazz 65 detik. Coba lagi dalam ${pollWait} detik.`);
        }

        const tx = await conn.client.checkPrepaidStatus({
          buyerSkuCode: job.buyer_sku_code,
          customerNo: job.customer_no,
          refId: job.ref_id,
          dispatchedAt: job.dispatched_at!,
          maxPrice: Number(job.max_cost_idr) || undefined,
        });
        const outcome = classifyDigiflazzRc(tx.rc, tx.status);
        const { data: applied, error: applyErr } = await sb.rpc("digiflazz_apply_provider_update", {
          _ref_id: job.ref_id,
          _outcome: outcome,
          _provider_status: tx.status || null,
          _provider_rc: tx.rc || null,
          _provider_message: tx.message || null,
          _provider_sn: tx.sn || null,
          _actual_cost_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
          _buyer_last_saldo:
            typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
          _source: "poll",
        });
        if (applyErr) {
          console.error("[digiflazz-admin] apply_provider_update failed:", {
            refId: job.ref_id,
            outcome,
            code: applyErr.code,
            message: applyErr.message,
          });
          return fail(
            "Status dari Digiflazz terbaca, namun gagal disimpan ke database. Periksa log server.",
          );
        }
        const transitioned = Boolean(
          (applied as { transitioned_to_succeeded?: boolean } | null)?.transitioned_to_succeeded,
        );
        if (transitioned && !process.env.VITEST) {
          void import("./wa-dispatch.server")
            .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
            .catch(() => {});
        }
        const snPreview = tx.sn?.trim() ? ` · SN: ${tx.sn.trim().slice(0, 60)}` : "";
        return {
          ok: true as const,
          message: `Status terbaru ${job.ref_id}: ${tx.status || outcome} (rc ${tx.rc || "-"})${snPreview}.`,
        };
      }

      if (data.action === "job_action") {
        if (data.jobAction === "mark_succeeded" && (!data.manualSn || data.manualSn.trim().length < 3)) {
          return fail(ERROR_MESSAGES.SN_REQUIRED);
        }
        const { data: actionRes, error } = await sb.rpc("digiflazz_admin_job_action", {
          _actor_id: actorId,
          _job_id: data.jobId,
          _action: data.jobAction,
          _note: data.note,
          _manual_sn: data.manualSn ?? null,
        });
        if (error) return fail(mapRpcError(error));
        if (
          data.jobAction === "mark_succeeded" &&
          Boolean((actionRes as { transitioned_to_succeeded?: boolean } | null)?.transitioned_to_succeeded) &&
          !process.env.VITEST
        ) {
          void import("./wa-dispatch.server")
            .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
            .catch(() => {});
        }
        return {
          ok: true as const,
          message:
            data.jobAction === "refund_to_balance"
              ? "Refund ke Saldo Ebrystore pembeli berhasil diproses."
              : "Transaksi berhasil ditandai sukses manual dengan SN terverifikasi.",
        };
      }

      return fail("Aksi tidak didukung.");
    } catch (err) {
      console.error("[digiflazz-admin] unexpected error:", err);
      return fail("Terjadi gangguan saat memproses perintah Digiflazz.");
    }
  });

/** Muat daftar lengkap Reseller Produk Digiflazz beserta metrik transaksi & saldo untuk Tab Reseller. */
export const loadDigiflazzResellers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isDigiflazzAdminPermitted(context))) {
      return fail(ERROR_MESSAGES.FORBIDDEN);
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb.rpc("digiflazz_admin_resellers_overview", {
      _actor_id: context.userId,
    });
    if (error) {
      if (error.code === "PGRST202") {
        return { ok: true as const, schemaReady: false, overview: null };
      }
      return fail(
        mapRpcError(error, "Gagal memuat daftar Reseller Digiflazz. Muat ulang halaman lalu coba lagi."),
      );
    }
    const parsed = digiflazzResellersOverviewSchema.safeParse(data);
    if (!parsed.success) {
      return fail("Format data daftar reseller Digiflazz tidak sesuai.");
    }
    return { ok: true as const, schemaReady: true, overview: parsed.data };
  });

/** Muat riwayat 15 transaksi PPOB & 15 mutasi saldo terakhir milik satu Reseller Digiflazz. */
export const loadDigiflazzResellerDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ userId: uuidSchema }).strict().parse(input))
  .handler(async ({ data, context }) => {
    if (!(await isDigiflazzAdminPermitted(context))) {
      return fail(ERROR_MESSAGES.FORBIDDEN);
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data: raw, error } = await sb.rpc("digiflazz_admin_reseller_detail", {
      _actor_id: context.userId,
      _user_id: data.userId,
    });
    if (error) {
      return fail(
        mapRpcError(error, "Gagal memuat detail riwayat Reseller Digiflazz. Muat ulang halaman lalu coba lagi."),
      );
    }
    const parsed = resellerDetailSchema.safeParse(raw);
    if (!parsed.success) {
      return fail("Format detail riwayat reseller tidak sesuai.");
    }
    return { ok: true as const, detail: parsed.data };
  });
