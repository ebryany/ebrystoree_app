import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  PROMO_BRAND_KIT_DEFAULTS,
  PROMO_TEMPLATE_CATALOG_FALLBACK,
  detectProhibitedPromoClaims,
  formatRupiah,
  type PromoMomentCategory,
  type PromoPillar,
  type PromoRenderStatus,
  type PromoScriptStatus,
  type PromoTargetFormat,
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
    storage: supabaseAdmin.storage,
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
/* 1. Kalender Momen (Indonesia & Akademik, Fitur #38-#39)                    */
/* -------------------------------------------------------------------------- */

export type PromoMomentDTO = {
  id: string;
  title: string;
  category: PromoMomentCategory;
  start_date: string;
  end_date: string | null;
  prep_days_before: number;
  suggested_pillar: PromoPillar;
  angle_note: string | null;
  is_recurring: boolean;
};

export const listPromoMoments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "moments.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_moments")
      .select("id, title, category, start_date, end_date, prep_days_before, suggested_pillar, angle_note, is_recurring")
      .order("start_date", { ascending: true })
      .limit(100);

    if (isMissingRelation(error)) {
      return { forbidden: false as const, schemaReady: false, items: [] as PromoMomentDTO[] };
    }
    return { forbidden: false as const, schemaReady: true, items: (data ?? []) as PromoMomentDTO[] };
  });

const createMomentSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    category: z.enum(["nasional", "belanja", "akademik", "musiman", "internal"]),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD"),
    end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    prep_days_before: z.number().int().min(1).max(90).default(14),
    suggested_pillar: z.enum(["edukasi", "demo", "testimoni", "balik_layar", "promo", "hiburan"]).default("promo"),
    angle_note: z.string().trim().max(400).optional(),
    is_recurring: z.boolean().default(true),
  })
  .strict();

export const createPromoMoment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => createMomentSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "moments.create");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menambah momen." };
    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: inserted, error } = await sb
      .from("promo_moments")
      .insert({
        ...data,
        end_date: data.end_date || null,
        angle_note: data.angle_note || null,
        created_by: auth.ctx.userId,
      })
      .select("id, title")
      .single();

    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Gagal menyimpan momen (mungkin duplikat tanggal)." };

    await writeAudit(auth.ctx, {
      action: "promo.moment.created",
      entityType: "promo_moments",
      entityId: inserted.id,
      after: { title: inserted.title, start_date: data.start_date },
    });
    return { ok: true as const, id: inserted.id };
  });

export const deletePromoMoment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "moments.delete");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menghapus momen." };
    const { sb } = await getPromoDb();
    const { error } = await sb.from("promo_moments").delete().eq("id", data.id);
    if (error) return { ok: false as const, error: "Gagal menghapus momen." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 2. Radar Tren P2/P3 (Voting, Impor Hashtag, Sinyal Teras Internal)         */
/* -------------------------------------------------------------------------- */

export const listTerasTrendSignals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "trends.teras_signals");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [postsQ, votesQ] = await Promise.all([
      sb
        .from("social_posts")
        .select("id, body, kind, likes_count, replies_count, created_at")
        .is("deleted_at", null)
        .order("likes_count", { ascending: false })
        .limit(40),
      sb.from("promo_trend_votes").select("trend_id, user_id"),
    ]);

    const tagCounts = new Map<string, number>();
    const posts = (postsQ.data ?? []) as Array<{
      id: string;
      body: string | null;
      kind: string | null;
      likes_count: number | null;
      replies_count: number | null;
    }>;
    for (const p of posts) {
      const matches = (p.body ?? "").match(/#[a-zA-Z0-9_]{2,30}/g) ?? [];
      for (const m of matches) {
        const key = m.toLowerCase();
        tagCounts.set(key, (tagCounts.get(key) ?? 0) + 1);
      }
    }

    const topHashtags = Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const voteCounts: Record<string, number> = {};
    const myVotes: string[] = [];
    if (!votesQ.error) {
      for (const row of (votesQ.data ?? []) as Array<{ trend_id: string; user_id: string }>) {
        voteCounts[row.trend_id] = (voteCounts[row.trend_id] ?? 0) + 1;
        if (row.user_id === auth.ctx.userId) myVotes.push(row.trend_id);
      }
    }

    return {
      forbidden: false as const,
      topHashtags,
      voteCounts,
      myVotes,
      topTerasPosts: posts.slice(0, 5).map((p) => ({
        id: p.id,
        excerpt: (p.body ?? "").slice(0, 120),
        kind: p.kind ?? "post",
        likes: Number(p.likes_count ?? 0),
        replies: Number(p.replies_count ?? 0),
      })),
    };
  });

