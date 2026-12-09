import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { OpenWaHealthDTO, OpenWaSessionDTO } from "./openwa.server";
import {
  DEFAULT_WA_TEMPLATES,
  maskWhatsAppPhone,
  normalizeWhatsAppDigits,
  toOpenWaChatId,
  type WaDispatchEvent,
  type WaDispatchStatus,
  type WaGatewayConfigDTO,
} from "./whatsapp-openwa.shared";

type Ctx = { supabase: any; userId: string };

export type WaDispatchLogRowDTO = {
  id: string;
  recipient_phone_masked: string;
  event: WaDispatchEvent;
  entity_id: string;
  order_number: string | null;
  template: string;
  status: WaDispatchStatus;
  attempts: number;
  provider_message_id: string | null;
  error: string | null;
  sent_at: string | null;
  created_at: string;
};

export type WaAdminSnapshotDTO = {
  forbidden: false;
  schemaReady: boolean;
  lifecycleSchemaReady: boolean;
  health: OpenWaHealthDTO;
  session: OpenWaSessionDTO | null;
  qrCode: string | null;
  config: WaGatewayConfigDTO;
  stats: {
    sent: number;
    failed: number;
    skipped: number;
    pending: number;
  };
  logs: WaDispatchLogRowDTO[];
};

const FALLBACK_CONFIG: WaGatewayConfigDTO = {
  schema_version: 3,
  enabled: false,
  activated_at: new Date().toISOString(),
  session_name: "ebrystore-order",
  session_id: null,
  send_on_order_awaiting_payment: true,
  send_on_order_cancelled: true,
  send_on_order_paid: true,
  send_on_digital_ready: true,
  send_on_service_delivered: true,
  send_on_seller_new_order: true,
  send_on_service_revision: true,
  send_on_order_completed: true,
  send_on_topup_paid: true,
  send_on_po_quoted: true,
  send_on_refund_completed: true,
  send_credentials_in_wa: true,
  template_order_awaiting_payment: DEFAULT_WA_TEMPLATES.order_awaiting_payment,
  template_order_cancelled: DEFAULT_WA_TEMPLATES.order_cancelled,
  template_order_paid: DEFAULT_WA_TEMPLATES.order_paid,
  template_digital_ready: DEFAULT_WA_TEMPLATES.digital_ready,
  template_service_delivered: DEFAULT_WA_TEMPLATES.service_delivered,
  template_seller_new_order: DEFAULT_WA_TEMPLATES.seller_new_order,
  template_service_revision: DEFAULT_WA_TEMPLATES.service_revision,
  template_order_completed: DEFAULT_WA_TEMPLATES.order_completed,
  template_topup_paid: DEFAULT_WA_TEMPLATES.topup_paid,
  template_po_quoted: DEFAULT_WA_TEMPLATES.po_quoted,
  template_refund_completed: DEFAULT_WA_TEMPLATES.refund_completed,
  updated_at: new Date().toISOString(),
};

function isMissingWaSchema(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "42883" ||
    error.code === "PGRST202" ||
    error.code === "PGRST205" ||
    /does not exist|Could not find the/i.test(error.message ?? "")
  );
}

