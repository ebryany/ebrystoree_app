/**
 * Server functions untuk 2 tab baru di `/admin/settings/whatsapp`:
 * - Tab 4: WA Commerce & CS (sesi terpisah `ebrystore-cs`, webhook OpenWA, inbox & eskalasi).
 * - Tab 5: Auto-Struk Instagram (Composio MCP, pratinjau kartu Zero-PII, antrean & riwayat).
 *
 * Keamanan:
 * - Seluruh read memakai `settings.view`; seluruh mutasi memakai `settings.manage` + Zod `.strict()`.
 * - Tidak pernah mengirim `OPENWA_WEBHOOK_SECRET`, `OPENWA_API_KEY`, atau `COMPOSIO_CONSUMER_API_KEY` ke klien.
 * - Setiap mutasi dicatat ke `audit_logs`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadAiSystemSnapshot } from "./ai-system.server";
import { verifySafeAiOutboundUrl } from "./ai-product-image.server";
import { assertPermission } from "./authz.server";
import { SITE_ORIGIN } from "./seo-url";
import { simulateWaCommerceReply } from "./wa-commerce-agent.server";
import {
  createOpenWaWebhook,
  deleteOpenWaWebhook,
  ensureOpenWaSession,
  getOpenWaSession,
  getOpenWaSessionQr,
  listOpenWaWebhooks,
  logoutOpenWaSession,
  requestOpenWaPairingCode,
  startOpenWaSession,
  stopOpenWaSession,
  testOpenWaWebhook,
  type OpenWaSessionDTO,
  type OpenWaWebhookDTO,
} from "./openwa.server";
import { loadWaCommerceConfig } from "./wa-commerce-checkout.server";
import {
  DEFAULT_WA_COMMERCE_CONFIG,
  type WaCommerceConfigDTO,
  type WaCsMessageRowDTO,
  type WaCsSessionRowDTO,
  type WaSocialReceiptRowDTO,
} from "./wa-commerce-copy";
import {
  isComposioServerConfigured,
  publishSocialReceiptToInstagram,
  renderSocialReceiptCardJpeg,
} from "./wa-social-receipt.server";
import { normalizeWhatsAppDigits } from "./whatsapp-openwa.shared";

type Ctx = { supabase: any; userId: string };

const WEBHOOK_EVENTS_COMMERCE = [
  "message.received",
  "message.sent",
  "session.restriction",
  "session.disconnected",
];

function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "42883" ||
    err.code === "PGRST202" ||
    err.code === "PGRST205" ||
    /does not exist|Could not find/i.test(err.message ?? "")
  );
}

async function writeAdminAudit(
  actorId: string,
  action: string,
  entityType: string,
  afterJson: Record<string, unknown>,
) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any).from("audit_logs").insert({
      actor_id: actorId,
      actor_role: "admin",
      action,
      entity_type: entityType,
      after_json: afterJson,
    });
  } catch {
    // fail-safe audit
  }
}

export type WaCommerceAdminSnapshotDTO = {
  forbidden: false;
  schemaReady: boolean;
  webhookSecretConfigured: boolean;
  composioConfigured: boolean;
  expectedWebhookUrl: string;
  aiRouter: {
    baseUrl: string;
    hasApiKey: boolean;
    killSwitch: boolean;
    defaultModel: string;
    effectiveModel: string;
    fallbackModels: string[];
  };
  config: WaCommerceConfigDTO;
  csSession: OpenWaSessionDTO | null;
  csQrCode: string | null;
  webhooks: OpenWaWebhookDTO[];
  sessionStats: {
    total: number;
    aiActive: number;
    humanHandover: number;
    mutedOrLoop: number;
    waOrdersCount: number;
  };
  sessions: WaCsSessionRowDTO[];
  receiptStats: {
    published: number;
    pendingApproval: number;
    skippedQuota: number;
    failed: number;
  };
  receipts: WaSocialReceiptRowDTO[];
};

export const loadWaCommerceAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WaCommerceAdminSnapshotDTO | { forbidden: true }> => {
    const ctx = context as Ctx;
    try {
      await assertPermission(ctx, "settings.view", {
        endpoint: "serverFn:admin:wa-commerce.load",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { forbidden: true };
    }

    const expectedWebhookUrl = `${SITE_ORIGIN}/api/public/wa/webhook`;
    const webhookSecretConfigured = Boolean((process.env.OPENWA_WEBHOOK_SECRET ?? "").trim());
    const composioConfigured = isComposioServerConfigured();
    const aiSnap = await loadAiSystemSnapshot().catch(() => null);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    const { data: cfgRaw, error: cfgErr } = await sb.rpc("wa_read_commerce_config");
    const schemaReady = !isMissingSchema(cfgErr);
    const config: WaCommerceConfigDTO = schemaReady
      ? await loadWaCommerceConfig()
      : { ...DEFAULT_WA_COMMERCE_CONFIG };

    const aiRouter = {
      baseUrl: aiSnap?.baseUrl ?? "https://router.ebrystore.my.id/v1",
      hasApiKey: Boolean(aiSnap?.hasApiKey),
      killSwitch: Boolean(aiSnap?.killSwitch),
      defaultModel: aiSnap?.defaultModel ?? "cx/gpt-6-sol",
      effectiveModel: config.ai_model || aiSnap?.defaultModel || "cx/gpt-6-sol",
      fallbackModels: aiSnap?.fallbackModels ?? [],
    };

    let csSession: OpenWaSessionDTO | null = null;
    let csQrCode: string | null = null;
    let webhooks: OpenWaWebhookDTO[] = [];

    try {
      csSession = config.cs_session_id
        ? await getOpenWaSession(config.cs_session_id)
        : null;
      if (!csSession) {
        const { listOpenWaSessions } = await import("./openwa.server");
        const all = await listOpenWaSessions();
        csSession = all.find((s) => s.name === config.cs_session_name) ?? null;
      }
      if (csSession) {
        if (csSession.status === "qr_ready") {
          const qr = await getOpenWaSessionQr(csSession.id);
          csQrCode = qr?.qrCode ?? null;
        }
        webhooks = await listOpenWaWebhooks(csSession.id).catch(() => []);
      }
    } catch {
      // OpenWA offline ditangani graceful di UI
    }

    if (!schemaReady) {
      return {
        forbidden: false,
        schemaReady: false,
        webhookSecretConfigured,
        composioConfigured,
        expectedWebhookUrl,
        aiRouter,
        config,
        csSession,
        csQrCode,
        webhooks,
        sessionStats: { total: 0, aiActive: 0, humanHandover: 0, mutedOrLoop: 0, waOrdersCount: 0 },
        sessions: [],
        receiptStats: { published: 0, pendingApproval: 0, skippedQuota: 0, failed: 0 },
        receipts: [],
      };
    }

    const [
      totalSess,
      aiActiveSess,
      handoverSess,
      mutedSess,
      waOrders,
      sessionsRes,
      pubRec,
      pendRec,
      skipRec,
      failRec,
      receiptsRes,
    ] = await Promise.all([
      sb.from("wa_cs_sessions").select("id", { count: "exact", head: true }),
      sb.from("wa_cs_sessions").select("id", { count: "exact", head: true }).eq("mode", "ai_active"),
      sb.from("wa_cs_sessions").select("id", { count: "exact", head: true }).eq("mode", "human_handover"),
      sb
        .from("wa_cs_sessions")
        .select("id", { count: "exact", head: true })
        .in("mode", ["muted", "blocked_loop"]),
      sb.from("wa_cs_orders").select("order_id", { count: "exact", head: true }),
      sb
        .from("wa_cs_sessions")
        .select(
          "id, chat_id, phone_masked, push_name, mode, muted_until, escalation_reason, active_product_id, active_order_id, hourly_reply_count, last_message_preview, last_message_at, created_at",
        )
        .order("last_message_at", { ascending: false })
        .limit(40),
      sb.from("wa_social_receipts").select("id", { count: "exact", head: true }).eq("status", "published"),
      sb.from("wa_social_receipts").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
      sb.from("wa_social_receipts").select("id", { count: "exact", head: true }).eq("status", "skipped_quota"),
      sb.from("wa_social_receipts").select("id", { count: "exact", head: true }).eq("status", "failed"),
      sb
        .from("wa_social_receipts")
        .select(
          "id, order_id, order_number_masked, buyer_label_masked, product_title_public, channel_label, format, public_image_url, caption, status, ig_media_id, ig_permalink, error, published_at, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    return {
      forbidden: false,
      schemaReady: true,
      webhookSecretConfigured,
      composioConfigured,
      expectedWebhookUrl,
      aiRouter,
      config,
      csSession,
      csQrCode,
      webhooks,
      sessionStats: {
        total: totalSess.count ?? 0,
        aiActive: aiActiveSess.count ?? 0,
        humanHandover: handoverSess.count ?? 0,
        mutedOrLoop: mutedSess.count ?? 0,
        waOrdersCount: waOrders.count ?? 0,
      },
      sessions: (sessionsRes.data ?? []) as WaCsSessionRowDTO[],
      receiptStats: {
        published: pubRec.count ?? 0,
        pendingApproval: pendRec.count ?? 0,
        skippedQuota: skipRec.count ?? 0,
        failed: failRec.count ?? 0,
      },
      receipts: (receiptsRes.data ?? []) as WaSocialReceiptRowDTO[],
    };
  });

const saveCommerceConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    cs_session_name: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9-]{3,50}$/, "Nama sesi hanya huruf, angka, dan tanda hubung (3-50 karakter).")
      .optional(),
    send_product_preview_images: z.boolean().optional(),
    allow_wa_digital_checkout: z.boolean().optional(),
    allow_wa_service_guidance: z.boolean().optional(),
    debounce_ms: z.number().int().min(1500).max(15000).optional(),
    human_takeover_mute_minutes: z.number().int().min(5).max(240).optional(),
    max_replies_per_hour: z.number().int().min(3).max(60).optional(),
    brand_notes: z.string().max(1500).optional(),
    ai_model: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{1,100}$/.test(v),
        "Format ID model 9Router tidak valid.",
      )
      .optional(),
    bot_mode: z.enum(["menu_only", "hybrid", "ai_only"]).optional(),
    menu_welcome_text: z.string().max(800).optional(),
    social_receipt_enabled: z.boolean().optional(),
    social_receipt_mode: z.enum(["auto_story", "approval_queue"]).optional(),
    social_receipt_format: z.enum(["story_9_16", "feed_4_5"]).optional(),
    social_receipt_daily_limit: z.number().int().min(1).max(15).optional(),
    social_receipt_min_interval_minutes: z.number().int().min(15).max(360).optional(),
    social_receipt_exclude_academic: z.boolean().optional(),
    social_receipt_also_save_testimonial: z.boolean().optional(),
    composio_instagram_account_id: z.string().trim().max(120).optional(),
    composio_instagram_username: z.string().trim().max(80).optional(),
  })
  .strict();

export const saveWaCommerceConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => saveCommerceConfigSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.saveConfig",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const cur = await loadWaCommerceConfig();
    const sessionNameChanged =
      typeof data.cs_session_name === "string" && data.cs_session_name !== cur.cs_session_name;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: saved, error } = await (supabaseAdmin as any).rpc("wa_save_commerce_config", {
      _actor_id: ctx.userId,
      _enabled: data.enabled ?? null,
      _cs_session_name: data.cs_session_name ?? null,
      _cs_session_id: null,
      _clear_cs_session_id: sessionNameChanged,
      _webhook_id: null,
      _clear_webhook: sessionNameChanged,
      _webhook_url: null,
      _send_product_preview_images: data.send_product_preview_images ?? null,
      _allow_wa_digital_checkout: data.allow_wa_digital_checkout ?? null,
      _allow_wa_service_guidance: data.allow_wa_service_guidance ?? null,
      _debounce_ms: data.debounce_ms ?? null,
      _human_takeover_mute_minutes: data.human_takeover_mute_minutes ?? null,
      _max_replies_per_hour: data.max_replies_per_hour ?? null,
      _brand_notes: data.brand_notes ?? null,
      _social_receipt_enabled: data.social_receipt_enabled ?? null,
      _social_receipt_mode: data.social_receipt_mode ?? null,
      _social_receipt_format: data.social_receipt_format ?? null,
      _social_receipt_daily_limit: data.social_receipt_daily_limit ?? null,
      _social_receipt_min_interval_minutes: data.social_receipt_min_interval_minutes ?? null,
      _social_receipt_exclude_academic: data.social_receipt_exclude_academic ?? null,
      _social_receipt_also_save_testimonial: data.social_receipt_also_save_testimonial ?? null,
      _composio_instagram_account_id: data.composio_instagram_account_id ?? null,
      _composio_instagram_username: data.composio_instagram_username ?? null,
    });

    if (error) {
      return { ok: false as const, error: "Gagal menyimpan konfigurasi WA Commerce." };
    }

    let finalConfig = saved as WaCommerceConfigDTO;
    if (data.ai_model !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: modelSaved, error: modelErr } = await (supabaseAdmin as any).rpc(
        "wa_set_commerce_ai_model",
        {
          _actor_id: ctx.userId,
          _ai_model: data.ai_model.trim() || null,
        },
      );
      if (!modelErr && modelSaved) {
        finalConfig = modelSaved as WaCommerceConfigDTO;
      } else if (modelErr && !isMissingSchema(modelErr)) {
        return { ok: false as const, error: "Gagal menyimpan pilihan model 9Router WA CS." };
      }
    }

    if (data.bot_mode !== undefined || data.menu_welcome_text !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: botSaved, error: botErr } = await (supabaseAdmin as any).rpc(
        "wa_set_commerce_bot_mode",
        {
          _actor_id: ctx.userId,
          _bot_mode: data.bot_mode ?? finalConfig.bot_mode ?? "menu_only",
          _menu_welcome_text: data.menu_welcome_text ?? null,
        },
      );
      if (!botErr && botSaved) {
        finalConfig = botSaved as WaCommerceConfigDTO;
      } else if (botErr && !isMissingSchema(botErr)) {
        return { ok: false as const, error: "Gagal menyimpan mode Bot Menu WhatsApp." };
      }
    }

    await writeAdminAudit(ctx.userId, "wa_commerce.config.update", "wa_commerce_config", {
      enabled: data.enabled,
      cs_session_name: data.cs_session_name,
      ai_model: data.ai_model,
      bot_mode: data.bot_mode,
      social_receipt_enabled: data.social_receipt_enabled,
      social_receipt_mode: data.social_receipt_mode,
    });

    return { ok: true as const, config: finalConfig };
  });

const controlCsSessionSchema = z
  .object({
    action: z.enum(["start", "stop", "logout", "pairing_code"]),
    phoneNumber: z.string().trim().max(25).optional(),
  })
  .strict();

export const controlWaCsSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => controlCsSessionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.controlSession",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const cfg = await loadWaCommerceConfig();
    const session = await ensureOpenWaSession(cfg.cs_session_name, cfg.cs_session_id);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (session.id !== cfg.cs_session_id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabaseAdmin as any).rpc("wa_save_commerce_config", {
        _actor_id: ctx.userId,
        _cs_session_id: session.id,
      });
    }

    if (data.action === "start") {
      await startOpenWaSession(session.id);
      await writeAdminAudit(ctx.userId, "wa_commerce.session.start", "openwa_session", {
        sessionName: cfg.cs_session_name,
      });
      return { ok: true as const, message: `Sesi CS (${cfg.cs_session_name}) dinyalakan.` };
    }

    if (data.action === "stop") {
      await stopOpenWaSession(session.id);
      await writeAdminAudit(ctx.userId, "wa_commerce.session.stop", "openwa_session", {
        sessionName: cfg.cs_session_name,
      });
      return { ok: true as const, message: `Sesi CS (${cfg.cs_session_name}) dihentikan.` };
    }

    if (data.action === "logout") {
      await logoutOpenWaSession(session.id);
      await writeAdminAudit(ctx.userId, "wa_commerce.session.logout", "openwa_session", {
        sessionName: cfg.cs_session_name,
      });
      return { ok: true as const, message: `Sesi CS (${cfg.cs_session_name}) berhasil logout.` };
    }

    const digits = normalizeWhatsAppDigits(data.phoneNumber);
    if (!digits) {
      return { ok: false as const, error: "Nomor HP CS tidak valid (gunakan format 08... atau 628...)." };
    }
    const res = await requestOpenWaPairingCode(session.id, digits);
    await writeAdminAudit(ctx.userId, "wa_commerce.session.pairing", "openwa_session", {
      sessionName: cfg.cs_session_name,
    });
    return {
      ok: true as const,
      pairingCode: res.pairingCode,
      message: `Kode pairing sesi CS dibuat: ${res.pairingCode}`,
    };
  });

const syncWebhookSchema = z
  .object({
    action: z.enum(["register", "test", "remove"]),
    webhookId: z.string().trim().max(120).optional(),
  })
  .strict();

export const syncWaCommerceWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => syncWebhookSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.syncWebhook",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const cfg = await loadWaCommerceConfig();
    const session = await ensureOpenWaSession(cfg.cs_session_name, cfg.cs_session_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (data.action === "register") {
      const secret = (process.env.OPENWA_WEBHOOK_SECRET ?? "").trim();
      if (!secret) {
        return {
          ok: false as const,
          error: "OPENWA_WEBHOOK_SECRET belum disetel di .env server VPS.",
        };
      }
      const targetUrl = `${SITE_ORIGIN}/api/public/wa/webhook`;
      try {
        const existing = await listOpenWaWebhooks(session.id);
        for (const old of existing) {
          if (old.url === targetUrl) {
            await deleteOpenWaWebhook(session.id, old.id).catch(() => {});
          }
        }
        const created = await createOpenWaWebhook(session.id, {
          url: targetUrl,
          events: WEBHOOK_EVENTS_COMMERCE,
          secret,
          retryCount: 3,
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabaseAdmin as any).rpc("wa_save_commerce_config", {
          _actor_id: ctx.userId,
          _cs_session_id: session.id,
          _webhook_id: created.id,
          _webhook_url: targetUrl,
        });
        await writeAdminAudit(ctx.userId, "wa_commerce.webhook.register", "openwa_webhook", {
          sessionName: cfg.cs_session_name,
          webhookId: created.id,
          url: targetUrl,
        });
        return { ok: true as const, message: "Webhook OpenWA berhasil didaftarkan dengan HMAC SHA-256." };
      } catch (err) {
        return {
          ok: false as const,
          error: err instanceof Error ? err.message.slice(0, 180) : "Gagal mendaftarkan webhook OpenWA.",
        };
      }
    }

    if (data.action === "test") {
      const id = data.webhookId || cfg.webhook_id;
      if (!id) return { ok: false as const, error: "Belum ada webhook yang terdaftar untuk diuji." };
      const res = await testOpenWaWebhook(session.id, id);
      return {
        ok: Boolean(res?.success !== false),
        message: res?.success === false ? res.error || "Tes webhook gagal." : "Tes webhook berhasil diterima (HTTP 200).",
      };
    }

    const id = data.webhookId || cfg.webhook_id;
    if (id) {
      await deleteOpenWaWebhook(session.id, id).catch(() => {});
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabaseAdmin as any).rpc("wa_save_commerce_config", {
      _actor_id: ctx.userId,
      _clear_webhook: true,
    });
    await writeAdminAudit(ctx.userId, "wa_commerce.webhook.remove", "openwa_webhook", {
      sessionName: cfg.cs_session_name,
      webhookId: id ?? null,
    });
    return { ok: true as const, message: "Webhook OpenWA dihapus." };
  });

const sessionModeSchema = z
  .object({
    sessionId: z.string().uuid(),
    mode: z.enum(["ai_active", "human_handover", "muted"]),
    muteMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .strict();

export const setWaCsSessionMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => sessionModeSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.setSessionMode",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const mutedUntil =
      data.mode === "ai_active"
        ? null
        : new Date(Date.now() + (data.muteMinutes ?? 60) * 60_000).toISOString();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: updated, error } = await (supabaseAdmin as any)
      .from("wa_cs_sessions")
      .update({
        mode: data.mode,
        muted_until: mutedUntil,
        ...(data.mode === "ai_active"
          ? { escalation_reason: null, repeat_inbound_count: 0 }
          : { escalation_reason: "Diubah manual oleh admin di dashboard." }),
      })
      .eq("id", data.sessionId)
      .select("id")
      .maybeSingle();

    if (error || !updated) {
      return { ok: false as const, error: "Sesi chat tidak ditemukan atau gagal diperbarui." };
    }

    await writeAdminAudit(ctx.userId, "wa_commerce.session.mode", "wa_cs_session", {
      sessionId: data.sessionId,
      mode: data.mode,
    });
    return { ok: true as const };
  });

export const loadWaCsSessionMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ sessionId: z.string().uuid() }).strict().parse(data))
  .handler(async ({ data, context }): Promise<{ items: WaCsMessageRowDTO[] }> => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.view", {
      endpoint: "serverFn:admin:wa-commerce.loadMessages",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: rows } = await (supabaseAdmin as any)
      .from("wa_cs_messages")
      .select("id, direction, sender_kind, message_type, body_redacted, created_at")
      .eq("session_id", data.sessionId)
      .order("created_at", { ascending: true })
      .limit(60);

    return { items: (rows ?? []) as WaCsMessageRowDTO[] };
  });

const reviewReceiptSchema = z
  .object({
    receiptId: z.string().uuid(),
    action: z.enum(["publish", "reject"]),
  })
  .strict();

export const reviewWaSocialReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => reviewReceiptSchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.reviewReceipt",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;

    if (data.action === "reject") {
      const { data: updated } = await sb
        .from("wa_social_receipts")
        .update({
          status: "rejected",
          reviewed_by: ctx.userId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", data.receiptId)
        .select("id")
        .maybeSingle();
      if (!updated) return { ok: false as const, error: "Kartu struk tidak ditemukan." };
      await writeAdminAudit(ctx.userId, "wa_social_receipt.reject", "wa_social_receipt", {
        receiptId: data.receiptId,
      });
      return { ok: true as const, message: "Kartu struk ditolak dan tidak diterbitkan." };
    }

    await sb
      .from("wa_social_receipts")
      .update({ reviewed_by: ctx.userId, reviewed_at: new Date().toISOString() })
      .eq("id", data.receiptId);

    const pub = await publishSocialReceiptToInstagram(data.receiptId);
    await writeAdminAudit(ctx.userId, "wa_social_receipt.publish", "wa_social_receipt", {
      receiptId: data.receiptId,
      ok: pub.ok,
      igMediaId: pub.igMediaId ?? null,
    });
    if (!pub.ok) {
      return { ok: false as const, error: pub.error || "Gagal menerbitkan struk ke Instagram." };
    }
    return { ok: true as const, message: "Kartu struk berhasil diterbitkan ke Instagram." };
  });

export const previewSampleSocialReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ format: z.enum(["story_9_16", "feed_4_5"]).default("story_9_16") }).strict().parse(data),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.view", {
      endpoint: "serverFn:admin:wa-commerce.previewReceipt",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const buf = await renderSocialReceiptCardJpeg({
      orderNumberMasked: "#EBR-••••021",
      buyerLabelMasked: "Ra***a",
      productTitle: "Canva Pro Private (1 Bulan)",
      channelLabel: "WhatsApp Commerce",
      paidAtWib: "10 Des, 14:20 WIB",
      format: data.format,
    });
    return {
      ok: true as const,
      dataUrl: `data:image/jpeg;base64,${buf.toString("base64")}`,
    };
  });

/** Ambil daftar model live dari 9Router (read-only, tanpa membakar kuota token). */
export const listWaRouterModels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.view", {
      endpoint: "serverFn:admin:wa-commerce.listRouterModels",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const snap = await loadAiSystemSnapshot();
    if (!snap.apiKey) {
      return { ok: false as const, error: "API Key 9Router belum dikonfigurasi di AI System.", models: [] as string[] };
    }
    const verified = await verifySafeAiOutboundUrl(snap.baseUrl);
    if (!verified.ok) {
      return { ok: false as const, error: verified.error, models: [] as string[] };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(`${verified.url}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${snap.apiKey}`,
          Accept: "application/json",
        },
        redirect: "error",
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          ok: false as const,
          error: `9Router merespons HTTP ${res.status}.`,
          models: [] as string[],
        };
      }
      const json = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
      const models = (json?.data ?? [])
        .map((m) => (typeof m?.id === "string" ? m.id.trim() : ""))
        .filter((id) => id && /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{1,100}$/.test(id))
        .slice(0, 80);
      return { ok: true as const, models, baseUrl: verified.url };
    } catch {
      return {
        ok: false as const,
        error: "Tidak dapat menghubungi server 9Router saat ini.",
        models: [] as string[],
      };
    } finally {
      clearTimeout(timer);
    }
  });

const testAiReplySchema = z
  .object({
    message: z.string().trim().min(1, "Tulis pesan uji terlebih dahulu.").max(600),
    modelOverride: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || /^[A-Za-z0-9][A-Za-z0-9._:/[\]-]{1,100}$/.test(v),
        "Format ID model 9Router tidak valid.",
      )
      .optional(),
    botModeOverride: z.enum(["menu_only", "hybrid", "ai_only"]).optional(),
    menuState: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Uji balasan Bot Menu / AI 9Router WA Commerce secara dry-run (tanpa mengirim WA / tanpa kuota OpenWA). */
export const testWaCommerceAiReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => testAiReplySchema.parse(data))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    await assertPermission(ctx, "settings.manage", {
      endpoint: "serverFn:admin:wa-commerce.testAiReply",
      routeTemplate: "/admin/settings/whatsapp",
    });

    const res = await simulateWaCommerceReply({
      message: data.message,
      modelOverride: data.modelOverride === undefined ? undefined : data.modelOverride || null,
      botModeOverride: data.botModeOverride,
      menuState: data.menuState as Parameters<typeof simulateWaCommerceReply>[0]["menuState"],
    });
    return res;
  });