export const togglePromoTrendVote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ trendId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "trends.vote");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin voting tren." };
    const { sb } = await getPromoDb();

    const { data: existing, error: selErr } = await sb
      .from("promo_trend_votes")
      .select("trend_id")
      .eq("trend_id", data.trendId)
      .eq("user_id", auth.ctx.userId)
      .maybeSingle();

    if (isMissingRelation(selErr)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan." };
    }
    if (existing) {
      await sb
        .from("promo_trend_votes")
        .delete()
        .eq("trend_id", data.trendId)
        .eq("user_id", auth.ctx.userId);
      return { ok: true as const, voted: false };
    }
    const { error } = await sb
      .from("promo_trend_votes")
      .insert({ trend_id: data.trendId, user_id: auth.ctx.userId });
    if (error) return { ok: false as const, error: "Gagal menyimpan suara tren." };
    return { ok: true as const, voted: true };
  });

/* -------------------------------------------------------------------------- */
/* 3. Bank Ide P2/P3 (Batch Generator, Hook 5x, Komentar Tim, Sumber Anonim)  */
/* -------------------------------------------------------------------------- */

export const generateBatchIdeasForCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        count: z.number().int().min(3).max(12).default(6),
        style: z.enum(["baku", "santai", "genz"]).default("santai"),
        targetFormat: z.enum(["reels", "shorts", "carousel", "story", "teras"]).default("reels"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "ideas.batch");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin membuat batch ide." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const rl = await enforceRateLimit(auth.ctx.userId, "promo.ai.generate");
    if (rl) return rl;

    const { sb } = await getPromoDb();
    const { data: prod } = await sb
      .from("digital_products")
      .select("id, name, price, discount_price, sold_count")
      .eq("id", data.productId)
      .eq("is_active", true)
      .maybeSingle();

    if (!prod) return { ok: false as const, error: "Produk aktif tidak ditemukan." };

    const priceText = formatRupiah(prod.discount_price ?? prod.price);
    const citation = `Batch katalog: ${prod.name} (${priceText}, ${prod.sold_count} terjual, gaya ${data.style})`;

    const prefix =
      data.style === "baku"
        ? "Panduan praktis:"
        : data.style === "genz"
          ? "Biar kerjaan kelar sat-set:"
          : "Cara paling cepat:";

    const templates: Array<{ pillar: PromoPillar; title: string; hook: string; angle: string }> = [
      {
        pillar: "edukasi",
        title: `3 kesalahan umum sebelum pakai ${prod.name}`,
        hook: `${prefix} hindari 3 kesalahan ini kalau masih bikin dari nol.`,
        angle: "Format listicle 18 detik, tampilkan perbandingan rapi dan CTA tautan bio ber-UTM.",
      },
      {
        pillar: "demo",
        title: `Tur 20 detik isi lengkap ${prod.name}`,
        hook: `Lihat apa saja yang langsung kamu dapat dari ${prod.name}.`,
        angle: "Mockup 2.5D layar HP & laptop dengan variabel {harga} otomatis dari katalog.",
      },
      {
        pillar: "testimoni",
        title: `Alasan ${prod.sold_count || "banyak"} pembeli memilih ${prod.name}`,
        hook: `Bukan sekadar rapi, ini dampak nyata yang dicari pembeli ${prod.name}.`,
        angle: "Kutipan ulasan positif anonim tanpa PII, tutup dengan opsi bayar QRIS / Saldo Ebrystore.",
      },
      {
        pillar: "promo",
        title: `Hitung mundur penawaran ${prod.name}`,
        hook: `Cek harga terbaru {harga} untuk ${prod.name} sebelum slot promo berakhir.`,
        angle: "Template Harga & Hitung Mundur 15 detik, harga ditarik server saat publish.",
      },
      {
        pillar: "balik_layar",
        title: `Di balik pembuatan ${prod.name}`,
        hook: `Kenapa struktur ${prod.name} kami susun sedetail ini?`,
        angle: "Mixed media editorial menampilkan proses kurasi kualitas Ebrystore.",
      },
      {
        pillar: "hiburan",
        title: `POV deadline mepet tapi sudah siap ${prod.name}`,
        hook: `POV: teman masih pusing format, kamu tinggal isi dan rapikan.`,
        angle: "Format POV 15 detik dengan audio TikTok CML berlisensi bisnis.",
      },
    ];

    const drafts = Array.from({ length: data.count }, (_, idx) => {
      const tpl = templates[idx % templates.length];
      return {
        title: idx >= templates.length ? `${tpl.title} (Seri #${idx + 1})` : tpl.title,
        hook: tpl.hook,
        angle_summary: tpl.angle,
        pillar: tpl.pillar,
        target_format: data.targetFormat,
        impact_score: idx < 3 ? 5 : 4,
        effort_score: idx % 2 === 0 ? 2 : 3,
        source_citation: citation,
      };
    });

    return { ok: true as const, drafts };
  });

