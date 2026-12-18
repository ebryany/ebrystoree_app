/**
 * Server Functions untuk Studio Founder OS (Composio OAuth Hub, Marketing 5-Skill Pipeline,
 * dan Automated Investor/Client Outreach Pipeline).
 *
 * Seluruh endpoint menerapkan:
 * - requireSupabaseAuth + assertPermission(ctx, "promo.*", { endpoint: "serverFn:see:promo.*", routeTemplate: "/see/studio/*" })
 * - Validasi input Zod `.strict()`
 * - Rate limit fail-closed pada operasi AI, OAuth, publish, dan outreach email
 * - Audit log `write_audit_log` pada seluruh mutasi
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  ALLOWED_COMPOSIO_TOOLKIT_SLUGS,
  parseOutreachCsvLeads,
} from "./studio-composio.shared";

type Ctx = { supabase: any; userId: string };
type PromoPerm =
  | "promo.view"
  | "promo.create"
  | "promo.approve"
  | "promo.publish"
  | "promo.accounts.manage";

async function requirePromoPerm(
  context: unknown,
  permission: PromoPerm,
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

function isMissingFounderOsTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    /promo_(?:founder_skills|pipeline_runs|outreach_)/i.test(err.message ?? "")
  );
}

const HTTPS_URL_OPTIONAL = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => {
      if (!v) return true;
      try {
        const u = new URL(v);
        return u.protocol === "https:" && !u.username && !u.password;
      } catch {
        return false;
      }
    },
    { message: "URL harus berprotokol HTTPS yang valid tanpa kredensial." },
  )
  .optional()
  .nullable();

async function writeFounderAudit(
  userId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  detail: Record<string, unknown>,
) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any).rpc("write_audit_log", {
      p_actor_id: userId,
      p_action: action,
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_detail: detail,
    });
  } catch {
    // Jangan gagalkan respons bila log audit opsional error
  }
}

/* -------------------------------------------------------------------------- */
/* 1. Overview Studio Founder OS (Composio + Skills + Runs + Outreach CRM)    */
/* -------------------------------------------------------------------------- */

export const getFounderOsOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const auth = await requirePromoPerm(context, "promo.view", "founder_os_overview");
    if (!auth.ok) return { forbidden: true as const };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      listComposioAuthConfigs,
      listComposioConnectedAccounts,
      loadComposioStudioConfig,
    } = await import("./studio-composio.server");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const now = new Date();
    const startOfDayIso = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    ).toISOString();

    const [
      composioCfg,
      composioAccounts,
      composioAuthConfigs,
      skillsQ,
      runsQ,
      campaignsQ,
      leadsQ,
      suppressionsQ,
      sentTodayQ,
      productsQ,
    ] = await Promise.all([
      loadComposioStudioConfig(),
      listComposioConnectedAccounts(),
      listComposioAuthConfigs(),
      sb.from("promo_founder_skills").select("*").order("pipeline_kind").order("step_order"),
      sb.from("promo_pipeline_runs").select("*").order("created_at", { ascending: false }).limit(20),
      sb.from("promo_outreach_campaigns").select("*").order("created_at", { ascending: true }),
      sb.from("promo_outreach_leads").select("*").order("created_at", { ascending: false }).limit(100),
      sb.from("promo_outreach_suppressions").select("*").order("created_at", { ascending: false }).limit(100),
      sb
        .from("promo_outreach_events")
        .select("id", { count: "exact", head: true })
        .in("event_type", ["email_sent", "followup_1_sent", "followup_2_sent"])
        .gte("created_at", startOfDayIso),
      sb
        .from("digital_products")
        .select("id, name, price, sold_count")
        .eq("is_active", true)
        .is("deleted_at", null)
        .order("sold_count", { ascending: false })
        .limit(12),
    ]);

    const schemaMissing =
      isMissingFounderOsTable(skillsQ.error) ||
      isMissingFounderOsTable(runsQ.error) ||
      isMissingFounderOsTable(campaignsQ.error);

    return {
      forbidden: false as const,
      schemaReady: !schemaMissing,
      composio: {
        configured: composioCfg.configured,
        source: composioCfg.source,
        keyMode: composioCfg.keyMode,
        keyMasked: composioCfg.keyMasked,
        entityId: composioCfg.entityId,
        authConfigIds: composioCfg.authConfigIds,
        accounts: composioAccounts.accounts,
        authConfigs: composioAuthConfigs.configs,
        apiError: composioAccounts.error ?? (composioCfg.configured ? composioAuthConfigs.error : undefined),
      },
      skills: (skillsQ.data ?? []) as Array<Record<string, any>>,
      pipelineRuns: (runsQ.data ?? []) as Array<Record<string, any>>,
      campaigns: (campaignsQ.data ?? []) as Array<Record<string, any>>,
      leads: (leadsQ.data ?? []) as Array<Record<string, any>>,
      suppressions: (suppressionsQ.data ?? []) as Array<Record<string, any>>,
      sentTodayCount: sentTodayQ.count ?? 0,
      products: (productsQ.data ?? []) as Array<{ id: string; name: string; price: number; sold_count: number }>,
    };
  });

