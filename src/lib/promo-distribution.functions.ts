import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  detectProhibitedPromoClaims,
  formatRupiah,
  type PromoChannel,
  type PromoCommentStatus,
  type PromoCommentTag,
  type PromoPostStatus,
  type PromoTargetStatus,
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
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sb: supabaseAdmin as any,
  };
}

function isMissingRelation(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|Could not find the table/i.test(error.message ?? "")
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Kalender Konten, Composer Multi-Kanal & Publikasi Langsung ke Teras     */
/* -------------------------------------------------------------------------- */

export type PromoTargetWithPostDTO = {
  id: string;
  post_id: string;
  post_title: string;
  post_status: PromoPostStatus;
  platform: PromoChannel;
  caption: string;
  first_comment: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  status: PromoTargetStatus;
  idempotency_key: string;
  attempts: number;
  permalink: string | null;
  sanitized_error: string | null;
  is_ai_labeled: boolean;
  utm_content: string | null;
  target_path: string | null;
};

export const listPromoDistributionData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "distribution.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [postsQ, targetsQ, campaignsQ, assetsQ, scriptsQ, accountsQ, momentsQ, settingsQ] =
      await Promise.all([
        sb
          .from("promo_posts")
          .select("id, title, status, is_ai_labeled, utm_content, target_path, campaign_id, asset_id, script_id, author_id, created_at")
          .order("created_at", { ascending: false })
          .limit(100),
        sb
          .from("promo_post_targets")
          .select(
            "id, post_id, account_id, platform, caption, first_comment, scheduled_for, published_at, status, idempotency_key, attempts, permalink, sanitized_error",
          )
          .order("scheduled_for", { ascending: true })
          .limit(160),
        sb
          .from("campaigns")
          .select("id, name, channel, utm_source, utm_campaign, status")
          .order("created_at", { ascending: false })
          .limit(40),
        sb
          .from("promo_assets")
          .select("id, title, asset_kind, license_status, is_ai_generated, size_bytes")
          .order("created_at", { ascending: false })
          .limit(60),
        sb
          .from("promo_scripts")
          .select("id, title, status, captions_json")
          .order("updated_at", { ascending: false })
          .limit(40),
        sb
          .from("promo_accounts")
          .select("id, platform, account_label, status, token_expires_at, is_sandbox, daily_limit_override, last_checked_at"),
        sb.from("promo_moments").select("id, title, category, start_date").order("start_date", { ascending: true }).limit(40),
        sb
          .from("promo_settings")
          .select("publish_kill_switch, weekly_targets_json, recurring_slots_json, min_post_gap_minutes")
          .eq("slug", "ebrystore")
          .maybeSingle(),
      ]);

    const postMap = new Map<string, Record<string, unknown>>();
    for (const p of (postsQ.data ?? []) as Array<Record<string, unknown>>) {
      postMap.set(String(p.id), p);
    }

    const targets: PromoTargetWithPostDTO[] = ((targetsQ.data ?? []) as Array<Record<string, unknown>>).map(
      (t) => {
        const p = postMap.get(String(t.post_id));
        return {
          id: String(t.id),
          post_id: String(t.post_id),
          post_title: String(p?.title ?? "Konten promosi"),
          post_status: (p?.status ?? "draft") as PromoPostStatus,
          platform: t.platform as PromoChannel,
          caption: String(t.caption ?? ""),
          first_comment: (t.first_comment as string | null) ?? null,
          scheduled_for: (t.scheduled_for as string | null) ?? null,
          published_at: (t.published_at as string | null) ?? null,
          status: t.status as PromoTargetStatus,
          idempotency_key: String(t.idempotency_key ?? ""),
          attempts: Number(t.attempts ?? 0),
          permalink: (t.permalink as string | null) ?? null,
          sanitized_error: (t.sanitized_error as string | null) ?? null,
          is_ai_labeled: Boolean(p?.is_ai_labeled),
          utm_content: (p?.utm_content as string | null) ?? null,
          target_path: (p?.target_path as string | null) ?? null,
        };
      },
    );

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(postsQ.error),
      publishKillSwitch: Boolean(!settingsQ.error && settingsQ.data?.publish_kill_switch),
      weeklyTargets: ((!settingsQ.error && settingsQ.data?.weekly_targets_json) || {
        teras: 5,
        youtube: 4,
        facebook_page: 4,
        instagram: 4,
        tiktok: 4,
        threads: 3,
      }) as Record<string, number>,
      recurringSlots: ((!settingsQ.error && settingsQ.data?.recurring_slots_json) || []) as Array<{
        day: string;
        time: string;
        channel: string;
        pillar: string;
      }>,
      minPostGapMinutes: Number((!settingsQ.error && settingsQ.data?.min_post_gap_minutes) || 120),
      targets,
      campaigns: (campaignsQ.data ?? []) as Array<{
        id: string;
        name: string;
        channel: string;
        utm_source: string;
        utm_campaign: string;
        status: string;
      }>,
      assets: (assetsQ.data ?? []) as Array<{
        id: string;
        title: string;
        asset_kind: string;
        license_status: string;
        is_ai_generated: boolean;
        size_bytes: number;
      }>,
      scripts: (scriptsQ.data ?? []) as Array<{
        id: string;
        title: string;
        status: string;
        captions_json: Record<string, string>;
      }>,
      accounts: (accountsQ.data ?? []) as Array<{
        id: string;
        platform: PromoChannel;
        account_label: string;
        status: string;
        token_expires_at: string | null;
        is_sandbox: boolean;
        daily_limit_override: number | null;
        last_checked_at: string | null;
      }>,
      moments: (momentsQ.error ? [] : (momentsQ.data ?? [])) as Array<{
        id: string;
        title: string;
        category: string;
        start_date: string;
      }>,
    };
  });

const createPostSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    script_id: z.string().uuid().nullable().optional(),
    asset_id: z.string().uuid().nullable().optional(),
    campaign_id: z.string().uuid().nullable().optional(),
    product_id: z.string().uuid().nullable().optional(),
    utm_content: z.string().trim().max(80).optional(),
    target_path: z.string().trim().max(240).optional(),
    is_ai_labeled: z.boolean().default(false),
    mode: z.enum(["draft", "review", "schedule", "publish_teras_now"]).default("draft"),
    targets: z
      .array(
        z.object({
          platform: z.enum(["teras", "facebook_page", "instagram", "youtube", "tiktok", "threads", "x"]),
          caption: z.string().trim().min(3).max(2200),
          first_comment: z.string().trim().max(600).optional(),
          scheduled_for: z.string().nullable().optional(),
        }),
      )
      .min(1)
      .max(7),
  })
  .strict();

export const createPromoPostWithTargets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createPostSchema.parse(input))
  .handler(async ({ data, context }) => {
    const needsPublish = data.mode === "schedule" || data.mode === "publish_teras_now";
    const auth = await requirePromoPermission(
      context,
      needsPublish ? "promo.publish" : "promo.create",
      needsPublish ? "posts.publish" : "posts.create",
    );
    if (!auth.ok) {
      return {
        ok: false as const,
        error: needsPublish
          ? "Diperlukan izin promo.publish untuk menjadwalkan atau menerbitkan konten."
          : "Tidak memiliki izin membuat draf posting.",
      };
    }

    if (needsPublish) {
      const { enforceRateLimit } = await import("./rate-limit.server");
      const rl = await enforceRateLimit(auth.ctx.userId, "promo.publish");
      if (rl) return rl;
    }

    const { sb } = await getPromoDb();
    const { assertInternalEbrystorePath, PromoSecurityError } = await import("./promo-security.server");
    const { writeAudit } = await import("./authz.server");
    const { randomUUID } = await import("node:crypto");

    // Cek kill-switch publikasi sebelum menjadwalkan / menerbitkan
    if (needsPublish) {
      const { data: settings } = await sb
        .from("promo_settings")
        .select("publish_kill_switch")
        .eq("slug", "ebrystore")
        .maybeSingle();
      if (settings?.publish_kill_switch) {
        return {
          ok: false as const,
          error: "Kill-switch publikasi sedang aktif di Pengaturan Studio. Nonaktifkan sebelum menerbitkan.",
        };
      }
    }

    // Validasi target path internal (anti open-redirect)
    let safeTargetPath: string | null = null;
    if (data.target_path?.trim()) {
      try {
        safeTargetPath = assertInternalEbrystorePath(data.target_path);
      } catch (err) {
        return {
          ok: false as const,
          error: err instanceof PromoSecurityError ? err.message : "Target tautan harus path internal Ebrystore.",
        };
      }
    }

    // Periksa aset (wajib lisensi cleared saat publish & kunci label AI bila aset AI)
    let forcedAiLabel = data.is_ai_labeled;
    if (data.asset_id) {
      const { data: asset } = await sb
        .from("promo_assets")
        .select("license_status, is_ai_generated")
        .eq("id", data.asset_id)
        .maybeSingle();
      if (asset?.is_ai_generated) forcedAiLabel = true;
      if (needsPublish && asset && asset.license_status !== "cleared") {
        return {
          ok: false as const,
          error: "Publikasi diblokir: aset terpilih belum berstatus lisensi 'cleared'.",
        };
      }
    }

    // Hydrate variabel harga nyata dari katalog database (anti halusinasi harga)
    let productPrice = "";
    let productDiscount = "";
    let productName = "";
    if (data.product_id) {
      const { data: prod } = await sb
        .from("digital_products")
        .select("name, price, discount_price")
        .eq("id", data.product_id)
        .maybeSingle();
      if (prod) {
        productName = prod.name;
        productPrice = formatRupiah(prod.discount_price ?? prod.price);
        productDiscount = prod.discount_price ? formatRupiah(prod.price) : "";
      }
    }

    const hydrate = (txt: string) =>
      txt
        .replace(/\{harga\}/gi, productPrice || "{harga}")
        .replace(/\{nama_produk\}/gi, productName || "{nama_produk}")
        .replace(/\{diskon\}/gi, productDiscount || productPrice || "{diskon}");

    const { data: kit } = await sb
      .from("promo_brand_kit")
      .select("forbidden_terms")
      .eq("slug", "ebrystore")
      .maybeSingle();
    const forbidden = (kit?.forbidden_terms ?? PROMO_BRAND_KIT_DEFAULTS.forbidden_terms) as string[];
    const combinedText = [data.title, ...data.targets.map((t) => hydrate(t.caption))].join("\n");
    const hits = detectProhibitedPromoClaims(combinedText, forbidden);
    if (hits.length > 0) {
      return {
        ok: false as const,
        error: `Konten ditolak pemeriksa klaim: ${hits.join(", ")}.`,
      };
    }

    const postStatus: PromoPostStatus =
      data.mode === "publish_teras_now"
        ? "published"
        : data.mode === "schedule"
          ? "scheduled"
          : data.mode === "review"
            ? "review"
            : "draft";

    const { data: post, error: postErr } = await sb
      .from("promo_posts")
      .insert({
        title: data.title,
        script_id: data.script_id ?? null,
        asset_id: data.asset_id ?? null,
        campaign_id: data.campaign_id ?? null,
        utm_content: data.utm_content || `post_${Date.now().toString(36)}`,
        target_path: safeTargetPath,
        is_ai_labeled: forcedAiLabel,
        status: postStatus,
        author_id: auth.ctx.userId,
      })
      .select("id")
      .single();

    if (postErr) return { ok: false as const, error: "Gagal menyimpan konten promosi." };

    let terasPermalink: string | null = null;
    const targetRows = [];
    for (const t of data.targets) {
      const hydratedCaption = hydrate(t.caption);
      let status: PromoTargetStatus =
        data.mode === "schedule" ? "scheduled" : "draft";
      let publishedAt: string | null = null;
      let externalPostId: string | null = null;
      let permalink: string | null = null;

      // Publikasi NYATA langsung ke Teras Ebrystore bila mode = publish_teras_now
      if (data.mode === "publish_teras_now" && t.platform === "teras") {
        const bodyWithLink = safeTargetPath
          ? `${hydratedCaption}\n\nhttps://app.ebrystore.my.id${safeTargetPath}${
              data.utm_content ? `?utm_source=teras&utm_content=${encodeURIComponent(data.utm_content)}` : ""
            }`
          : hydratedCaption;
        const { data: terasPost, error: terasErr } = await sb
          .from("social_posts")
          .insert({
            author_id: auth.ctx.userId,
            body: bodyWithLink.slice(0, 500),
            kind: "post",
            attached_product_id: data.product_id ?? null,
          })
          .select("id")
          .single();

        if (!terasErr && terasPost?.id) {
          status = "published";
          publishedAt = new Date().toISOString();
          externalPostId = terasPost.id;
          permalink = `/t/${terasPost.id}`;
          terasPermalink = permalink;
        } else {
          status = "failed";
        }
      }

      targetRows.push({
        post_id: post.id,
        platform: t.platform,
        caption: hydratedCaption,
        first_comment: t.first_comment || null,
        scheduled_for: t.scheduled_for || null,
        published_at: publishedAt,
        status,
        idempotency_key: `${post.id}:${t.platform}:${randomUUID().slice(0, 8)}`,
        external_post_id: externalPostId,
        permalink,
      });
    }

    const { error: targetErr } = await sb.from("promo_post_targets").insert(targetRows);
    if (targetErr) return { ok: false as const, error: "Konten tersimpan, namun gagal menyimpan target kanal." };

    await writeAudit(auth.ctx, {
      action: needsPublish ? "promo.post.published_or_scheduled" : "promo.post.created",
      entityType: "promo_posts",
      entityId: post.id,
      after: { mode: data.mode, channels: data.targets.map((t) => t.platform), terasPermalink },
    });

    return { ok: true as const, postId: post.id, terasPermalink };
  });