export const listPromoIdeaComments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ ideaId: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "ideas.comments.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const { data: rows, error } = await sb
      .from("promo_idea_comments")
      .select("id, idea_id, author_id, body_text, created_at")
      .eq("idea_id", data.ideaId)
      .order("created_at", { ascending: true });
    if (isMissingRelation(error)) {
      return { forbidden: false as const, items: [] as Array<{ id: string; body_text: string; created_at: string }> };
    }
    return {
      forbidden: false as const,
      items: (rows ?? []) as Array<{ id: string; body_text: string; created_at: string }>,
    };
  });

export const addPromoIdeaComment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ ideaId: z.string().uuid(), bodyText: z.string().trim().min(2).max(500) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "ideas.comments.add");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin berkomentar." };
    const { sb } = await getPromoDb();
    const { error } = await sb.from("promo_idea_comments").insert({
      idea_id: data.ideaId,
      author_id: auth.ctx.userId,
      body_text: data.bodyText,
    });
    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan." };
    }
    if (error) return { ok: false as const, error: "Gagal menambahkan komentar." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 4. Naskah & Caption (Scene, Multi-Kanal, Lock DB Pasca-Approval)           */
/* -------------------------------------------------------------------------- */

export type PromoScene = {
  label: string;
  durationSec: number;
  voiceOver: string;
  onScreenText: string;
  assetNote?: string;
};

export type PromoScriptDTO = {
  id: string;
  idea_id: string | null;
  title: string;
  scenes_json: PromoScene[];
  captions_json: Record<string, string>;
  hashtags: string[];
  estimated_duration_sec: number;
  status: PromoScriptStatus;
  version: number;
  locked_at: string | null;
  author_id: string;
  created_at: string;
  updated_at: string;
};

export const listPromoScripts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "scripts.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [scriptsQ, ideasQ, productsQ] = await Promise.all([
      sb
        .from("promo_scripts")
        .select(
          "id, idea_id, title, scenes_json, captions_json, hashtags, estimated_duration_sec, status, version, locked_at, author_id, created_at, updated_at",
        )
        .order("updated_at", { ascending: false })
        .limit(80),
      sb.from("promo_ideas").select("id, title, hook, pillar, product_id").order("created_at", { ascending: false }).limit(50),
      sb
        .from("digital_products")
        .select("id, name, price, discount_price")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(40),
    ]);

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(scriptsQ.error),
      items: (scriptsQ.data ?? []) as PromoScriptDTO[],
      ideas: (ideasQ.data ?? []) as Array<{
        id: string;
        title: string;
        hook: string;
        pillar: string;
        product_id: string | null;
      }>,
      products: (productsQ.data ?? []) as Array<{
        id: string;
        name: string;
        price: number;
        discount_price: number | null;
      }>,
    };
  });

