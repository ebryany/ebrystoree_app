import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  detectProhibitedPromoClaims,
  type PromoAssetKind,
  type PromoAssetOrientation,
  type PromoBrandKitDTO,
  type PromoIdeaStatus,
  type PromoLicenseStatus,
  type PromoPillar,
  type PromoTargetFormat,
  type PromoTrendLifecycle,
  type PromoTrendPlatform,
} from "./promo-studio.shared";

type Ctx = { supabase: any; userId: string };

type PromoPermission =
  | "promo.view"
  | "promo.create"
  | "promo.approve"
  | "promo.publish"
  | "promo.accounts.manage";

async function requirePromoPermission(
  context: unknown,
  permission: PromoPermission,
  action: string,
): Promise<{ ok: true; ctx: Ctx } | { ok: false }> {
  const ctx = context as Ctx;
  const { assertPermission } = await import("./authz.server");
  try {
    await assertPermission(ctx, permission, {
      endpoint: `serverFn:see:promo.${action}`,
      routeTemplate: "/see/studio/*",
    });
    return { ok: true, ctx };
  } catch {
    return { ok: false };
  }
}

async function getPromoDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Tabel promo_* baru hadir setelah migrasi P1-1 diterapkan ke DB target.
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sb: supabaseAdmin as any,
    storage: supabaseAdmin.storage,
  };
}

function isMissingPromoRelation(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /promo_[a-z_]+.*does not exist|Could not find the table 'public\.promo_/i.test(error.message ?? "")
  );
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const SAFE_LOGO_URL_SCHEMA = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => {
      if (!v) return true;
      if (v.startsWith("/")) return !v.startsWith("//") && !/\.svg(\?|$)/i.test(v);
      try {
        const u = new URL(v);
        return u.protocol === "https:" && !/\.svg(\?|$)/i.test(u.pathname);
      } catch {
        return false;
      }
    },
    { message: "URL logo harus HTTPS atau path internal dan tidak boleh berformat SVG." },
  )
  .nullable()
  .optional();

/* -------------------------------------------------------------------------- */
/* 1. Pusat Kendali (Summary)                                                 */
/* -------------------------------------------------------------------------- */