export const reschedulePromoTarget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        targetId: z.string().uuid(),
        scheduledForIso: z.string().datetime(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.publish", "calendar.reschedule");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.publish untuk memindahkan jadwal." };
    const { sb } = await getPromoDb();
    const { data: curr } = await sb
      .from("promo_post_targets")
      .select("id, status")
      .eq("id", data.targetId)
      .maybeSingle();
    if (!curr) return { ok: false as const, error: "Target jadwal tidak ditemukan." };
    if (curr.status === "publishing" || curr.status === "published") {
      return { ok: false as const, error: "Konten yang sedang/sudah terbit tidak dapat dipindah jadwalnya." };
    }
    const { error } = await sb
      .from("promo_post_targets")
      .update({ scheduled_for: data.scheduledForIso, status: "scheduled" })
      .eq("id", data.targetId);
    if (error) return { ok: false as const, error: "Gagal memindahkan jadwal." };
    return { ok: true as const };
  });

export const retryOrCancelPromoTarget = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ targetId: z.string().uuid(), action: z.enum(["retry", "cancel"]) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.publish", "target.action");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.publish." };
    const { sb } = await getPromoDb();
    const nextStatus = data.action === "retry" ? "scheduled" : "cancelled";
    const { error } = await sb
      .from("promo_post_targets")
      .update({ status: nextStatus, sanitized_error: null })
      .eq("id", data.targetId);
    if (error) return { ok: false as const, error: "Gagal memperbarui status target." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 2. Akun Terhubung (Safe DTO - Nol Kolom Token)                             */
/* -------------------------------------------------------------------------- */

export const listPromoAccountsSafe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "accounts.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_accounts")
      .select(
        "id, platform, account_label, external_account_id, scopes, token_expires_at, status, is_sandbox, daily_limit_override, last_checked_at, created_at",
      )
      .order("created_at", { ascending: false });

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(error),
      integrations: {
        pexelsConfigured: Boolean(process.env["PEXELS_API_KEY"]?.trim()),
        pixabayConfigured: Boolean(process.env["PIXABAY_API_KEY"]?.trim()),
        aiConfigured: Boolean(process.env["GEMINI_API_KEY"]?.trim() || process.env["OPENAI_API_KEY"]?.trim()),
      },
      accounts: (data ?? []) as Array<{
        id: string;
        platform: PromoChannel;
        account_label: string;
        external_account_id: string;
        scopes: string[];
        token_expires_at: string | null;
        status: string;
        is_sandbox: boolean;
        daily_limit_override: number | null;
        last_checked_at: string | null;
      }>,
    };
  });