const saveScriptSchema = z
  .object({
    id: z.string().uuid().optional(),
    idea_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3).max(160),
    scenes_json: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(40),
          durationSec: z.number().int().min(1).max(60),
          voiceOver: z.string().trim().max(500),
          onScreenText: z.string().trim().max(200),
          assetNote: z.string().trim().max(180).optional(),
        }),
      )
      .min(1)
      .max(12),
    captions_json: z.record(z.string(), z.string().max(2200)),
    hashtags: z.array(z.string().trim().min(2).max(40)).max(10).default([]),
    status: z.enum(["draft", "review", "archived"]).default("draft"),
  })
  .strict();

export const savePromoScript = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveScriptSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "scripts.save");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menyimpan naskah." };

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");

    const { data: kit } = await sb
      .from("promo_brand_kit")
      .select("forbidden_terms")
      .eq("slug", "ebrystore")
      .maybeSingle();
    const forbidden = (kit?.forbidden_terms ?? PROMO_BRAND_KIT_DEFAULTS.forbidden_terms) as string[];

    const fullText = [
      data.title,
      ...data.scenes_json.map((s) => `${s.voiceOver} ${s.onScreenText}`),
      ...Object.values(data.captions_json),
    ].join("\n");
    const claimHits = detectProhibitedPromoClaims(fullText, forbidden);
    if (claimHits.length > 0) {
      return {
        ok: false as const,
        error: `Ditolak pemeriksa klaim: ditemukan ${claimHits.join(", ")}.`,
      };
    }

    const totalSec = Math.max(
      3,
      Math.min(180, data.scenes_json.reduce((acc, s) => acc + s.durationSec, 0)),
    );

    if (data.id) {
      const { data: existing } = await sb
        .from("promo_scripts")
        .select("id, status, version")
        .eq("id", data.id)
        .maybeSingle();
      if (!existing) return { ok: false as const, error: "Naskah tidak ditemukan." };
      if (existing.status === "approved" && data.status !== "archived") {
        return {
          ok: false as const,
          error: "Naskah sudah disetujui dan terkunci. Buat salinan baru bila ingin merevisi.",
        };
      }
      const { data: updated, error } = await sb
        .from("promo_scripts")
        .update({
          title: data.title,
          idea_id: data.idea_id ?? null,
          scenes_json: data.scenes_json,
          captions_json: data.captions_json,
          hashtags: data.hashtags,
          estimated_duration_sec: totalSec,
          status: data.status,
          version: Number(existing.version ?? 1) + 1,
        })
        .eq("id", data.id)
        .select("id, version")
        .single();

      if (error) {
        return {
          ok: false as const,
          error: /PROMO_SCRIPT_LOCKED_AFTER_APPROVAL/.test(error.message ?? "")
            ? "Naskah terkunci di database karena sudah disetujui."
            : "Gagal memperbarui naskah.",
        };
      }

      await writeAudit(auth.ctx, {
        action: "promo.script.updated",
        entityType: "promo_scripts",
        entityId: updated.id,
        after: { status: data.status, version: updated.version },
      });
      return { ok: true as const, id: updated.id, version: updated.version };
    }

    const { data: inserted, error } = await sb
      .from("promo_scripts")
      .insert({
        idea_id: data.idea_id ?? null,
        title: data.title,
        scenes_json: data.scenes_json,
        captions_json: data.captions_json,
        hashtags: data.hashtags,
        estimated_duration_sec: totalSec,
        status: data.status,
        version: 1,
        author_id: auth.ctx.userId,
      })
      .select("id, version")
      .single();

    if (error) return { ok: false as const, error: "Gagal menyimpan naskah baru." };

    await writeAudit(auth.ctx, {
      action: "promo.script.created",
      entityType: "promo_scripts",
      entityId: inserted.id,
      after: { title: data.title, status: data.status },
    });
    return { ok: true as const, id: inserted.id, version: inserted.version };
  });

/* -------------------------------------------------------------------------- */
/* 5. Template Animasi & Antrean Render                                       */
/* -------------------------------------------------------------------------- */

export type PromoTemplateDTO = {
  id: string;
  slug: string;
  name: string;
  category: string;
  aspect_ratio: string;
  default_duration_sec: number;
  version: number;
  active: boolean;
};