/** Muat status live OpenWA, sesi, QR (jika sedang menunggu scan), konfigurasi, dan log pengiriman. */
export const loadWhatsAppAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WaAdminSnapshotDTO | { forbidden: true }> => {
    const ctx = context as Ctx;
    const { assertPermission } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.view", {
        endpoint: "serverFn:admin:whatsapp.load",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { forbidden: true };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const {
      checkOpenWaHealth,
      getOpenWaSession,
      getOpenWaSessionQr,
      listOpenWaSessions,
    } = await import("./openwa.server");
    const { loadWaGatewayConfig } = await import("./wa-dispatch.server");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const countStatus = (status: WaDispatchStatus) =>
      sb
        .from("wa_dispatch_log")
        .select("id", { count: "exact", head: true })
        .eq("status", status);

    const [health, cfgLoaded, logsQ, sentQ, failedQ, skippedQ, pendingQ] = await Promise.all([
      checkOpenWaHealth(),
      loadWaGatewayConfig(),
      sb
        .from("wa_dispatch_log")
        .select(
          "id, recipient_phone_masked, event, entity_id, order_number, template, status, attempts, provider_message_id, error, sent_at, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(50),
      countStatus("sent"),
      countStatus("failed"),
      countStatus("skipped"),
      countStatus("pending"),
    ]);

    const schemaReady = cfgLoaded !== null && !isMissingWaSchema(logsQ.error);
    const lifecycleSchemaReady = schemaReady && (cfgLoaded?.schema_version ?? 1) >= 3;
    const config = cfgLoaded ?? FALLBACK_CONFIG;

    let session: OpenWaSessionDTO | null = null;
    let qrCode: string | null = null;

    if (health.ok) {
      try {
        if (config.session_id) {
          session = await getOpenWaSession(config.session_id);
        }
        if (!session) {
          const sessions = await listOpenWaSessions();
          session = sessions.find((s) => s.name === config.session_name) ?? sessions[0] ?? null;
        }
        if (session && (session.status === "qr_ready" || session.status === "initializing")) {
          const qr = await getOpenWaSessionQr(session.id);
          qrCode = qr?.qrCode ?? null;
        }
      } catch {
        session = null;
      }
    }

    const stats = {
      sent: sentQ.error ? 0 : Math.max(0, Number(sentQ.count ?? 0)),
      failed: failedQ.error ? 0 : Math.max(0, Number(failedQ.count ?? 0)),
      skipped: skippedQ.error ? 0 : Math.max(0, Number(skippedQ.count ?? 0)),
      pending: pendingQ.error ? 0 : Math.max(0, Number(pendingQ.count ?? 0)),
    };

    return {
      forbidden: false,
      schemaReady,
      lifecycleSchemaReady,
      health,
      session,
      qrCode,
      config,
      stats,
      logs: (!logsQ.error ? (logsQ.data ?? []) : []) as WaDispatchLogRowDTO[],
    };
  });

const saveConfigSchema = z
  .object({
    enabled: z.boolean(),
    sessionName: z
      .string()
      .trim()
      .min(3, "Nama sesi minimal 3 karakter")
      .max(50, "Nama sesi maksimal 50 karakter")
      .regex(/^[a-zA-Z0-9-]+$/, "Nama sesi hanya huruf, angka, dan tanda hubung"),
    sendOnOrderAwaitingPayment: z.boolean(),
    sendOnOrderCancelled: z.boolean(),
    sendOnOrderPaid: z.boolean(),
    sendOnDigitalReady: z.boolean(),
    sendOnServiceDelivered: z.boolean(),
    sendOnSellerNewOrder: z.boolean(),
    sendOnServiceRevision: z.boolean(),
    sendOnOrderCompleted: z.boolean(),
    sendOnTopupPaid: z.boolean(),
    sendOnPoQuoted: z.boolean(),
    sendOnRefundCompleted: z.boolean(),
    sendCredentialsInWa: z.boolean(),
    templateOrderAwaitingPayment: z.string().trim().min(10).max(2500),
    templateOrderCancelled: z.string().trim().min(10).max(2500),
    templateOrderPaid: z.string().trim().min(10).max(2500),
    templateDigitalReady: z.string().trim().min(10).max(2500),
    templateServiceDelivered: z.string().trim().min(10).max(2500),
    templateSellerNewOrder: z.string().trim().min(10).max(2500),
    templateServiceRevision: z.string().trim().min(10).max(2500),
    templateOrderCompleted: z.string().trim().min(10).max(2500),
    templateTopupPaid: z.string().trim().min(10).max(2500),
    templatePoQuoted: z.string().trim().min(10).max(2500),
    templateRefundCompleted: z.string().trim().min(10).max(2500),
  })
  .strict();