export const getPromoStudioSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "summary");
    if (!auth.ok) return { forbidden: true as const };

    const { sb } = await getPromoDb();
    const { isPromoTokenVaultReady } = await import("./promo-security.server");

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const startIso = startOfDay.toISOString();

    const [
      trendsQ,
      ideasQ,
      assetsQ,
      targetsQ,
      accountsQ,
      productsQ,
      campaignsQ,
      scriptsReviewQ,
      postsReviewQ,
      rendersQ,
      commentsQ,
      settingsQ,
      auditsQ,
    ] = await Promise.all([
      sb.from("promo_trends").select("id, title, platform, lifecycle_status, relevance_score"),
      sb.from("promo_ideas").select("id, status, pillar"),
      sb.from("promo_assets").select("id, asset_kind, license_status"),
      sb
        .from("promo_post_targets")
        .select("id, platform, status, scheduled_for, published_at, post_id")
        .order("scheduled_for", { ascending: true })
        .limit(120),
      // Proyeksi DTO eksplisit: kolom token ciphertext TIDAK PERNAH dipilih
      sb
        .from("promo_accounts")
        .select("id, platform, account_label, status, token_expires_at, is_sandbox, last_checked_at"),
      sb
        .from("digital_products")
        .select("id, name, price, sold_count")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(6),
      sb
        .from("campaigns")
        .select("id, name, channel, status, utm_source, utm_campaign")
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(5),
      sb.from("promo_scripts").select("id").eq("status", "review"),
      sb.from("promo_posts").select("id").eq("status", "review"),
      sb.from("promo_renders").select("id, status").in("status", ["queued", "rendering"]),
      sb.from("promo_comments").select("id, status").in("status", ["baru", "ditugaskan"]),
      sb
        .from("promo_settings")
        .select("publish_kill_switch, weekly_targets_json, pinned_notes_json, monthly_ai_budget_usd")
        .eq("slug", "ebrystore")
        .maybeSingle(),
      sb
        .from("audit_logs")
        .select("id, action, entity_type, created_at")
        .like("action", "promo.%")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    const schemaReady =
      !isMissingPromoRelation(trendsQ.error) &&
      !isMissingPromoRelation(ideasQ.error) &&
      !isMissingPromoRelation(assetsQ.error) &&
      !isMissingPromoRelation(targetsQ.error) &&
      !isMissingPromoRelation(accountsQ.error);

    const trends = (schemaReady ? (trendsQ.data ?? []) : []) as Array<{
      id: string;
      title: string;
      platform: string;
      lifecycle_status: string;
      relevance_score: number;
    }>;
    const ideas = (schemaReady ? (ideasQ.data ?? []) : []) as Array<{
      id: string;
      status: string;
      pillar: string;
    }>;
    const assets = (schemaReady ? (assetsQ.data ?? []) : []) as Array<{
      id: string;
      asset_kind: string;
      license_status: string;
    }>;
    const targets = (schemaReady ? (targetsQ.data ?? []) : []) as Array<{
      id: string;
      platform: string;
      status: string;
      scheduled_for: string | null;
      published_at: string | null;
      post_id: string;
    }>;
    const accounts = (schemaReady ? (accountsQ.data ?? []) : []) as Array<{
      id: string;
      platform: string;
      account_label: string;
      status: string;
      token_expires_at: string | null;
      is_sandbox: boolean;
      last_checked_at: string | null;
    }>;

    const scheduledToday = targets.filter(
      (t) => t.status === "scheduled" && t.scheduled_for && t.scheduled_for >= startIso,
    ).length;
    const publishedToday = targets.filter(
      (t) => t.status === "published" && t.published_at && t.published_at >= startIso,
    ).length;
    const failedTargets = targets.filter((t) => t.status === "failed").length;
    const expiringAccounts = accounts.filter(
      (a) => a.status === "expiring" || a.status === "revoked" || a.status === "error",
    ).length;
    const assetsNeedLicenseReview = assets.filter((a) => a.license_status !== "cleared").length;
    const pendingApprovals =
      (scriptsReviewQ.error ? 0 : (scriptsReviewQ.data ?? []).length) +
      (postsReviewQ.error ? 0 : (postsReviewQ.data ?? []).length);
    const activeRenders = rendersQ.error ? 0 : (rendersQ.data ?? []).length;
    const unreadComments = commentsQ.error ? 0 : (commentsQ.data ?? []).length;

    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const next3DaysIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const nowIso = now.toISOString();
    const publishedLast7dByChannel: Record<string, number> = {};
    for (const t of targets) {
      if (t.status === "published" && t.published_at && t.published_at >= weekAgoIso) {
        publishedLast7dByChannel[t.platform] = (publishedLast7dByChannel[t.platform] ?? 0) + 1;
      }
    }
    const scheduledNext3Days = targets.filter(
      (t) =>
        t.status === "scheduled" &&
        t.scheduled_for &&
        t.scheduled_for >= nowIso &&
        t.scheduled_for <= next3DaysIso,
    ).length;

    const nextSlots = targets
      .filter((t) => t.status === "scheduled" && t.scheduled_for)
      .slice(0, 7);

    const settingsRow = settingsQ.error ? null : settingsQ.data;
    const weeklyTargets = (settingsRow?.weekly_targets_json ?? {
      teras: 5,
      youtube: 4,
      facebook_page: 4,
      instagram: 4,
      tiktok: 4,
      threads: 3,
    }) as Record<string, number>;
    const pinnedNotes = (settingsRow?.pinned_notes_json ?? []) as Array<{
      id: string;
      text: string;
      author?: string;
    }>;

    return {
      forbidden: false as const,
      schemaReady,
      publishKillSwitch: Boolean(settingsRow?.publish_kill_switch),
      weeklyTargets,
      publishedLast7dByChannel,
      pinnedNotes,
      emptyNext3Days: scheduledNext3Days === 0,
      lowIdeaStock: ideas.filter((i) => i.status === "mentah" || i.status === "disetujui").length < 5,
      securityReadiness: {
        vaultKeyReady: isPromoTokenVaultReady(),
        pexelsConfigured: Boolean(process.env["PEXELS_API_KEY"]?.trim()),
        pixabayConfigured: Boolean(process.env["PIXABAY_API_KEY"]?.trim()),
        aiConfigured: Boolean(
          process.env["GEMINI_API_KEY"]?.trim() || process.env["OPENAI_API_KEY"]?.trim(),
        ),
      },
      counts: {
        scheduledToday,
        publishedToday,
        failedTargets,
        expiringAccounts,
        pendingApprovals,
        activeRenders,
        unreadComments,
        trendsActive: trends.filter(
          (t) =>
            t.lifecycle_status === "baru" ||
            t.lifecycle_status === "naik" ||
            t.lifecycle_status === "puncak",
        ).length,
        ideasReady: ideas.filter((i) => i.status === "mentah" || i.status === "disetujui").length,
        ideasTotal: ideas.length,
        assetsTotal: assets.length,
        assetsNeedLicenseReview,
        accountsConnected: accounts.filter((a) => a.status === "active").length,
      },
      nextSlots,
      topTrends: trends
        .filter((t) => t.lifecycle_status === "baru" || t.lifecycle_status === "naik" || t.lifecycle_status === "puncak")
        .sort((a, b) => b.relevance_score - a.relevance_score)
        .slice(0, 4),
      recentActivity: (auditsQ.data ?? []) as Array<{
        id: string;
        action: string;
        entity_type: string;
        created_at: string;
      }>,
      accounts,
      topProducts: (productsQ.data ?? []) as Array<{
        id: string;
        name: string;
        price: number;
        sold_count: number;
      }>,
      activeCampaigns: (campaignsQ.data ?? []) as Array<{
        id: string;
        name: string;
        channel: string;
        status: string;
        utm_source: string;
        utm_campaign: string;
      }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 2. Brand Kit (A01, A05, A08, ASVS V5)                                      */
/* -------------------------------------------------------------------------- */

export const getPromoBrandKit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "brand.get");
    if (!auth.ok) return { forbidden: true as const };

    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_brand_kit")
      .select(
        "id, slug, brand_name, logo_light_url, logo_dark_url, logo_monogram_url, primary_hex, accent_hex, surface_light_hex, surface_dark_hex, ink_light_hex, ink_dark_hex, font_display, font_body, min_caption_px, tone_of_voice, required_terms, forbidden_terms, cta_templates, academic_disclaimer, version, updated_at",
      )
      .eq("slug", "ebrystore")
      .maybeSingle();

    if (isMissingPromoRelation(error)) {
      return {
        forbidden: false as const,
        schemaReady: false,
        brandKit: PROMO_BRAND_KIT_DEFAULTS as PromoBrandKitDTO,
      };
    }

    return {
      forbidden: false as const,
      schemaReady: true,
      brandKit: (data ?? PROMO_BRAND_KIT_DEFAULTS) as PromoBrandKitDTO,
    };
  });

const saveBrandKitSchema = z
  .object({
    brand_name: z.string().trim().min(2).max(60),
    logo_light_url: SAFE_LOGO_URL_SCHEMA,
    logo_dark_url: SAFE_LOGO_URL_SCHEMA,
    logo_monogram_url: SAFE_LOGO_URL_SCHEMA,
    primary_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    accent_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    surface_light_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    surface_dark_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    ink_light_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    ink_dark_hex: z.string().regex(HEX_COLOR_RE, "Format warna harus #RRGGBB"),
    font_display: z.string().trim().min(2).max(60),
    font_body: z.string().trim().min(2).max(60),
    min_caption_px: z.number().int().min(18).max(120),
    tone_of_voice: z.string().trim().min(5).max(400),
    required_terms: z.array(z.string().trim().min(1).max(60)).max(25),
    forbidden_terms: z.array(z.string().trim().min(1).max(80)).max(40),
    cta_templates: z.array(z.string().trim().min(3).max(180)).max(15),
    academic_disclaimer: z.string().trim().min(10).max(500),
  })
  .strict();