export type PromoRenderProps = {
  title?: string;
  templateSlug?: string;
  aspectRatio?: string;
  durationSec?: number;
  headline?: string;
  subline?: string;
  points?: string[];
  priceLabel?: string;
  ctaLabel?: string;
  priority?: string;
};

export type PromoRenderDTO = {
  id: string;
  template_id: string | null;
  script_id: string | null;
  props_json: PromoRenderProps;
  status: PromoRenderStatus;
  output_asset_id: string | null;
  error_code: string | null;
  duration_ms: number | null;
  cost_usd: number;
  created_at: string;
  finished_at: string | null;
};

export const listPromoTemplatesAndContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "templates.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();

    const [tplQ, kitQ, prodQ, scriptQ] = await Promise.all([
      sb
        .from("promo_templates")
        .select("id, slug, name, category, aspect_ratio, default_duration_sec, version, active")
        .eq("active", true)
        .order("created_at", { ascending: true }),
      sb.from("promo_brand_kit").select("brand_name, primary_hex, accent_hex").eq("slug", "ebrystore").maybeSingle(),
      sb
        .from("digital_products")
        .select("id, name, price, discount_price, sold_count")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(25),
      sb.from("promo_scripts").select("id, title, status").order("updated_at", { ascending: false }).limit(25),
    ]);

    const dbTemplates = (tplQ.data ?? []) as PromoTemplateDTO[];
    const mergedTemplates: PromoTemplateDTO[] =
      dbTemplates.length >= PROMO_TEMPLATE_CATALOG_FALLBACK.length
        ? dbTemplates
        : PROMO_TEMPLATE_CATALOG_FALLBACK.map((f) => {
            const found = dbTemplates.find((t) => t.slug === f.slug);
            return (
              found ?? {
                id: f.slug,
                slug: f.slug,
                name: f.name,
                category: f.category,
                aspect_ratio: f.aspect_ratio,
                default_duration_sec: f.default_duration_sec,
                version: 1,
                active: true,
              }
            );
          });

    return {
      forbidden: false as const,
      templates: mergedTemplates,
      brandKit: {
        brand_name: kitQ.data?.brand_name ?? PROMO_BRAND_KIT_DEFAULTS.brand_name,
        primary_hex: kitQ.data?.primary_hex ?? PROMO_BRAND_KIT_DEFAULTS.primary_hex,
        accent_hex: kitQ.data?.accent_hex ?? PROMO_BRAND_KIT_DEFAULTS.accent_hex,
      },
      products: (prodQ.data ?? []) as Array<{
        id: string;
        name: string;
        price: number;
        discount_price: number | null;
        sold_count: number;
      }>,
      scripts: (scriptQ.data ?? []) as Array<{ id: string; title: string; status: string }>,
    };
  });

export const enqueuePromoRender = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        templateSlug: z.string().trim().min(3).max(80),
        scriptId: z.string().uuid().nullable().optional(),
        title: z.string().trim().min(3).max(140),
        aspectRatio: z.enum(["9:16", "4:5", "1:1", "16:9"]).default("9:16"),
        durationSec: z.number().int().min(5).max(180).default(18),
        headline: z.string().trim().min(2).max(180),
        subline: z.string().trim().max(240).optional(),
        points: z.array(z.string().trim().min(1).max(160)).max(6).default([]),
        priceLabel: z.string().trim().max(60).optional(),
        ctaLabel: z.string().trim().min(2).max(160),
        priority: z.enum(["normal", "high"]).default("normal"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "render.enqueue");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin mengantrekan render." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const rl = await enforceRateLimit(auth.ctx.userId, "promo.video.render");
    if (rl) return rl;

    // Allowlist template terkompilasi (zero arbitrary template evaluation)
    const allowedSlugs = new Set<string>(PROMO_TEMPLATE_CATALOG_FALLBACK.map((t) => t.slug));
    if (!allowedSlugs.has(data.templateSlug)) {
      return { ok: false as const, error: "Template animasi tidak terdaftar dalam allowlist." };
    }

    const { sb } = await getPromoDb();
    const { writeAudit } = await import("./authz.server");
    const { data: tplRow } = await sb
      .from("promo_templates")
      .select("id")
      .eq("slug", data.templateSlug)
      .maybeSingle();

    const { data: inserted, error } = await sb
      .from("promo_renders")
      .insert({
        template_id: tplRow?.id ?? null,
        script_id: data.scriptId ?? null,
        status: "queued",
        cost_usd: 0,
        requested_by: auth.ctx.userId,
        props_json: {
          templateSlug: data.templateSlug,
          title: data.title,
          aspectRatio: data.aspectRatio,
          durationSec: data.durationSec,
          headline: data.headline,
          subline: data.subline ?? "",
          points: data.points,
          priceLabel: data.priceLabel ?? "",
          ctaLabel: data.ctaLabel,
          priority: data.priority,
        },
      })
      .select("id")
      .single();

    if (error) return { ok: false as const, error: "Gagal menambahkan job ke antrean render." };

    await writeAudit(auth.ctx, {
      action: "promo.render.queued",
      entityType: "promo_renders",
      entityId: inserted.id,
      after: { templateSlug: data.templateSlug, aspectRatio: data.aspectRatio },
    });
    return { ok: true as const, id: inserted.id };
  });

