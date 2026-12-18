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
    await assertPermission(ctx, permission, {
      endpoint: `serverFn:shopeepay-qris-admin:${permission}`,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Status konfigurasi ShopeePay QRIS Mutasi (0% MDR UMI) untuk panel Pengaturan Admin.
 * TIDAK pernah mengembalikan nilai mentah API key maupun string QRIS statis penuh.
 */
export const getShopeepayQrisAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.view"))) {
      return { forbidden: true as const };
    }

    const sq = await import("./shopeepay-qris.server");
    const cfg = await sq.loadShopeepayQrisConfig();
    const envCfg = sq.shopeepayQrisConfigFromEnv();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [dbRowsRes, recentEventsRes, activeResCount] = await Promise.all([
      supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...sq.SHOPEEPAY_QRIS_SETTING_KEYS]),
      (supabaseAdmin as any)
        .from("payment_events")
        .select("id, event_type, processing_status, amount, error, created_at")
        .eq("provider", "shopeepay_qris")
        .order("created_at", { ascending: false })
        .limit(8),
      (supabaseAdmin as any)
        .from("qris_mutation_reservations")
        .select("id", { count: "exact", head: true })
        .eq("provider", "shopeepay_qris")
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString()),
    ]);

    const dbMap = new Map<string, unknown>(
      ((dbRowsRes.data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const hasDbApiKey =
      typeof dbMap.get("shopeepay_qris_api_key_enc") === "string" &&
      String(dbMap.get("shopeepay_qris_api_key_enc")).length > 0;
    const hasDbStatic =
      typeof dbMap.get("shopeepay_qris_static_qris_enc") === "string" &&
      String(dbMap.get("shopeepay_qris_static_qris_enc")).length > 0;

    return {
      forbidden: false as const,
      ready: Boolean(cfg && cfg.apiKey && cfg.staticQris),
      enabled: cfg ? cfg.enabled : dbMap.get("shopeepay_qris_enabled") === true,
      topupEnabled: cfg ? cfg.topupEnabled : dbMap.get("shopeepay_qris_topup_enabled") !== false,
      source: cfg ? cfg.source : ("none" as const),
      hasDbConfig: hasDbApiKey || hasDbStatic || dbMap.size > 0,
      hasEnvFallback: Boolean(envCfg?.apiKey && envCfg?.staticQris),
      hasApiKey: Boolean(cfg?.apiKey),
      apiKeyPreview: cfg ? sq.maskSecretPreview(cfg.apiKey) : null,
      hasStaticQris: Boolean(cfg?.staticQris),
      staticQrisPreview: cfg ? sq.maskSecretPreview(cfg.staticQris) : null,
      baseUrl: cfg?.baseUrl ?? sq.SHOPEEPAY_QRIS_DEFAULT_BASE_URL,
      maxAmount: cfg?.maxAmount ?? sq.SHOPEEPAY_QRIS_DEFAULT_MAX_AMOUNT,
      expiryMinutes: cfg?.expiryMinutes ?? sq.SHOPEEPAY_QRIS_DEFAULT_EXPIRY_MINUTES,
      activeReservations: Number(activeResCount.count ?? 0),
      recentEvents: (recentEventsRes.data ?? []) as {
        id: string;
        event_type: string;
        processing_status: string;
        amount: number | null;
        error: string | null;
        created_at: string;
      }[],
    };
  });

const saveShopeepayQrisSchema = z
  .object({
    enabled: z.boolean(),
    topupEnabled: z.boolean(),
    baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
    apiKey: z.string().trim().max(300).optional().or(z.literal("")),
    staticQris: z.string().trim().max(1024).optional().or(z.literal("")),
    maxAmount: z.number().int().min(10_000).max(10_000_000).optional(),
    expiryMinutes: z.number().int().min(5).max(30).optional(),
  })
  .strict();

export const saveShopeepayQrisConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => saveShopeepayQrisSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin mengubah konfigurasi ShopeePay QRIS Mutasi.",
      };
    }

    const sq = await import("./shopeepay-qris.server");
    const baseUrl = sq.normalizeShopeepayQrisBaseUrl(data.baseUrl);
    if (!baseUrl) {
      return {
        ok: false as const,
        error:
          "Base URL harus berupa loopback VPS `http://127.0.0.1:<port>` (port 1024-65535) atau alamat HTTPS publik.",
      };
    }

    if (data.apiKey && data.apiKey.length < 8) {
      return {
        ok: false as const,
        error: "API Key gateway minimal 8 karakter.",
      };
    }

    if (data.staticQris && !sq.isValidStaticQrisString(data.staticQris)) {
      return {
        ok: false as const,
        error:
          "String QRIS statis tidak valid (wajib standar EMVCo diawali 000201 dengan checksum CRC16 yang benar).",
      };
    }

    const { encryptSecret, encryptionReady } = await import("./crypto.server");
    if ((data.apiKey || data.staticQris) && !encryptionReady()) {
      return {
        ok: false as const,
        error: "Kunci enkripsi server belum siap; rahasia gateway tidak dapat disimpan.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingRows } = await supabaseAdmin
      .from("system_settings")
      .select("key, value")
      .in("key", ["shopeepay_qris_api_key_enc", "shopeepay_qris_static_qris_enc"]);

    const existingMap = new Map<string, string>(
      ((existingRows ?? []) as { key: string; value: unknown }[])
        .filter((r) => typeof r.value === "string")
        .map((r) => [r.key, String(r.value)]),
    );
    const envCfg = sq.shopeepayQrisConfigFromEnv();

    let apiKeyEnc = existingMap.get("shopeepay_qris_api_key_enc") ?? "";
    if (data.apiKey) {
      const enc = encryptSecret(data.apiKey);
      if (!enc) return { ok: false as const, error: "API Key gagal dienkripsi." };
      apiKeyEnc = enc;
    }

    let staticQrisEnc = existingMap.get("shopeepay_qris_static_qris_enc") ?? "";
    if (data.staticQris) {
      const enc = encryptSecret(data.staticQris);
      if (!enc) return { ok: false as const, error: "QRIS statis gagal dienkripsi." };
      staticQrisEnc = enc;
    }

    if (data.enabled) {
      if (!apiKeyEnc && !envCfg?.apiKey) {
        return {
          ok: false as const,
          error: "API Key gateway wajib diisi sebelum mengaktifkan ShopeePay QRIS Mutasi.",
        };
      }
      if (!staticQrisEnc && !envCfg?.staticQris) {
        return {
          ok: false as const,
          error: "String QRIS statis merchant wajib diisi sebelum mengaktifkan gateway.",
        };
      }
    }

    const maxAmount = sq.clampMaxAmount(data.maxAmount);
    const expiryMinutes = sq.clampExpiryMinutes(data.expiryMinutes);

    const rows: { key: string; value: unknown; description: string; is_public: boolean }[] = [
      {
        key: "shopeepay_qris_enabled",
        value: data.enabled,
        description: "Aktifkan pembayaran QRIS Mutasi ShopeePay (0% MDR UMI)",
        is_public: true,
      },
      {
        key: "shopeepay_qris_topup_enabled",
        value: data.topupEnabled,
        description: "Aktifkan isi saldo Ebrystore via ShopeePay QRIS Mutasi",
        is_public: false,
      },
      {
        key: "shopeepay_qris_base_url",
        value: baseUrl,
        description: "Base URL sidecar/gateway ShopeePay QRIS Mutasi",
        is_public: false,
      },
      {
        key: "shopeepay_qris_max_amount",
        value: maxAmount,
        description: "Batas nominal maksimal transaksi ShopeePay QRIS 0% MDR (otomatis failover di atas batas)",
        is_public: false,
      },
      {
        key: "shopeepay_qris_expiry_minutes",
        value: expiryMinutes,
        description: "Masa berlaku reservasi kode unik ShopeePay QRIS (menit)",
        is_public: false,
      },
    ];

    if (apiKeyEnc) {
      rows.push({
        key: "shopeepay_qris_api_key_enc",
        value: apiKeyEnc,
        description: "API Key gateway ShopeePay QRIS Mutasi terenkripsi (AES-256-GCM)",
        is_public: false,
      });
    }
    if (staticQrisEnc) {
      rows.push({
        key: "shopeepay_qris_static_qris_enc",
        value: staticQrisEnc,
        description: "String QRIS statis merchant ShopeePay terenkripsi (AES-256-GCM)",
        is_public: false,
      });
    }

    const { error } = await supabaseAdmin
      .from("system_settings")
      .upsert(rows as never, { onConflict: "key" });
    if (error) {
      console.error("[shopeepay-qris-admin] simpan gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi ShopeePay QRIS gagal disimpan." };
    }

    sq.clearShopeepayQrisConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await ctx.supabase.rpc("write_audit_log", {
      _action: "settings.shopeepay_qris_saved",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: {
        enabled: data.enabled,
        topupEnabled: data.topupEnabled,
        baseUrl,
        maxAmount,
        expiryMinutes,
        apiKeyUpdated: Boolean(data.apiKey),
        staticQrisUpdated: Boolean(data.staticQris),
      },
      _reason: "Admin menyimpan konfigurasi ShopeePay QRIS Mutasi (0% MDR UMI)",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

export const clearShopeepayQrisConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin menghapus konfigurasi ShopeePay QRIS Mutasi.",
      };
    }

    const sq = await import("./shopeepay-qris.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("system_settings")
      .delete()
      .in("key", [...sq.SHOPEEPAY_QRIS_SETTING_KEYS]);
    if (error) {
      console.error("[shopeepay-qris-admin] hapus gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi ShopeePay QRIS gagal dihapus." };
    }

    sq.clearShopeepayQrisConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await ctx.supabase.rpc("write_audit_log", {
      _action: "settings.shopeepay_qris_cleared",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: undefined,
      _reason: "Admin menghapus konfigurasi ShopeePay QRIS Mutasi dari database",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

export const testShopeepayQrisConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin menguji koneksi gateway." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "shopeepay_qris.test");
    if (limited) return { ok: false as const, error: limited.error };

    const sq = await import("./shopeepay-qris.server");
    const cfg = await sq.loadShopeepayQrisConfig();
    if (!cfg || !cfg.apiKey) {
      return {
        ok: false as const,
        error: "Simpan Base URL, API Key, dan QRIS Statis terlebih dahulu sebelum menguji koneksi.",
      };
    }

    const res = await sq.checkShopeepayQrisTokenStatus(cfg);
    if (!res.ok) {
      return { ok: false as const, error: res.message };
    }
    return {
      ok: true as const,
      valid: res.valid,
      message: res.message,
      latencyMs: res.latencyMs,
    };
  });

const rotateTokenSchema = z
  .object({
    sessionToken: z.string().trim().min(16, "Token sesi terlalu pendek.").max(4096),
  })
  .strict();

/** Memperbarui token sesi ShopeePay Partner di gateway sidecar secara live tanpa SSH. */
export const rotateShopeepayQrisSessionToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => rotateTokenSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return { ok: false as const, error: "Anda tidak memiliki izin memperbarui token gateway." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "shopeepay_qris.rotate");
    if (limited) return { ok: false as const, error: limited.error };

    const sq = await import("./shopeepay-qris.server");
    const cfg = await sq.loadShopeepayQrisConfig();
    if (!cfg || !cfg.apiKey) {
      return {
        ok: false as const,
        error: "Konfigurasi gateway belum tersimpan. Simpan URL dan API Key terlebih dahulu.",
      };
    }

    const updated = await sq.updateShopeepayQrisGatewayToken(cfg, data.sessionToken);
    if (!updated.ok) {
      return { ok: false as const, error: updated.message };
    }

    const verified = await sq.checkShopeepayQrisTokenStatus(cfg);

    await ctx.supabase.rpc("write_audit_log", {
      _action: "settings.shopeepay_qris_token_rotated",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: {
        tokenVerified: verified.ok ? verified.valid : false,
      },
      _reason: "Admin memperbarui token sesi ShopeePay Partner pada gateway mutasi",
      _ip: undefined,
      _trace_id: undefined,
    });

    return {
      ok: true as const,
      valid: verified.ok ? verified.valid : false,
      message: verified.ok ? verified.message : updated.message,
    };
  });