export const registerPromoAccountProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        platform: z.enum(["teras", "facebook_page", "instagram", "youtube", "tiktok", "threads", "x"]),
        account_label: z.string().trim().min(2).max(100),
        external_account_id: z.string().trim().min(2).max(120),
        is_sandbox: z.boolean().default(true),
        daily_limit_override: z.number().int().min(1).max(50).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "accounts.register");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.accounts.manage." };
    const { enforceRateLimit } = await import("./rate-limit.server");
    const rl = await enforceRateLimit(auth.ctx.userId, "promo.oauth.connect");
    if (rl) return rl;

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");
    const initialStatus = data.platform === "teras" ? "active" : "disconnected";

    const { data: saved, error } = await sb
      .from("promo_accounts")
      .upsert(
        {
          platform: data.platform,
          account_label: data.account_label,
          external_account_id: data.external_account_id,
          is_sandbox: data.is_sandbox,
          daily_limit_override: data.daily_limit_override ?? null,
          status: initialStatus,
          connected_by: auth.ctx.userId,
          last_checked_at: new Date().toISOString(),
        },
        { onConflict: "platform,external_account_id" },
      )
      .select("id")
      .single();

    if (error) return { ok: false as const, error: "Gagal mendaftarkan profil kanal." };
    await writeAudit(auth.ctx, {
      action: "promo.account.registered",
      entityType: "promo_accounts",
      entityId: saved.id,
      after: { platform: data.platform, account_label: data.account_label, is_sandbox: data.is_sandbox },
    });
    return { ok: true as const, id: saved.id };
  });

export const revokePromoAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ accountId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "accounts.revoke");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.accounts.manage." };
    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");
    const { error } = await sb
      .from("promo_accounts")
      .update({
        status: "revoked",
        access_token_ciphertext: null,
        refresh_token_ciphertext: null,
        last_checked_at: new Date().toISOString(),
      })
      .eq("id", data.accountId);
    if (error) return { ok: false as const, error: "Gagal mencabut koneksi akun." };
    await writeAudit(auth.ctx, {
      action: "promo.account.revoked",
      entityType: "promo_accounts",
      entityId: data.accountId,
    });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 3. Analitik Konten, Tautan Pendek UTM & Laporan Ekspor CSV                 */
/* -------------------------------------------------------------------------- */