export const listPromoRenders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "render.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_renders")
      .select("id, template_id, script_id, props_json, status, output_asset_id, error_code, duration_ms, cost_usd, created_at, finished_at")
      .order("created_at", { ascending: false })
      .limit(80);
    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(error),
      items: (data ?? []) as PromoRenderDTO[],
    };
  });

export const updatePromoRenderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ id: z.string().uuid(), action: z.enum(["retry", "cancel"]) }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "render.action");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin mengelola antrean render." };
    const { sb } = await getPromoDb();
    const nextStatus = data.action === "retry" ? "queued" : "cancelled";
    const { error } = await sb
      .from("promo_renders")
      .update({ status: nextStatus, error_code: null })
      .eq("id", data.id);
    if (error) return { ok: false as const, error: "Gagal memperbarui status render." };
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 6. Editor Video (Proyek Persisten + Optimistic Version Lock)               */
/* -------------------------------------------------------------------------- */

export type PromoEditorProjectDTO = {
  id: string;
  title: string;
  script_id: string | null;
  source_asset_id: string | null;
  aspect_ratio: "9:16" | "1:1" | "4:5" | "16:9";
  trim_start_sec: number;
  trim_end_sec: number;
  playback_speed: number;
  transition_kind: "cut" | "fade" | "slide";
  brightness: number;
  contrast: number;
  bg_blur_horizontal: boolean;
  normalize_lufs: boolean;
  auto_duck_music: boolean;
  watermark_enabled: boolean;
  intro_outro_enabled: boolean;
  is_ai_generated: boolean;
  subtitles_json: Array<{ startSec: number; endSec: number; text: string }>;
  layers_json: Array<{ id: string; kind: string; content: string; position: string }>;
  version: number;
  updated_at: string;
};

export const listEditorProjects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "editor.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const [projQ, assetsQ, scriptsQ] = await Promise.all([
      sb
        .from("promo_editor_projects")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(40),
      sb
        .from("promo_assets")
        .select("id, title, asset_kind, duration_sec, size_bytes, is_ai_generated")
        .eq("asset_kind", "video")
        .order("created_at", { ascending: false })
        .limit(40),
      sb.from("promo_scripts").select("id, title").order("updated_at", { ascending: false }).limit(30),
    ]);

    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(projQ.error),
      items: (projQ.data ?? []) as PromoEditorProjectDTO[],
      videoAssets: (assetsQ.data ?? []) as Array<{
        id: string;
        title: string;
        duration_sec: number | null;
        size_bytes: number;
        is_ai_generated: boolean;
      }>,
      scripts: (scriptsQ.data ?? []) as Array<{ id: string; title: string }>,
    };
  });