/* -------------------------------------------------------------------------- */
/* 2. Composio Vault & 1-Click Hosted Connect Links                           */
/* -------------------------------------------------------------------------- */

const saveComposioSchema = z
  .object({
    apiKey: z.string().trim().max(300).optional().nullable(),
    clearApiKey: z.boolean().optional(),
    entityId: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{3,80}$/, "Entity ID hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung.")
      .optional(),
    authConfigIds: z.record(z.string(), z.string().max(120)).optional(),
  })
  .strict();

export const saveFounderComposioConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => saveComposioSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.accounts.manage", "composio_config_save");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.accounts.manage diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.oauth.connect");
    if (limited) return { ok: false as const, error: limited.error };

    const { saveComposioStudioConfig } = await import("./studio-composio.server");
    const saved = await saveComposioStudioConfig(data);
    if (!saved.ok) return saved;

    await writeFounderAudit(auth.ctx.userId, "promo.composio.config_saved", "system_settings", null, {
      entityId: data.entityId ?? null,
      keyUpdated: Boolean(data.apiKey?.trim()),
      keyCleared: Boolean(data.clearApiKey),
    });

    return { ok: true as const, keyMasked: saved.keyMasked, configured: saved.configured };
  });

const connectLinkSchema = z
  .object({
    toolkitSlug: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => ALLOWED_COMPOSIO_TOOLKIT_SLUGS.has(v), "Toolkit tidak didukung."),
    authConfigId: z.string().trim().max(120).optional().nullable(),
    callbackUrl: HTTPS_URL_OPTIONAL,
  })
  .strict();

export const createFounderComposioConnectLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => connectLinkSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.accounts.manage", "composio_connect_link");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.accounts.manage diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.oauth.connect");
    if (limited) return { ok: false as const, error: limited.error };

    const { createComposioConnectLink } = await import("./studio-composio.server");
    const res = await createComposioConnectLink(data);
    if (!res.ok) return res;

    await writeFounderAudit(auth.ctx.userId, "promo.composio.connect_link", "composio", null, {
      toolkitSlug: data.toolkitSlug,
    });

    return res;
  });

/* -------------------------------------------------------------------------- */
/* 3. Skills Pipeline Builder (10 Modular Skills)                             */
/* -------------------------------------------------------------------------- */

const updateSkillSchema = z
  .object({
    skillId: z.string().uuid(),
    is_enabled: z.boolean(),
    system_instruction: z.string().trim().min(10).max(2000),
  })
  .strict();

export const updateFounderSkill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => updateSkillSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.accounts.manage", "founder_skill_update");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.accounts.manage diperlukan." };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { error } = await sb
      .from("promo_founder_skills")
      .update({
        is_enabled: data.is_enabled,
        system_instruction: data.system_instruction,
        updated_by: auth.ctx.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.skillId);

    if (error) return { ok: false as const, error: "Gagal menyimpan perubahan skill." };
    await writeFounderAudit(auth.ctx.userId, "promo.founder_skill.updated", "promo_founder_skills", data.skillId, {
      is_enabled: data.is_enabled,
    });
    return { ok: true as const };
  });