export const getPromoAnalyticsAndReports = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ days: z.enum(["7", "30", "90"]).default("30") }).strict().parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "analytics.overview");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const sinceIso = new Date(Date.now() - Number(data.days) * 24 * 60 * 60 * 1000).toISOString();

    const [targetsQ, metricsQ, usageQ, shortlinksQ, campaignsQ, terasQ] = await Promise.all([
      sb
        .from("promo_post_targets")
        .select("id, post_id, platform, status, published_at, permalink, promo_posts(title, utm_content)")
        .gte("created_at", sinceIso)
        .limit(120),
      sb
        .from("promo_metrics_daily")
        .select("target_id, metric_day, views, likes, comments, shares, saves, utm_clicks, attributed_orders, attributed_revenue")
        .gte("metric_day", sinceIso.slice(0, 10))
        .limit(500),
      sb
        .from("promo_usage")
        .select("category, units, cost_usd, usage_month")
        .order("created_at", { ascending: false })
        .limit(200),
      sb.from("promo_shortlinks").select("*").order("created_at", { ascending: false }).limit(80),
      sb.from("campaigns").select("id, name, channel, utm_source, utm_campaign, status").limit(40),
      sb
        .from("social_posts")
        .select("id, body, kind, likes_count, replies_count, views_count, created_at")
        .is("deleted_at", null)
        .gte("created_at", sinceIso)
        .order("likes_count", { ascending: false })
        .limit(12),
    ]);

    const metricByTarget = new Map<
      string,
      { views: number; likes: number; comments: number; shares: number; saves: number; clicks: number; orders: number; revenue: number }
    >();
    for (const m of (metricsQ.data ?? []) as Array<Record<string, unknown>>) {
      const id = String(m.target_id);
      const acc = metricByTarget.get(id) ?? {
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        saves: 0,
        clicks: 0,
        orders: 0,
        revenue: 0,
      };
      acc.views += Number(m.views ?? 0);
      acc.likes += Number(m.likes ?? 0);
      acc.comments += Number(m.comments ?? 0);
      acc.shares += Number(m.shares ?? 0);
      acc.saves += Number(m.saves ?? 0);
      acc.clicks += Number(m.utm_clicks ?? 0);
      acc.orders += Number(m.attributed_orders ?? 0);
      acc.revenue += Number(m.attributed_revenue ?? 0);
      metricByTarget.set(id, acc);
    }

    const contentRows = ((targetsQ.data ?? []) as Array<Record<string, unknown>>).map((t) => {
      const agg = metricByTarget.get(String(t.id)) ?? {
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        saves: 0,
        clicks: 0,
        orders: 0,
        revenue: 0,
      };
      const postObj = t.promo_posts as { title?: string; utm_content?: string } | null;
      return {
        id: String(t.id),
        title: postObj?.title ?? "Konten promosi",
        utmContent: postObj?.utm_content ?? null,
        platform: String(t.platform),
        status: String(t.status),
        publishedAt: (t.published_at as string | null) ?? null,
        permalink: (t.permalink as string | null) ?? null,
        ...agg,
      };
    });

    const totals = contentRows.reduce(
      (a, r) => ({
        views: a.views + r.views,
        clicks: a.clicks + r.clicks,
        orders: a.orders + r.orders,
        revenue: a.revenue + r.revenue,
      }),
      { views: 0, clicks: 0, orders: 0, revenue: 0 },
    );

    const totalCostUsd = ((usageQ.data ?? []) as Array<{ cost_usd: number }>).reduce(
      (acc, r) => acc + Number(r.cost_usd ?? 0),
      0,
    );

    return {
      forbidden: false as const,
      shortlinksSchemaReady: !isMissingRelation(shortlinksQ.error),
      days: Number(data.days),
      totals,
      totalCostUsd: Math.round(totalCostUsd * 10000) / 10000,
      contentRows,
      shortlinks: (shortlinksQ.error ? [] : (shortlinksQ.data ?? [])) as Array<{
        id: string;
        code: string;
        label: string;
        target_path: string;
        utm_source: string;
        utm_medium: string;
        utm_campaign: string;
        utm_content: string | null;
        creator_code: string | null;
        voucher_code: string | null;
        max_discount_pct: number | null;
        click_count: number;
      }>,
      campaigns: (campaignsQ.data ?? []) as Array<{
        id: string;
        name: string;
        channel: string;
        utm_source: string;
        utm_campaign: string;
        status: string;
      }>,
      terasTopPosts: (terasQ.data ?? []) as Array<{
        id: string;
        body: string | null;
        kind: string | null;
        likes_count: number | null;
        replies_count: number | null;
        views_count: number | null;
        created_at: string;
      }>,
    };
  });

export const createPromoShortlink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        code: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9][a-z0-9_-]{1,40}$/, "Kode hanya huruf kecil, angka, - atau _"),
        label: z.string().trim().min(2).max(120),
        target_path: z.string().trim().min(1).max(240),
        campaign_id: z.string().uuid().nullable().optional(),
        utm_source: z.string().trim().min(2).max(60).default("social"),
        utm_medium: z.string().trim().min(2).max(60).default("short_video"),
        utm_campaign: z.string().trim().min(2).max(80),
        utm_content: z.string().trim().max(80).optional(),
        creator_code: z.string().trim().max(40).optional(),
        voucher_code: z.string().trim().max(40).optional(),
        max_discount_pct: z.number().int().min(1).max(50).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "shortlinks.create");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin membuat tautan UTM." };

    const { assertInternalEbrystorePath, PromoSecurityError } = await import("./promo-security.server");
    let safePath: string;
    try {
      safePath = assertInternalEbrystorePath(data.target_path);
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof PromoSecurityError ? err.message : "Tautan tujuan harus path internal Ebrystore.",
      };
    }

    const { sb } = await getPromoDb();
    const { data: inserted, error } = await sb
      .from("promo_shortlinks")
      .insert({
        ...data,
        target_path: safePath,
        campaign_id: data.campaign_id ?? null,
        utm_content: data.utm_content || null,
        creator_code: data.creator_code || null,
        voucher_code: data.voucher_code || null,
        max_discount_pct: data.max_discount_pct ?? null,
        created_by: auth.ctx.userId,
      })
      .select("id")
      .single();

    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Kode tautan sudah terpakai atau tidak valid." };
    return { ok: true as const, id: inserted.id };
  });

export const exportPromoAnalyticsCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "reports.export_csv");
    if (!auth.ok) return { ok: false as const, csv: "" };
    const { sb } = await getPromoDb();
    const { escapeCsvCell } = await import("./promo-security.server");
    const { data } = await sb
      .from("promo_post_targets")
      .select("platform, status, scheduled_for, published_at, permalink, promo_posts(title, utm_content)")
      .order("created_at", { ascending: false })
      .limit(200);
    const lines = ["Judul,Kanal,Status,UTM Content,Dijadwalkan,Terbit,Permalink"];
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      const p = r.promo_posts as { title?: string; utm_content?: string } | null;
      lines.push(
        [
          p?.title ?? "",
          r.platform,
          r.status,
          p?.utm_content ?? "",
          r.scheduled_for ?? "",
          r.published_at ?? "",
          r.permalink ?? "",
        ]
          .map((v) => escapeCsvCell(v as string | null))
          .join(","),
      );
    }
    return { ok: true as const, csv: lines.join("\n") };
  });