const saveEditorProjectSchema = z
  .object({
    id: z.string().uuid().optional(),
    expectedVersion: z.number().int().min(1).optional(),
    title: z.string().trim().min(3).max(140),
    script_id: z.string().uuid().nullable().optional(),
    source_asset_id: z.string().uuid().nullable().optional(),
    aspect_ratio: z.enum(["9:16", "1:1", "4:5", "16:9"]).default("9:16"),
    trim_start_sec: z.number().min(0).max(175).default(0),
    trim_end_sec: z.number().min(1).max(180).default(20),
    playback_speed: z.number().min(0.5).max(2).default(1),
    transition_kind: z.enum(["cut", "fade", "slide"]).default("cut"),
    brightness: z.number().int().min(50).max(150).default(100),
    contrast: z.number().int().min(50).max(150).default(100),
    bg_blur_horizontal: z.boolean().default(false),
    normalize_lufs: z.boolean().default(true),
    auto_duck_music: z.boolean().default(true),
    watermark_enabled: z.boolean().default(true),
    intro_outro_enabled: z.boolean().default(false),
    is_ai_generated: z.boolean().default(false),
    subtitles_json: z
      .array(
        z.object({
          startSec: z.number().min(0).max(180),
          endSec: z.number().min(0.2).max(180),
          text: z.string().trim().min(1).max(140),
        }),
      )
      .max(60)
      .default([]),
    layers_json: z
      .array(
        z.object({
          id: z.string().max(40),
          kind: z.enum(["text", "logo", "sticker", "cta"]),
          content: z.string().trim().max(160),
          position: z.enum(["top", "center", "bottom"]),
        }),
      )
      .max(15)
      .default([]),
  })
  .strict();

export const saveEditorProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveEditorProjectSchema.parse(input))
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "editor.save");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menyimpan proyek editor." };
    if (data.trim_end_sec <= data.trim_start_sec) {
      return { ok: false as const, error: "Waktu akhir trim harus lebih besar dari waktu mulai." };
    }

    const { sb } = await getPromoDb();
    let forcedAi = data.is_ai_generated;
    if (data.source_asset_id) {
      const { data: asset } = await sb
        .from("promo_assets")
        .select("is_ai_generated")
        .eq("id", data.source_asset_id)
        .maybeSingle();
      if (asset?.is_ai_generated) forcedAi = true;
    }

    const payload = {
      title: data.title,
      script_id: data.script_id ?? null,
      source_asset_id: data.source_asset_id ?? null,
      aspect_ratio: data.aspect_ratio,
      trim_start_sec: data.trim_start_sec,
      trim_end_sec: data.trim_end_sec,
      playback_speed: data.playback_speed,
      transition_kind: data.transition_kind,
      brightness: data.brightness,
      contrast: data.contrast,
      bg_blur_horizontal: data.bg_blur_horizontal,
      normalize_lufs: data.normalize_lufs,
      auto_duck_music: data.auto_duck_music,
      watermark_enabled: data.watermark_enabled,
      intro_outro_enabled: data.intro_outro_enabled,
      is_ai_generated: forcedAi,
      subtitles_json: data.subtitles_json,
      layers_json: data.layers_json,
    };

    if (data.id) {
      const { data: curr, error: selErr } = await sb
        .from("promo_editor_projects")
        .select("id, version")
        .eq("id", data.id)
        .maybeSingle();
      if (isMissingRelation(selErr)) {
        return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
      }
      if (!curr) return { ok: false as const, error: "Proyek tidak ditemukan." };
      if (data.expectedVersion && curr.version !== data.expectedVersion) {
        return {
          ok: false as const,
          error: "Proyek telah diubah pengguna lain. Muat ulang agar perubahan tidak saling menimpa.",
        };
      }
      const { data: updated, error } = await sb
        .from("promo_editor_projects")
        .update({ ...payload, version: Number(curr.version) + 1, locked_by: auth.ctx.userId })
        .eq("id", data.id)
        .select("id, version")
        .single();
      if (error) return { ok: false as const, error: "Gagal menyimpan perubahan proyek." };
      return { ok: true as const, id: updated.id, version: updated.version };
    }

    const { data: inserted, error } = await sb
      .from("promo_editor_projects")
      .insert({ ...payload, version: 1, locked_by: auth.ctx.userId, created_by: auth.ctx.userId })
      .select("id, version")
      .single();
    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Gagal membuat proyek editor." };
    return { ok: true as const, id: inserted.id, version: inserted.version };
  });

/* -------------------------------------------------------------------------- */
/* 7. Audio & Musik Komersial + Pelacak TikTok CML                            */
/* -------------------------------------------------------------------------- */