export const savePromoBrandKit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveBrandKitSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "brand.save");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin mengubah Brand Kit." };

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: before, error: readErr } = await sb
      .from("promo_brand_kit")
      .select("id, version, brand_name, primary_hex, accent_hex, forbidden_terms")
      .eq("slug", "ebrystore")
      .maybeSingle();

    if (isMissingPromoRelation(readErr)) {
      return {
        ok: false as const,
        error: "Tabel Studio Promosi belum dimigrasi di database. Jalankan migrasi P1-1 terlebih dahulu.",
      };
    }

    const nextVersion = Number(before?.version ?? 0) + 1;
    const payload = {
      slug: "ebrystore",
      ...data,
      logo_light_url: data.logo_light_url || null,
      logo_dark_url: data.logo_dark_url || null,
      logo_monogram_url: data.logo_monogram_url || null,
      version: nextVersion,
      updated_by: auth.ctx.userId,
    };

    const { data: saved, error: saveErr } = await sb
      .from("promo_brand_kit")
      .upsert(payload, { onConflict: "slug" })
      .select("id, version, updated_at")
      .single();

    if (saveErr) {
      return { ok: false as const, error: "Gagal menyimpan Brand Kit." };
    }

    await writeAudit(auth.ctx, {
      action: "promo.brand_kit.updated",
      entityType: "promo_brand_kit",
      entityId: saved.id,
      before: before ?? null,
      after: { version: saved.version, primary_hex: data.primary_hex, accent_hex: data.accent_hex },
    });

    return { ok: true as const, version: saved.version, updatedAt: saved.updated_at };
  });

/* -------------------------------------------------------------------------- */
/* 3. Pustaka Media Privat (ASVS V5 Magic Bytes + Signed URL)                 */
/* -------------------------------------------------------------------------- */

const listAssetsSchema = z
  .object({
    kind: z.enum(["all", "video", "image", "audio"]).default("all"),
    orientation: z.enum(["all", "vertical", "square", "portrait", "landscape", "audio"]).default("all"),
    q: z.string().trim().max(80).optional(),
  })
  .strict();

export type PromoAssetDTO = {
  id: string;
  title: string;
  asset_kind: PromoAssetKind;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_sec: number | null;
  orientation: PromoAssetOrientation;
  source_provider: string;
  creator_attribution: string | null;
  license_type: string;
  license_status: PromoLicenseStatus;
  is_ai_generated: boolean;
  tags: string[];
  created_at: string;
  signedUrl: string | null;
};

export const listPromoAssets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => listAssetsSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "assets.list");
    if (!auth.ok) return { forbidden: true as const };

    const { sb, storage } = await getPromoDb();
    let query = sb
      .from("promo_assets")
      .select(
        "id, title, asset_kind, storage_path, mime_type, size_bytes, width, height, duration_sec, orientation, source_provider, creator_attribution, license_type, license_status, is_ai_generated, tags, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(60);

    if (data.kind !== "all") query = query.eq("asset_kind", data.kind);
    if (data.orientation !== "all") query = query.eq("orientation", data.orientation);
    if (data.q) query = query.ilike("title", `%${data.q.replace(/[%_]/g, "")}%`);

    const { data: rows, error } = await query;
    if (isMissingPromoRelation(error)) {
      return { forbidden: false as const, schemaReady: false, items: [] as PromoAssetDTO[] };
    }
    if (error) {
      return {
        forbidden: false as const,
        schemaReady: true,
        items: [] as PromoAssetDTO[],
        error: "Gagal memuat pustaka media.",
      };
    }

    const rawList = (rows ?? []) as Array<PromoAssetDTO & { storage_path: string }>;
    const signedItems: PromoAssetDTO[] = await Promise.all(
      rawList.map(async (item) => {
        const { data: signed } = await storage
          .from("promo-assets")
          .createSignedUrl(item.storage_path, 600);
        const { storage_path: _omit, ...dto } = item;
        return { ...dto, signedUrl: signed?.signedUrl ?? null };
      }),
    );

    return { forbidden: false as const, schemaReady: true, items: signedItems, error: null };
  });

const uploadAssetSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    base64Data: z.string().min(16).max(22_000_000),
    orientation: z.enum(["vertical", "square", "portrait", "landscape", "audio"]).default("vertical"),
    license_type: z.string().trim().min(3).max(120),
    creator_attribution: z.string().trim().max(160).optional(),
    is_ai_generated: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
  })
  .strict();

export const uploadPromoAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => uploadAssetSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "assets.upload");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin mengunggah aset." };

    const { detectSafeMediaMagicBytes } = await import("./promo-security.server");
    const { recordSecurityEvent } = await import("./security-event.server");
    const { writeAudit } = await import("./authz.server");
    const { sb, storage } = await getPromoDb();
    const { createHash, randomUUID } = await import("node:crypto");

    const bytes = new Uint8Array(Buffer.from(data.base64Data, "base64"));
    const maxBytes = 15 * 1024 * 1024;
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
      return { ok: false as const, error: "Ukuran berkas unggahan langsung maksimal 15 MB." };
    }

    const detected = detectSafeMediaMagicBytes(bytes);
    if (!detected) {
      await recordSecurityEvent({
        eventType: "promo_malicious_file_upload_blocked",
        severity: "HIGH",
        category: "security_violation",
        actorUserId: auth.ctx.userId,
        endpoint: "serverFn:see:promo.assets.upload",
        actionName: "promo.create",
        statusCode: 400,
        reasonCode: "INVALID_MAGIC_BYTES",
        sourceSystem: "server_fn",
        metadata: { title: data.title, sizeBytes: bytes.byteLength },
      });
      return {
        ok: false as const,
        error: "Format berkas ditolak oleh pemeriksa magic bytes. Gunakan MP4, WebM, PNG, JPG, WebP, MP3, WAV, atau OGG.",
      };
    }

    const sha256 = createHash("sha256").update(bytes).digest("hex");

    // Deteksi duplikat berdasarkan SHA-256
    const { data: dup, error: dupErr } = await sb
      .from("promo_assets")
      .select("id, title")
      .eq("sha256_hash", sha256)
      .maybeSingle();

    if (isMissingPromoRelation(dupErr)) {
      return {
        ok: false as const,
        error: "Tabel Studio Promosi belum dimigrasi di database.",
      };
    }
    if (dup) {
      return {
        ok: false as const,
        error: `Berkas identik sudah ada di pustaka (${dup.title}).`,
      };
    }

    const storagePath = `${detected.kind}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${detected.ext}`;
    const { error: uploadErr } = await storage
      .from("promo-assets")
      .upload(storagePath, bytes, {
        contentType: detected.mime,
        upsert: false,
      });

    if (uploadErr) {
      return { ok: false as const, error: "Gagal menyimpan berkas ke storage privat." };
    }

    const { data: inserted, error: insertErr } = await sb
      .from("promo_assets")
      .insert({
        title: data.title,
        asset_kind: detected.kind,
        storage_path: storagePath,
        mime_type: detected.mime,
        size_bytes: bytes.byteLength,
        sha256_hash: sha256,
        orientation: detected.kind === "audio" ? "audio" : data.orientation,
        source_provider: "upload",
        creator_attribution: data.creator_attribution || null,
        license_type: data.license_type,
        license_status: "cleared",
        is_ai_generated: data.is_ai_generated,
        tags: data.tags,
        uploaded_by: auth.ctx.userId,
      })
      .select("id, title, asset_kind, mime_type, size_bytes")
      .single();

    if (insertErr) {
      try {
        await storage.from("promo-assets").remove([storagePath]);
      } catch {
        // ignore storage rollback failure
      }
      return { ok: false as const, error: "Gagal mencatat metadata aset." };
    }

    await writeAudit(auth.ctx, {
      action: "promo.asset.uploaded",
      entityType: "promo_assets",
      entityId: inserted.id,
      after: { title: inserted.title, kind: inserted.asset_kind, mime: inserted.mime_type, sha256 },
    });

    return { ok: true as const, assetId: inserted.id };
  });