export const saveWhatsAppConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => saveConfigSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission, writeAudit } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage", {
        endpoint: "serverFn:admin:whatsapp.save_config",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { ok: false as const, error: "Tidak memiliki izin mengubah pengaturan WhatsApp." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadWaGatewayConfig } = await import("./wa-dispatch.server");
    const prevCfg = await loadWaGatewayConfig();
    const clearSessionId = Boolean(prevCfg && prevCfg.session_name !== data.sessionName);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabaseAdmin as any;
    const { data: saved, error } = await sb.rpc("wa_save_config", {
      _actor_id: ctx.userId,
      _enabled: data.enabled,
      _session_name: data.sessionName,
      _clear_session_id: clearSessionId,
      _send_on_order_awaiting_payment: data.sendOnOrderAwaitingPayment,
      _send_on_order_cancelled: data.sendOnOrderCancelled,
      _send_on_order_paid: data.sendOnOrderPaid,
      _send_on_digital_ready: data.sendOnDigitalReady,
      _send_on_service_delivered: data.sendOnServiceDelivered,
      _send_on_seller_new_order: data.sendOnSellerNewOrder,
      _send_on_service_revision: data.sendOnServiceRevision,
      _send_on_order_completed: data.sendOnOrderCompleted,
      _send_on_topup_paid: data.sendOnTopupPaid,
      _send_on_po_quoted: data.sendOnPoQuoted,
      _send_on_refund_completed: data.sendOnRefundCompleted,
      _send_credentials_in_wa: data.sendCredentialsInWa,
      _template_order_awaiting_payment: data.templateOrderAwaitingPayment,
      _template_order_cancelled: data.templateOrderCancelled,
      _template_order_paid: data.templateOrderPaid,
      _template_digital_ready: data.templateDigitalReady,
      _template_service_delivered: data.templateServiceDelivered,
      _template_seller_new_order: data.templateSellerNewOrder,
      _template_service_revision: data.templateServiceRevision,
      _template_order_completed: data.templateOrderCompleted,
      _template_topup_paid: data.templateTopupPaid,
      _template_po_quoted: data.templatePoQuoted,
      _template_refund_completed: data.templateRefundCompleted,
    });

    if (error) {
      // Fallback kompatibilitas bila DB masih berada di skema v1 sebelum migrasi v2 diterapkan
      if (isMissingWaSchema(error)) {
        const legacyRes = await sb.rpc("wa_save_config", {
          _actor_id: ctx.userId,
          _enabled: data.enabled,
          _session_name: data.sessionName,
          _send_on_order_paid: data.sendOnOrderPaid,
          _send_on_digital_ready: data.sendOnDigitalReady,
          _send_on_service_delivered: data.sendOnServiceDelivered,
          _send_credentials_in_wa: data.sendCredentialsInWa,
          _template_order_paid: data.templateOrderPaid,
          _template_digital_ready: data.templateDigitalReady,
          _template_service_delivered: data.templateServiceDelivered,
        });
        if (!legacyRes.error) {
          return {
            ok: false as const,
            error:
              "Pengaturan dasar tersimpan, namun skema WhatsApp Gateway di database perlu diperbarui agar semua 11 event aktif penuh.",
          };
        }
      }
      return {
        ok: false as const,
        error: isMissingWaSchema(error)
          ? "Migrasi SQL WhatsApp Gateway belum diterapkan."
          : "Gagal menyimpan pengaturan WhatsApp.",
      };
    }

    await writeAudit(ctx, {
      action: "whatsapp.config.updated",
      entityType: "wa_config",
      after: {
        enabled: data.enabled,
        sessionName: data.sessionName,
        sendOnOrderAwaitingPayment: data.sendOnOrderAwaitingPayment,
        sendOnOrderCancelled: data.sendOnOrderCancelled,
        sendOnOrderPaid: data.sendOnOrderPaid,
        sendOnDigitalReady: data.sendOnDigitalReady,
        sendOnServiceDelivered: data.sendOnServiceDelivered,
        sendOnSellerNewOrder: data.sendOnSellerNewOrder,
        sendOnServiceRevision: data.sendOnServiceRevision,
        sendOnOrderCompleted: data.sendOnOrderCompleted,
        sendOnTopupPaid: data.sendOnTopupPaid,
        sendOnPoQuoted: data.sendOnPoQuoted,
        sendOnRefundCompleted: data.sendOnRefundCompleted,
        sendCredentialsInWa: data.sendCredentialsInWa,
      },
    });

    return { ok: true as const, config: saved as WaGatewayConfigDTO };
  });

const sessionControlSchema = z
  .object({
    action: z.enum(["connect", "stop", "logout", "pairing_code"]),
    phoneNumber: z.string().trim().max(24).optional(),
  })
  .strict();