/* -------------------------------------------------------------------------- */
/* 4. Inbox Komentar Terpadu (Plain Text + Wajib Tinjauan Manusia)            */
/* -------------------------------------------------------------------------- */

export type PromoCommentDTO = {
  id: string;
  platform: string;
  author_handle: string;
  body_text: string;
  tag: PromoCommentTag;
  sentiment: "positif" | "netral" | "negatif";
  status: PromoCommentStatus;
  is_pinned: boolean;
  reply_draft: string | null;
  reply_sent_text: string | null;
  replied_at: string | null;
  created_at: string;
};

export const listPromoInboxComments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "inbox.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [inboxQ, terasRepliesQ] = await Promise.all([
      sb
        .from("promo_comments")
        .select(
          "id, platform, author_handle, body_text, tag, sentiment, status, is_pinned, reply_draft, reply_sent_text, replied_at, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100),
      sb
        .from("social_posts")
        .select("id, body, author_id, created_at")
        .not("parent_id", "is", null)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(inboxQ.error),
      items: (inboxQ.error ? [] : (inboxQ.data ?? [])) as PromoCommentDTO[],
      recentTerasReplies: (terasRepliesQ.data ?? []) as Array<{
        id: string;
        body: string | null;
        created_at: string;
      }>,
    };
  });

export const createPromoCommentRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        platform: z.enum(["teras", "instagram", "facebook_page", "youtube", "threads", "tiktok", "google_business"]),
        author_handle: z.string().trim().min(2).max(80),
        body_text: z.string().trim().min(2).max(1000),
        tag: z.enum(["pertanyaan", "keluhan", "minat_beli", "spam", "sebutan"]).default("pertanyaan"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "inbox.add");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin." };
    const { sb } = await getPromoDb();
    const sentiment =
      data.tag === "keluhan" || data.tag === "spam"
        ? "negatif"
        : data.tag === "minat_beli"
          ? "positif"
          : "netral";
    const { error } = await sb.from("promo_comments").insert({
      ...data,
      sentiment,
      status: "baru",
    });
    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Gagal mencatat komentar." };
    return { ok: true as const };
  });

export const handlePromoCommentAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["reply", "mark_done", "hide_spam", "escalate_cs", "pin", "to_idea"]),
        replyText: z.string().trim().max(800).optional(),
        tag: z.enum(["pertanyaan", "keluhan", "minat_beli", "spam", "sebutan"]).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "inbox.handle");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin mengelola komentar." };

    if (data.action === "reply") {
      const { enforceRateLimit } = await import("./rate-limit.server");
      const rl = await enforceRateLimit(auth.ctx.userId, "promo.comment.reply");
      if (rl) return rl;
    }

    const { sb } = await getPromoDb();
    const { data: item } = await sb
      .from("promo_comments")
      .select("id, tag, body_text, author_handle, platform, is_pinned")
      .eq("id", data.id)
      .maybeSingle();
    if (!item) return { ok: false as const, error: "Komentar tidak ditemukan." };

    if (data.action === "to_idea") {
      const { scrubPiiForPrompt } = await import("./promo-security.server");
      const cleanText = scrubPiiForPrompt(item.body_text);
      const { error } = await sb.from("promo_ideas").insert({
        title: `Jawaban pertanyaan audiens: ${cleanText.slice(0, 72)}`,
        hook: `Banyak yang tanya: "${cleanText.slice(0, 110)}"`,
        angle_summary: "Diangkat dari pertanyaan nyata di Inbox Komentar (anonim tanpa data pribadi).",
        pillar: "edukasi",
        target_format: "reels",
        status: "mentah",
        impact_score: 4,
        effort_score: 2,
        source_citation: `Inbox Komentar ${item.platform} (anonim)`,
        created_by: auth.ctx.userId,
      });
      if (error) return { ok: false as const, error: "Gagal mengirim pertanyaan ke Bank Ide." };
      return { ok: true as const };
    }

    const updates: Record<string, unknown> = {};
    if (data.tag) updates.tag = data.tag;
    if (data.action === "reply") {
      if (!data.replyText?.trim()) return { ok: false as const, error: "Isi balasan terlebih dahulu." };
      updates.reply_sent_text = data.replyText.trim();
      updates.replied_by = auth.ctx.userId;
      updates.replied_at = new Date().toISOString();
      updates.status = "dibalas";
    } else if (data.action === "mark_done") {
      updates.status = "selesai";
    } else if (data.action === "hide_spam") {
      updates.status = "disembunyikan";
      updates.tag = "spam";
    } else if (data.action === "escalate_cs") {
      updates.status = "eskalasi_cs";
      updates.tag = "keluhan";
    } else if (data.action === "pin") {
      updates.is_pinned = !item.is_pinned;
    }

    const { error } = await sb.from("promo_comments").update(updates).eq("id", data.id);
    if (error) return { ok: false as const, error: "Gagal memperbarui status komentar." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 5. Persetujuan (Separation of Duties: approver_id <> author_id)            */
/* -------------------------------------------------------------------------- */

export const listPromoApprovalQueue = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "approvals.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [scriptsQ, postsQ, historyQ] = await Promise.all([
      sb
        .from("promo_scripts")
        .select("id, title, status, estimated_duration_sec, author_id, updated_at")
        .eq("status", "review")
        .order("updated_at", { ascending: true }),
      sb
        .from("promo_posts")
        .select("id, title, status, is_ai_labeled, target_path, author_id, updated_at")
        .eq("status", "review")
        .order("updated_at", { ascending: true }),
      sb
        .from("promo_approvals")
        .select("id, entity_type, entity_id, decision, note, created_at")
        .order("created_at", { ascending: false })
        .limit(25),
    ]);

    return {
      forbidden: false as const,
      currentUserId: auth.ctx.userId,
      pendingScripts: (scriptsQ.data ?? []) as Array<{
        id: string;
        title: string;
        status: string;
        estimated_duration_sec: number;
        author_id: string;
        updated_at: string;
      }>,
      pendingPosts: (postsQ.data ?? []) as Array<{
        id: string;
        title: string;
        status: string;
        is_ai_labeled: boolean;
        target_path: string | null;
        author_id: string;
        updated_at: string;
      }>,
      history: (historyQ.data ?? []) as Array<{
        id: string;
        entity_type: string;
        entity_id: string;
        decision: string;
        note: string | null;
        created_at: string;
      }>,
    };
  });

