/**
 * Server-only: Layanan WhatsApp Gateway (OpenWA Terisolasi) & Bot Alert Owner
 * (Discord / Telegram SSRF-Safe) khusus NataGamestore.
 *
 * Keamanan OWASP:
 * - Memakai `src/lib/openwa.server.ts` (base URL & API key hanya dari env server,
 *   redirect: "error", timeout ketat, ZERO SSRF).
 * - Sesi OpenWA terpisah khusus NataGamestore (default `natagamestore-order`).
 * - Bot Discord & Telegram tervalidasi ketat oleh `isSafeBotWebhookUrl()` (HTTPS
 *   hanya host resmi `discord.com`/`discordapp.com`/`api.telegram.org`) dan URL
 *   disimpan terenkripsi AES-256-GCM.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptSecret } from "../crypto.server";
import {
  checkOpenWaHealth,
  checkOpenWaNumber,
  ensureOpenWaSession,
  getOpenWaSession,
  getOpenWaSessionQr,
  logoutOpenWaSession,
  requestOpenWaPairingCode,
  sendOpenWaText,
  startOpenWaSession,
  stopOpenWaSession,
} from "../openwa.server";
import { maskWhatsAppPhone, normalizeWhatsAppDigits, resolveWaSpintax } from "../whatsapp-openwa.shared";
import { isSafeBotWebhookUrl } from "./admin-modules";

export type NataWaEventKey =
  | "order_created"
  | "payment_received"
  | "order_completed"
  | "order_failed"
  | "refund_completed"
  | "low_deposit_owner";

export const DEFAULT_NATA_WA_TEMPLATES: Record<NataWaEventKey, string> = {
  order_created:
    "{Halo|Hai} Kak! Tagihan QRIS *{{brand_name}}* sudah dibuat.\n\nInvoice: *{{invoice_number}}*\nProduk: {{game_name}} - {{product_name}}\nTujuan: {{target}}\nTotal Pas: *{{total}}*\n\nMohon selesaikan pembayaran sebelum kedaluwarsa. Terima kasih!",
  payment_received:
    "{Siap|Mantap} Kak! Pembayaran *{{total}}* untuk *{{invoice_number}}* sudah kami terima.\nPesanan {{game_name}} ({{product_name}}) sedang diproses otomatis ke {{target}}.",
  order_completed:
    "{Berhasil|Sukses}! Top-up *{{brand_name}}* telah terkirim.\n\nInvoice: *{{invoice_number}}*\nProduk: {{game_name}} - {{product_name}}\nTujuan: {{target}}\nSN / Referensi: *{{sn}}*\n\nTerima kasih sudah top-up di {{brand_name}}!",
  order_failed:
    "Halo Kak, pesanan *{{invoice_number}}* ({{product_name}}) mengalami kendala dari penyedia layanan.\nTim CS {{brand_name}} sedang mengecek untuk kirim ulang / refund. Balas pesan ini jika butuh bantuan cepat.",
  refund_completed:
    "Halo Kak, pengembalian dana (refund) untuk invoice *{{invoice_number}}* sebesar *{{total}}* telah diproses selesai oleh tim {{brand_name}}.",
  low_deposit_owner:
    "[ALERT OWNER {{brand_name}}] Saldo deposit Digiflazz menipis ({{total}}). Segera isi saldo agar transaksi otomatis tidak terhenti.",
};

function sb() {
  return supabaseAdmin as any;
}

export function renderNataWaMessage(args: {
  template: string;
  seed: string;
  vars: Record<string, string>;
}): string {
  // Jalankan spintax DULU sebelum substitusi token (mencegah mutasi SN/kode)
  const spintaxed = resolveWaSpintax(args.template, args.seed);
  return spintaxed.replace(/\{\{([a-z0-9_]+)\}\}/gi, (_, key: string) => args.vars[key.toLowerCase()] ?? "");
}

export async function loadNataWhatsAppStatus() {
  const [{ data: cfg }, health] = await Promise.all([
    sb().from("nata_whatsapp_config").select("*").eq("singleton", true).maybeSingle(),
    checkOpenWaHealth(),
  ]);

  const sessionName = String(cfg?.session_name || "natagamestore-order");
  let session: any = null;
  let qrDataUrl: string | null = null;

  if (health.configured && health.ok) {
    try {
      session = await ensureOpenWaSession(sessionName, cfg?.session_id ?? null);
      if (session?.id && session.id !== cfg?.session_id) {
        await sb()
          .from("nata_whatsapp_config")
          .update({ session_id: session.id, updated_at: new Date().toISOString() })
          .eq("singleton", true);
      }
      if (session?.status === "qr_ready") {
        const qr = await getOpenWaSessionQr(session.id).catch(() => null);
        qrDataUrl = qr?.qrCode ?? null;
      }
    } catch {
      // Tetap tampilkan health status tanpa crash
    }
  }

  const { data: logs } = await sb()
    .from("nata_whatsapp_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(25);

  return {
    health,
    config: {
      enabled: Boolean(cfg?.enabled),
      sessionName,
      sessionId: session?.id ?? cfg?.session_id ?? null,
      ownerAlertPhone: String(cfg?.owner_alert_phone ?? ""),
      sendOnOrderCreated: cfg?.send_on_order_created ?? true,
      sendOnPaymentReceived: cfg?.send_on_payment_received ?? true,
      sendOnOrderCompleted: cfg?.send_on_order_completed ?? true,
      sendOnOrderFailed: cfg?.send_on_order_failed ?? true,
      sendOnRefundCompleted: cfg?.send_on_refund_completed ?? true,
      sendOnLowDepositOwner: cfg?.send_on_low_deposit_owner ?? true,
      templates: {
        ...DEFAULT_NATA_WA_TEMPLATES,
        ...(cfg?.templates_json ?? {}),
      },
    },
    session,
    qrDataUrl,
    logs: logs ?? [],
  };
}

export async function controlNataOpenWaSession(args: {
  action: "start" | "stop" | "logout" | "pairing_code";
  pairingPhone?: string;
}): Promise<{ ok: boolean; message: string; pairingCode?: string }> {
  const { data: cfg } = await sb().from("nata_whatsapp_config").select("*").eq("singleton", true).maybeSingle();
  const sessionName = String(cfg?.session_name || "natagamestore-order");
  const session = await ensureOpenWaSession(sessionName, cfg?.session_id ?? null);
  if (!session?.id) {
    return { ok: false, message: "OpenWA belum siap atau belum dikonfigurasi di server." };
  }

  if (args.action === "start") {
    await startOpenWaSession(session.id);
    return { ok: true, message: "Sesi WhatsApp NataGamestore dimulai. Pindai QR atau gunakan Kode Pairing." };
  }
  if (args.action === "stop") {
    await stopOpenWaSession(session.id);
    return { ok: true, message: "Sesi WhatsApp NataGamestore dihentikan." };
  }
  if (args.action === "logout") {
    await logoutOpenWaSession(session.id);
    return { ok: true, message: "Perangkat WhatsApp NataGamestore telah dikeluarkan." };
  }
  const digits = normalizeWhatsAppDigits(args.pairingPhone ?? "");
  if (!digits) {
    return { ok: false, message: "Nomor WhatsApp untuk pairing tidak valid (gunakan format 08... atau 62...)." };
  }
  const res = await requestOpenWaPairingCode(session.id, digits);
  return {
    ok: true,
    message: "Kode pairing 8-digit berhasil dibuat. Masukkan di WhatsApp > Perangkat Tertaut.",
    pairingCode: res.pairingCode,
  };
}

export async function sendNataWhatsAppMessage(args: {
  phone: string;
  message: string;
  eventKey: string;
  orderInvoice?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const digits = normalizeWhatsAppDigits(args.phone);
  if (!digits) {
    return { ok: false, error: "Nomor WhatsApp tidak valid (contoh: 081234567890)." };
  }
  const masked = maskWhatsAppPhone(digits);
  const { data: cfg } = await sb().from("nata_whatsapp_config").select("*").eq("singleton", true).maybeSingle();
  const sessionName = String(cfg?.session_name || "natagamestore-order");

  try {
    const session = args.eventKey === "refund_otp"
      ? (cfg?.session_id ? await getOpenWaSession(cfg.session_id) : null)
      : await ensureOpenWaSession(sessionName, cfg?.session_id ?? null);
    if (!session || session.status !== "ready") {
      return {
        ok: false,
        error: `Sesi WhatsApp "${sessionName}" belum terhubung (status: ${session?.status ?? "offline"}). Hubungkan dulu via QR / Kode Pairing.`,
      };
    }

    const exists = await checkOpenWaNumber(session.id, digits);
    if (!exists.exists) {
      await sb().from("nata_whatsapp_logs").insert({
        event_key: args.eventKey,
        recipient_phone_masked: masked,
        order_invoice: args.orderInvoice ?? "",
        status: "skipped",
        error_message: "Nomor tidak terdaftar di WhatsApp.",
      });
      return { ok: false, error: "Nomor tujuan tidak terdaftar di WhatsApp." };
    }

    await sendOpenWaText(session.id, `${digits}@c.us`, args.message);
    try {
      await sb().from("nata_whatsapp_logs").insert({
        event_key: args.eventKey,
        recipient_phone_masked: masked,
        order_invoice: args.orderInvoice ?? "",
        status: "sent",
        error_message: "",
      });
    } catch {
      // Abaikan bila tabel log gagal
    }
    return { ok: true };
  } catch (err) {
    const safeMsg = args.eventKey !== "refund_otp" && err instanceof Error
      ? err.message.slice(0, 220) : "Gagal mengirim WhatsApp.";
    try {
      await sb().from("nata_whatsapp_logs").insert({
        event_key: args.eventKey,
        recipient_phone_masked: masked,
        order_invoice: args.orderInvoice ?? "",
        status: "failed",
        error_message: safeMsg,
      });
    } catch {
      // Abaikan bila tabel log gagal
    }
    return { ok: false, error: "Pengiriman WhatsApp gagal. Periksa status koneksi sesi OpenWA." };
  }
}

/** Kirim notifikasi transaksi otomatis (WhatsApp + Email SMTP) secara non-blocking sesuai toggle admin. */
export async function dispatchNataOrderEventNotifications(args: {
  eventKey: "payment_received" | "order_completed" | "order_failed" | "refund_completed";
  order: {
    id: string;
    invoice_number: string;
    game_name: string;
    product_name: string;
    target_combined: string;
    guest_whatsapp?: string | null;
    guest_email?: string | null;
    payable_amount_idr: number;
    provider_sn?: string | null;
  };
}): Promise<void> {
  if (process.env.VITEST) return;
  try {
    const [{ loadNataBrandSettingsServer }, emailSrv] = await Promise.all([
      import("./brand.server"),
      import("./email.server"),
    ]);
    const [brand, waCfgRes, emailCfg] = await Promise.all([
      loadNataBrandSettingsServer(),
      sb().from("nata_whatsapp_config").select("*").eq("singleton", true).maybeSingle(),
      emailSrv.loadNataEmailConfigRow().catch(() => null),
    ]);

    const vars: Record<string, string> = {
      brand_name: brand.brand_name || "NataGamestore",
      invoice_number: String(args.order.invoice_number),
      game_name: String(args.order.game_name || ""),
      product_name: String(args.order.product_name || ""),
      target: String(args.order.target_combined || ""),
      total: `Rp${Math.round(Number(args.order.payable_amount_idr || 0)).toLocaleString("id-ID")}`,
      sn: String(args.order.provider_sn || "-"),
    };

    const waCfg = waCfgRes?.data;
    const waToggleMap: Record<typeof args.eventKey, boolean> = {
      payment_received: Boolean(waCfg?.send_on_payment_received),
      order_completed: Boolean(waCfg?.send_on_order_completed),
      order_failed: Boolean(waCfg?.send_on_order_failed),
      refund_completed: Boolean(waCfg?.send_on_refund_completed),
    };

    if (waCfg?.enabled && waToggleMap[args.eventKey] && args.order.guest_whatsapp) {
      const customTpl =
        waCfg?.templates_json && typeof waCfg.templates_json === "object"
          ? (waCfg.templates_json as Record<string, string>)[args.eventKey]
          : undefined;
      const tpl = customTpl?.trim() || DEFAULT_NATA_WA_TEMPLATES[args.eventKey];
      const msg = renderNataWaMessage({
        template: tpl,
        seed: `${args.order.id}:${args.eventKey}`,
        vars,
      });
      await sendNataWhatsAppMessage({
        phone: String(args.order.guest_whatsapp),
        message: msg,
        eventKey: args.eventKey,
        orderInvoice: args.order.invoice_number,
      });
    }

    const emailToggleMap: Record<typeof args.eventKey, boolean> = {
      payment_received: Boolean(emailCfg?.notify_payment_received),
      order_completed: Boolean(emailCfg?.notify_order_completed),
      order_failed: Boolean(emailCfg?.notify_order_failed),
      refund_completed: Boolean(emailCfg?.notify_refund_updated),
    };

    if (
      emailCfg?.enabled &&
      emailCfg?.notify_email_enabled &&
      emailToggleMap[args.eventKey] &&
      args.order.guest_email &&
      String(args.order.guest_email).includes("@")
    ) {
      await emailSrv.sendNataSmtpEmail({
        to: String(args.order.guest_email),
        eventKey: args.eventKey,
        entityId: args.order.id,
        brandName: brand.brand_name || "NataGamestore",
        accentColor: brand.accent_color,
        sampleVars: vars,
      });
    }
  } catch {
    // Non-blocking: kegagalan notifikasi tidak pernah membatalkan transaksi
  }
}