const deleteAssetSchema = z.object({ assetId: z.string().uuid() }).strict();

export const deletePromoAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => deleteAssetSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "assets.delete");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menghapus aset." };

    const { sb, storage } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: row, error: fetchErr } = await sb
      .from("promo_assets")
      .select("id, title, storage_path")
      .eq("id", data.assetId)
      .maybeSingle();

    if (isMissingPromoRelation(fetchErr)) {
      return { ok: false as const, error: "Tabel Studio Promosi belum dimigrasi." };
    }
    if (!row) return { ok: false as const, error: "Aset tidak ditemukan." };

    try {
      await storage.from("promo-assets").remove([row.storage_path]);
    } catch {
      // ignore storage cleanup failure
    }
    const { error: delErr } = await sb.from("promo_assets").delete().eq("id", row.id);
    if (delErr) return { ok: false as const, error: "Gagal menghapus aset." };

    await writeAudit(auth.ctx, {
      action: "promo.asset.deleted",
      entityType: "promo_assets",
      entityId: row.id,
      before: { title: row.title },
    });

    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 4. Stok Video Pexels & Pixabay (Anti-SSRF + Cache 24 Jam + API10 Zod)      */
/* -------------------------------------------------------------------------- */

const stockSearchSchema = z
  .object({
    provider: z.enum(["pexels", "pixabay"]).default("pexels"),
    query: z.string().trim().min(2).max(80),
    orientation: z.enum(["vertical", "landscape", "square"]).default("vertical"),
  })
  .strict();

export type StockVideoItem = {
  externalId: string;
  provider: "pexels" | "pixabay";
  title: string;
  previewImage: string | null;
  downloadUrl: string;
  pageUrl: string;
  creatorName: string;
  durationSec: number;
  width: number;
  height: number;
  licenseLabel: string;
};