export const decidePromoApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        entityType: z.enum(["script", "post"]),
        entityId: z.string().uuid(),
        decision: z.enum(["approved", "changes_requested", "rejected"]),
        note: z.string().trim().max(400).optional(),
        checklist: z.record(z.string(), z.boolean()).default({}),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.approve", "approvals.decide");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.approve untuk meninjau konten." };

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");
    const table = data.entityType === "script" ? "promo_scripts" : "promo_posts";

    const { data: entity } = await sb.from(table).select("id, author_id, status").eq("id", data.entityId).maybeSingle();
    if (!entity) return { ok: false as const, error: "Item review tidak ditemukan." };
    if (entity.author_id === auth.ctx.userId) {
      return {
        ok: false as const,
        error: "Pembuat draf tidak diperbolehkan menyetujui draf miliknya sendiri (aturan 2-orang).",
      };
    }

    const { error: logErr } = await sb.from("promo_approvals").insert({
      entity_type: data.entityType,
      entity_id: data.entityId,
      author_id: entity.author_id,
      approver_id: auth.ctx.userId,
      decision: data.decision,
      note: data.note || null,
      checklist_json: data.checklist,
    });
    if (logErr) return { ok: false as const, error: "Gagal mencatat keputusan review." };

    const nextStatus =
      data.decision === "approved"
        ? "approved"
        : data.decision === "changes_requested"
          ? "draft"
          : "archived";
    await sb.from(table).update({ status: nextStatus }).eq("id", data.entityId);

    await writeAudit(auth.ctx, {
      action: `promo.approval.${data.decision}`,
      entityType: table,
      entityId: data.entityId,
      after: { decision: data.decision, nextStatus },
    });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 6. Tim, Pengaturan, Kill-Switch & Ekspor Data Aman                         */
/* -------------------------------------------------------------------------- */

export const getPromoTeamAndSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "settings.get");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [settingsQ, rolePermQ, usageQ] = await Promise.all([
      sb.from("promo_settings").select("*").eq("slug", "ebrystore").maybeSingle(),
      sb.from("role_permissions").select("role, permission_key").like("permission_key", "promo.%"),
      sb.from("promo_usage").select("category, cost_usd, units, usage_month").limit(100),
    ]);

    const defaults = {
      timezone: "Asia/Jakarta",
      default_language: "id",
      default_channels: ["teras", "youtube", "facebook_page"],
      monthly_ai_budget_usd: 25,
      daily_ai_limit_per_user: 40,
      daily_post_limit_per_account: 5,
      min_post_gap_minutes: 120,
      publish_kill_switch: false,
      retention_days: 90,
      require_two_person_approval: true,
      content_policy_text:
        "Seluruh konten promosi Ebrystore wajib faktual terhadap harga katalog, menyertakan lisensi audio/aset, menandai aset AI realistis, serta memposisikan layanan akademik sebagai bimbingan, formatting, review, dan referensi belajar.",
      sop_text:
        "1. Tangkap tren valid atau pilih produk prioritas katalog. 2. Tulis naskah & periksa klaim terlarang. 3. Pilih template animasi 9:16 sesuai Brand Kit. 4. Ajukan persetujuan (2-orang). 5. Jadwalkan dalam WIB dengan tautan UTM otomatis.",
      pinned_notes_json: [] as Array<{ id: string; text: string }>,
      weekly_targets_json: { teras: 5, youtube: 4, facebook_page: 4, instagram: 4, tiktok: 4, threads: 3 },
      notifications_json: { failedPublish: true, expiringToken: true, newComment: true, dailyDigest: false },
      version: 1,
    };

    const currentMonth = new Date().toISOString().slice(0, 7);
    const monthSpendUsd = ((usageQ.data ?? []) as Array<{ usage_month: string; cost_usd: number }>)
      .filter((u) => u.usage_month === currentMonth)
      .reduce((acc, u) => acc + Number(u.cost_usd ?? 0), 0);

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(settingsQ.error),
      settings: (settingsQ.error || !settingsQ.data ? defaults : settingsQ.data) as typeof defaults,
      rolePermissions: (rolePermQ.data ?? []) as Array<{ role: string; permission_key: string }>,
      monthSpendUsd: Math.round(monthSpendUsd * 100) / 100,
    };
  });