export const controlWhatsAppSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => sessionControlSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission, writeAudit } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage", {
        endpoint: "serverFn:admin:whatsapp.session_control",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { ok: false as const, error: "Tidak memiliki izin mengelola sesi OpenWA." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "wa.admin.session");
    if (limited) return { ok: false as const, error: limited.error };

    const {
      OpenWaError,
      ensureOpenWaSession,
      getOpenWaSessionQr,
      logoutOpenWaSession,
      requestOpenWaPairingCode,
      startOpenWaSession,
      stopOpenWaSession,
    } = await import("./openwa.server");
    const { loadWaGatewayConfig } = await import("./wa-dispatch.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const config = (await loadWaGatewayConfig()) ?? FALLBACK_CONFIG;

    try {
      const session = await ensureOpenWaSession(config.session_name, config.session_id);

      if (session.id !== config.session_id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabaseAdmin as any).rpc("wa_save_config", {
          _actor_id: ctx.userId,
          _session_id: session.id,
        });
      }

      if (data.action === "connect") {
        let current = session;
        if (!session.engineLoaded && session.status !== "ready") {
          current = await startOpenWaSession(session.id);
        }
        const qr = current.status === "ready" ? null : await getOpenWaSessionQr(session.id);
        await writeAudit(ctx, {
          action: "whatsapp.session.connect",
          entityType: "wa_session",
          after: { sessionId: session.id, status: current.status },
        });
        return {
          ok: true as const,
          session: current,
          qrCode: qr?.qrCode ?? null,
          pairingCode: null as string | null,
          message:
            current.status === "ready"
              ? "Sesi WhatsApp sudah aktif dan terhubung."
              : "Sesi dimulai. Scan QR code atau gunakan Pairing Code 8 digit.",
        };
      }

      if (data.action === "pairing_code") {
        const digits = normalizeWhatsAppDigits(data.phoneNumber);
        if (!digits) {
          return {
            ok: false as const,
            error: "Masukkan nomor WhatsApp khusus yang valid (contoh: 081234567890 atau 6281234567890).",
          };
        }
        if (!session.engineLoaded && session.status !== "ready") {
          await startOpenWaSession(session.id);
        }
        const paired = await requestOpenWaPairingCode(session.id, digits);
        await writeAudit(ctx, {
          action: "whatsapp.session.pairing_code",
          entityType: "wa_session",
          after: { sessionId: session.id, phoneMasked: maskWhatsAppPhone(digits) },
        });
        return {
          ok: true as const,
          session,
          qrCode: null as string | null,
          pairingCode: paired.pairingCode,
          message: "Kode pairing 8 digit berhasil dibuat. Masukkan di Perangkat Tertaut WhatsApp.",
        };
      }

      if (data.action === "stop") {
        await stopOpenWaSession(session.id);
        await writeAudit(ctx, {
          action: "whatsapp.session.stop",
          entityType: "wa_session",
          after: { sessionId: session.id },
        });
        return {
          ok: true as const,
          session: { ...session, status: "disconnected" as const, engineLoaded: false },
          qrCode: null as string | null,
          pairingCode: null as string | null,
          message: "Sesi OpenWA dihentikan sementara.",
        };
      }

      await logoutOpenWaSession(session.id);
      await writeAudit(ctx, {
        action: "whatsapp.session.logout",
        entityType: "wa_session",
        after: { sessionId: session.id },
      });
      return {
        ok: true as const,
        session: { ...session, status: "disconnected" as const, phone: null, engineLoaded: false },
        qrCode: null as string | null,
        pairingCode: null as string | null,
        message: "Perangkat WhatsApp berhasil diputuskan (logout).",
      };
    } catch (err) {
      return {
        ok: false as const,
        error:
          err instanceof OpenWaError
            ? err.message
            : "Operasi sesi OpenWA gagal. Pastikan container OpenWA aktif.",
      };
    }
  });

const testSendSchema = z
  .object({
    phoneNumber: z.string().trim().min(8).max(24),
    message: z.string().trim().min(3).max(1000),
  })
  .strict();

