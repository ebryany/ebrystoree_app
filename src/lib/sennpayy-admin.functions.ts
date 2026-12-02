import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");

async function canManageSettings(
  ctx: Ctx,
  permission: "settings.view" | "settings.manage",
): Promise<boolean> {
  const { assertPermission } = await authz();
  try {
    await assertPermission(ctx, permission, { endpoint: `serverFn:sennpayy-admin:${permission}` });
    return true;
  } catch {
    return false;
  }
}

/**
 * Status konfigurasi SennPayy untuk panel Pengaturan Admin.
 * TIDAK pernah mengembalikan nilai mentah API key atau webhook secret.
 */
export const getSennpayyAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.view"))) {
      return { forbidden: true as const };
    }

    const sp = await import("./sennpayy.server");
    const cfg = await sp.loadSennpayyConfig();
    const envCfg = sp.sennpayyConfigFromEnv();
    const defaultCallback = sp.defaultSennpayyCallbackUrl();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [dbRowsRes, recentEventsRes] = await Promise.all([
      supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...sp.SENNPAYY_SETTING_KEYS]),
      (supabaseAdmin as any)
        .from("payment_events")
        .select("id, event_type, processing_status, amount, error, created_at, signature_valid")
        .eq("provider", "sennpayy")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    const dbMap = new Map<string, unknown>(
      ((dbRowsRes.data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const hasDbApiKey =
      typeof dbMap.get("sennpayy_api_key_enc") === "string" &&
      String(dbMap.get("sennpayy_api_key_enc")).length > 0;
    const hasDbWebhookSecret =
      typeof dbMap.get("sennpayy_webhook_secret_enc") === "string" &&
      String(dbMap.get("sennpayy_webhook_secret_enc")).length > 0;

    return {
      forbidden: false as const,
      ready: Boolean(cfg && cfg.apiKey),
      enabled: cfg ? cfg.enabled : dbMap.get("sennpayy_enabled") === true,
      topupEnabled: cfg ? cfg.topupEnabled : dbMap.get("sennpayy_topup_enabled") !== false,
      source: cfg ? cfg.source : ("none" as const),
      hasDbConfig: hasDbApiKey || hasDbWebhookSecret || dbMap.size > 0,
      hasEnvFallback: Boolean(envCfg?.apiKey),
      hasApiKey: Boolean(cfg?.apiKey),
      apiKeyPreview: cfg ? sp.maskSennpayyKey(cfg.apiKey) : null,
      hasWebhookSecret: Boolean(cfg?.webhookSecret),
      mode: cfg ? cfg.mode : ("unknown" as const),
      baseUrl: cfg?.baseUrl ?? sp.SENNPAYY_DEFAULT_BASE_URL,
      provider: cfg?.provider ?? "",
      feeBearer: cfg?.feeBearer ?? ("merchant" as const),
      projectId: cfg?.projectId ?? "",
      expiryMinutes: cfg?.expiryMinutes ?? 60,
      callbackUrl: cfg?.callbackUrl ?? defaultCallback,
      recommendedCallbackUrl: defaultCallback,
      recentEvents: (recentEventsRes.data ?? []) as {
        id: string;
        event_type: string;
        processing_status: string;
        amount: number | null;
        error: string | null;
        created_at: string;
        signature_valid: boolean;
      }[],
    };
  });

const saveSennpayySchema = z.object({
  enabled: z.boolean(),
  topupEnabled: z.boolean(),
  apiKey: z.string().trim().max(300).optional().or(z.literal("")),
  webhookSecret: z.string().trim().max(300).optional().or(z.literal("")),
  baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
  provider: z
    .string()
    .trim()
    .max(40)
    .regex(/^[a-z0-9_-]*$/i, "Format layanan provider tidak valid.")
    .optional()
    .or(z.literal("")),
  feeBearer: z.enum(["merchant", "customer"]),
  projectId: z.string().trim().max(64).optional().or(z.literal("")),
  expiryMinutes: z.number().int().min(5).max(10_080),
  callbackUrl: z.string().trim().max(300).optional().or(z.literal("")),
});

/**
 * Menyimpan konfigurasi SennPayy dari Dashboard Admin.
 * API Key dan Webhook Secret dienkripsi AES-256-GCM sebelum disimpan ke database.
 * Kosongkan input rahasia untuk mempertahankan nilai terenkripsi yang sudah ada.
 */
export const saveSennpayyConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => saveSennpayySchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin mengubah konfigurasi SennPayy.",
      };
    }

    const sp = await import("./sennpayy.server");
    const baseUrl = sp.normalizeSennpayyBaseUrl(data.baseUrl);
    if (!baseUrl) {
      return {
        ok: false as const,
        error: "Base URL API harus berupa alamat HTTPS publik yang valid.",
      };
    }

    const callbackUrl = sp.normalizeSennpayyCallbackUrl(data.callbackUrl);
    if (callbackUrl === null) {
      return {
        ok: false as const,
        error: "Callback URL harus berupa alamat HTTPS publik yang valid.",
      };
    }

    if (data.apiKey && !/^sp_(live|test)_[A-Za-z0-9._-]{8,}$/.test(data.apiKey)) {
      return {
        ok: false as const,
        error: "Format API key SennPayy harus diawali sp_live_ atau sp_test_.",
      };
    }

    const { encryptSecret, encryptionReady } = await import("./crypto.server");
    if ((data.apiKey || data.webhookSecret) && !encryptionReady()) {
      return {
        ok: false as const,
        error:
          "Kunci enkripsi server belum tersedia; kredensial SennPayy tidak dapat disimpan dengan aman.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingRows } = await supabaseAdmin
      .from("system_settings")
      .select("key, value")
      .in("key", ["sennpayy_api_key_enc", "sennpayy_webhook_secret_enc"]);
    const existing = new Map<string, string>(
      ((existingRows ?? []) as { key: string; value: unknown }[])
        .filter((r) => typeof r.value === "string")
        .map((r) => [r.key, String(r.value)]),
    );
    const envCfg = sp.sennpayyConfigFromEnv();

    let apiKeyEnc = existing.get("sennpayy_api_key_enc") ?? "";
    if (data.apiKey) {
      const enc = encryptSecret(data.apiKey);
      if (!enc) return { ok: false as const, error: "API key gagal dienkripsi. Coba lagi." };
      apiKeyEnc = enc;
    }

    let webhookSecretEnc = existing.get("sennpayy_webhook_secret_enc") ?? "";
    if (data.webhookSecret) {
      const enc = encryptSecret(data.webhookSecret);
      if (!enc) {
        return { ok: false as const, error: "Webhook signing secret gagal dienkripsi. Coba lagi." };
      }
      webhookSecretEnc = enc;
    }

    if (data.enabled && !apiKeyEnc && !envCfg?.apiKey) {
      return {
        ok: false as const,
        error: "API key SennPayy wajib diisi sebelum mengaktifkan gateway.",
      };
    }

    const rows: { key: string; value: unknown; description: string; is_public: boolean }[] = [
      {
        key: "sennpayy_enabled",
        value: data.enabled,
        description: "Aktifkan pembayaran QRIS SennPayy di checkout",
        is_public: true,
      },
      {
        key: "sennpayy_topup_enabled",
        value: data.topupEnabled,
        description: "Aktifkan isi saldo Ebrystore via SennPayy",
        is_public: false,
      },
      {
        key: "sennpayy_base_url",
        value: baseUrl,
        description: "Base URL API SennPayy v1",
        is_public: false,
      },
      {
        key: "sennpayy_provider",
        value: (data.provider ?? "").trim(),
        description: "Layanan pembayaran SennPayy (kosong = preferensi akun)",
        is_public: false,
      },
      {
        key: "sennpayy_fee_bearer",
        value: data.feeBearer,
        description: "Penanggung biaya layanan SennPayy (merchant / customer)",
        is_public: false,
      },
      {
        key: "sennpayy_project_id",
        value: (data.projectId ?? "").trim(),
        description: "Project ID SennPayy (opsional)",
        is_public: false,
      },
      {
        key: "sennpayy_expiry_minutes",
        value: data.expiryMinutes,
        description: "Masa berlaku invoice SennPayy dalam menit",
        is_public: false,
      },
      {
        key: "sennpayy_callback_url",
        value: callbackUrl || sp.defaultSennpayyCallbackUrl(),
        description: "URL webhook SennPayy publik HTTPS",
        is_public: false,
      },
    ];

    if (apiKeyEnc) {
      rows.push({
        key: "sennpayy_api_key_enc",
        value: apiKeyEnc,
        description: "API Key SennPayy terenkripsi (AES-256-GCM)",
        is_public: false,
      });
    }
    if (webhookSecretEnc) {
      rows.push({
        key: "sennpayy_webhook_secret_enc",
        value: webhookSecretEnc,
        description: "Webhook Signing Secret SennPayy terenkripsi (AES-256-GCM)",
        is_public: false,
      });
    }

    const { error } = await supabaseAdmin
      .from("system_settings")
      .upsert(rows as never, { onConflict: "key" });
    if (error) {
      console.error("[sennpayy-admin] simpan gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi SennPayy gagal disimpan." };
    }

    sp.clearSennpayyConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await supabaseAdmin.rpc("write_audit_log", {
      _action: "settings.sennpayy_saved",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: {
        enabled: data.enabled,
        topupEnabled: data.topupEnabled,
        baseUrl,
        provider: data.provider || "default",
        feeBearer: data.feeBearer,
        projectId: data.projectId || null,
        expiryMinutes: data.expiryMinutes,
        apiKeyUpdated: Boolean(data.apiKey),
        webhookSecretUpdated: Boolean(data.webhookSecret),
      },
      _reason: "Admin menyimpan konfigurasi payment gateway SennPayy",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

/** Menghapus konfigurasi SennPayy tersimpan di database (kembali ke fallback env atau nonaktif). */
export const clearSennpayyConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin menghapus konfigurasi SennPayy.",
      };
    }

    const sp = await import("./sennpayy.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("system_settings")
      .delete()
      .in("key", [...sp.SENNPAYY_SETTING_KEYS]);
    if (error) {
      console.error("[sennpayy-admin] hapus gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi SennPayy gagal dihapus." };
    }

    sp.clearSennpayyConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await supabaseAdmin.rpc("write_audit_log", {
      _action: "settings.sennpayy_cleared",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: undefined,
      _reason: "Admin menghapus konfigurasi SennPayy dari database",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

/** Uji koneksi read-only terhadap API SennPayy memakai kredensial tersimpan (tidak membuat invoice). */
export const testSennpayyConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin menguji koneksi SennPayy." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "sennpayy.test");
    if (limited) return { ok: false as const, error: limited.error };

    const sp = await import("./sennpayy.server");
    const cfg = await sp.loadSennpayyConfig();
    if (!cfg) {
      return {
        ok: false as const,
        error: "Simpan API key SennPayy terlebih dahulu sebelum menguji koneksi.",
      };
    }

    return sp.probeSennpayyConnection(cfg);
  });
