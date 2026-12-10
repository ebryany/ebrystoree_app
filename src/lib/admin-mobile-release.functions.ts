import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ANDROID_APP_RELEASE } from "./mobile-app-release";
import { enforceRateLimit } from "./rate-limit.server";

type Ctx = { supabase: any; userId: string };

const authz = () => import("./authz.server");

const MOBILE_META_SETTING_KEY = "mobile_app_admin_meta";
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const APK_URL_RE = /^https:\/\/app\.ebrystore\.my\.id\/downloads\/[A-Za-z0-9._-]+\.apk$/;

export type MobileAppAdminMeta = {
  releaseNotes: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
};

const DEFAULT_META: MobileAppAdminMeta = {
  releaseNotes: "",
  maintenanceMode: false,
  maintenanceMessage: "",
};

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

const saveMobileReleaseSchema = z
  .object({
    latestVersion: z.string().trim().regex(SEMVER_RE, "Format versi terbaru harus X.Y.Z"),
    minVersion: z.string().trim().regex(SEMVER_RE, "Format versi minimum harus X.Y.Z"),
    apkDownloadUrl: z
      .string()
      .trim()
      .regex(APK_URL_RE, "URL APK wajib dari https://app.ebrystore.my.id/downloads/*.apk"),
    releaseNotes: z.string().trim().max(1000),
    maintenanceMode: z.boolean(),
    maintenanceMessage: z.string().trim().max(240),
  })
  .strict()
  .refine((v) => compareSemver(v.minVersion, v.latestVersion) <= 0, {
    message: "Versi minimum wajib update tidak boleh lebih tinggi dari versi terbaru.",
    path: ["minVersion"],
  });

function parseMeta(raw: unknown): MobileAppAdminMeta {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_META };
  const obj = raw as Record<string, unknown>;
  return {
    releaseNotes: typeof obj.releaseNotes === "string" ? obj.releaseNotes.trim().slice(0, 1000) : "",
    maintenanceMode: Boolean(obj.maintenanceMode),
    maintenanceMessage:
      typeof obj.maintenanceMessage === "string"
        ? obj.maintenanceMessage.trim().slice(0, 240)
        : "",
  };
}

/** Baca konfigurasi live `mobile_release_config` & metadata APK produksi. */
export const getAdminMobileReleaseConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    try {
      await (await authz()).assertPermission(ctx, "settings.view");
    } catch {
      return { forbidden: true as const, permission: "settings.view" };
    }

    const [{ loadAiSystemSnapshot }, { supabaseAdmin }] = await Promise.all([
      import("./ai-system.server"),
      import("@/integrations/supabase/client.server"),
    ]);

    const [snapshot, metaRes] = await Promise.all([
      loadAiSystemSnapshot(),
      (supabaseAdmin as any)
        .from("system_settings")
        .select("value, updated_at")
        .eq("key", MOBILE_META_SETTING_KEY)
        .maybeSingle()
        .catch(() => ({ data: null })),
    ]);

    return {
      forbidden: false as const,
      releaseConfig: snapshot.mobileReleaseConfig,
      meta: parseMeta(metaRes?.data?.value),
      metaUpdatedAt:
        typeof metaRes?.data?.updated_at === "string" ? metaRes.data.updated_at : null,
      bundleRelease: ANDROID_APP_RELEASE,
    };
  });

/** Perbarui `mobile_release_config` live yang dibaca `/v1/app/config` Mobile API + metadata rilis. */
export const saveAdminMobileReleaseConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveMobileReleaseSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    try {
      await (await authz()).assertPermission(ctx, "settings.manage");
    } catch {
      return { ok: false as const, forbidden: true as const, permission: "settings.manage" };
    }
    const limited = await enforceRateLimit(ctx.userId, "admin.mobile_release.write");
    if (limited) return { ok: false as const, error: limited.error };

    const [{ supabaseAdmin }, { clearAiSystemConfigCache, loadAiSystemSnapshot }, { clearServerCache }] =
      await Promise.all([
        import("@/integrations/supabase/client.server"),
        import("./ai-system.server"),
        import("./server-cache.server"),
      ]);

    const before = (await loadAiSystemSnapshot()).mobileReleaseConfig;
    const nextRelease = {
      latestVersion: data.latestVersion,
      minVersion: data.minVersion,
      apkDownloadUrl: data.apkDownloadUrl,
    };
    const nextMeta: MobileAppAdminMeta = {
      releaseNotes: data.releaseNotes,
      maintenanceMode: data.maintenanceMode,
      maintenanceMessage: data.maintenanceMessage,
    };

    const sbAdmin = supabaseAdmin as any;
    const { error: rpcErr } = await sbAdmin.rpc("ai_admin_update_provider_config", {
      _patch: { mobile_release_config: nextRelease },
      _updated_by: ctx.userId,
    });
    if (rpcErr) {
      return { ok: false as const, error: "Gagal menyimpan mobile_release_config ke database." };
    }

    const { error: metaErr } = await sbAdmin.from("system_settings").upsert(
      {
        key: MOBILE_META_SETTING_KEY,
        value: nextMeta,
        description: "Catatan rilis & status pemeliharaan Aplikasi Mobile Android Teras Sosial",
        is_public: false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (metaErr) {
      return { ok: false as const, error: "Versi tersimpan, namun catatan rilis gagal disimpan." };
    }

    clearAiSystemConfigCache();
    clearServerCache("mobile");

    await ctx.supabase.rpc("write_audit_log", {
      _action: "mobile.release_config.update",
      _entity_type: "ai_provider_config",
      _entity_id: null,
      _before: before,
      _after: { ...nextRelease, ...nextMeta },
    });

    return { ok: true as const, releaseConfig: nextRelease, meta: nextMeta };
  });