export const sendTestWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => testSendSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission, writeAudit } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage", {
        endpoint: "serverFn:admin:whatsapp.test_send",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { ok: false as const, error: "Tidak memiliki izin mengirim pesan uji coba." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "wa.test");
    if (limited) return { ok: false as const, error: limited.error };

    const digits = normalizeWhatsAppDigits(data.phoneNumber);
    if (!digits) {
      return { ok: false as const, error: "Nomor WhatsApp tujuan tidak valid." };
    }

    const {
      OpenWaError,
      checkOpenWaNumber,
      ensureOpenWaSession,
      sendOpenWaText,
    } = await import("./openwa.server");
    const { loadWaGatewayConfig } = await import("./wa-dispatch.server");

    const config = (await loadWaGatewayConfig()) ?? FALLBACK_CONFIG;

    try {
      const session = await ensureOpenWaSession(config.session_name, config.session_id);
      if (session.status !== "ready") {
        return {
          ok: false as const,
          error: `Sesi WhatsApp belum siap (status: ${session.status}). Scan QR terlebih dahulu.`,
        };
      }

      const check = await checkOpenWaNumber(session.id, digits);
      if (!check.exists) {
        return {
          ok: false as const,
          error: "Nomor tersebut tidak terdaftar di WhatsApp.",
        };
      }

      const chatId = check.whatsappId ?? toOpenWaChatId(digits);
      if (!chatId) return { ok: false as const, error: "Format tujuan WhatsApp tidak valid." };

      const sent = await sendOpenWaText(session.id, chatId, data.message);
      await writeAudit(ctx, {
        action: "whatsapp.test.sent",
        entityType: "wa_session",
        after: { sessionId: session.id, phoneMasked: maskWhatsAppPhone(digits), messageId: sent.messageId },
      });

      return {
        ok: true as const,
        messageId: sent.messageId,
        message: `Pesan uji coba terkirim ke ${maskWhatsAppPhone(digits)}.`,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof OpenWaError ? err.message : "Gagal mengirim pesan uji coba.",
      };
    }
  });

export const resendWhatsAppDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        logId: z.string().uuid().optional(),
        runSweep: z.boolean().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as Ctx;
    const { assertPermission, writeAudit } = await import("./authz.server");
    try {
      await assertPermission(ctx, "settings.manage", {
        endpoint: "serverFn:admin:whatsapp.resend",
        routeTemplate: "/admin/settings/whatsapp",
      });
    } catch {
      return { ok: false as const, error: "Tidak memiliki izin mengirim ulang pesan WhatsApp." };
    }

    const { enforceRateLimit } = await import("./rate-limit.server");
    const limited = await enforceRateLimit(ctx.userId, "wa.resend");
    if (limited) return { ok: false as const, error: limited.error };

    const { dispatchWhatsAppOrders, resendWhatsAppLogById, retryFailedWhatsApp } = await import(
      "./wa-dispatch.server"
    );

    if (data.runSweep) {
      const dispatched = await dispatchWhatsAppOrders(20);
      const retried = await retryFailedWhatsApp(10);
      await writeAudit(ctx, {
        action: "whatsapp.dispatch.manual_sweep",
        entityType: "wa_dispatch",
        after: { ...dispatched, retried: retried.retried, retrySent: retried.sent },
      });
      return {
        ok: true as const,
        message: `Sapuan selesai: ${dispatched.sent + retried.sent} terkirim, ${dispatched.skipped} dilewati, ${dispatched.failed} gagal.`,
      };
    }

    if (!data.logId) {
      return { ok: false as const, error: "Pilih log yang akan dikirim ulang." };
    }

    const res = await resendWhatsAppLogById(data.logId);
    await writeAudit(ctx, {
      action: "whatsapp.dispatch.resend",
      entityType: "wa_dispatch_log",
      entityId: data.logId,
      after: { ok: res.ok, skipped: Boolean(res.skipped) },
    });

    if (!res.ok) {
      return { ok: false as const, error: res.error ?? "Gagal mengirim ulang pesan." };
    }
    return {
      ok: true as const,
      message: res.skipped
        ? "Transaksi dilewati (nomor tidak aktif / tidak memenuhi syarat)."
        : "Pesan WhatsApp berhasil dikirim ulang.",
    };
  });