const pexelsResponseSchema = z.object({
  videos: z
    .array(
      z.object({
        id: z.number(),
        url: z.string().url(),
        image: z.string().url().optional(),
        duration: z.number().nonnegative().default(0),
        user: z.object({ name: z.string().default("Pexels Creator") }).optional(),
        video_files: z
          .array(
            z.object({
              link: z.string().url(),
              file_type: z.string().optional(),
              width: z.number().nullable().optional(),
              height: z.number().nullable().optional(),
              quality: z.string().optional(),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

const pixabayResponseSchema = z.object({
  hits: z
    .array(
      z.object({
        id: z.number(),
        pageURL: z.string().url(),
        tags: z.string().default(""),
        duration: z.number().nonnegative().default(0),
        user: z.string().default("Pixabay Creator"),
        videos: z
          .object({
            medium: z
              .object({
                url: z.string().url(),
                width: z.number().default(720),
                height: z.number().default(1280),
                thumbnail: z.string().url().optional(),
              })
              .optional(),
            small: z
              .object({
                url: z.string().url(),
                width: z.number().default(540),
                height: z.number().default(960),
                thumbnail: z.string().url().optional(),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .default([]),
});

export const searchStockVideos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => stockSearchSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "stock.search");
    if (!auth.ok) return { forbidden: true as const };

    const pexelsKey = process.env["PEXELS_API_KEY"]?.trim();
    const pixabayKey = process.env["PIXABAY_API_KEY"]?.trim();
    const configured = data.provider === "pexels" ? Boolean(pexelsKey) : Boolean(pixabayKey);

    if (!configured) {
      return {
        forbidden: false as const,
        configured: false,
        provider: data.provider,
        cached: false,
        items: [] as StockVideoItem[],
        error: null,
      };
    }

    const { sb } = await getPromoDb();
    const { assertSafeExternalUrl, STOCK_MEDIA_ALLOWED_HOSTS } = await import(
      "./promo-security.server"
    );

    const cacheKey = `${data.provider}:${data.orientation}:${data.query.toLowerCase()}`;
    const { data: cachedRow } = await sb
      .from("promo_stock_cache")
      .select("results_json, expires_at")
      .eq("cache_key", cacheKey)
      .maybeSingle();

    if (cachedRow && new Date(cachedRow.expires_at).getTime() > Date.now()) {
      return {
        forbidden: false as const,
        configured: true,
        provider: data.provider,
        cached: true,
        items: (cachedRow.results_json ?? []) as StockVideoItem[],
        error: null,
      };
    }

    try {
      const items: StockVideoItem[] = [];
      if (data.provider === "pexels" && pexelsKey) {
        const pexelsOrientation = data.orientation === "vertical" ? "portrait" : data.orientation;
        const target = new URL("https://api.pexels.com/videos/search");
        target.searchParams.set("query", data.query);
        target.searchParams.set("orientation", pexelsOrientation);
        target.searchParams.set("per_page", "12");
        await assertSafeExternalUrl(target.toString(), STOCK_MEDIA_ALLOWED_HOSTS);

        const res = await fetch(target.toString(), {
          headers: { Authorization: pexelsKey },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          return {
            forbidden: false as const,
            configured: true,
            provider: data.provider,
            cached: false,
            items: [] as StockVideoItem[],
            error: `Pencarian Pexels gagal (HTTP ${res.status}).`,
          };
        }
        const parsed = pexelsResponseSchema.parse(await res.json());
        for (const v of parsed.videos) {
          const mp4 =
            v.video_files.find((f) => f.file_type === "video/mp4" && f.quality === "hd") ??
            v.video_files.find((f) => f.file_type === "video/mp4");
          if (!mp4) continue;
          items.push({
            externalId: String(v.id),
            provider: "pexels",
            title: `${data.query} #${v.id}`,
            previewImage: v.image ?? null,
            downloadUrl: mp4.link,
            pageUrl: v.url,
            creatorName: v.user?.name ?? "Pexels Creator",
            durationSec: v.duration,
            width: mp4.width ?? 720,
            height: mp4.height ?? 1280,
            licenseLabel: "Pexels License (Komersial, atribusi kreator)",
          });
        }
      } else if (data.provider === "pixabay" && pixabayKey) {
        const target = new URL("https://pixabay.com/api/videos/");
        target.searchParams.set("key", pixabayKey);
        target.searchParams.set("q", data.query);
        target.searchParams.set("per_page", "12");
        target.searchParams.set("safesearch", "true");
        await assertSafeExternalUrl(target.toString(), STOCK_MEDIA_ALLOWED_HOSTS);

        const res = await fetch(target.toString(), { signal: AbortSignal.timeout(12_000) });
        if (!res.ok) {
          return {
            forbidden: false as const,
            configured: true,
            provider: data.provider,
            cached: false,
            items: [] as StockVideoItem[],
            error: `Pencarian Pixabay gagal (HTTP ${res.status}).`,
          };
        }
        const parsed = pixabayResponseSchema.parse(await res.json());
        for (const hit of parsed.hits) {
          const file = hit.videos?.medium ?? hit.videos?.small;
          if (!file) continue;
          items.push({
            externalId: String(hit.id),
            provider: "pixabay",
            title: hit.tags.split(",")[0]?.trim() || `${data.query} #${hit.id}`,
            previewImage: file.thumbnail ?? null,
            downloadUrl: file.url,
            pageUrl: hit.pageURL,
            creatorName: hit.user,
            durationSec: hit.duration,
            width: file.width,
            height: file.height,
            licenseLabel: "Pixabay Content License (Komersial, wajib simpan lokal)",
          });
        }
      }

      // Simpan cache 24 jam (kepatuhan Pixabay + efisiensi API)
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      try {
        await sb.from("promo_stock_cache").upsert({
          cache_key: cacheKey,
          provider: data.provider,
          query_text: data.query,
          orientation: data.orientation,
          results_json: items,
          expires_at: expiresAt,
        });
      } catch {
        // ignore cache write failure if table not migrated yet
      }

      return {
        forbidden: false as const,
        configured: true,
        provider: data.provider,
        cached: false,
        items,
        error: null,
      };
    } catch {
      return {
        forbidden: false as const,
        configured: true,
        provider: data.provider,
        cached: false,
        items: [] as StockVideoItem[],
        error: "Terjadi gangguan saat memvalidasi respons API stok video.",
      };
    }
  });

const importStockSchema = z
  .object({
    provider: z.enum(["pexels", "pixabay"]),
    externalId: z.string().trim().min(1).max(64),
    title: z.string().trim().min(2).max(120),
    downloadUrl: z.string().url().max(600),
    pageUrl: z.string().url().max(600),
    creatorName: z.string().trim().min(1).max(120),
    durationSec: z.number().nonnegative().max(300).optional(),
    width: z.number().int().positive().max(4096).optional(),
    height: z.number().int().positive().max(4096).optional(),
    orientation: z.enum(["vertical", "square", "portrait", "landscape"]).default("vertical"),
  })
  .strict();

export const importStockVideoToLibrary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => importStockSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "stock.import");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin mengimpor stok." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const rl = await enforceRateLimit(auth.ctx.userId, "promo.stock.import");
    if (rl) return rl;

    const {
      PromoSecurityError,
      detectSafeMediaMagicBytes,
      fetchSafeStockMedia,
    } = await import("./promo-security.server");
    const { recordSecurityEvent } = await import("./security-event.server");
    const { writeAudit } = await import("./authz.server");
    const { sb, storage } = await getPromoDb();
    const { randomUUID } = await import("node:crypto");

    try {
      const { bytes, sha256 } = await fetchSafeStockMedia(data.downloadUrl, 50 * 1024 * 1024);
      const detected = detectSafeMediaMagicBytes(bytes);
      if (!detected || detected.kind !== "video") {
        await recordSecurityEvent({
          eventType: "promo_stock_invalid_media",
          severity: "HIGH",
          category: "security_violation",
          actorUserId: auth.ctx.userId,
          endpoint: "serverFn:see:promo.stock.import",
          actionName: "promo.create",
          statusCode: 400,
          reasonCode: "STOCK_INVALID_MAGIC_BYTES",
          sourceSystem: "server_fn",
          metadata: { provider: data.provider, externalId: data.externalId },
        });
        return { ok: false as const, error: "Berkas unduhan bukan video MP4/WebM yang valid." };
      }

      const { data: dup, error: dupErr } = await sb
        .from("promo_assets")
        .select("id, title")
        .eq("sha256_hash", sha256)
        .maybeSingle();

      if (isMissingPromoRelation(dupErr)) {
        return { ok: false as const, error: "Tabel Studio Promosi belum dimigrasi." };
      }
      if (dup) {
        return { ok: true as const, assetId: dup.id, duplicate: true };
      }

      const storagePath = `video/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${detected.ext}`;
      const { error: upErr } = await storage
        .from("promo-assets")
        .upload(storagePath, bytes, { contentType: detected.mime, upsert: false });

      if (upErr) {
        return { ok: false as const, error: "Gagal menyimpan salinan stok ke storage privat." };
      }

      const licenseType =
        data.provider === "pexels" ? "Pexels Content License" : "Pixabay Content License";
      const attribution = `Video by ${data.creatorName} on ${data.provider === "pexels" ? "Pexels" : "Pixabay"}`;

      const { data: inserted, error: insErr } = await sb
        .from("promo_assets")
        .insert({
          title: data.title,
          asset_kind: "video",
          storage_path: storagePath,
          mime_type: detected.mime,
          size_bytes: bytes.byteLength,
          sha256_hash: sha256,
          width: data.width ?? null,
          height: data.height ?? null,
          duration_sec: data.durationSec ?? null,
          orientation: data.orientation,
          source_provider: data.provider,
          source_external_id: data.externalId,
          source_url: data.pageUrl,
          creator_attribution: attribution,
          license_type: licenseType,
          license_status: "cleared",
          is_ai_generated: false,
          tags: [data.provider, "stock"],
          uploaded_by: auth.ctx.userId,
        })
        .select("id")
        .single();

      if (insErr) {
        try {
          await storage.from("promo-assets").remove([storagePath]);
        } catch {
          // ignore storage rollback failure
        }
        return { ok: false as const, error: "Gagal menyimpan catatan aset stok." };
      }

      await writeAudit(auth.ctx, {
        action: "promo.stock.imported",
        entityType: "promo_assets",
        entityId: inserted.id,
        after: { provider: data.provider, externalId: data.externalId, attribution },
      });

      return { ok: true as const, assetId: inserted.id, duplicate: false };
    } catch (err) {
      if (err instanceof PromoSecurityError) {
        if (err.code.startsWith("SSRF_")) {
          await recordSecurityEvent({
            eventType: "ssrf_attempt_blocked",
            severity: "HIGH",
            category: "security_violation",
            actorUserId: auth.ctx.userId,
            endpoint: "serverFn:see:promo.stock.import",
            actionName: "promo.create",
            statusCode: 400,
            reasonCode: err.code,
            sourceSystem: "server_fn",
            metadata: { provider: data.provider, blockedUrl: data.downloadUrl },
          });
        }
        return { ok: false as const, error: err.message };
      }
      return { ok: false as const, error: "Gagal mengimpor video stok." };
    }
  });

/* -------------------------------------------------------------------------- */
/* 5. Radar Tren (A01/A05 Allowlist HTTPS)                                    */
/* -------------------------------------------------------------------------- */

export type PromoTrendDTO = {
  id: string;
  title: string;
  platform: PromoTrendPlatform;
  source_url: string;
  format_kind: string;
  hook_note: string | null;
  audio_note: string | null;
  duration_sec: number | null;
  lifecycle_status: PromoTrendLifecycle;
  relevance_score: number;
  risk_note: string | null;
  category_tag: string | null;
  created_at: string;
};

export const listPromoTrends = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "trends.list");
    if (!auth.ok) return { forbidden: true as const };

    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_trends")
      .select(
        "id, title, platform, source_url, format_kind, hook_note, audio_note, duration_sec, lifecycle_status, relevance_score, risk_note, category_tag, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(80);

    if (isMissingPromoRelation(error)) {
      return { forbidden: false as const, schemaReady: false, items: [] as PromoTrendDTO[] };
    }
    return {
      forbidden: false as const,
      schemaReady: true,
      items: (data ?? []) as PromoTrendDTO[],
    };
  });

const createTrendSchema = z
  .object({
    title: z.string().trim().min(3).max(140),
    platform: z.enum(["tiktok", "instagram", "youtube", "threads", "teras", "facebook"]),
    source_url: z.string().trim().url().max(500),
    format_kind: z.string().trim().min(2).max(60).default("kinetic_typography"),
    hook_note: z.string().trim().max(300).optional(),
    audio_note: z.string().trim().max(180).optional(),
    duration_sec: z.number().int().min(3).max(180).nullable().optional(),
    lifecycle_status: z.enum(["baru", "naik", "puncak", "menurun", "kedaluwarsa"]).default("baru"),
    relevance_score: z.number().int().min(0).max(100).default(75),
    risk_note: z.string().trim().max(260).optional(),
    category_tag: z.string().trim().max(60).optional(),
  })
  .strict();

export const createPromoTrend = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createTrendSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "trends.create");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin menambahkan tren." };

    const { PromoSecurityError, assertSafeTrendReferenceUrl } = await import(
      "./promo-security.server"
    );
    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    let safeUrl: string;
    try {
      safeUrl = assertSafeTrendReferenceUrl(data.source_url);
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof PromoSecurityError ? err.message : "Tautan referensi tren tidak valid.",
      };
    }

    const { data: inserted, error } = await sb
      .from("promo_trends")
      .insert({
        ...data,
        source_url: safeUrl,
        hook_note: data.hook_note || null,
        audio_note: data.audio_note || null,
        duration_sec: data.duration_sec ?? null,
        risk_note: data.risk_note || null,
        category_tag: data.category_tag || null,
        created_by: auth.ctx.userId,
      })
      .select("id, title")
      .single();

    if (isMissingPromoRelation(error)) {
      return { ok: false as const, error: "Tabel Studio Promosi belum dimigrasi." };
    }
    if (error) return { ok: false as const, error: "Gagal menyimpan tren." };

    await writeAudit(auth.ctx, {
      action: "promo.trend.created",
      entityType: "promo_trends",
      entityId: inserted.id,
      after: { title: inserted.title, platform: data.platform },
    });

    return { ok: true as const, id: inserted.id };
  });

const updateTrendStatusSchema = z
  .object({
    id: z.string().uuid(),
    lifecycle_status: z.enum(["baru", "naik", "puncak", "menurun", "kedaluwarsa"]),
  })
  .strict();

export const updatePromoTrendStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => updateTrendStatusSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "trends.status");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin mengubah status tren." };

    const { sb } = await getPromoDb();
    const { error } = await sb
      .from("promo_trends")
      .update({ lifecycle_status: data.lifecycle_status })
      .eq("id", data.id);

    if (error) return { ok: false as const, error: "Gagal memperbarui status tren." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 6. Bank Ide (Katalog Nyata + PII Scrubber + Filter Klaim Akademik)         */
/* -------------------------------------------------------------------------- */

export type PromoIdeaDTO = {
  id: string;
  title: string;
  hook: string;
  angle_summary: string | null;
  pillar: PromoPillar;
  target_format: PromoTargetFormat;
  status: PromoIdeaStatus;
  impact_score: number;
  effort_score: number;
  audience_tag: string | null;
  product_id: string | null;
  trend_id: string | null;
  source_citation: string;
  is_ai_assisted: boolean;
  created_at: string;
};

export const listPromoIdeas = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "ideas.list");
    if (!auth.ok) return { forbidden: true as const };

    const { sb } = await getPromoDb();
    const [ideasQ, productsQ] = await Promise.all([
      sb
        .from("promo_ideas")
        .select(
          "id, title, hook, angle_summary, pillar, target_format, status, impact_score, effort_score, audience_tag, product_id, trend_id, source_citation, is_ai_assisted, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100),
      sb
        .from("digital_products")
        .select("id, name, price, discount_price, sold_count")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(40),
    ]);

    if (isMissingPromoRelation(ideasQ.error)) {
      return {
        forbidden: false as const,
        schemaReady: false,
        items: [] as PromoIdeaDTO[],
        products: (productsQ.data ?? []) as Array<{
          id: string;
          name: string;
          price: number;
          discount_price: number | null;
          sold_count: number;
        }>,
      };
    }

    return {
      forbidden: false as const,
      schemaReady: true,
      items: (ideasQ.data ?? []) as PromoIdeaDTO[],
      products: (productsQ.data ?? []) as Array<{
        id: string;
        name: string;
        price: number;
        discount_price: number | null;
        sold_count: number;
      }>,
    };
  });

const createIdeaSchema = z
  .object({
    title: z.string().trim().min(4).max(160),
    hook: z.string().trim().min(4).max(240),
    angle_summary: z.string().trim().max(500).optional(),
    pillar: z.enum(["edukasi", "demo", "testimoni", "balik_layar", "promo", "hiburan"]),
    target_format: z.enum(["reels", "shorts", "carousel", "story", "teras"]).default("reels"),
    impact_score: z.number().int().min(1).max(5).default(4),
    effort_score: z.number().int().min(1).max(5).default(2),
    audience_tag: z.string().trim().max(60).optional(),
    product_id: z.string().uuid().nullable().optional(),
    trend_id: z.string().uuid().nullable().optional(),
    source_citation: z.string().trim().min(3).max(240),
  })
  .strict();

export const createPromoIdea = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createIdeaSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "ideas.create");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin membuat ide." };

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    // Periksa klaim terlarang terhadap daftar Brand Kit + pola baku (server-side enforcement)
    const { data: kit } = await sb
      .from("promo_brand_kit")
      .select("forbidden_terms")
      .eq("slug", "ebrystore")
      .maybeSingle();
    const forbidden = (kit?.forbidden_terms ?? PROMO_BRAND_KIT_DEFAULTS.forbidden_terms) as string[];
    const combinedText = `${data.title}\n${data.hook}\n${data.angle_summary ?? ""}`;
    const claimHits = detectProhibitedPromoClaims(combinedText, forbidden);
    if (claimHits.length > 0) {
      return {
        ok: false as const,
        error: `Ditolak oleh pemeriksa kepatuhan konten. Ditemukan klaim terlarang: ${claimHits.join(", ")}.`,
      };
    }

    const { data: inserted, error } = await sb
      .from("promo_ideas")
      .insert({
        ...data,
        angle_summary: data.angle_summary || null,
        audience_tag: data.audience_tag || null,
        product_id: data.product_id ?? null,
        trend_id: data.trend_id ?? null,
        status: "mentah",
        is_ai_assisted: false,
        created_by: auth.ctx.userId,
      })
      .select("id, title")
      .single();

    if (isMissingPromoRelation(error)) {
      return { ok: false as const, error: "Tabel Studio Promosi belum dimigrasi." };
    }
    if (error) return { ok: false as const, error: "Gagal menyimpan ide." };

    await writeAudit(auth.ctx, {
      action: "promo.idea.created",
      entityType: "promo_ideas",
      entityId: inserted.id,
      after: { title: inserted.title, pillar: data.pillar },
    });

    return { ok: true as const, id: inserted.id };
  });