/* -------------------------------------------------------------------------- */
/* 4. Marketing 5-Skill Pipeline Runner & Publisher                           */
/* -------------------------------------------------------------------------- */

const runMarketingPipelineSchema = z
  .object({
    playbook: z.enum([
      "build_in_public",
      "product_launch",
      "catalog_spotlight",
      "social_proof_zero_pii",
      "weekly_founder_digest",
    ]),
    brief: z.string().trim().min(8, "Isi brief minimal 8 karakter.").max(1200),
    productId: z.string().uuid().optional().nullable(),
    targetChannels: z
      .array(z.enum(["teras", "whatsapp_founder", "instagram", "linkedin", "twitter", "google_drive"]))
      .min(1)
      .max(6),
    visualMode: z.enum(["precision", "hybrid", "text_only"]).default("precision"),
    visualFormat: z.enum(["story_9_16", "feed_4_5"]).default("story_9_16"),
  })
  .strict();

export const runMarketingSkillsPipeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => runMarketingPipelineSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.create", "marketing_pipeline_run");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.create diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.ai.generate");
    if (limited) return { ok: false as const, error: limited.error };

    const { executeMarketingSkillsPipeline } = await import("./studio-founder-pipelines.server");
    const res = await executeMarketingSkillsPipeline({
      userId: auth.ctx.userId,
      playbook: data.playbook,
      brief: data.brief,
      productId: data.productId,
      targetChannels: data.targetChannels,
      visualMode: data.visualMode,
      visualFormat: data.visualFormat,
    });

    if (res.ok) {
      await writeFounderAudit(auth.ctx.userId, "promo.pipeline.generated", "promo_pipeline_runs", res.runId, {
        playbook: data.playbook,
        channels: data.targetChannels,
      });
    }
    return res;
  });

const approvePublishRunSchema = z
  .object({
    runId: z.string().uuid(),
    publishNow: z.boolean().default(true),
    founderWaPhone: z.string().trim().max(24).optional().nullable(),
  })
  .strict();

export const approveAndPublishMarketingRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => approvePublishRunSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.publish", "marketing_pipeline_publish");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.publish diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.publish");
    if (limited) return { ok: false as const, error: limited.error };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { error: appErr } = await sb
      .from("promo_pipeline_runs")
      .update({
        status: "approved",
        approved_by: auth.ctx.userId,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.runId);
    if (appErr) return { ok: false as const, error: "Gagal menyetujui pipeline run." };

    if (!data.publishNow) {
      await writeFounderAudit(auth.ctx.userId, "promo.pipeline.approved", "promo_pipeline_runs", data.runId, {});
      return { ok: true as const, status: "approved" as const, results: {} };
    }

    const { publishMarketingPipelineRun } = await import("./studio-founder-pipelines.server");
    const pubRes = await publishMarketingPipelineRun({
      runId: data.runId,
      userId: auth.ctx.userId,
      founderWaPhone: data.founderWaPhone,
    });

    if (pubRes.ok) {
      await writeFounderAudit(auth.ctx.userId, "promo.pipeline.published", "promo_pipeline_runs", data.runId, {
        status: pubRes.status,
      });
    }
    return pubRes;
  });

/* -------------------------------------------------------------------------- */
/* 5. Investor & Enterprise Client Outreach Pipeline                          */
/* -------------------------------------------------------------------------- */

const saveCampaignSchema = z
  .object({
    campaignId: z.string().uuid(),
    name: z.string().trim().min(3).max(140),
    target_segment: z.enum(["investor", "client", "partner"]),
    status: z.enum(["draft", "active", "paused", "completed"]),
    sender_name: z.string().trim().min(2).max(100),
    sender_role: z.string().trim().min(2).max(100),
    founder_pitch_kb: z.string().trim().min(30).max(5000),
    pitch_deck_url: HTTPS_URL_OPTIONAL,
    calendar_booking_url: HTTPS_URL_OPTIONAL,
    founder_wa_phone: z.string().trim().max(24).optional().nullable(),
    delivery_channel: z.enum(["composio_gmail", "composio_gmail_draft"]),
    daily_send_limit: z.number().int().min(1).max(30),
    min_gap_minutes: z.number().int().min(2).max(30),
    max_gap_minutes: z.number().int().min(3).max(60),
    active_hour_start_wib: z.number().int().min(6).max(20),
    active_hour_end_wib: z.number().int().min(8).max(22),
    followup_1_delay_days: z.number().int().min(1).max(14),
    followup_2_delay_days: z.number().int().min(2).max(21),
    require_approval: z.boolean(),
    kill_switch: z.boolean(),
  })
  .strict();