export function encryptBotWebhookUrl(url: string): string {
  const enc = encryptSecret(url);
  if (!enc) throw new Error("ENCRYPTION_KEY_MISSING");
  return enc;
}

export async function sendNataBotAlertTest(channelId: string, brandName: string): Promise<{ ok: boolean; message: string }> {
  const { data: ch } = await sb().from("nata_notification_channels").select("*").eq("id", channelId).maybeSingle();
  if (!ch) return { ok: false, message: "Channel bot tidak ditemukan." };

  const rawUrl = decryptSecret(ch.endpoint_url_enc);
  const type = ch.channel_type as "discord" | "telegram";
  if (!rawUrl || !isSafeBotWebhookUrl(type, rawUrl)) {
    return { ok: false, message: "URL webhook tidak valid atau melanggar kebijakan SSRF allowlist." };
  }

  const text = `[${brandName}] Tes alert owner berhasil pada ${new Date().toLocaleString("id-ID")}.`;
  const payload =
    type === "discord"
      ? { content: text }
      : { chat_id: String(ch.chat_id || "").trim(), text };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(rawUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: controller.signal,
    });
    const ok = res.ok;
    const statusText = ok ? `HTTP ${res.status} OK` : `HTTP ${res.status} gagal`;
    await sb()
      .from("nata_notification_channels")
      .update({ last_test_status: statusText, last_test_at: new Date().toISOString() })
      .eq("id", channelId);
    return { ok, message: ok ? `Tes alert terkirim (${statusText}).` : `Webhook menolak permintaan (${statusText}).` };
  } catch {
    return { ok: false, message: "Koneksi ke webhook timeout atau ditolak." };
  } finally {
    clearTimeout(timer);
  }
}