export const savePromoSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        timezone: z.string().trim().min(3).max(40).default("Asia/Jakarta"),
        monthly_ai_budget_usd: z.number().min(0).max(5000),
        daily_ai_limit_per_user: z.number().int().min(1).max(500),
        daily_post_limit_per_account: z.number().int().min(1).max(50),
        min_post_gap_minutes: z.number().int().min(10).max(1440),
        retention_days: z.number().int().min(7).max(365),
        require_two_person_approval: z.boolean(),
        content_policy_text: z.string().trim().min(10).max(2000),
        sop_text: z.string().trim().min(10).max(3000),
        weekly_targets_json: z.record(z.string(), z.number().int().min(0).max(50)),
        pinned_notes_json: z.array(z.object({ id: z.string().max(40), text: z.string().trim().min(1).max(300) })).max(10),
        notifications_json: z.object({
          failedPublish: z.boolean(),
          expiringToken: z.boolean(),
          newComment: z.boolean(),
          dailyDigest: z.boolean(),
        }),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "settings.save");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.accounts.manage." };
    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: before, error: readErr } = await sb
      .from("promo_settings")
      .select("id, version, monthly_ai_budget_usd, retention_days")
      .eq("slug", "ebrystore")
      .maybeSingle();
    if (isMissingRelation(readErr)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }

    const nextVersion = Number(before?.version ?? 0) + 1;
    const { error } = await sb
      .from("promo_settings")
      .upsert({ slug: "ebrystore", ...data, version: nextVersion, updated_by: auth.ctx.userId }, { onConflict: "slug" });
    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan Studio." };

    await writeAudit(auth.ctx, {
      action: "promo.settings.updated",
      entityType: "promo_settings",
      entityId: before?.id ?? "ebrystore",
      before: before ?? null,
      after: { version: nextVersion, monthly_ai_budget_usd: data.monthly_ai_budget_usd },
    });
    return { ok: true as const, version: nextVersion };
  });

export const togglePromoKillSwitch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ enabled: z.boolean(), reason: z.string().trim().min(4).max(240) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "settings.kill_switch");
    if (!auth.ok) return { ok: false as const, error: "Diperlukan izin promo.accounts.manage." };
    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");
    const { recordSecurityEvent } = await import("./security-event.server");

    const { error } = await sb
      .from("promo_settings")
      .upsert({ slug: "ebrystore", publish_kill_switch: data.enabled, updated_by: auth.ctx.userId }, { onConflict: "slug" });
    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Gagal mengubah status kill-switch." };

    await writeAudit(auth.ctx, {
      action: data.enabled ? "promo.kill_switch.enabled" : "promo.kill_switch.disabled",
      entityType: "promo_settings",
      entityId: "ebrystore",
      after: { enabled: data.enabled, reason: data.reason },
    });
    await recordSecurityEvent({
      eventType: "promo_kill_switch_changed",
      severity: data.enabled ? "HIGH" : "MEDIUM",
      category: "suspicious_activity",
      actorUserId: auth.ctx.userId,
      endpoint: "serverFn:see:promo.settings.kill_switch",
      actionName: "promo.accounts.manage",
      statusCode: 200,
      reasonCode: data.enabled ? "KILL_SWITCH_ON" : "KILL_SWITCH_OFF",
      sourceSystem: "server_fn",
      metadata: { reason: data.reason },
    });
    return { ok: true as const };
  });

export const exportAllPromoDataSafe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.accounts.manage", "settings.export_all");
    if (!auth.ok) return { ok: false as const, json: "" };
    const { sb } = await getPromoDb();
    // Ekspor terkurasi: DILARANG menyertakan promo_accounts (ciphertext token) atau PII pengguna
    const [kitQ, trendsQ, ideasQ, scriptsQ, templatesQ, postsQ] = await Promise.all([
      sb.from("promo_brand_kit").select("brand_name, primary_hex, accent_hex, tone_of_voice, version"),
      sb.from("promo_trends").select("title, platform, source_url, lifecycle_status, relevance_score"),
      sb.from("promo_ideas").select("title, hook, pillar, target_format, status, source_citation"),
      sb.from("promo_scripts").select("title, status, estimated_duration_sec, hashtags, version"),
      sb.from("promo_templates").select("slug, name, category, aspect_ratio, default_duration_sec"),
      sb.from("promo_posts").select("title, status, utm_content, target_path, is_ai_labeled, created_at"),
    ]);
    return {
      ok: true as const,
      json: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          brandKit: kitQ.data ?? [],
          trends: trendsQ.data ?? [],
          ideas: ideasQ.data ?? [],
          scripts: scriptsQ.data ?? [],
          templates: templatesQ.data ?? [],
          posts: postsQ.data ?? [],
        },
        null,
        2,
      ),
    };
  });