export const saveOutreachCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => saveCampaignSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.accounts.manage", "outreach_campaign_save");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.accounts.manage diperlukan." };
    if (data.max_gap_minutes < data.min_gap_minutes) {
      return { ok: false as const, error: "Jeda maksimal harus >= jeda minimal." };
    }
    if (data.active_hour_end_wib <= data.active_hour_start_wib) {
      return { ok: false as const, error: "Jam selesai WIB harus lebih besar dari jam mulai." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const { campaignId, ...fields } = data;

    const { error } = await sb
      .from("promo_outreach_campaigns")
      .update({
        ...fields,
        pitch_deck_url: fields.pitch_deck_url || null,
        calendar_booking_url: fields.calendar_booking_url || null,
        founder_wa_phone: fields.founder_wa_phone || null,
        updated_by: auth.ctx.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", campaignId);

    if (error) return { ok: false as const, error: "Gagal menyimpan pengaturan kampanye outreach." };

    await writeFounderAudit(auth.ctx.userId, "promo.outreach.campaign_saved", "promo_outreach_campaigns", campaignId, {
      status: data.status,
      daily_send_limit: data.daily_send_limit,
      kill_switch: data.kill_switch,
    });
    return { ok: true as const };
  });

const addLeadsSchema = z
  .object({
    campaignId: z.string().uuid(),
    mode: z.enum(["single", "csv", "google_sheets"]),
    single: z
      .object({
        email: z.string().trim().email().max(180),
        full_name: z.string().trim().min(2).max(120),
        company: z.string().trim().max(140).default(""),
        role_title: z.string().trim().max(120).default(""),
        lead_type: z.enum(["investor", "client", "partner"]).default("investor"),
        focus_thesis: z.string().trim().max(400).default(""),
        website_url: HTTPS_URL_OPTIONAL,
      })
      .strict()
      .optional(),
    csvText: z.string().max(40_000).optional(),
    spreadsheetId: z.string().trim().max(160).optional(),
    sheetRange: z.string().trim().max(80).optional(),
  })
  .strict();

export const addOutreachLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => addLeadsSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.create", "outreach_leads_add");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.create diperlukan." };

    let parsedLeads: Array<{
      email: string;
      full_name: string;
      company: string;
      role_title: string;
      lead_type: "investor" | "client" | "partner";
      focus_thesis: string;
      website_url: string | null;
      source: "manual" | "csv" | "google_sheets";
    }> = [];

    if (data.mode === "single") {
      if (!data.single) return { ok: false as const, error: "Data lead wajib diisi." };
      parsedLeads = [
        {
          email: data.single.email.toLowerCase(),
          full_name: data.single.full_name,
          company: data.single.company,
          role_title: data.single.role_title,
          lead_type: data.single.lead_type,
          focus_thesis: data.single.focus_thesis,
          website_url: data.single.website_url || null,
          source: "manual",
        },
      ];
    } else if (data.mode === "csv") {
      const parsed = parseOutreachCsvLeads(data.csvText ?? "");
      if (parsed.leads.length === 0) {
        return { ok: false as const, error: "Tidak ada baris email valid pada CSV yang dimasukkan." };
      }
      parsedLeads = parsed.leads.map((l) => ({ ...l, source: "csv" as const }));
    } else if (data.mode === "google_sheets") {
      if (!data.spreadsheetId?.trim()) {
        return { ok: false as const, error: "Spreadsheet ID Google Sheets wajib diisi." };
      }
      const { readGoogleSheetViaComposio } = await import("./studio-composio.server");
      const sheetRes = await readGoogleSheetViaComposio({
        spreadsheetId: data.spreadsheetId,
        range: data.sheetRange?.trim() || "Sheet1!A1:G200",
      });
      if (!sheetRes.ok) return { ok: false as const, error: sheetRes.error };
      const csvLike = sheetRes.rows
        .map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
        .join("\n");
      const parsed = parseOutreachCsvLeads(csvLike);
      if (parsed.leads.length === 0) {
        return { ok: false as const, error: "Tidak ada alamat email valid pada range Google Sheets tersebut." };
      }
      parsedLeads = parsed.leads.map((l) => ({ ...l, source: "google_sheets" as const }));
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: supRows } = await sb.from("promo_outreach_suppressions").select("email");
    const suppressedSet = new Set<string>(
      ((supRows ?? []) as Array<{ email: string }>).map((r) => r.email.toLowerCase()),
    );

    const rows = parsedLeads.map((l) => ({
      campaign_id: data.campaignId,
      email: l.email,
      full_name: l.full_name,
      company: l.company,
      role_title: l.role_title,
      lead_type: l.lead_type,
      focus_thesis: l.focus_thesis,
      website_url: l.website_url,
      source: l.source,
      status: suppressedSet.has(l.email) ? "suppressed" : "new",
      last_error: suppressedSet.has(l.email) ? "Diblokir otomatis oleh Suppression List global." : null,
      created_by: auth.ctx.userId,
    }));

    const { data: upserted, error } = await sb
      .from("promo_outreach_leads")
      .upsert(rows, { onConflict: "campaign_id,email", ignoreDuplicates: true })
      .select("id");

    if (error) return { ok: false as const, error: "Gagal menambahkan lead ke CRM outreach." };

    await writeFounderAudit(auth.ctx.userId, "promo.outreach.leads_added", "promo_outreach_campaigns", data.campaignId, {
      mode: data.mode,
      count: upserted?.length ?? rows.length,
    });

    return { ok: true as const, addedCount: upserted?.length ?? rows.length };
  });

