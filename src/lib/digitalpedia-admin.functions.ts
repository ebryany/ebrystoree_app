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
      endpoint: `serverFn:digitalpedia-admin:${permission}`,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Status konfigurasi DigitalPedia H2H QRIS untuk panel Pengaturan Admin.
 * TIDAK pernah mengembalikan nilai mentah API key.
 */
export const getDigitalpediaAdminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.view"))) {
      return { forbidden: true as const };
    }

    const dp = await import("./digitalpedia.server");
    const cfg = await dp.loadDigitalpediaConfig();
    const envCfg = dp.digitalpediaConfigFromEnv();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [dbRowsRes, recentEventsRes] = await Promise.all([
      supabaseAdmin
        .from("system_settings")
        .select("key, value")
        .in("key", [...dp.DIGITALPEDIA_SETTING_KEYS]),
      (supabaseAdmin as any)
        .from("payment_events")
        .select("id, event_type, processing_status, amount, error, created_at")
        .eq("provider", "digitalpedia")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    const dbMap = new Map<string, unknown>(
      ((dbRowsRes.data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    const hasDbApiKey =
      typeof dbMap.get("digitalpedia_api_key_enc") === "string" &&
      String(dbMap.get("digitalpedia_api_key_enc")).length > 0;

    return {
      forbidden: false as const,
      ready: Boolean(cfg && cfg.apiKey),
      enabled: cfg ? cfg.enabled : dbMap.get("digitalpedia_enabled") === true,
      topupEnabled: cfg ? cfg.topupEnabled : dbMap.get("digitalpedia_topup_enabled") !== false,
      source: cfg ? cfg.source : ("none" as const),
      hasDbConfig: hasDbApiKey || dbMap.size > 0,
      hasEnvFallback: Boolean(envCfg?.apiKey),
      hasApiKey: Boolean(cfg?.apiKey),
      apiKeyPreview: cfg ? dp.maskDigitalpediaKey(cfg.apiKey) : null,
      baseUrl: cfg?.baseUrl ?? dp.DIGITALPEDIA_DEFAULT_BASE_URL,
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

const saveDigitalpediaSchema = z
  .object({
    enabled: z.boolean(),
    topupEnabled: z.boolean(),
    apiKey: z.string().trim().max(300).optional().or(z.literal("")),
    baseUrl: z.string().trim().max(240).optional().or(z.literal("")),
  })
  .strict();

/**
 * Menyimpan konfigurasi DigitalPedia dari Dashboard Admin.
 * API Key dienkripsi AES-256-GCM sebelum disimpan ke database.
 * Kosongkan input API key untuk mempertahankan kunci terenkripsi yang sudah ada.
 */
export const saveDigitalpediaConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => saveDigitalpediaSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin mengubah konfigurasi DigitalPedia.",
      };
    }

    const dp = await import("./digitalpedia.server");
    const baseUrl = dp.normalizeDigitalpediaBaseUrl(data.baseUrl);
    if (!baseUrl) {
      return {
        ok: false as const,
        error: "Base URL API harus berupa alamat HTTPS publik yang valid.",
      };
    }

    if (data.apiKey && data.apiKey.length < 8) {
      return {
        ok: false as const,
        error: "API Key DigitalPedia terlalu pendek. Periksa kembali di halaman Profil & API.",
      };
    }

    const { encryptSecret, encryptionReady } = await import("./crypto.server");
    if (data.apiKey && !encryptionReady()) {
      return {
        ok: false as const,
        error:
          "Kunci enkripsi server belum tersedia; API Key DigitalPedia tidak dapat disimpan dengan aman.",
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingRows } = await supabaseAdmin
      .from("system_settings")
      .select("key, value")
      .eq("key", "digitalpedia_api_key_enc")
      .maybeSingle();
    const envCfg = dp.digitalpediaConfigFromEnv();

    let apiKeyEnc =
      typeof existingRows?.value === "string" ? String(existingRows.value) : "";
    if (data.apiKey) {
      const enc = encryptSecret(data.apiKey);
      if (!enc) return { ok: false as const, error: "API Key gagal dienkripsi. Coba lagi." };
      apiKeyEnc = enc;
    }

    if (data.enabled && !apiKeyEnc && !envCfg?.apiKey) {
      return {
        ok: false as const,
        error: "API Key DigitalPedia wajib diisi sebelum mengaktifkan gateway.",
      };
    }

    const rows: { key: string; value: unknown; description: string; is_public: boolean }[] = [
      {
        key: "digitalpedia_enabled",
        value: data.enabled,
        description: "Aktifkan pembayaran QRIS DigitalPedia di checkout",
        is_public: true,
      },
      {
        key: "digitalpedia_topup_enabled",
        value: data.topupEnabled,
        description: "Aktifkan isi saldo Ebrystore via QRIS DigitalPedia",
        is_public: false,
      },
      {
        key: "digitalpedia_base_url",
        value: baseUrl,
        description: "Base URL DigitalPedia H2H API (wajib HTTPS)",
        is_public: false,
      },
    ];

    if (apiKeyEnc) {
      rows.push({
        key: "digitalpedia_api_key_enc",
        value: apiKeyEnc,
        description: "API Key DigitalPedia terenkripsi (AES-256-GCM)",
        is_public: false,
      });
    }

    const { error } = await supabaseAdmin
      .from("system_settings")
      .upsert(rows as never, { onConflict: "key" });
    if (error) {
      console.error("[digitalpedia-admin] simpan gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi DigitalPedia gagal disimpan." };
    }

    dp.clearDigitalpediaConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await supabaseAdmin.rpc("write_audit_log", {
      _action: "settings.digitalpedia_saved",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: {
        enabled: data.enabled,
        topupEnabled: data.topupEnabled,
        baseUrl,
        apiKeyUpdated: Boolean(data.apiKey),
      },
      _reason: "Admin menyimpan konfigurasi payment gateway DigitalPedia",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

/** Menghapus konfigurasi DigitalPedia tersimpan di database (kembali ke fallback env atau nonaktif). */
export const clearDigitalpediaConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin menghapus konfigurasi DigitalPedia.",
      };
    }

    const dp = await import("./digitalpedia.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("system_settings")
      .delete()
      .in("key", [...dp.DIGITALPEDIA_SETTING_KEYS]);
    if (error) {
      console.error("[digitalpedia-admin] hapus gagal:", error.message);
      return { ok: false as const, error: "Konfigurasi DigitalPedia gagal dihapus." };
    }

    dp.clearDigitalpediaConfigCache();
    const { clearPublicSettingsCache } = await import("./website-settings.server");
    clearPublicSettingsCache();

    await supabaseAdmin.rpc("write_audit_log", {
      _action: "settings.digitalpedia_cleared",
      _entity_type: "system_settings",
      _entity_id: undefined,
      _before: undefined,
      _after: undefined,
      _reason: "Admin menghapus konfigurasi DigitalPedia dari database",
      _ip: undefined,
      _trace_id: undefined,
    });

    return { ok: true as const };
  });

/**
 * Uji koneksi read-only ke DigitalPedia memakai `GET /api/balance`
 * (tidak membuat deposit baru, sekaligus menampilkan saldo aktif merchant).
 */
export const testDigitalpediaConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    if (!(await canManageSettings(ctx, "settings.manage"))) {
      return {
        ok: false as const,
        error: "Anda tidak memiliki izin menguji koneksi DigitalPedia.",
      };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "digitalpedia.test");
    if (limited) return { ok: false as const, error: limited.error };

    const dp = await import("./digitalpedia.server");
    const cfg = await dp.loadDigitalpediaConfig();
    if (!cfg || !cfg.apiKey) {
      return {
        ok: false as const,
        error: "Simpan API Key DigitalPedia terlebih dahulu sebelum menguji koneksi.",
      };
    }

    const result = await dp.verifyDigitalpediaConnection(cfg);
    if (!result.ok) {
      return { ok: false as const, error: result.message };
    }

    if (result.balance !== null) {
      const { formatRupiah } = await import("./format");
      return {
        ok: true as const,
        balance: result.balance,
        verificationMethod: result.method,
        message: `Koneksi DigitalPedia berhasil. Saldo aktif merchant: ${formatRupiah(result.balance)}.`,
      };
    }

    return {
      ok: true as const,
      balance: null,
      verificationMethod: result.method,
      message:
        "Koneksi & API Key DigitalPedia valid (siap untuk deposit QRIS; endpoint cek saldo /api/balance di sisi DigitalPedia sedang membatasi akses x-api-key).",
    };
  });