const generateCatalogIdeasSchema = z
  .object({
    productId: z.string().uuid(),
    targetFormat: z.enum(["reels", "shorts", "carousel", "story", "teras"]).default("reels"),
  })
  .strict();

/**
 * Generator draf ide berbasis data katalog nyata + ulasan anonim yang di-scrub PII-nya.
 * Semua hasil selalu berstatus draf untuk ditinjau/diedit manusia (OWASP LLM02/LLM06/LLM09).
 */
export const generatePromoIdeaDraftsFromProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => generateCatalogIdeasSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "ideas.generate");
    if (!auth.ok) return { ok: false as const, error: "Anda tidak memiliki izin menghasilkan draf ide." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const rl = await enforceRateLimit(auth.ctx.userId, "promo.ai.generate");
    if (rl) return rl;

    const { scrubPiiForPrompt } = await import("./promo-security.server");
    const { sb } = await getPromoDb();

    const [prodQ, revQ] = await Promise.all([
      sb
        .from("digital_products")
        .select("id, name, description, price, discount_price, sold_count")
        .eq("id", data.productId)
        .eq("is_active", true)
        .maybeSingle(),
      sb
        .from("product_reviews")
        .select("rating, comment")
        .eq("product_id", data.productId)
        .gte("rating", 4)
        .order("created_at", { ascending: false })
        .limit(3),
    ]);

    const product = prodQ.data as {
      id: string;
      name: string;
      description: string | null;
      price: number;
      discount_price: number | null;
      sold_count: number;
    } | null;

    if (!product) {
      return { ok: false as const, error: "Produk aktif tidak ditemukan di katalog." };
    }

    const reviews = (revQ.data ?? []) as Array<{ rating: number; comment: string | null }>;
    const cleanReview = reviews
      .map((r) => scrubPiiForPrompt(r.comment ?? ""))
      .find((txt) => txt.length >= 12);

    const activePrice = product.discount_price ?? product.price;
    const priceLabel = `Rp ${Number(activePrice).toLocaleString("id-ID")}`;
    const citation = `Dari produk katalog: ${product.name} (${priceLabel}, ${product.sold_count} terjual${reviews.length > 0 ? `, ${reviews.length} ulasan positif` : ""})`;

    const drafts: Array<{
      title: string;
      hook: string;
      angle_summary: string;
      pillar: PromoPillar;
      target_format: PromoTargetFormat;
      impact_score: number;
      effort_score: number;
      source_citation: string;
    }> = [
      {
        title: `Demo cepat 20 detik: ${product.name}`,
        hook: `Masih bikin dari nol? Lihat isi ${product.name} dalam 20 detik.`,
        angle_summary:
          "Scene 1: masalah kerja manual (0-2d). Scene 2: mockup 2.5D tampilan produk nyata (3-12d). Scene 3: harga {harga} & CTA ke tautan bio ber-UTM.",
        pillar: "demo",
        target_format: data.targetFormat,
        impact_score: 5,
        effort_score: 2,
        source_citation: citation,
      },
      {
        title: `Kinetic typography 3 manfaat ${product.name}`,
        hook: `3 hal yang bikin ${product.name} hemat jam kerja minggu ini.`,
        angle_summary:
          "Format teks bergerak per kata dengan palet Ink-Teal Ebrystore. Tutup dengan ajakan cek detail produk lewat Chat Toko atau checkout Saldo Ebrystore.",
        pillar: "edukasi",
        target_format: data.targetFormat,
        impact_score: 4,
        effort_score: 1,
        source_citation: citation,
      },
      {
        title: cleanReview
          ? `Bukti ulasan nyata pembeli ${product.name}`
          : `Kenapa ${product.sold_count > 0 ? `${product.sold_count} pembeli` : "pengguna"} memilih ${product.name}`,
        hook: cleanReview
          ? `Kata pembeli yang sudah pakai: "${cleanReview.slice(0, 90)}"`
          : `Cek detail ${product.name} sebelum checkout di Ebrystore.`,
        angle_summary:
          "Gunakan template Testimoni Bergerak (anonim tanpa PII pembeli) dan tampilkan harga terkini {harga} yang ditarik langsung dari katalog saat publish.",
        pillar: "testimoni",
        target_format: data.targetFormat,
        impact_score: 4,
        effort_score: 2,
        source_citation: citation,
      },
    ];

    return { ok: true as const, drafts };
  });

const updateIdeaStatusSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(["mentah", "disetujui", "produksi", "terbit", "arsip"]),
  })
  .strict();

export const updatePromoIdeaStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => updateIdeaStatusSchema.parse(input))
  .handler(async ({ data, context }) => {
    const requiredPerm: PromoPermission = data.status === "disetujui" ? "promo.approve" : "promo.create";
    const auth = await requirePromoPermission(context, requiredPerm, "ideas.status");
    if (!auth.ok) {
      return {
        ok: false as const,
        error:
          data.status === "disetujui"
            ? "Diperlukan izin promo.approve untuk menyetujui ide."
            : "Tidak memiliki izin mengubah status ide.",
      };
    }

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: before } = await sb
      .from("promo_ideas")
      .select("id, status, created_by")
      .eq("id", data.id)
      .maybeSingle();

    if (!before) return { ok: false as const, error: "Ide tidak ditemukan." };

    const { error } = await sb
      .from("promo_ideas")
      .update({ status: data.status })
      .eq("id", data.id);

    if (error) return { ok: false as const, error: "Gagal memperbarui status ide." };

    await writeAudit(auth.ctx, {
      action: "promo.idea.status_changed",
      entityType: "promo_ideas",
      entityId: data.id,
      before: { status: before.status },
      after: { status: data.status },
    });

    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 7. Audit & Status Keamanan OWASP                                           */
/* -------------------------------------------------------------------------- */

export const getPromoSecurityHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "security.health");
    if (!auth.ok) return { forbidden: true as const };

    const { sb } = await getPromoDb();
    const { isPromoTokenVaultReady } = await import("./promo-security.server");

    const [schemaQ, auditsQ, secEventsQ] = await Promise.all([
      sb.from("promo_brand_kit").select("id").limit(1),
      sb
        .from("audit_logs")
        .select("id, action, entity_type, created_at")
        .like("action", "promo.%")
        .order("created_at", { ascending: false })
        .limit(20),
      sb
        .from("security_events")
        .select("id, event_type, severity, reason_code, endpoint, created_at")
        .like("endpoint", "%promo%")
        .order("created_at", { ascending: false })
        .limit(15),
    ]);

    return {
      forbidden: false as const,
      checks: {
        schemaReady: !isMissingPromoRelation(schemaQ.error),
        vaultKeyReady: isPromoTokenVaultReady(),
        pexelsConfigured: Boolean(process.env["PEXELS_API_KEY"]?.trim()),
        pixabayConfigured: Boolean(process.env["PIXABAY_API_KEY"]?.trim()),
        aiConfigured: Boolean(
          process.env["GEMINI_API_KEY"]?.trim() || process.env["OPENAI_API_KEY"]?.trim(),
        ),
        failClosedBuckets: [
          "promo.ai.generate",
          "promo.video.render",
          "promo.publish",
          "promo.oauth.connect",
          "promo.stock.import",
          "promo.comment.reply",
        ],
      },
      recentAudits: (auditsQ.data ?? []) as Array<{
        id: string;
        action: string;
        entity_type: string;
        created_at: string;
      }>,
      recentSecurityEvents: (secEventsQ.data ?? []) as Array<{
        id: string;
        event_type: string;
        severity: string;
        reason_code: string;
        endpoint: string;
        created_at: string;
      }>,
    };
  });