const generatePitchesSchema = z
  .object({
    leadIds: z.array(z.string().uuid()).min(1).max(10),
  })
  .strict();

export const generateOutreachPitches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => generatePitchesSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.create", "outreach_pitch_generate");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.create diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.ai.generate");
    if (limited) return { ok: false as const, error: limited.error };

    const { generateOutreachPitchForLead } = await import("./studio-founder-pipelines.server");
    let generated = 0;
    let blocked = 0;
    for (const leadId of data.leadIds) {
      const res = await generateOutreachPitchForLead({ leadId });
      if (res.ok) {
        generated += 1;
        if (!res.passedGuard) blocked += 1;
      }
    }

    return { ok: true as const, generated, blocked };
  });

const updateLeadCopySchema = z
  .object({
    leadId: z.string().uuid(),
    email_subject: z.string().trim().min(4).max(140),
    email_body: z.string().trim().min(30).max(4000),
    followup_1_body: z.string().trim().max(3000).optional(),
    followup_2_body: z.string().trim().max(3000).optional(),
  })
  .strict();

export const updateOutreachLeadCopy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => updateLeadCopySchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.create", "outreach_lead_edit");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.create diperlukan." };

    const { evaluateOutreachSpamGuard } = await import("./studio-composio.shared");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: lead } = await sb.from("promo_outreach_leads").select("email").eq("id", data.leadId).maybeSingle();
    if (!lead) return { ok: false as const, error: "Lead tidak ditemukan." };

    const guard = evaluateOutreachSpamGuard({
      email: lead.email,
      subject: data.email_subject,
      body: data.email_body,
    });

    const { error } = await sb
      .from("promo_outreach_leads")
      .update({
        email_subject: data.email_subject,
        email_body: data.email_body,
        ...(data.followup_1_body !== undefined ? { followup_1_body: data.followup_1_body } : {}),
        ...(data.followup_2_body !== undefined ? { followup_2_body: data.followup_2_body } : {}),
        spam_check_json: guard,
        last_error: guard.passed ? null : guard.blockers.join(" "),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.leadId);

    if (error) return { ok: false as const, error: "Gagal menyimpan draf email." };
    return { ok: true as const, guard };
  });

const approveLeadsSchema = z
  .object({
    campaignId: z.string().uuid(),
    leadIds: z.array(z.string().uuid()).min(1).max(30),
  })
  .strict();