export type PromoAudioMetaDTO = {
  id: string;
  asset_id: string | null;
  title: string;
  source_kind: "upload" | "cml" | "sfx" | "tts" | "ai_music";
  tiktok_cml_id: string | null;
  license_tier: "business_safe" | "personal_only" | "unknown";
  license_proof: string;
  mood: string | null;
  bpm: number | null;
  duration_sec: number | null;
  lufs_normalized: boolean;
  mute_if_unlicensed: boolean;
  is_favorite: boolean;
  is_ai_generated: boolean;
  created_at: string;
};

export const listPromoAudioLibrary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "audio.list");
    if (!auth.ok) return { forbidden: true as const };
    const { sb } = await getPromoDb();
    const { data, error } = await sb
      .from("promo_audio_meta")
      .select("*")
      .order("is_favorite", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);
    return {
      forbidden: false as const,
      schemaReady: !isMissingRelation(error),
      items: (data ?? []) as PromoAudioMetaDTO[],
    };
  });

export const createPromoAudioMeta = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(2).max(120),
        source_kind: z.enum(["upload", "cml", "sfx", "tts", "ai_music"]).default("cml"),
        tiktok_cml_id: z.string().trim().max(80).optional(),
        license_tier: z.enum(["business_safe", "personal_only", "unknown"]).default("business_safe"),
        license_proof: z.string().trim().min(3).max(200),
        mood: z.string().trim().max(60).optional(),
        bpm: z.number().int().min(40).max(240).nullable().optional(),
        duration_sec: z.number().int().min(1).max(600).nullable().optional(),
        lufs_normalized: z.boolean().default(true),
        is_ai_generated: z.boolean().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "audio.create");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin menambah audio." };
    const { sb } = await getPromoDb();
    const { data: inserted, error } = await sb
      .from("promo_audio_meta")
      .insert({
        ...data,
        tiktok_cml_id: data.tiktok_cml_id || null,
        mood: data.mood || null,
        bpm: data.bpm ?? null,
        duration_sec: data.duration_sec ?? null,
        created_by: auth.ctx.userId,
      })
      .select("id")
      .single();
    if (isMissingRelation(error)) {
      return { ok: false as const, error: "Migrasi P2/P3 belum dijalankan di database." };
    }
    if (error) return { ok: false as const, error: "Gagal menyimpan metadata audio." };
    return { ok: true as const, id: inserted.id };
  });

export const togglePromoAudioFavorite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ id: z.string().uuid(), isFavorite: z.boolean() }).strict().parse(input),
  )
  .handler(async ({ data, context }) => {
    const auth = await requirePromoPermission(context, "promo.create", "audio.fav");
    if (!auth.ok) return { ok: false as const, error: "Tidak memiliki izin." };
    const { sb } = await getPromoDb();
    const { error } = await sb
      .from("promo_audio_meta")
      .update({ is_favorite: data.isFavorite })
      .eq("id", data.id);
    if (error) return { ok: false as const, error: "Gagal memperbarui favorit audio." };
    return { ok: true as const };
  });

export const exportAudioLicenseAuditCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPermission(context, "promo.view", "audio.export_csv");
    if (!auth.ok) return { ok: false as const, csv: "" };
    const { sb } = await getPromoDb();
    const { escapeCsvCell } = await import("./promo-security.server");
    const { data } = await sb
      .from("promo_audio_meta")
      .select("title, source_kind, tiktok_cml_id, license_tier, license_proof, mood, bpm, is_ai_generated, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    const header = ["Judul", "Sumber", "TikTok CML ID", "Status Lisensi", "Bukti Lisensi", "Mood", "BPM", "AI", "Tanggal"];
    const lines = [header.join(",")];
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      lines.push(
        [
          r.title,
          r.source_kind,
          r.tiktok_cml_id ?? "",
          r.license_tier,
          r.license_proof,
          r.mood ?? "",
          r.bpm ?? "",
          r.is_ai_generated ? "Ya" : "Tidak",
          r.created_at ?? "",
        ]
          .map((v) => escapeCsvCell(v as string | number | null))
          .join(","),
      );
    }
    return { ok: true as const, csv: lines.join("\n") };
  });