export const approveOutreachLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => approveLeadsSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.approve", "outreach_leads_approve");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.approve diperlukan." };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: camp } = await sb
      .from("promo_outreach_campaigns")
      .select("min_gap_minutes, max_gap_minutes")
      .eq("id", data.campaignId)
      .maybeSingle();

    const minGap = Number(camp?.min_gap_minutes ?? 4);
    const maxGap = Math.max(minGap, Number(camp?.max_gap_minutes ?? 8));

    let cursorMs = Date.now();
    let approvedCount = 0;

    for (let i = 0; i < data.leadIds.length; i += 1) {
      if (i > 0) {
        const jitterMin = minGap + Math.random() * (maxGap - minGap);
        cursorMs += Math.round(jitterMin * 60_000);
      }
      const { error } = await sb
        .from("promo_outreach_leads")
        .update({
          status: "approved",
          approved_by: auth.ctx.userId,
          approved_at: new Date().toISOString(),
          next_send_at: new Date(cursorMs).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.leadIds[i])
        .eq("campaign_id", data.campaignId)
        .in("status", ["drafted", "failed"]);
      if (!error) approvedCount += 1;
    }

    await writeFounderAudit(auth.ctx.userId, "promo.outreach.leads_approved", "promo_outreach_campaigns", data.campaignId, {
      approvedCount,
    });
    return { ok: true as const, approvedCount };
  });

const suppressionSchema = z
  .object({
    email: z.string().trim().email().max(180),
    reason: z.enum(["opt_out", "bounce", "manual_block", "skip_reply"]).default("manual_block"),
    note: z.string().trim().max(240).optional(),
  })
  .strict();

export const addOutreachSuppression = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => suppressionSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.accounts.manage", "outreach_suppression_add");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.accounts.manage diperlukan." };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const normEmail = data.email.toLowerCase();

    const { error } = await sb.from("promo_outreach_suppressions").upsert(
      {
        email: normEmail,
        reason: data.reason,
        note: data.note ?? null,
        added_by: auth.ctx.userId,
      },
      { onConflict: "email" },
    );
    if (error) return { ok: false as const, error: "Gagal menambahkan email ke Suppression List." };

    await sb
      .from("promo_outreach_leads")
      .update({ status: "suppressed", next_send_at: null, updated_at: new Date().toISOString() })
      .eq("email", normEmail);

    await writeFounderAudit(auth.ctx.userId, "promo.outreach.suppressed", "promo_outreach_suppressions", null, {
      email: normEmail,
      reason: data.reason,
    });
    return { ok: true as const };
  });

const runDripSchema = z
  .object({
    campaignId: z.string().uuid().optional(),
    ignoreBusinessHours: z.boolean().default(false),
  })
  .strict();

export const runOutreachDripNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => runDripSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.publish", "outreach_drip_now");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.publish diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.outreach.send");
    if (limited) return { ok: false as const, error: limited.error };

    const { processOutreachDripTick } = await import("./studio-founder-pipelines.server");
    const res = await processOutreachDripTick({
      campaignId: data.campaignId,
      ignoreBusinessHours: data.ignoreBusinessHours,
      maxSendThisTick: 3,
    });

    await writeFounderAudit(auth.ctx.userId, "promo.outreach.drip_manual", "promo_outreach_campaigns", data.campaignId ?? null, {
      sentCount: res.sentCount,
      draftedCount: res.draftedCount,
    });
    return res;
  });

const syncRepliesSchema = z
  .object({
    campaignId: z.string().uuid().optional(),
  })
  .strict();

export const syncOutreachRepliesNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => syncRepliesSchema.parse(raw))
  .handler(async ({ context, data }) => {
    const auth = await requirePromoPerm(context, "promo.view", "outreach_replies_sync");
    if (!auth.ok) return { ok: false as const, error: "Izin promo.view diperlukan." };

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(auth.ctx.userId, "promo.outreach.sync");
    if (limited) return { ok: false as const, error: limited.error };

    const { syncOutreachRepliesForCampaign } = await import("./studio-founder-pipelines.server");
    return syncOutreachRepliesForCampaign(data.campaignId);
  });
